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
      'ouroboros.create-run',
      'ouroboros.get-report',
      'ouroboros.get-run',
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
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { token: 'ignored' } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { run: { id: 'run_1', status: 'queued', scope: { case_ids: ['case_a'] } }, cases: [], plan: [], cleanup_failed_cases: [] } }), { status: 202 }))
    const { apis } = activateWith(config, CALLER, providerConfig => createOuroborosClient(providerConfig, fetcher))
    await apis.get('ouroboros.create-run')?.({ caseName: 'case_a' })
    expect(JSON.parse(String(fetcher.mock.calls[1]?.[1]?.body))).toEqual({
      env_id: 'self_local',
      scope_type: 'cases',
      case_ids: ['case_a'],
      external_ref: 'loom:task_1',
    })
  })
})
