import { describe, expect, it, vi } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createOuroborosClient } from '../src/host/extensions/ouroboros/provider.ts'
import { createOuroborosExtension, parseOuroborosCreateInput } from '../src/host/extensions/ouroboros/index.ts'
import type { OuroborosProvider, OuroborosRunId, OuroborosRunReport, OuroborosRunSummary } from '../src/api/ouroboros.ts'
import { config, absentPasswordConfig, activateWith, CALLER } from './support/ouroboros-fixtures.ts'

describe('Ouroboros Extension', () => {
  it('fails closed when variables are supplied through the registered API', async () => {
    const { apis } = activateWith(config)
    const create = apis.get('ouroboros.create-run')
    await expect(create?.({ caseName: 'case_a', variables: { env: 'test' } })).rejects.toThrow(/variables/)
  })

  it('activates without resolving the password environment', () => {
    expect(process.env.OURO_ABSENT_PASSWORD).toBeUndefined()
    const { definition, activation, apis } = activateWith(absentPasswordConfig)
    expect(definition.profileConfig).toEqual(absentPasswordConfig)
    expect([...apis.keys()].sort()).toEqual([
      'ouroboros.create-case',
      'ouroboros.create-environment',
      'ouroboros.create-run',
      'ouroboros.get-report',
      'ouroboros.get-run',
      'ouroboros.lint-case',
      'ouroboros.list-environments',
      'ouroboros.list-modules',
      'ouroboros.list-projects',
      'ouroboros.list-runs',
      'ouroboros.task-ref',
    ])
    expect(activation.dispose).toBeTypeOf('function')
  })

  it('fails closed at call time when the password environment is unavailable', async () => {
    const fetcher = vi.fn<typeof fetch>()
    const client = createOuroborosClient(absentPasswordConfig, fetcher)
    await expect(client.createRun({ caseName: 'case_a' })).rejects.toThrow(/password/i)
    expect(fetcher).not.toHaveBeenCalled()
  })

  it('names the missing password environment in the failure', async () => {
    const client = createOuroborosClient(absentPasswordConfig, vi.fn<typeof fetch>())
    await expect(client.createRun({ caseName: 'case_a' })).rejects.toThrow(/OURO_ABSENT_PASSWORD/)
  })

  it('validates a create-environment request before the network', async () => {
    const { apis } = activateWith(config)
    const create = apis.get('ouroboros.create-environment')
    await expect(create?.({ projectId: 'auth_service', envId: 'X', name: 'n', baseUrl: 'http://127.0.0.1:1' }))
      .rejects.toThrow(/envId is invalid/u)
    await expect(create?.({ projectId: 'auth_service', envId: 'auth_service_local', name: 'n', baseUrl: 'not-a-url' }))
      .rejects.toThrow(/baseUrl is invalid/u)
    await expect(create?.({ projectId: 'auth_service', envId: 'auth_service_local', name: '', baseUrl: 'http://127.0.0.1:1' }))
      .rejects.toThrow(/name is invalid/u)
  })

  it('refuses to create a case whose YAML targets another project', async () => {
    const { apis } = activateWith(config)
    const create = apis.get('ouroboros.create-case')
    // The reported defect: a case for auth_service silently landing in `default`.
    await expect(create?.({
      project: 'auth_service',
      content: 'id: auth_login\nproject: default\nmodule: 认证服务\n',
    })).rejects.toThrow(/declares project default, but this call targets auth_service/u)
    await expect(create?.({
      project: 'auth_service',
      content: 'id: auth_login\nmodule: 认证服务\n',
    })).rejects.toThrow(/project field/u)
    await expect(create?.({
      project: 'auth_service',
      content: 'id: X\nproject: auth_service\n',
    })).rejects.toThrow(/valid top-level id/u)
  })

  it('lints before creating and reports the lint failure instead of writing', async () => {
    const lint = vi.fn().mockResolvedValue({ valid: false, errors: ['缺少 module'], warnings: [] })
    const createCase = vi.fn()
    const { apis } = activateWith(config, undefined, () => ({
      createRun: vi.fn(), getRun: vi.fn(), listRuns: vi.fn(), getRunReport: vi.fn(),
      listEnvironments: vi.fn(), listModules: vi.fn(), lintCase: lint, createCase,
    }))
    await expect(apis.get('ouroboros.create-case')?.({
      project: 'auth_service',
      content: 'id: auth_login\nproject: auth_service\nmodule: 认证服务\n',
    })).rejects.toThrow(/case lint failed: 缺少 module/u)
    expect(lint).toHaveBeenCalledWith('auth_login', expect.stringContaining('auth_service'))
    expect(createCase).not.toHaveBeenCalled()
  })

  it('creates a draft case and runs in the requested environment', async () => {
    const run = { runId: brandString<OuroborosRunId>('run_1'), caseName: 'auth_login', status: 'queued', variables: {} }
    const createCase = vi.fn().mockResolvedValue({ caseId: 'auth_login', projectId: 'auth_service', status: 'draft' })
    const createRun = vi.fn().mockResolvedValue(run)
    const { apis } = activateWith(config, undefined, () => ({
      createRun, getRun: vi.fn(), listRuns: vi.fn(), getRunReport: vi.fn(),
      listEnvironments: vi.fn(), listModules: vi.fn(),
      lintCase: vi.fn().mockResolvedValue({ valid: true, errors: [], warnings: [] }),
      createCase,
    }))
    const created = await apis.get('ouroboros.create-case')?.({
      project: 'auth_service',
      content: 'id: auth_login\nproject: auth_service\nmodule: 认证服务\n',
    }) as { case: { caseId: string; status: string } }
    expect(created.case).toMatchObject({ caseId: 'auth_login', status: 'draft' })
    await apis.get('ouroboros.create-run')?.({ caseName: 'auth_login', envId: 'auth_service_local' })
    expect(createRun).toHaveBeenCalledWith(expect.objectContaining({ caseName: 'auth_login', envId: 'auth_service_local', externalRef: 'loom:task_1' }))
    expect(createCase).toHaveBeenCalledWith('auth_login', 'auth_service', expect.stringContaining('project: auth_service'))
  })

  it('rejects an out-of-range history limit before network execution', async () => {
    const { apis } = activateWith(config)
    await expect(apis.get('ouroboros.list-runs')?.({ limit: 0 })).rejects.toThrow(/limit/)
    await expect(apis.get('ouroboros.list-runs')?.({ limit: 51 })).rejects.toThrow(/limit/)
  })

  it('attributes runs by Task reference, then by user for unclaimed runs', async () => {
    const summary = (runId: string, triggeredBy?: string, externalRef?: string): OuroborosRunSummary => ({
      runId: brandString<OuroborosRunId>(runId),
      status: 'passed',
      triggeredBy,
      externalRef,
      envName: 'self_local',
      startedAt: '2026-11-28T03:00:00Z',
      caseNames: [runId],
      total: 1,
      passed: 1,
      failed: 0,
      cleanupFailed: 0,
      assertionTotal: 1,
      assertionPassed: 1,
    })
    const all = [
      summary('run_mine'),
      summary('run_task', 'admin', 'loom:task_1'),
      summary('run_other_task', 'admin', 'loom:task_2'),
      summary('run_cli', 'admin'),
      summary('run_foreign', 'someone'),
    ]
    const fakeProvider: OuroborosProvider = {
      createRun: async input => ({
        runId: brandString<OuroborosRunId>('run_mine'),
        caseName: input.caseName,
        status: 'queued',
        variables: {},
      }),
      getRun: async runId => ({ runId, caseName: 'case_a', status: 'passed', variables: {} }),
      listRuns: async (_limit, externalRef) => externalRef === undefined
        ? all
        : all.filter(run => run.externalRef === externalRef),
      getRunReport: async runId => ({
        summary: summary(runId),
        cases: [],
        environment: { id: 'self_local', name: '本地' },
      }),
    }
    const mine = activateWith(config, CALLER, () => fakeProvider)
    await mine.apis.get('ouroboros.create-run')?.({ caseName: 'case_a' })
    expect(await mine.apis.get('ouroboros.list-runs')?.({ limit: 20 }))
      .toEqual([summary('run_task', 'admin', 'loom:task_1'), summary('run_mine'), summary('run_cli', 'admin')])
    expect(await mine.apis.get('ouroboros.list-runs')?.({ limit: 20, onlyTask: true }))
      .toEqual([summary('run_task', 'admin', 'loom:task_1'), summary('run_mine')])
    expect(await mine.apis.get('ouroboros.task-ref')?.({})).toEqual({ ref: 'loom:task_1' })

    const other = activateWith(config, {
      sessionId: brandString<LoomSessionId>('session_b'),
      taskId: brandString<LoomTaskId>('task_2'),
    }, () => fakeProvider)
    expect(await other.apis.get('ouroboros.list-runs')?.({ limit: 20 }))
      .toEqual([summary('run_other_task', 'admin', 'loom:task_2'), summary('run_cli', 'admin')])
    await expect(other.apis.get('ouroboros.get-report')?.({ runId: 'run_mine' }))
      .rejects.toMatchObject({ code: 'run_not_found' })
    await expect(other.apis.get('ouroboros.get-report')?.({ runId: 'run_task' }))
      .rejects.toMatchObject({ code: 'run_not_found' })
    const shared = await other.apis.get('ouroboros.get-report')?.({ runId: 'run_cli' }) as OuroborosRunReport | undefined
    expect(shared?.summary.runId).toBe('run_cli')
  })

  it('stamps the Task reference on runs the extension creates', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { token: 'ignored' } }), { status: 200, headers: { 'set-cookie': 'session=secret; HttpOnly' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { id: 'case_a', project_id: 'default' } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { items: [{ id: 'self_local', project_id: 'default' }] } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { run: { id: 'run_1', status: 'queued', scope: { case_ids: ['case_a'] } }, cases: [], plan: [], cleanup_failed_cases: [] } }), { status: 202 }))
    const { apis } = activateWith(config, CALLER, providerConfig => createOuroborosClient(providerConfig, fetcher))
    await apis.get('ouroboros.create-run')?.({ caseName: 'case_a' })
    expect(JSON.parse(String(fetcher.mock.calls[3]?.[1]?.body))).toEqual({
      env_id: 'self_local',
      scope_type: 'cases',
      case_ids: ['case_a'],
      external_ref: 'loom:task_1',
    })
  })
})
