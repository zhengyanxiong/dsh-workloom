import { describe, expect, it, vi } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import { LoomExtensionError } from '../src/api/extensions.ts'
import { createOuroborosClient, parseOuroborosRun, validateOuroborosConfig } from '../src/host/extensions/ouroboros/provider.ts'
import { parseOuroborosCreateInput } from '../src/host/extensions/ouroboros/index.ts'
import { OuroborosProviderError } from '../src/api/ouroboros.ts'
import { config, absentPasswordConfig, activateWith } from './support/ouroboros-fixtures.ts'

describe('Ouroboros Provider', () => {
  it('validates config and rejects unknown fields', () => {
    expect(validateOuroborosConfig(config)).toEqual(config)
    expect(() => validateOuroborosConfig({ ...config, extra: true })).toThrow()
    expect(() => validateOuroborosConfig({ ...config, deadlineMs: 0 })).toThrow()
  })

  it('resolves the run environment from the case project', async () => {
    const login = new Response(JSON.stringify({ data: { token: 'ignored' } }), { status: 200, headers: { 'set-cookie': 'session=secret; HttpOnly' } })
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(login)
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { id: 'case_a', project_id: 'default' } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { items: [{ id: 'self_local', project_id: 'default', name: '本地' }] } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { run: { id: 'run_1', status: 'queued', scope: { case_ids: ['case_a'] } } } }), { status: 202 }))
    const client = createOuroborosClient(config, fetcher)
    await client.createRun({ caseName: 'case_a' })
    expect(fetcher).toHaveBeenCalledTimes(4)
    expect(fetcher.mock.calls[1]?.[0]).toBe('http://127.0.0.1:8000/api/v1/cases/case_a')
    expect(fetcher.mock.calls[2]?.[0]).toBe('http://127.0.0.1:8000/api/v1/environments?project_id=default')
    expect(fetcher.mock.calls[3]?.[0]).toBe('http://127.0.0.1:8000/api/v1/runs')
    expect(JSON.parse(String(fetcher.mock.calls[3]?.[1]?.body))).toEqual({ env_id: 'self_local', scope_type: 'cases', case_ids: ['case_a'] })
  })

  it('refuses a run when the case project has no environment', async () => {
    const build = (): ReturnType<typeof createOuroborosClient> => {
      const login = new Response(JSON.stringify({ data: { token: 'ignored' } }), { status: 200, headers: { 'set-cookie': 'session=secret; HttpOnly' } })
      const fetcher = vi.fn<typeof fetch>()
        .mockResolvedValueOnce(login)
        .mockResolvedValueOnce(new Response(JSON.stringify({ data: { id: 'case_a', project_id: 'auth_service' } }), { status: 200 }))
        .mockResolvedValueOnce(new Response(JSON.stringify({ data: { items: [] } }), { status: 200 }))
      return createOuroborosClient(config, fetcher)
    }
    await expect(build().createRun({ caseName: 'case_a' })).rejects.toMatchObject({ code: 'invalid_input' })
    await expect(build().createRun({ caseName: 'case_a' })).rejects.toThrow(/no environment/u)
  })

  it('asks for envId when the case project has several environments', async () => {
    const login = new Response(JSON.stringify({ data: { token: 'ignored' } }), { status: 200, headers: { 'set-cookie': 'session=secret; HttpOnly' } })
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(login)
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { id: 'case_a', project_id: 'auth_service' } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { items: [
        { id: 'auth_service_local', project_id: 'auth_service' },
        { id: 'auth_service_ci', project_id: 'auth_service' },
      ] } }), { status: 200 }))
    const client = createOuroborosClient(config, fetcher)
    await expect(client.createRun({ caseName: 'case_a' })).rejects.toThrow(/several environments/u)
  })

  it('rejects unknown create fields before network execution', async () => {
    expect(() => parseOuroborosCreateInput({ caseName: 'case_a', unexpected: true })).toThrow(/input/)
  })

  it('creates an environment with the Master payload', async () => {
    const login = new Response(JSON.stringify({ data: { token: 'ignored' } }), { status: 200, headers: { 'set-cookie': 'session=secret; HttpOnly' } })
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(login)
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: {
        id: 'auth_service_local', project_id: 'auth_service', name: '认证服务本地', base_url: 'http://127.0.0.1:19000',
      } }), { status: 201 }))
    const client = createOuroborosClient(config, fetcher)
    expect(await client.createEnvironment({
      projectId: 'auth_service', envId: 'auth_service_local', name: '认证服务本地', baseUrl: 'http://127.0.0.1:19000',
    })).toEqual({ envId: 'auth_service_local', projectId: 'auth_service', name: '认证服务本地', baseUrl: 'http://127.0.0.1:19000' })
    expect(fetcher.mock.calls[1]?.[0]).toBe('http://127.0.0.1:8000/api/v1/environments')
    expect(JSON.parse(String(fetcher.mock.calls[1]?.[1]?.body))).toEqual({
      id: 'auth_service_local',
      project_id: 'auth_service',
      name: '认证服务本地',
      base_url: 'http://127.0.0.1:19000',
      stage: 'custom',
      allow_private: true,
      verify_ssl: true,
      variables: [],
    })
  })

  it('lists Master projects with their identifiers', async () => {
    const login = new Response(JSON.stringify({ data: { token: 'ignored' } }), { status: 200, headers: { 'set-cookie': 'session=secret; HttpOnly' } })
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(login)
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { items: [
        { id: 'auth_service', name: '认证服务' },
        { id: 'default', name: '默认项目', description: '旧数据' },
        { name: 'broken' },
      ] } }), { status: 200 }))
    const client = createOuroborosClient(config, fetcher)
    expect(await client.listProjects()).toEqual([
      { projectId: 'auth_service', name: '认证服务' },
      { projectId: 'default', name: '默认项目', description: '旧数据' },
    ])
    expect(fetcher.mock.calls[1]?.[0]).toBe('http://127.0.0.1:8000/api/v1/projects')
  })

  it('maps environment, module, lint and create-case requests to Master', async () => {
    const login = new Response(JSON.stringify({ data: { token: 'ignored' } }), { status: 200, headers: { 'set-cookie': 'session=secret; HttpOnly' } })
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(login)
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { items: [
        { id: 'auth_service_local', project_id: 'auth_service', name: '认证服务本地', base_url: 'http://127.0.0.1:8080' },
        { id: 'broken' },
      ] } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { items: ['认证服务', { name: '订单管理' }] } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { valid: true, errors: [], warnings: ['deprecated field'] } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { id: 'auth_login', project: 'auth_service', status: 'draft', version: 2 } }), { status: 201 }))
    const client = createOuroborosClient(config, fetcher)
    expect(await client.listEnvironments('auth_service')).toEqual([
      { envId: 'auth_service_local', projectId: 'auth_service', name: '认证服务本地', baseUrl: 'http://127.0.0.1:8080' },
    ])
    expect(await client.listModules('auth_service')).toEqual(['认证服务', '订单管理'])
    expect(await client.lintCase('auth_login', 'id: auth_login\n')).toEqual({ valid: true, errors: [], warnings: ['deprecated field'] })
    expect(await client.createCase('auth_login', 'auth_service', 'id: auth_login\n')).toEqual({
      caseId: 'auth_login', projectId: 'auth_service', status: 'draft', version: 2,
    })
    expect(fetcher.mock.calls[1]?.[0]).toBe('http://127.0.0.1:8000/api/v1/environments?project_id=auth_service')
    expect(fetcher.mock.calls[2]?.[0]).toBe('http://127.0.0.1:8000/api/v1/cases/modules?project_id=auth_service')
    expect(fetcher.mock.calls[3]?.[0]).toBe('http://127.0.0.1:8000/api/v1/cases/auth_login/lint')
    expect(JSON.parse(String(fetcher.mock.calls[3]?.[1]?.body))).toEqual({ content: 'id: auth_login\n' })
    expect(fetcher.mock.calls[4]?.[0]).toBe('http://127.0.0.1:8000/api/v1/cases')
    expect(JSON.parse(String(fetcher.mock.calls[4]?.[1]?.body))).toEqual({ content: 'id: auth_login\n' })
  })

  it('sends the requested environment instead of the configured one', async () => {
    const login = new Response(JSON.stringify({ data: { token: 'ignored' } }), { status: 200, headers: { 'set-cookie': 'session=secret; HttpOnly' } })
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(login)
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { id: 'auth_login', project_id: 'auth_service' } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { items: [
        { id: 'auth_service_local', project_id: 'auth_service' },
        { id: 'auth_service_ci', project_id: 'auth_service' },
      ] } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { run: { id: 'run_1', status: 'queued', scope: { case_ids: ['auth_login'] } } } }), { status: 202 }))
    const client = createOuroborosClient(config, fetcher)
    await client.createRun({ caseName: 'auth_login', envId: 'auth_service_local' })
    expect(JSON.parse(String(fetcher.mock.calls[3]?.[1]?.body))).toMatchObject({ env_id: 'auth_service_local', case_ids: ['auth_login'] })
  })

  it('refuses an environment that belongs to another project', async () => {
    const login = new Response(JSON.stringify({ data: { token: 'ignored' } }), { status: 200, headers: { 'set-cookie': 'session=secret; HttpOnly' } })
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(login)
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { id: 'auth_login', project_id: 'auth_service' } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { items: [{ id: 'auth_service_local', project_id: 'auth_service' }] } }), { status: 200 }))
    const client = createOuroborosClient(config, fetcher)
    await expect(client.createRun({ caseName: 'auth_login', envId: 'self_local' })).rejects.toThrow(/does not belong to project auth_service/u)
  })

  it('logs in once and reuses the session for later calls', async () => {
    const runs = JSON.stringify({ data: { items: [] } })
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { token: 'ignored' } }), { status: 200, headers: { 'set-cookie': 'session=secret; HttpOnly' } }))
      .mockResolvedValueOnce(new Response(runs, { status: 200 }))
      .mockResolvedValueOnce(new Response(runs, { status: 200 }))
    const client = createOuroborosClient(config, fetcher)
    await client.listRuns(5)
    await client.listRuns(5)
    expect(fetcher).toHaveBeenCalledTimes(3)
    expect(String(fetcher.mock.calls[2]?.[0])).toBe('http://127.0.0.1:8000/api/v1/runs')
    expect(new Headers(fetcher.mock.calls[2]?.[1]?.headers).get('cookie')).toBe('session=secret')
  })

  it('logs in again after the server rejects a stale session', async () => {
    const runs = JSON.stringify({ data: { items: [] } })
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { token: 'stale' } }), { status: 200, headers: { 'set-cookie': 'session=old; HttpOnly' } }))
      .mockResolvedValueOnce(new Response('{}', { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { token: 'fresh' } }), { status: 200, headers: { 'set-cookie': 'session=new; HttpOnly' } }))
      .mockResolvedValueOnce(new Response(runs, { status: 200 }))
    const client = createOuroborosClient(config, fetcher)
    expect(await client.listRuns(5)).toEqual([])
    expect(fetcher).toHaveBeenCalledTimes(4)
    expect(new Headers(fetcher.mock.calls[3]?.[1]?.headers).get('cookie')).toBe('session=new')
  })

  it('rejects an empty case name as typed invalid input', () => {
    expect(() => parseOuroborosCreateInput({ caseName: '' })).toThrow()
    expect(() => parseOuroborosCreateInput({ caseName: '' })).toThrowError(
      expect.objectContaining({ code: 'invalid_input' }),
    )
  })

  it('rejects unsupported variables at the extension boundary', () => {
    expect(() => parseOuroborosCreateInput({ caseName: 'case_a', variables: { env: 'test' } })).toThrow(/variables/)
    expect(() => parseOuroborosCreateInput({ caseName: 'case_a', variables: { env: 'test' } })).toThrowError(
      expect.objectContaining({ code: 'invalid_input' }),
    )
  })

  it('declares provider failures as Loom extension failures with their own code', () => {
    const failure = new OuroborosProviderError('run_not_found', 'Ouroboros run was not found')
    expect(failure).toBeInstanceOf(LoomExtensionError)
    expect(failure.code).toBe('run_not_found')
  })

  it('reads one run report over a session cookie', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { token: 'ignored' } }), { status: 200, headers: { 'set-cookie': 'session=secret; HttpOnly' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { run: { id: 'run_9', status: 'passed', scope: { case_ids: ['case_a'] } } } }), { status: 200 }))
    const client = createOuroborosClient(config, fetcher)
    await expect(client.getRun(brandString<OuroborosRunId>('run_9'))).resolves.toMatchObject({ runId: 'run_9', status: 'passed' })
    expect(fetcher.mock.calls[1]?.[0]).toBe('http://127.0.0.1:8000/api/v1/runs/run_9')
  })

  it('reports an authentication failure with its own code', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response('', { status: 401 }))
    const client = createOuroborosClient(config, fetcher)
    await expect(client.createRun({ caseName: 'case_a' })).rejects.toMatchObject({ code: 'authentication_failed' })
  })

  it('reports a missing run with its own code', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { token: 'ignored' } }), { status: 200, headers: { 'set-cookie': 'session=secret' } }))
      .mockResolvedValueOnce(new Response('', { status: 404 }))
    const client = createOuroborosClient(config, fetcher)
    await expect(client.getRun(brandString<OuroborosRunId>('run_missing'))).rejects.toMatchObject({ code: 'run_not_found' })
  })

  it('reports an exceeded deadline with its own code', async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValue(new DOMException('deadline', 'TimeoutError'))
    const client = createOuroborosClient(config, fetcher)
    await expect(client.createRun({ caseName: 'case_a' })).rejects.toMatchObject({ code: 'deadline_exceeded' })
  })

  it('reports a transport failure with its own code', async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValue(new Error('connect ECONNREFUSED'))
    const client = createOuroborosClient(config, fetcher)
    await expect(client.createRun({ caseName: 'case_a' })).rejects.toMatchObject({ code: 'remote_failed' })
  })

  it('lists recent runs and trims them to the requested limit', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { token: 'ignored' } }), { status: 200, headers: { 'set-cookie': 'session=secret' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        data: {
          items: [
            { id: 'run_1', status: 'passed', env_name: 'self-master', started_at: '2026-11-28T02:11:07Z', total: 1, passed: 1, failed: 0, assertion_total: 8, assertion_passed: 8, case_names: [{ case_id: 'case_a', case_name: '订单链路' }] },
            { id: 'run_2', status: 'failed', env_name: 'self-master', started_at: '2026-11-28T03:11:07Z', total: 1, passed: 0, failed: 1, assertion_total: 4, assertion_passed: 2, case_names: [] },
          ],
        },
      }), { status: 200 }))
    const client = createOuroborosClient(config, fetcher)
    const runs = await client.listRuns(1)
    expect(runs).toHaveLength(1)
    expect(runs[0]).toMatchObject({ runId: 'run_1', status: 'passed', assertionPassed: 8 })
    expect(runs[0]?.caseNames).toEqual(['订单链路'])
    expect(fetcher.mock.calls[1]?.[0]).toBe('http://127.0.0.1:8000/api/v1/runs')
  })

  it('reports a malformed run list as a remote failure', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { token: 'ignored' } }), { status: 200, headers: { 'set-cookie': 'session=secret' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { items: 'nope' } }), { status: 200 }))
    const client = createOuroborosClient(config, fetcher)
    await expect(client.listRuns(5)).rejects.toMatchObject({ code: 'remote_failed' })
  })
})
