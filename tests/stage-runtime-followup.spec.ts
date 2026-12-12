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

  it('sends the current stage playbook when a Session joins a running stage', async () => {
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
        { extensionId: requirement, defaultEnabled: true, gateChecks: [{ id: 'verifiable', label: '需求可验证' }] },
        { extensionId: design, defaultEnabled: true, gateChecks: [] },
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
      stagePlaybook: async extensionId => extensionId === 'requirement' ? BUILTIN_STAGE_PLAYBOOKS.requirement?.playbook : undefined,
    })
    await runtime.onSessionAttached(String(taskId), 'session-1')
    expect(promptSession).toHaveBeenCalledWith('session-1', expect.stringContaining('当前阶段：requirement'))
    expect(promptSession).toHaveBeenCalledWith('session-1', expect.stringContaining('## 验收标准'))
  })
})
