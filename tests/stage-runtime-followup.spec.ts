import { describe, expect, it, vi } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { Catalog } from '../src/host/catalog.ts'
import type { LoomExtensionHost } from '../src/api/extensions.ts'
import { StageRuntime } from '../src/host/service/stage-runtime.ts'
import {
  initialFlowState, requestReview, startFlowState,
  type FlowExtensionId, type TaskFlowConfig,
} from '../src/domain/flow.ts'
import type { TaskRecord } from '../src/api/records.ts'
import { BUILTIN_STAGE_PLAYBOOKS } from '../src/host/extensions/stage-playbook-defaults.ts'
import type { StagePolicy } from '../src/api/dev-profile.ts'

function policyFor(stageId: string, checks: readonly { id: string; label: string }[]): StagePolicy | undefined {
  const shipped = BUILTIN_STAGE_PLAYBOOKS[stageId]
  if (shipped === undefined) return undefined
  return {
    playbook: shipped.playbook,
    checks,
    requiredInputs: [],
    references: [],
    examples: [],
    updatedAt: '1970-01-01T00:00:00.000Z',
  }
}

const requirement = brandString<FlowExtensionId>('requirement')
const design = brandString<FlowExtensionId>('design')
const taskId = brandString<TaskRecord['id']>('task-1')
const flow: TaskFlowConfig = {
  presetId: 'dev-flow-standard',
  stages: [
    { extensionId: requirement, gate: { kind: 'human' } },
    { extensionId: design, gate: { kind: 'human' } },
  ],
}

function reviewedTask(): TaskRecord {
  const state = requestReview(flow, startFlowState(flow, initialFlowState(flow)), 'agent')
  return {
    id: taskId,
    versionId: brandString<TaskRecord['versionId']>('version-1'),
    status: 'running',
    title: 'task',
    attempts: [{
      id: brandString<'loom.attempt'>('attempt-1'),
      lock: {
        id: brandString<'loom.lock'>('lock-1'),
        versionId: brandString<TaskRecord['versionId']>('version-1'),
        repositories: [{ sourceId: brandString<'loom.source'>('web'), commit: 'a'.repeat(40) }],
      },
      workspaceId: brandString<'loom.workspace'>('workspace-1'),
      sessionIds: [brandString<'SessionId'>('session-1')],
      status: 'running',
    }],
    flow,
    flowState: state,
  }
}

describe('stage runtime follow-up', () => {
  it('resumes the bound Session through the controller after approval', async () => {
    let task = reviewedTask()
    const catalog = {
      snapshot: () => ({ tasks: [task] }),
      applyStageState: async (_taskId: string, input: { flowState: TaskRecord['flowState'] }) => {
        task = { ...task, flowState: input.flowState }
        return task
      },
    } as unknown as Catalog
    const host = {
      listExtensions: () => [
        { extensionId: requirement, defaultEnabled: true },
        { extensionId: design, defaultEnabled: true },
      ],
    } as unknown as LoomExtensionHost
    const promptSession = vi.fn().mockResolvedValue(undefined)
    const runtime = new StageRuntime({
      catalog: async () => catalog,
      extensionHost: host,
      getAgent: () => undefined,
      refresh: () => undefined,
      artifactsDir: '/tmp/loom-test-artifacts',
      promptSession,
    })
    await runtime.action({ taskId: String(taskId), action: 'approve' })
    await vi.waitFor(() => {
      expect(promptSession).toHaveBeenCalledWith('session-1', expect.stringContaining('design'))
    })
  })

  it('sends the resolved stage policy when a Session joins a running stage', async () => {
    let task: TaskRecord = { ...reviewedTask(), flowState: startFlowState(flow, initialFlowState(flow)) }
    const catalog = {
      snapshot: () => ({ tasks: [task] }),
      applyStageState: async (_taskId: string, input: { flowState: TaskRecord['flowState'] }) => {
        task = { ...task, flowState: input.flowState }
        return task
      },
    } as unknown as Catalog
    const host = {
      listExtensions: () => [
        { extensionId: requirement, defaultEnabled: true },
        { extensionId: design, defaultEnabled: true },
      ],
    } as unknown as LoomExtensionHost
    const promptSession = vi.fn().mockResolvedValue(undefined)
    const runtime = new StageRuntime({
      catalog: async () => catalog,
      extensionHost: host,
      getAgent: () => undefined,
      refresh: () => undefined,
      artifactsDir: '/tmp/loom-test-artifacts',
      promptSession,
      stagePolicy: async (_taskId, stageId) => policyFor(stageId, stageId === 'requirement' ? [{ id: 'verifiable', label: '需求可验证' }] : []),
    })
    await runtime.onSessionAttached(String(taskId), 'session-1')
    expect(promptSession).toHaveBeenCalledWith('session-1', expect.stringContaining('当前阶段：requirement'))
    expect(promptSession).toHaveBeenCalledWith('session-1', expect.stringContaining('## 验收标准'))
  })

  it('attaches quietly without prompting, and still answers the stage brief', async () => {
    let task: TaskRecord = { ...reviewedTask(), flowState: startFlowState(flow, initialFlowState(flow)) }
    const catalog = {
      snapshot: () => ({ tasks: [task] }),
      applyStageState: async (_taskId: string, input: { flowState: TaskRecord['flowState'] }) => {
        task = { ...task, flowState: input.flowState }
        return task
      },
    } as unknown as Catalog
    const host = {
      listExtensions: () => [
        { extensionId: requirement, defaultEnabled: true },
        { extensionId: design, defaultEnabled: true },
      ],
    } as unknown as LoomExtensionHost
    const promptSession = vi.fn().mockResolvedValue(undefined)
    const runtime = new StageRuntime({
      catalog: async () => catalog,
      extensionHost: host,
      getAgent: () => undefined,
      refresh: () => undefined,
      artifactsDir: '/tmp/loom-test-artifacts',
      promptSession,
      stagePolicy: async (_taskId, stageId) => policyFor(stageId, []),
    })
    await runtime.onSessionAttached(String(taskId), 'session-1', false)
    expect(promptSession).not.toHaveBeenCalled()
    await expect(runtime.stageBrief(String(taskId), 'requirement')).resolves.toContain('当前阶段：requirement')
  })
})
