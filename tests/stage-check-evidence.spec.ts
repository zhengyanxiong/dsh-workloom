import { describe, expect, it } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import type {
  CheckResult, LoomExtensionId, LoomSessionId, LoomTaskId, StageArtifact, StageEvidenceAccess,
} from '../src/api/extensions.ts'
import type { StagePolicy } from '../src/api/dev-profile.ts'
import { createLoomExtensionHost } from '../src/host/extension-host.ts'
import { createStageExtension } from '../src/host/extensions/stage-extension.ts'
import { BUILTIN_DEV_PROFILE } from '../src/host/extensions/stage-policy-defaults.ts'

const sessionId = brandString<LoomSessionId>('session-1')
const taskId = brandString<LoomTaskId>('task-1')
const at = '2026-12-12T00:00:00.000Z'

const CODE = [
  '## 改动', '- src/a.ts',
  '## 测试', '- 新增 focused test',
  '## 验证', 'pnpm test passed',
  '## 影响', '无无关改动',
].join('\n')

function makeArtifact(content: string): StageArtifact {
  return { id: 'artifact-1', stageId: brandString<'loom.extension.id'>('code'), content, at, updatedAt: at, by: 'agent', externalRef: 'loom:task-1/code' }
}

function policyOf(stageId: 'code' | 'test', patch: Partial<StagePolicy> = {}): StagePolicy {
  const base = BUILTIN_DEV_PROFILE.stages[stageId]
  if (base === undefined) throw new Error(`missing ${stageId} policy`)
  return { ...base, ...patch }
}

function hostWith(input: {
  stageId: 'code' | 'test'
  policy: StagePolicy
  content: string
  evidence: StageEvidenceAccess
}) {
  const artifact = { ...makeArtifact(input.content), stageId: brandString<'loom.extension.id'>(input.stageId) }
  const host = createLoomExtensionHost({
    ports: {
      artifacts: {
        access: () => ({
          write: async () => { throw new Error('not used') },
          list: async () => [artifact],
          read: async () => artifact,
        }),
      },
      policies: { stagePolicy: async () => input.policy },
      evidence: { access: () => input.evidence },
    },
  })
  const extensionId = brandString<LoomExtensionId>(input.stageId)
  host.register(createStageExtension(input.stageId))
  host.bindSession({ sessionId, taskId })
  host.resolvePolicy({ sessionId, extensionId, profile: { enabled: true }, task: { enabled: true } })
  return { host, extensionId }
}

describe('stage check evidence through the extension host', () => {
  it('runs configured code commands and reports the failure', async () => {
    const commands: string[] = []
    const { host, extensionId } = hostWith({
      stageId: 'code',
      policy: policyOf('code', { commands: { test: 'pnpm test' } }),
      content: CODE,
      evidence: {
        runCommands: async specs => {
          commands.push(...specs.map(spec => spec.command))
          return [{ name: 'test', command: 'pnpm test', exitCode: 1, timedOut: false, output: '1 failing test' }]
        },
        verifyOuroborosRun: async () => { throw new Error('not used') },
      },
    })
    const result = await host.callControlledApi({ sessionId, taskId, extensionId, method: 'code.check', input: {} })
    expect(commands).toEqual(['pnpm test'])
    expect(result as CheckResult).toMatchObject({
      ok: false,
      failures: [{ id: 'command_test', severity: 'error' }],
    })
    expect(JSON.stringify(result)).toContain('1 failing test')
  })

  it('verifies the claimed Ouroboros run for a policy that requires it', async () => {
    const checked: string[] = []
    const content = ['## 执行结果', 'run ok', '## 报告', 'run_9', '## 证据', 'assertions', '## 失败项', '无'].join('\n')
    const { host, extensionId } = hostWith({
      stageId: 'test',
      policy: policyOf('test', { ouroboros: { requireRealRun: true } }),
      content,
      evidence: {
        runCommands: async () => [],
        verifyOuroborosRun: async runId => {
          checked.push(runId)
          return { runId, status: 'failed', detail: 'Ouroboros run status: failed' }
        },
      },
    })
    const result = await host.callControlledApi({ sessionId, taskId, extensionId, method: 'test.check', input: {} })
    expect(checked).toEqual(['run_9'])
    expect(result as CheckResult).toMatchObject({ ok: false, failures: [{ id: 'real-run' }] })
  })
})
