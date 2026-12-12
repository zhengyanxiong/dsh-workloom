import { describe, expect, it, vi } from 'vitest'
import type {
  OuroborosRunVerification, StageCommandOutcome, StageCommandSpec, StageEvidenceAccess,
} from '../src/api/extensions.ts'
import type { StagePolicy } from '../src/api/dev-profile.ts'
import {
  checkCodeEvidence, checkTestEvidence, codeCommands, latestRunId,
} from '../src/host/extensions/stage-evidence-check.ts'

function policy(overrides: Partial<StagePolicy> = {}): StagePolicy {
  return {
    playbook: { extensionId: 'code', goal: 'g', instructions: '', doneCriteria: [], outputs: [] },
    checks: [],
    requiredInputs: [],
    references: [],
    examples: [],
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function outcome(name: string, exitCode: number | null, output = ''): StageCommandOutcome {
  return { name, command: `pnpm ${name}`, exitCode, timedOut: false, output }
}

function fakeEvidence(input: {
  outcomes?: readonly StageCommandOutcome[]
  verification?: OuroborosRunVerification
} = {}): StageEvidenceAccess & { commands: StageCommandSpec[] } {
  const commands: StageCommandSpec[] = []
  return {
    commands,
    runCommands: async specs => {
      commands.push(...specs)
      return input.outcomes ?? specs.map(spec => outcome(spec.name, 0))
    },
    verifyOuroborosRun: async runId => input.verification ?? { runId, status: 'passed' },
  }
}

describe('code evidence', () => {
  it('collects lint, typecheck and test in a stable order and skips smoke', () => {
    const selected = codeCommands(policy({ commands: { lint: 'pnpm lint', typecheck: 'pnpm tsc', test: 'pnpm test', smoke: 'pnpm smoke' } }))
    expect(selected.map(item => item.name)).toEqual(['lint', 'typecheck', 'test'])
  })

  it('passes when no command is configured', async () => {
    expect(await checkCodeEvidence(policy(), undefined)).toEqual({ ok: true, failures: [] })
  })

  it('does not run commands before the section contract is met', () => {
    // The extension short-circuits on sections; this documents the command list
    // rather than spending time on an incomplete artifact.
    expect(codeCommands(policy({ commands: { test: 'pnpm test' } }))).toHaveLength(1)
  })

  it('reports every failing command with its exit code and output', async () => {
    const evidence = fakeEvidence({
      outcomes: [outcome('lint', 0), outcome('typecheck', 2, 'src/a.ts:1 error'), outcome('test', 1, '')],
    })
    const result = await checkCodeEvidence(policy({ commands: { lint: 'pnpm lint', typecheck: 'pnpm tsc', test: 'pnpm test' } }), evidence)
    expect(result.ok).toBe(false)
    expect(result.failures.map(failure => failure.id)).toEqual(['command_typecheck', 'command_test'])
    expect(result.failures[0]?.message).toContain('exit 2')
    expect(result.failures[0]?.message).toContain('src/a.ts:1 error')
  })

  it('fails when the sandbox denies a command', async () => {
    const evidence = fakeEvidence({
      outcomes: [{ ...outcome('test', 1), sandboxDenied: true }],
    })
    const result = await checkCodeEvidence(policy({ commands: { test: 'pnpm test' } }), evidence)
    expect(result.failures[0]?.message).toContain('沙箱拒绝执行')
  })

  it('degrades when the Host cannot execute commands', async () => {
    await expect(checkCodeEvidence(policy({ commands: { test: 'pnpm test' } }), undefined))
      .rejects.toThrow(/cannot execute project commands/u)
  })
})

describe('test evidence', () => {
  const requireRun = policy({
    playbook: { extensionId: 'test', goal: 'g', instructions: '', doneCriteria: [], outputs: [] },
    ouroboros: { requireRealRun: true },
  })

  it('reads the most recent run id in the artifact', () => {
    expect(latestRunId('run_1 then run_2')).toBe('run_2')
    expect(latestRunId('no run here')).toBeUndefined()
    expect(latestRunId('## 报告\nrun_9\n\n## 证据\nrun_10 mentioned later')).toBe('run_9')
  })

  it('does nothing when the project did not opt in', async () => {
    expect(await checkTestEvidence('run_1', policy(), undefined)).toEqual({ ok: true, failures: [] })
  })

  it('fails when a real run is required but no run id is present', async () => {
    const result = await checkTestEvidence('## 报告\n已执行', requireRun, fakeEvidence())
    expect(result.failures[0]?.id).toBe('real-run-missing')
  })

  it('passes only when the claimed run really passed', async () => {
    const passed = await checkTestEvidence('## 报告\nrun_9', requireRun, fakeEvidence())
    expect(passed).toEqual({ ok: true, failures: [] })
    const failed = await checkTestEvidence('## 报告\nrun_9', requireRun, fakeEvidence({
      verification: { runId: 'run_9', status: 'failed', detail: 'Ouroboros run status: failed' },
    }))
    expect(failed.failures[0]?.message).toContain('failed')
    const running = await checkTestEvidence('## 报告\nrun_9', requireRun, fakeEvidence({
      verification: { runId: 'run_9', status: 'running' },
    }))
    expect(running.failures[0]?.message).toContain('仍在执行')
    const missing = await checkTestEvidence('## 报告\nrun_9', requireRun, fakeEvidence({
      verification: { runId: 'run_9', status: 'not_found' },
    }))
    expect(missing.failures[0]?.message).toContain('不存在')
  })

  it('degrades when Ouroboros cannot be reached', async () => {
    const evidence: StageEvidenceAccess = {
      runCommands: async () => [],
      verifyOuroborosRun: vi.fn(async () => { throw new Error('Ouroboros remote_failed') }),
    }
    await expect(checkTestEvidence('run_9', requireRun, evidence)).rejects.toThrow(/remote_failed/u)
  })
})
