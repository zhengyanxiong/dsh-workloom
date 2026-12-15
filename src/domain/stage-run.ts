/**
 * Pure helpers that keep one stage's execution history aligned with its state.
 *
 * The stage machine produces a new flow state through the transition table;
 * this module then records which execution attempt that state belongs to. It
 * never decides transitions and never reads the catalog.
 */
import {
  STAGE_RUN_LIMIT,
  type StageRecord,
  type StageRun,
  type StageRunStatus,
  type StageStatus,
  type TaskFlowState,
} from './flow-types.ts'

/** Run status mirroring one stage status; `pending` never owns a run. */
function runStatusOf(status: StageStatus): StageRunStatus {
  switch (status) {
    case 'running': return 'running'
    case 'awaiting_review': return 'awaiting_review'
    case 'passed': return 'passed'
    case 'failed': return 'failed'
    case 'skipped': return 'cancelled'
    case 'paused': return 'cancelled'
    case 'pending': return 'cancelled'
  }
}

/** Terminal run statuses receive a finish time. */
function isTerminal(status: StageRunStatus): boolean {
  return status === 'passed' || status === 'failed' || status === 'cancelled'
}

/** Context one execution attempt contributes to its run record. */
export interface StageRunContext {
  /** Identity for a newly created run; the caller owns id generation. */
  readonly id: string
  readonly at: string
  readonly sessionId?: string | undefined
  readonly attemptId?: string | undefined
  readonly devPolicyRevision?: string | undefined
  readonly profileSources?: readonly { readonly profileId: string; readonly revision: string }[] | undefined
}

function startsRun(previous: StageRun | undefined, stageId: StageRun['stageId'], context: StageRunContext): StageRun {
  return {
    id: context.id,
    stageId,
    iteration: (previous?.iteration ?? 0) + 1,
    status: 'running',
    artifactIds: [],
    startedAt: context.at,
    ...(context.sessionId === undefined ? {} : { sessionId: context.sessionId }),
    ...(context.attemptId === undefined ? {} : { attemptId: context.attemptId }),
    ...(context.devPolicyRevision === undefined ? {} : { devPolicyRevision: context.devPolicyRevision }),
    ...(context.profileSources === undefined ? {} : { profileSources: context.profileSources }),
  }
}

function finishRun(run: StageRun, status: StageRunStatus, at: string): StageRun {
  const next: StageRun = { ...run, status }
  return isTerminal(status) && run.finishedAt === undefined ? { ...next, finishedAt: at } : next
}

function patchRecord(record: StageRecord, runs: readonly StageRun[], currentRunId: string | undefined): StageRecord {
  return {
    ...record,
    ...(currentRunId === undefined ? {} : { currentRunId }),
    runs: runs.slice(-STAGE_RUN_LIMIT),
  }
}

/**
 * Align every stage's run list with its status.
 *
 * Entering a running state opens a new run unless the current run is already
 * running; leaving it finalizes that run. Repeating a stage therefore appends a
 * new iteration instead of overwriting the previous evidence.
 *
 * @param state - flow state produced by a transition.
 * @param context - ids and provenance for a run that may need to open.
 * @returns the same state when nothing changed, otherwise a patched copy.
 */
export function syncStageRuns(state: TaskFlowState, context: StageRunContext): TaskFlowState {
  let result = state
  for (const [index, record] of state.stages.entries()) {
    const runs = record.runs ?? []
    const last = runs.at(-1)
    if (record.status === 'running') {
      if (last?.status === 'running') {
        const merged: StageRun = {
          ...last,
          ...(last.sessionId === undefined && context.sessionId !== undefined ? { sessionId: context.sessionId } : {}),
          ...(last.devPolicyRevision === undefined && context.devPolicyRevision !== undefined
            ? { devPolicyRevision: context.devPolicyRevision }
            : {}),
        }
        if (merged !== last) result = replaceStage(result, index, patchRecord(record, [...runs.slice(0, -1), merged], merged.id))
        continue
      }
      const opened = startsRun(last, record.extensionId, context)
      // A stage that returns to running from review keeps the rejected run
      // open unless it is closed here: the rework opens a new iteration, and
      // two runs would otherwise both claim to await a decision.
      const superseded = last?.status === 'awaiting_review'
        ? finishRun(last, 'failed', context.at)
        : undefined
      const kept = superseded === undefined ? runs : [...runs.slice(0, -1), superseded]
      result = replaceStage(result, index, patchRecord(record, [...kept, opened], opened.id))
      continue
    }
    const target = runStatusOf(record.status)
    if (last === undefined || last.status === target) continue
    const finalized = finishRun(last, target, context.at)
    result = replaceStage(result, index, patchRecord(record, [...runs.slice(0, -1), finalized], finalized.id))
  }
  return result
}

function replaceStage(state: TaskFlowState, index: number, record: StageRecord): TaskFlowState {
  const stages = [...state.stages]
  stages[index] = record
  return { ...state, stages }
}

/**
 * Read the run the current stage is executing.
 *
 * @param state - flow state to inspect.
 * @returns the current stage's run, or undefined before it started.
 */
export function currentStageRun(state: TaskFlowState): StageRun | undefined {
  const record = state.stages[state.current]
  return record === undefined ? undefined : record.runs?.find(run => run.id === record.currentRunId)
}

/**
 * Attach one artifact to the run that produced it.
 *
 * @param state - flow state whose artifact list is changing.
 * @param stageId - stage that owns the artifact.
 * @param artifactId - artifact identity.
 * @returns the state with the artifact recorded on the matching run.
 */
export function attachRunArtifact(
  state: TaskFlowState,
  stageId: StageRun['stageId'],
  artifactId: string,
): TaskFlowState {
  const index = state.stages.findIndex(stage => stage.extensionId === stageId)
  const record = state.stages[index]
  if (record === undefined) return state
  const runs = record.runs ?? []
  const run = runs.find(candidate => candidate.id === record.currentRunId)
  if (run === undefined || run.artifactIds.includes(artifactId)) return state
  const next: StageRun = { ...run, artifactIds: [...run.artifactIds, artifactId] }
  return replaceStage(state, index, patchRecord(record, runs.map(candidate => candidate.id === run.id ? next : candidate), run.id))
}

/** Record the automated check outcome on the current run. */
export function recordRunCheck(
  state: TaskFlowState,
  check: NonNullable<StageRun['check']>,
): TaskFlowState {
  const record = state.stages[state.current]
  const run = record?.runs?.find(candidate => candidate.id === record.currentRunId)
  if (record === undefined || run === undefined) return state
  const next: StageRun = { ...run, check }
  const runs = (record.runs ?? []).map(candidate => candidate.id === run.id ? next : candidate)
  return replaceStage(state, state.current, patchRecord(record, runs, run.id))
}
