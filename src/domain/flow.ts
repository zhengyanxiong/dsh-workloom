/**
 * Pure dev-flow stage transitions.
 *
 * Persistence, extension dispatch and UI live elsewhere; this module only
 * answers what the next state is.
 */
import {
  STAGE_FEEDBACK_MAX_CHARS,
  STAGE_HISTORY_LIMIT,
  type CompletionBasis,
  type GateCheck,
  type GateSpec,
  type StageActivity,
  type StageActor,
  type StageFailure,
  type StageHistoryEntry,
  type StageRecord,
  type StageRef,
  type StageStatus,
  type TaskFlowConfig,
  type TaskFlowState,
} from './flow-types.ts'

export type * from './flow-types.ts'
export { STAGE_ARTIFACT_MAX_CHARS, STAGE_FEEDBACK_MAX_CHARS, STAGE_HISTORY_LIMIT } from './flow-types.ts'

const EMPTY_CHECKS: readonly GateCheck[] = []

const DEFAULT_ACTIVITY: Readonly<Record<StageStatus, string>> = {
  pending: '等待开始',
  running: '执行中',
  awaiting_review: '等待人工审批',
  passed: '已通过',
  failed: '未通过',
  skipped: '已跳过',
  paused: '已接管暂停',
}

/** Current wall clock; domain keeps no dependency on a clock service. */
function nowIso(): string {
  return new Date().toISOString()
}

function requireStage(flow: TaskFlowConfig, index: number): StageRef {
  const stage = flow.stages[index]
  if (stage === undefined) throw new Error(`flow stage is missing at index ${String(index)}`)
  return stage
}

function requireRecord(state: TaskFlowState, index: number): StageRecord {
  const record = state.stages[index]
  if (record === undefined) throw new Error(`stage record is missing at index ${String(index)}`)
  return record
}

function appendHistory(state: TaskFlowState, entry: StageHistoryEntry): TaskFlowState {
  return { ...state, history: [...state.history, entry].slice(-STAGE_HISTORY_LIMIT) }
}

/** Stage id of one declared position, used to attribute a history entry. */
function stageIdAt(flow: TaskFlowConfig, index: number): string {
  return String(requireStage(flow, index).extensionId)
}

function patchStage(
  state: TaskFlowState,
  index: number,
  patch: Partial<StageRecord>,
  at: string,
): TaskFlowState {
  requireRecord(state, index)
  const stages = state.stages.map((stage, offset) => offset === index
    ? { ...stage, ...patch, updatedAt: at }
    : stage)
  return { ...state, stages }
}

/**
 * Create the runtime state for a declared flow; every stage starts pending.
 *
 * @param flow - task-owned stage declaration.
 * @returns the initial state, aligned with `flow.stages`.
 */
export function initialFlowState(flow: TaskFlowConfig): TaskFlowState {
  if (flow.stages.length === 0) throw new Error('flow needs at least one stage')
  const stages = flow.stages.map<StageRecord>((stage) => ({
    extensionId: stage.extensionId,
    status: 'pending',
    ...(stage.gate === undefined ? {} : {
      gate: { kind: stage.gate.kind, status: 'pending', checks: stage.gate.checks ?? EMPTY_CHECKS },
    }),
  }))
  return { current: 0, stages, history: [] }
}

/**
 * Enter the first stage when the task's first attempt starts.
 *
 * @param flow - task-owned stage declaration.
 * @param state - state before the attempt.
 * @returns the started state, or the input when a stage is already active.
 */
export function startFlowState(flow: TaskFlowConfig, state: TaskFlowState): TaskFlowState {
  requireStage(flow, 0)
  if (state.stages.some((stage) => stage.status !== 'pending')) return state
  const at = nowIso()
  const next = patchStage(state, 0, { status: 'running', enteredAt: at }, at)
  return appendHistory(next, {
    at, kind: 'stage_enter', from: 'pending', to: 'running', by: 'machine', stageId: stageIdAt(flow, 0),
  })
}

/**
 * Resolve the gate a stage actually uses.
 *
 * Flow-declared checks win; otherwise the extension's static checklist applies.
 *
 * @param flow - task-owned stage declaration.
 * @param index - stage position.
 * @param extensionChecks - checks declared by the backing extension.
 * @returns the effective gate specification.
 */
export function resolveGate(
  flow: TaskFlowConfig,
  index: number,
  extensionChecks: readonly GateCheck[],
): GateSpec {
  const gate = requireStage(flow, index).gate
  if (gate?.checks !== undefined) return { kind: gate.kind, checks: gate.checks }
  return { kind: gate?.kind ?? 'human', checks: extensionChecks }
}

/**
 * Degrade a running auto gate to human review after a check failure.
 *
 * The stage never becomes `failed` for infrastructure errors; a human reviews
 * the artifact instead of the Agent retrying a failure list that does not exist.
 *
 * @param flow - task-owned stage declaration.
 * @param state - current state.
 * @param checks - checks to present to the reviewer.
 * @param note - machine-readable degradation reason for the audit trail.
 * @returns the state awaiting human approval.
 */
export function degradeToHuman(
  flow: TaskFlowConfig,
  state: TaskFlowState,
  checks: readonly GateCheck[],
  note: string,
): TaskFlowState {
  const index = state.current
  const record = requireRecord(state, index)
  if (record.status !== 'running') return state
  requireStage(flow, index)
  const at = nowIso()
  const next = patchStage(state, index, {
    status: 'awaiting_review',
    gate: { kind: 'human', status: 'pending', checks },
    activity: DEFAULT_ACTIVITY.awaiting_review,
  }, at)
  return appendHistory(next, {
    at, kind: 'gate_request', from: 'running', to: 'awaiting_review', by: 'machine',
    stageId: stageIdAt(flow, index), note,
  })
}

/**
 * Move a running stage into human review.
 *
 * @param flow - task-owned stage declaration.
 * @param state - current state.
 * @param by - actor requesting the review.
 * @param note - optional audit note.
 * @param checks - resolved approval checklist; omitted uses the stage's current checks.
 * @returns the state awaiting human approval.
 */
export function requestReview(
  flow: TaskFlowConfig,
  state: TaskFlowState,
  by: StageActor,
  note?: string,
  checks?: readonly GateCheck[],
): TaskFlowState {
  const index = state.current
  const record = requireRecord(state, index)
  if (record.status !== 'running') throw new Error('only a running stage can request review')
  const gate = resolveGate(flow, index, checks ?? record.gate?.checks ?? EMPTY_CHECKS)
  const at = nowIso()
  const next = patchStage(state, index, {
    status: 'awaiting_review',
    gate: { kind: gate.kind, status: 'pending', checks: gate.checks ?? EMPTY_CHECKS },
    activity: DEFAULT_ACTIVITY.awaiting_review,
  }, at)
  return appendHistory(next, {
    at, kind: 'gate_request', from: 'running', to: 'awaiting_review', by,
    stageId: stageIdAt(flow, index),
    ...(note === undefined ? {} : { note }),
  })
}

function passStage(
  flow: TaskFlowConfig,
  state: TaskFlowState,
  by: StageActor,
  basis: CompletionBasis,
  from: StageStatus,
): TaskFlowState {
  const index = state.current
  const record = requireRecord(state, index)
  const at = nowIso()
  const gate = record.gate ?? { kind: basis === 'auto' ? 'auto' : 'human', status: 'pending', checks: EMPTY_CHECKS }
  let next = patchStage(state, index, {
    status: 'passed',
    gate: { ...gate, status: 'passed' },
    completionBasis: basis,
    activity: DEFAULT_ACTIVITY.passed,
  }, at)
  next = appendHistory(next, { at, kind: 'gate_approve', from, to: 'passed', by, stageId: stageIdAt(flow, index) })
  const following = index + 1
  if (following < flow.stages.length) {
    next = patchStage({ ...next, current: following }, following, {
      status: 'running', enteredAt: at, activity: DEFAULT_ACTIVITY.running,
    }, at)
    next = appendHistory(next, {
      at, kind: 'stage_enter', from: 'pending', to: 'running', by: 'machine', stageId: stageIdAt(flow, following),
    })
  }
  return next
}

/**
 * Complete a running stage after its automatic gate passed.
 *
 * @param flow - task-owned stage declaration.
 * @param state - current state.
 * @param by - actor that ran the check.
 * @returns the passed state with the next stage started.
 */
export function completeStage(flow: TaskFlowConfig, state: TaskFlowState, by: StageActor): TaskFlowState {
  const record = requireRecord(state, state.current)
  if (record.status !== 'running') throw new Error('only a running stage can complete')
  return passStage(flow, state, by, 'auto', 'running')
}

/**
 * Pass a stage after a human approved it.
 *
 * @param flow - task-owned stage declaration.
 * @param state - current state.
 * @param by - approving actor.
 * @returns the passed state with the next stage started.
 */
export function approveStage(flow: TaskFlowConfig, state: TaskFlowState, by: StageActor): TaskFlowState {
  const record = requireRecord(state, state.current)
  if (record.status !== 'awaiting_review') throw new Error('only an awaiting_review stage can be approved')
  return passStage(flow, state, by, by === 'user' ? 'user' : 'auto', 'awaiting_review')
}

/**
 * Reject a human review and return the stage to the agent.
 *
 * @param flow - task-owned stage declaration.
 * @param state - current state.
 * @param feedback - required human correction; blank is rejected.
 * @param by - rejecting actor.
 * @returns the running state carrying the feedback.
 */
export function rejectStage(
  flow: TaskFlowConfig,
  state: TaskFlowState,
  feedback: string,
  by: StageActor,
): TaskFlowState {
  const trimmed = feedback.trim()
  if (trimmed === '') throw new Error('feedback is required')
  const index = state.current
  requireStage(flow, index)
  const record = requireRecord(state, index)
  if (record.status !== 'awaiting_review') throw new Error('only an awaiting_review stage can be rejected')
  const at = nowIso()
  const gate = record.gate ?? { kind: 'human', status: 'pending', checks: EMPTY_CHECKS }
  const next = patchStage(state, index, {
    status: 'running',
    feedback: trimmed.slice(0, STAGE_FEEDBACK_MAX_CHARS),
    gate: { ...gate, status: 'pending' },
    activity: DEFAULT_ACTIVITY.running,
  }, at)
  return appendHistory(next, {
    at, kind: 'gate_reject', from: 'awaiting_review', to: 'running', by,
    stageId: stageIdAt(flow, index), note: trimmed,
  })
}

/**
 * Mark a running stage failed with structured reasons.
 *
 * @param flow - task-owned stage declaration.
 * @param state - current state.
 * @param failures - structured failure list.
 * @param by - actor that reported the failure.
 * @returns the failed state.
 */
export function failStage(
  flow: TaskFlowConfig,
  state: TaskFlowState,
  failures: readonly StageFailure[],
  by: StageActor,
): TaskFlowState {
  const index = state.current
  requireStage(flow, index)
  const record = requireRecord(state, index)
  if (record.status !== 'running') throw new Error('only a running stage can fail')
  const at = nowIso()
  const gate = record.gate ?? { kind: 'auto', status: 'pending', checks: EMPTY_CHECKS }
  const next = patchStage(state, index, {
    status: 'failed',
    failures,
    gate: { ...gate, status: 'failed' },
    activity: DEFAULT_ACTIVITY.failed,
  }, at)
  return appendHistory(next, {
    at, kind: 'gate_fail', from: 'running', to: 'failed', by, stageId: stageIdAt(flow, index),
  })
}

/**
 * Retry a failed stage without leaving it.
 *
 * @param flow - task-owned stage declaration.
 * @param state - current state.
 * @param by - actor asking for the retry.
 * @returns the running state.
 */
export function retryStage(flow: TaskFlowConfig, state: TaskFlowState, by: StageActor): TaskFlowState {
  const index = state.current
  requireStage(flow, index)
  const record = requireRecord(state, index)
  if (record.status !== 'failed') throw new Error('only a failed stage can retry')
  const at = nowIso()
  const next = patchStage(state, index, {
    status: 'running', failures: undefined, activity: DEFAULT_ACTIVITY.running,
  }, at)
  return appendHistory(next, {
    at, kind: 'stage_retry', from: 'failed', to: 'running', by, stageId: stageIdAt(flow, index),
  })
}

/**
 * Return a failed or timed-out stage to its previous stage.
 *
 * With no previous stage, the current stage restarts in place.
 *
 * @param flow - task-owned stage declaration.
 * @param state - current state.
 * @param by - actor requesting the fallback.
 * @returns the state with the previous stage running.
 */
export function fallbackStage(flow: TaskFlowConfig, state: TaskFlowState, by: StageActor): TaskFlowState {
  const index = state.current
  requireStage(flow, index)
  const record = requireRecord(state, index)
  if (record.status !== 'failed' && record.status !== 'awaiting_review') {
    throw new Error('only a failed or timed-out stage can fall back')
  }
  const at = nowIso()
  if (index === 0) {
    const next = patchStage(state, 0, {
      status: 'running', failures: undefined, feedback: undefined, activity: DEFAULT_ACTIVITY.running,
    }, at)
    return appendHistory(next, {
      at, kind: 'stage_retry', from: record.status, to: 'running', by, stageId: stageIdAt(flow, 0),
    })
  }
  const previous = index - 1
  const withPrevious = patchStage(state, previous, {
    status: 'running', failures: undefined, feedback: undefined,
    completionBasis: undefined, activity: DEFAULT_ACTIVITY.running,
  }, at)
  const next = patchStage({ ...withPrevious, current: previous }, index, {
    status: 'pending', failures: undefined, feedback: undefined, activity: DEFAULT_ACTIVITY.pending,
  }, at)
  return appendHistory(next, {
    at, kind: 'stage_retry', from: record.status, to: 'running', by, stageId: stageIdAt(flow, previous),
  })
}

/**
 * Pause a failed stage after a human took it over.
 *
 * @param flow - task-owned stage declaration.
 * @param state - current state.
 * @param by - actor taking over.
 * @returns the paused state.
 */
export function pauseStage(flow: TaskFlowConfig, state: TaskFlowState, by: StageActor): TaskFlowState {
  const index = state.current
  requireStage(flow, index)
  const record = requireRecord(state, index)
  if (record.status !== 'failed') throw new Error('only a failed stage can be taken over')
  const at = nowIso()
  const next = patchStage(state, index, { status: 'paused', activity: DEFAULT_ACTIVITY.paused }, at)
  return appendHistory(next, {
    at, kind: 'stage_retry', from: 'failed', to: 'paused', by, stageId: stageIdAt(flow, index),
  })
}

/**
 * Resume a paused stage after the human released it.
 *
 * @param flow - task-owned stage declaration.
 * @param state - current state.
 * @param by - actor resuming the agent.
 * @returns the running state.
 */
export function resumeStage(flow: TaskFlowConfig, state: TaskFlowState, by: StageActor): TaskFlowState {
  const index = state.current
  requireStage(flow, index)
  const record = requireRecord(state, index)
  if (record.status !== 'paused') throw new Error('only a paused stage can resume')
  const at = nowIso()
  const next = patchStage(state, index, { status: 'running', activity: DEFAULT_ACTIVITY.running }, at)
  return appendHistory(next, {
    at, kind: 'stage_retry', from: 'paused', to: 'running', by, stageId: stageIdAt(flow, index),
  })
}

/**
 * Project the current stage into the observation shape the UI reads.
 *
 * @param flow - task-owned stage declaration.
 * @param state - current state.
 * @returns the current stage, status, activity and gate summary.
 */
export function stageActivity(flow: TaskFlowConfig, state: TaskFlowState): StageActivity {
  const index = state.current
  const stage = requireStage(flow, index)
  const record = requireRecord(state, index)
  return {
    stage: stage.extensionId,
    status: record.status,
    activity: record.activity ?? DEFAULT_ACTIVITY[record.status],
    ...(record.gate === undefined ? {} : { gate: { kind: record.gate.kind, status: record.gate.status } }),
  }
}
