/**
 * Pure dev-flow vocabulary shared by the catalog, Host and client.
 *
 * The types carry no behaviour; `flow.ts` owns the transition rules.
 */
import type { Branded } from '@deepseek-ai/dsh-brand'

// One stage is backed by exactly one Loom extension; the brand matches the
// public extension identity without making domain import the api layer.
export type FlowExtensionId = Branded<'loom.extension.id'>

export type StageStatus =
  | 'pending' | 'running' | 'awaiting_review' | 'passed' | 'failed' | 'skipped' | 'paused'

export type GateKind = 'auto' | 'human'
export type CompletionBasis = 'user' | 'auto'
export type StageActor = 'user' | 'agent' | 'machine'
export type StageHistoryKind =
  | 'gate_request' | 'gate_approve' | 'gate_fail' | 'gate_reject' | 'stage_enter' | 'stage_retry'

// Static approval checklist declared by a stage extension or overridden by flow.
export interface GateCheck {
  readonly id: string
  readonly label: string
}

export interface GateSpec {
  readonly kind: GateKind
  readonly checks?: readonly GateCheck[] | undefined
}

export interface StageRef {
  readonly extensionId: FlowExtensionId
  readonly gate?: GateSpec | undefined
}

export interface TaskFlowConfig {
  readonly presetId: string
  readonly stages: readonly StageRef[]
}

export interface StageFailure {
  readonly id: string
  readonly severity: 'error' | 'warn'
  readonly file?: string | undefined
  readonly message: string
}

export interface CheckResult {
  readonly ok: boolean
  readonly failures: readonly StageFailure[]
}

export interface GateState {
  readonly kind: GateKind
  readonly status: 'pending' | 'passed' | 'failed'
  readonly checks: readonly GateCheck[]
}

export interface StageRecord {
  readonly extensionId: FlowExtensionId
  readonly status: StageStatus
  readonly activity?: string | undefined
  readonly failures?: readonly StageFailure[] | undefined
  readonly feedback?: string | undefined
  readonly gate?: GateState | undefined
  readonly completionBasis?: CompletionBasis | undefined
  readonly enteredAt?: string | undefined
  readonly updatedAt?: string | undefined
  /** Effective run; a stage that has not started a run leaves this absent. */
  readonly currentRunId?: string | undefined
  /** Recent executions, oldest first; bounded by {@link STAGE_RUN_LIMIT}. */
  readonly runs?: readonly StageRun[] | undefined
}

export interface StageHistoryEntry {
  readonly at: string
  readonly kind: StageHistoryKind
  readonly from: StageStatus
  readonly to: StageStatus
  readonly by: StageActor
  /** Stage the transition belongs to; absent on entries recorded before it was tracked. */
  readonly stageId?: string | undefined
  readonly note?: string | undefined
}

/** Lifecycle of one stage execution attempt. */
export type StageRunStatus = 'running' | 'awaiting_review' | 'passed' | 'failed' | 'cancelled'

/** Outcome of one automated check attached to a run. */
export interface StageRunCheck {
  readonly status: 'queued' | 'running' | 'passed' | 'failed' | 'error' | 'timeout'
  readonly jobId?: string | undefined
  readonly summary?: string | undefined
}

/** One recorded execution of a stage; a stage may run many times. */
export interface StageRun {
  readonly id: string
  readonly stageId: FlowExtensionId
  /** 1-based position among this stage's runs. */
  readonly iteration: number
  readonly status: StageRunStatus
  readonly sessionId?: string | undefined
  readonly attemptId?: string | undefined
  /** Resolved dev policy this run executed under. */
  readonly devPolicyRevision?: string | undefined
  readonly profileSources?: readonly { readonly profileId: string; readonly revision: string }[] | undefined
  readonly artifactIds: readonly string[]
  readonly check?: StageRunCheck | undefined
  readonly startedAt: string
  readonly finishedAt?: string | undefined
}

export interface TaskFlowState {
  readonly current: number
  readonly stages: readonly StageRecord[]
  readonly history: readonly StageHistoryEntry[]
}

export interface StageArtifact {
  readonly id: string
  readonly stageId: FlowExtensionId
  readonly content: string
  readonly at: string
  readonly updatedAt: string
  readonly by: 'agent' | 'human' | 'machine'
  readonly externalRef: string
  /** Host-written Markdown copy of the artifact, when the Host keeps one on disk. */
  readonly filePath?: string | undefined
  /** Stage run that produced this artifact. */
  readonly runId?: string | undefined
}

export interface StageActivity {
  readonly stage: FlowExtensionId
  readonly status: StageStatus
  readonly activity: string
  readonly gate?: { readonly kind: GateKind; readonly status: 'pending' | 'passed' | 'failed' } | undefined
}

export const STAGE_ARTIFACT_MAX_CHARS = 65_536
export const STAGE_FEEDBACK_MAX_CHARS = 2_000
export const STAGE_HISTORY_LIMIT = 20
export const STAGE_RUN_LIMIT = 10
