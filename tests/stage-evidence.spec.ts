import { describe, expect, it } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { Catalog } from '../src/host/catalog.ts'
import type { LoomExtensionCaller } from '../src/api/extensions.ts'
import type { OuroborosProvider, OuroborosRunStatus } from '../src/api/ouroboros.ts'
import { OuroborosProviderError } from '../src/api/ouroboros.ts'
import {
  COMMAND_OUTPUT_TAIL, COMMAND_TIMEOUT_MS, createStageEvidence,
} from '../src/host/service/stage-evidence.ts'
import type { ShellExecutorPort, ShellRunResultPort, ShellSpecPort } from '../src/host/service/shell-port.ts'

const caller: LoomExtensionCaller = {
  sessionId: brandString<'loom.session.id'>('session-1'),
  taskId: brandString<'loom.task.id'>('task-1'),
}

function fakeCatalog(options: { workspace?: boolean } = {}): Catalog {
  return {
    snapshot: () => ({
      tasks: [{ id: 'task-1', attempts: [{ workspaceId: 'ws-1' }] }],
      workspaces: options.workspace === false
        ? []
        : [{ id: 'ws-1', path: '/work/ws', rootPath: '/work/ws' }],
    }),
  } as unknown as Catalog
}

function fakeShell(result: Partial<ShellRunResultPort> = {}): ShellExecutorPort & { requests: unknown[] } {
  const requests: unknown[] = []
  const settled: ShellRunResultPort = {
    exitCode: 0,
    timedOut: false,
    aborted: false,
    timeoutMs: COMMAND_TIMEOUT_MS,
    stdout: { text: 'all good' },
    stderr: { text: '' },
    sandbox: { mode: 'workspace-write', denied: false },
    ...result,
  }
  return {
    requests,
    resolve: request => {
      requests.push(request)
      return {
        command: request.command,
        workdir: request.workdir ?? '',
        timeoutMs: request.timeoutMs ?? 0,
        onExpiry: request.onExpiry ?? 'kill',
      }
    },
    execute: async (spec: ShellSpecPort) => ({ result: async () => ({ ...settled, timeoutMs: spec.timeoutMs }) }),
  }
}

describe('stage evidence commands', () => {
  it('runs commands in the task workspace under the sandbox executor', async () => {
    const shell = fakeShell()
    const evidence = createStageEvidence({ catalog: async () => fakeCatalog(), caller, shell })
    const outcomes = await evidence.runCommands([{ name: 'test', command: 'pnpm test' }])
    expect(outcomes).toEqual([{
      name: 'test',
      command: 'pnpm test',
      exitCode: 0,
      timedOut: false,
      output: 'all good',
      sandboxMode: 'workspace-write',
    }])
    expect(shell.requests[0]).toMatchObject({
      command: 'pnpm test',
      workdir: '/work/ws',
      timeoutMs: COMMAND_TIMEOUT_MS,
      onExpiry: 'kill',
    })
  })

  it('keeps only the output tail', async () => {
    const shell = fakeShell({ stdout: { text: 'x'.repeat(COMMAND_OUTPUT_TAIL + 500) } })
    const evidence = createStageEvidence({ catalog: async () => fakeCatalog(), caller, shell })
    const outcomes = await evidence.runCommands([{ name: 'test', command: 'pnpm test' }])
    expect(outcomes[0]?.output).toHaveLength(COMMAND_OUTPUT_TAIL)
  })

  it('degrades when the workspace or shell is unavailable', async () => {
    await expect(createStageEvidence({ catalog: async () => fakeCatalog({ workspace: false }), caller, shell: fakeShell() })
      .runCommands([{ name: 'test', command: 'pnpm test' }])).rejects.toThrow(/prepared workspace/u)
    await expect(createStageEvidence({ catalog: async () => fakeCatalog(), caller })
      .runCommands([{ name: 'test', command: 'pnpm test' }])).rejects.toThrow(/shell service/u)
  })

  it('degrades when a command times out instead of reporting it as a code failure', async () => {
    const shell = fakeShell({ timedOut: true, exitCode: null })
    const evidence = createStageEvidence({ catalog: async () => fakeCatalog(), caller, shell })
    await expect(evidence.runCommands([{ name: 'test', command: 'pnpm test' }]))
      .rejects.toThrow(/timed out/u)
  })
})

function fakeOuroboros(status: string): OuroborosProvider {
  return {
    getRun: async runId => ({
      runId,
      caseName: 'case',
      status: status as OuroborosRunStatus,
      variables: {},
    }),
    createRun: async () => { throw new Error('unused') },
    listRuns: async () => [],
    getRunReport: async () => { throw new Error('unused') },
  }
}

describe('stage evidence Ouroboros runs', () => {
  const client = (provider: OuroborosProvider) => createStageEvidence({
    catalog: async () => fakeCatalog(),
    caller,
    ouroboros: () => provider,
  })

  it('maps the remote run status', async () => {
    expect(await client(fakeOuroboros('passed')).verifyOuroborosRun('run_1'))
      .toEqual({ runId: 'run_1', status: 'passed' })
    expect((await client(fakeOuroboros('running')).verifyOuroborosRun('run_1')).status).toBe('running')
    expect((await client(fakeOuroboros('failed')).verifyOuroborosRun('run_1')).status).toBe('failed')
  })

  it('reports a missing run as evidence, not infrastructure failure', async () => {
    const provider = fakeOuroboros('passed')
    provider.getRun = async () => { throw new OuroborosProviderError('run_not_found', 'gone') }
    expect((await client(provider).verifyOuroborosRun('run_1')).status).toBe('not_found')
  })

  it('degrades when Ouroboros is unreachable or unconfigured', async () => {
    const provider = fakeOuroboros('passed')
    provider.getRun = async () => { throw new OuroborosProviderError('remote_failed', 'offline') }
    await expect(client(provider).verifyOuroborosRun('run_1')).rejects.toThrow(/remote_failed/u)
    await expect(createStageEvidence({ catalog: async () => fakeCatalog(), caller }).verifyOuroborosRun('run_1'))
      .rejects.toThrow(/not configured/u)
  })
})
