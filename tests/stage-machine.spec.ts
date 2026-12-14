import { describe, expect, it, vi } from 'vitest'
import { brandString, type Branded } from '@deepseek-ai/dsh-brand'
import { StageMachine, type StageMachineStore } from '../src/host/service/stage-machine.ts'
import {
  initialFlowState, startFlowState,
  type FlowExtensionId, type StageArtifact, type TaskFlowConfig,
} from '../src/domain/flow.ts'
import type { TaskRecord } from '../src/api/records.ts'
import type { Lock } from '../src/domain/task.ts'
import { BUILTIN_STAGE_PLAYBOOKS } from '../src/host/extensions/stage-playbook-defaults.ts'
import type { StagePolicy } from '../src/api/dev-profile.ts'
import { syncStageRuns } from '../src/domain/stage-run.ts'

/** Build the shipped stage policy with the checks a test wants to observe. */
function policyFor(extensionId: string, checks: readonly { id: string; label: string }[]): StagePolicy {
  const shipped = BUILTIN_STAGE_PLAYBOOKS[extensionId]
  if (shipped === undefined) throw new Error(`unknown stage ${extensionId}`)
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
const taskId = brandString<TaskRecord['id']>('task-1')
const versionId = brandString<TaskRecord['versionId']>('version-1')

const humanFlow: TaskFlowConfig = {
  presetId: 'dev-flow-standard',
  stages: [{ extensionId: requirement, gate: { kind: 'human' } }],
}
const autoFlow: TaskFlowConfig = {
  presetId: 'dev-flow-standard',
  stages: [{ extensionId: requirement, gate: { kind: 'auto' } }],
}

const artifact: StageArtifact = {
  id: 'artifact-1',
  stageId: requirement,
  content: '## 边界\n不做 X\n\n## 验收标准\n- A 通过',
  at: '2026-12-07T00:00:00.000Z',
  updatedAt: '2026-12-07T00:00:00.000Z',
  by: 'agent',
  externalRef: 'loom:task-1/requirement',
}

function makeTask(flow: TaskFlowConfig): TaskRecord {
  const lock: Lock = {
    id: brandString<Lock['id']>('lock-1'),
    versionId,
    repositories: [{ sourceId: brandString<Branded<'loom.source'>>('web'), commit: 'a'.repeat(40) }],
  }
  return {
    id: taskId,
    versionId,
    status: 'running',
    attempts: [{
      id: brandString<Branded<'loom.attempt'>>('attempt-1'),
      lock,
      workspaceId: brandString<Branded<'loom.workspace'>>('workspace-1'),
      sessionIds: [brandString<Branded<'SessionId'>>('session-1')],
      status: 'running',
    }],
    title: 'task',
    flow,
    flowState: syncStageRuns(startFlowState(flow, initialFlowState(flow)), {
      id: 'run-0',
      at: '2026-12-07T00:00:00.000Z',
    }),
  }
}

function fakeStore(flow: TaskFlowConfig, checks: readonly { id: string; label: string }[] = []) {
  let task = makeTask(flow)
  const store: StageMachineStore & { current: () => TaskRecord } = {
    current: () => task,
    readTask: async () => task,
    updateFlow: async (_taskId, input) => {
      task = {
        ...task,
        flowState: input.flowState,
        ...(input.targetStatus === undefined ? {} : { status: input.targetStatus }),
      }
      return task
    },
    stagePolicy: async (_taskId, stageId) => policyFor(stageId, checks),
    latestArtifact: async () => artifact,
    isExtensionEnabled: async () => true,
    listTasks: async () => [task],
  }
  return store
}

const stageChecks = [{ id: 'verifiable', label: '需求可验证' }]

describe('stage machine', () => {
  it('moves a human gate to awaiting_review with resolved extension checks', async () => {
    const store = fakeStore(humanFlow, stageChecks)
    const machine = new StageMachine(store, vi.fn())
    const task = await machine.onReviewRequested({ taskId, sessionId: 'session-1' })
    expect(task.status).toBe('running')
    expect(task.flowState?.stages[0]?.status).toBe('awaiting_review')
    expect(task.flowState?.stages[0]?.gate?.checks).toEqual(stageChecks)
    expect(task.flowState?.stages[0]?.runs?.[0]).toMatchObject({ iteration: 1, status: 'awaiting_review' })
  })

  it('refuses a human review without an artifact', async () => {
    const store = fakeStore(humanFlow, stageChecks)
    store.latestArtifact = async () => undefined
    const machine = new StageMachine(store, vi.fn())
    await expect(machine.onReviewRequested({ taskId, sessionId: 'session-1' }))
      .rejects.toThrow(/artifact/u)
  })

  it('approves and completes the last stage', async () => {
    const store = fakeStore(humanFlow, stageChecks)
    const machine = new StageMachine(store, vi.fn())
    await machine.onReviewRequested({ taskId, sessionId: 'session-1' })
    const approved = await machine.action({ taskId, action: 'approve' })
    expect(approved.status).toBe('completed')
    expect(approved.flowState?.stages[0]?.completionBasis).toBe('user')
    expect(approved.flowState?.stages[0]?.runs?.[0]).toMatchObject({ iteration: 1, status: 'passed' })
  })

  it('continues the next stage in the bound session after approval', async () => {
    const design = brandString<FlowExtensionId>('design')
    const twoStageFlow: TaskFlowConfig = {
      presetId: 'dev-flow-standard',
      stages: [
        { extensionId: requirement, gate: { kind: 'human' } },
        { extensionId: design, gate: { kind: 'human' } },
      ],
    }
    const store = fakeStore(twoStageFlow, stageChecks)
    const followup = vi.fn()
    const machine = new StageMachine(store, followup)
    await machine.onReviewRequested({ taskId, sessionId: 'session-1' })
    const approved = await machine.action({ taskId, action: 'approve' })
    expect(approved.status).toBe('running')
    expect(approved.flowState?.current).toBe(1)
    expect(approved.flowState?.stages[1]?.status).toBe('running')
    expect(followup).toHaveBeenCalledWith('session-1', expect.stringContaining('design'))
    expect(followup).toHaveBeenCalledWith('session-1', expect.stringContaining('requirement'))
  })

  it('rejects and sends the feedback draft to the bound session', async () => {
    const store = fakeStore(humanFlow, stageChecks)
    const followup = vi.fn()
    const machine = new StageMachine(store, followup)
    await machine.onReviewRequested({ taskId, sessionId: 'session-1' })
    const rejected = await machine.action({ taskId, action: 'reject', feedback: '边界不清' })
    expect(rejected.status).toBe('running')
    expect(rejected.flowState?.stages[0]?.status).toBe('running')
    expect(rejected.flowState?.stages[0]?.feedback).toBe('边界不清')
    // The rejected review closes its run; the rework opens the next iteration.
    expect(rejected.flowState?.stages[0]?.runs?.map(run => [run.iteration, run.status]))
      .toEqual([[1, 'failed'], [2, 'running']])
    expect(followup).toHaveBeenCalledWith('session-1', expect.stringContaining('边界不清'))
    expect(followup).toHaveBeenCalledWith('session-1', expect.stringContaining('需求可验证'))
  })

  it('completes an auto gate when the check passes', async () => {
    const store = fakeStore(autoFlow)
    const machine = new StageMachine(store, vi.fn())
    const task = await machine.onExtensionResult({
      taskId, extensionId: requirement, method: 'requirement.check',
      result: { ok: true, failures: [] },
    })
    expect(task?.status).toBe('completed')
    expect(task?.flowState?.stages[0]?.completionBasis).toBe('auto')
  })

  it('fails an auto gate with structured failures', async () => {
    const store = fakeStore(autoFlow)
    const machine = new StageMachine(store, vi.fn())
    const task = await machine.onExtensionResult({
      taskId, extensionId: requirement, method: 'requirement.check',
      result: { ok: false, failures: [{ id: 'scope', severity: 'error', message: '边界缺失' }] },
    })
    expect(task?.flowState?.stages[0]?.status).toBe('failed')
    expect(task?.flowState?.stages[0]?.failures).toEqual([
      { id: 'scope', severity: 'error', message: '边界缺失' },
    ])
  })

  it('degrades a broken check to human review', async () => {
    const store = fakeStore(autoFlow, stageChecks)
    const machine = new StageMachine(store, vi.fn())
    const task = await machine.onCheckFailure({
      taskId, extensionId: requirement, message: 'check timed out',
    })
    expect(task?.status).toBe('running')
    expect(task?.flowState?.stages[0]?.status).toBe('awaiting_review')
    expect(task?.flowState?.stages[0]?.gate?.kind).toBe('human')
    expect(task?.flowState?.stages[0]?.gate?.checks).toEqual(stageChecks)
  })

  it('supports retry, fallback, takeover and resume', async () => {
    const store = fakeStore(autoFlow)
    const machine = new StageMachine(store, vi.fn())
    await machine.onExtensionResult({
      taskId, extensionId: requirement, method: 'requirement.check',
      result: { ok: false, failures: [{ id: 'e', severity: 'error', message: 'bad' }] },
    })
    const retried = await machine.action({ taskId, action: 'retry' })
    expect(retried.flowState?.stages[0]?.status).toBe('running')
    expect(retried.flowState?.stages[0]?.runs?.map(run => run.status)).toEqual(['failed', 'running'])
    const failedAgain = await machine.onExtensionResult({
      taskId, extensionId: requirement, method: 'requirement.check',
      result: { ok: false, failures: [{ id: 'e', severity: 'error', message: 'bad' }] },
    })
    expect(failedAgain?.flowState?.stages[0]?.status).toBe('failed')
    const paused = await machine.action({ taskId, action: 'takeover' })
    expect(paused.flowState?.stages[0]?.status).toBe('paused')
    const resumed = await machine.action({ taskId, action: 'resume' })
    expect(resumed.flowState?.stages[0]?.status).toBe('running')
  })
})

describe('stage machine extension availability', () => {
  it('fails the first stage when its extension is disabled before start', async () => {
    const base = makeTask(humanFlow)
    let task: TaskRecord = { ...base, flowState: initialFlowState(humanFlow) }
    const store: StageMachineStore = {
      readTask: async () => task,
      updateFlow: async (_taskId, input) => { task = { ...task, flowState: input.flowState }; return task },
      stagePolicy: async (_taskId, stageId) => policyFor(stageId, stageChecks),
      latestArtifact: async () => artifact,
      isExtensionEnabled: async () => false,
      listTasks: async () => [task],
    }
    const machine = new StageMachine(store, vi.fn())
    const started = await machine.start(taskId)
    expect(started?.flowState?.stages[0]?.status).toBe('failed')
    expect(started?.flowState?.stages[0]?.failures?.[0]).toMatchObject({ id: 'extension_disabled', severity: 'error' })
  })

  it('fails the next stage when approval enters a disabled extension', async () => {
    const design = brandString<FlowExtensionId>('design')
    const twoStageFlow: TaskFlowConfig = {
      presetId: 'dev-flow-standard',
      stages: [
        { extensionId: requirement, gate: { kind: 'human' } },
        { extensionId: design, gate: { kind: 'human' } },
      ],
    }
    const store = fakeStore(twoStageFlow, stageChecks)
    store.isExtensionEnabled = async (_taskId, extensionId) => extensionId !== design
    const followup = vi.fn()
    const machine = new StageMachine(store, followup)
    await machine.onReviewRequested({ taskId, sessionId: 'session-1' })
    const approved = await machine.action({ taskId, action: 'approve' })
    expect(approved.status).toBe('running')
    expect(approved.flowState?.current).toBe(1)
    expect(approved.flowState?.stages[1]?.status).toBe('failed')
    expect(approved.flowState?.stages[1]?.failures?.[0]?.id).toBe('extension_disabled')
    expect(followup).not.toHaveBeenCalled()
  })

  it('fails a running current stage when the catalog disables its extension', async () => {
    const store = fakeStore(humanFlow, stageChecks)
    store.isExtensionEnabled = async () => false
    const machine = new StageMachine(store, vi.fn())
    const changed = await machine.onExtensionDisabled('requirement')
    expect(changed).toBe(1)
    expect(store.current().flowState?.stages[0]?.status).toBe('failed')
  })

  it('leaves an awaiting-review stage untouched when availability changes', async () => {
    const store = fakeStore(humanFlow, stageChecks)
    const machine = new StageMachine(store, vi.fn())
    await machine.onReviewRequested({ taskId, sessionId: 'session-1' })
    store.isExtensionEnabled = async () => false
    const changed = await machine.onExtensionDisabled('requirement')
    expect(changed).toBe(0)
    expect(store.current().flowState?.stages[0]?.status).toBe('awaiting_review')
  })

  it('fails immediately when retrying a disabled stage', async () => {
    const store = fakeStore(humanFlow, stageChecks)
    store.isExtensionEnabled = async () => false
    const machine = new StageMachine(store, vi.fn())
    await machine.onExtensionDisabled('requirement')
    const retried = await machine.action({ taskId, action: 'retry' })
    expect(retried.flowState?.stages[0]?.status).toBe('failed')
    expect(retried.flowState?.stages[0]?.failures?.[0]?.id).toBe('extension_disabled')
  })
})

it('sends the next stage playbook after approval', async () => {
  const design = brandString<FlowExtensionId>('design')
  const twoStageFlow: TaskFlowConfig = {
    presetId: 'dev-flow-standard',
    stages: [
      { extensionId: requirement, gate: { kind: 'human' } },
      { extensionId: design, gate: { kind: 'human' } },
    ],
  }
  const store = fakeStore(twoStageFlow, stageChecks)
  const followup = vi.fn()
  const machine = new StageMachine(store, followup)
  await machine.onReviewRequested({ taskId, sessionId: 'session-1' })
  await machine.action({ taskId, action: 'approve' })
  expect(followup).toHaveBeenCalledWith('session-1', expect.stringContaining('当前阶段：design'))
  expect(followup).toHaveBeenCalledWith('session-1', expect.stringContaining('## 决策'))
})
