/**
 * Host catalog contract consumed by the Remote service and its tests.
 *
 * These are type-level operations only; the implementation remains in
 * `catalog.ts`.
 */
import type { Branded } from '@deepseek-ai/dsh-brand'
import type { ProjectConfig } from '../../domain/project.ts'
import type { Lock, TaskEvidence, TaskStatus } from '../../domain/task.ts'
import type { StageArtifact, TaskFlowConfig, TaskFlowState } from '../../domain/flow.ts'
import type { AuditEvent } from '../../domain/audit.ts'
import type { VersionTarget } from '../../domain/version.ts'
import type { ExecutionOwner, ExecutionState, StopOutcome } from '../../domain/execution.ts'
import type { WorkspaceMode, WorkspaceRepositoryBinding } from '../../domain/workspace.ts'
import type { WorkspaceRepositoryChanges } from '../../git/workspace.ts'
import type { CatalogSnapshot, ProjectRecord, TaskPriority, TaskRecord, TemporarySessionRecord, VersionRecord, WorkspaceArchiveProgress, WorkspaceArtifactRecord, WorkspaceRecord } from '../../api/records.ts'
import type { WorkspacePlan } from '../../api/workspace-requests.ts'
import type { ResolvedDevPolicy } from '../../api/dev-profile.ts'

/**
 * A Session's advisory completion report; only a human transition confirms it.
 */
export interface TaskSuggestion extends TaskEvidence {
  /**
   * Session whose Agent produced the report.
   */
  readonly sessionId: Branded<'SessionId'>
  /**
   * `review` asks for human review; `failed` suggests the round cannot complete.
   */
  readonly suggestedStatus: 'review' | 'failed'
  /**
   * Stated reason for the suggestion.
   */
  readonly basis?: string | undefined
}
/**
 * Human metadata supplied with a terminal transition that decides a suggestion.
 */
export interface TaskConfirmation {
  /**
   * Human rationale recorded with the confirmation decision.
   */
  readonly basis?: string | undefined
}
/**
 * One repository checkpoint created by a workspace commit.
 */
export interface WorkspaceCommitRepository {
  readonly sourceId: Branded<'loom.source'>
  readonly path: string
  readonly changed: boolean
  readonly commit?: string
  readonly error?: string
}
/**
 * Per-repository checkpoint result for a workspace commit.
 */
export interface WorkspaceCommitResult {
  readonly repositories: readonly WorkspaceCommitRepository[]
  readonly committed: number
}
export interface WorkspaceStatusRepository extends WorkspaceRepositoryChanges {
  /**
   * Commits HEAD has that its upstream does not; absent when no upstream is configured.
   */
  readonly unpushed?: number | undefined
  /**
   * True when the branch has no upstream, so no ahead count exists.
   */
  readonly unpushedUnavailable?: boolean | undefined
}
/**
 * Prepare a managed or linked workspace from one version Lock.
 */
export interface PrepareWorkspaceInput {
  /**
   * Explicit absolute root; omitted only when {@link auto} names the root.
   */
  readonly path?: string
  /**
   * Host-owned root construction: the Host joins `parentPath` and `name` with
   * its native separator and derives repository directory paths below it.
   */
  readonly auto?: {
    readonly parentPath: string
    readonly name: string
  }
  readonly versionId: Lock['versionId']
  readonly lockId: Lock['id']
  readonly branches?: Readonly<Record<string, string>>
  readonly mode?: 'managed' | 'linked'
  readonly repositories?: readonly { readonly sourceId: Branded<'loom.source'>; readonly path: string; readonly targetPath: string }[]
  readonly workspaceId?: WorkspaceRecord['id']
  readonly requireBranches?: boolean
  /**
   * Explicitly accept a Lock that misses version repositories, after the user
   * confirmed a partial workspace; omitted rejects such a Lock.
   */
  readonly allowIncomplete?: boolean
}

/**
 * Register an existing directory as a prepared workspace.
 */
export interface RegisterPreparedWorkspaceInput {
  readonly path: string
  readonly versionId: Lock['versionId']
  readonly lockId: Lock['id']
  readonly branches?: Readonly<Record<string, string>>
  readonly heads?: Readonly<Record<string, string>>
  readonly projectId?: Branded<'loom.project'>
  readonly mode?: WorkspaceMode
  readonly rootPath?: string
  readonly rootOwner?: 'loom' | 'user'
  readonly repositories?: readonly Omit<WorkspaceRepositoryBinding, 'kind'>[]
}

/**
 * Optional task metadata admitted with the title.
 */
export interface CreateTaskOptions {
  readonly workspaceId?: WorkspaceRecord['id'] | undefined
  readonly agentPreset?: string | undefined
  readonly description?: string | undefined
  readonly moduleIds?: readonly Branded<'loom.module'>[] | undefined
  readonly priority?: TaskPriority | undefined
  /** Declared dev-flow stages; omitted keeps the legacy task lifecycle. */
  readonly flow?: TaskFlowConfig | undefined
  /** Project policy resolved for the new task; frozen for its whole lifetime. */
  readonly devPolicy?: ResolvedDevPolicy | undefined
}

/** Runtime stage patch persisted atomically with an optional task status. */
export interface ApplyStageStateInput {
  readonly flowState: TaskFlowState
  readonly targetStatus?: TaskStatus | undefined
  readonly actor: 'human' | 'agent'
  readonly audit: AuditEvent
  readonly detail?: string | undefined
}

/**
 * Filesystem work a caller runs after cleanup validation and before the first
 * directory is removed, such as preserving `.loomtmp` and reporting its copy
 * progress through the catalog.
 */
export interface WorkspaceDestroyHooks {
  /**
   * @param workspace - validated workspace whose root is about to be destroyed.
   * @param report - publish copy progress, or `undefined` to clear it.
   */
  archive?(workspace: WorkspaceRecord, report: (progress: WorkspaceArchiveProgress | undefined) => Promise<void>): Promise<void>
}

/**
 * Persistent catalog operations. Writes are committed before snapshots change.
 */
export interface Catalog {
  snapshot(): CatalogSnapshot
  createProject(config: unknown): Promise<ProjectRecord>
  updateProject(projectId: ProjectRecord['id'], config: ProjectConfig): Promise<ProjectRecord>
  deleteProject(projectId: ProjectRecord['id']): Promise<void>
  createVersion(projectId: ProjectRecord['id'], name: string, sources: readonly { sourceId: Branded<'loom.source'>; ref: string }[], description?: string, targets?: readonly VersionTarget[]): Promise<VersionRecord>
  updateVersion(versionId: VersionRecord['id'], name: string, sources: readonly { sourceId: Branded<'loom.source'>; ref: string }[], description?: string, targets?: readonly VersionTarget[]): Promise<VersionRecord>
  deleteVersion(versionId: VersionRecord['id']): Promise<void>
  generateLock(versionId: VersionRecord['id']): Promise<Lock>
  createTask(versionId: VersionRecord['id'], title: string, options?: CreateTaskOptions): Promise<TaskRecord>
  updateTask(taskId: TaskRecord['id'], title: string, options?: CreateTaskOptions): Promise<TaskRecord>
  deleteTask(taskId: TaskRecord['id']): Promise<void>
  /**
   * Record extension availability for the whole catalog, or for one task when
   * `taskId` is given; a task entry always wins over the catalog entry.
   */
  setExtensionEnabled(extensionId: string, enabled: boolean | null, taskId?: TaskRecord['id']): Promise<void>
  prepareWorkspace(input: PrepareWorkspaceInput): Promise<WorkspaceRecord>
  /**
   * Read the Locks a version workspace could use, their coverage and existing drift.
   */
  inspectWorkspacePlan(versionId: VersionRecord['id'], lockId?: string): Promise<WorkspacePlan>
  /**
   * Materialize repositories a version Lock gained after this managed workspace
   * was prepared, recording the new bindings only after every worktree exists.
   */
  extendWorkspace(workspaceId: WorkspaceRecord['id'], lockId: Lock['id']): Promise<WorkspaceRecord>
  workspaceChanges(workspaceId: WorkspaceRecord['id'], attemptId?: Branded<'loom.attempt'>): Promise<{ repositories: WorkspaceRepositoryChanges[] }>
  workspaceChangeCount(workspaceId: WorkspaceRecord['id'], attemptId?: Branded<'loom.attempt'>): Promise<number>
  workspaceStatus(workspaceId: WorkspaceRecord['id'], attemptId?: Branded<'loom.attempt'>): Promise<{ running: boolean; repositories: WorkspaceStatusRepository[] }>
  /**
   * Commit every repository's uncommitted changes without pushing.
   */
  commitWorkspace(workspaceId: WorkspaceRecord['id'], message: string, paths?: Readonly<Record<string, readonly string[]>>): Promise<WorkspaceCommitResult>
  workspaceDirty(workspaceId: WorkspaceRecord['id']): Promise<boolean>
  updateWorkspace(workspaceId: WorkspaceRecord['id'], label: string): Promise<WorkspaceRecord>
  recordWorkspaceArtifact(workspaceId: WorkspaceRecord['id'], artifact: WorkspaceArtifactRecord): Promise<void>
  deleteWorkspace(workspaceId: WorkspaceRecord['id'], deleteFiles: boolean, confirmPath?: string, hooks?: WorkspaceDestroyHooks): Promise<void>
  cleanupWorkspace(workspaceId: WorkspaceRecord['id'], discardChanges: boolean, hooks?: WorkspaceDestroyHooks): Promise<void>
  ensureWorkspaceBranches(workspaceId: WorkspaceRecord['id']): Promise<WorkspaceRecord>
  ensureWorkspaceSkillLinks(workspaceId: WorkspaceRecord['id']): Promise<WorkspaceRecord>
  registerPreparedWorkspace(input: RegisterPreparedWorkspaceInput): Promise<WorkspaceRecord>
  startAttempt(taskId: TaskRecord['id'], workspaceId: WorkspaceRecord['id'], options?: { readonly allowBusy?: boolean }): Promise<TaskRecord>
  attachSession(taskId: TaskRecord['id'], sessionId: Branded<'SessionId'>): Promise<TaskRecord>
  registerTemporarySession(sessionId: Branded<'SessionId'>, workspacePath: string): Promise<TemporarySessionRecord>
  forgetTemporarySession(sessionId: Branded<'SessionId'>): Promise<void>
  transitionTask(taskId: TaskRecord['id'], target: TaskStatus, actor: 'human' | 'agent', confirmation?: TaskConfirmation): Promise<TaskRecord>
  /** Enter the first stage of a declared flow; idempotent once a stage is active. */
  startFlow(taskId: TaskRecord['id']): Promise<TaskRecord>
  /** Persist one stage-state transition with an optional task status change. */
  applyStageState(taskId: TaskRecord['id'], input: ApplyStageStateInput): Promise<TaskRecord>
  /** Append one Host-owned stage artifact; identical content is deduplicated. */
  addStageArtifact(taskId: TaskRecord['id'], input: Omit<StageArtifact, 'id' | 'at' | 'updatedAt'> & { readonly id?: string | undefined }): Promise<StageArtifact>
  /** Record the Host-written Markdown copy for an artifact created before files were kept. */
  attachStageArtifactFile(taskId: TaskRecord['id'], artifactId: string, filePath: string): Promise<TaskRecord>
  /** Record a submitted artifact on the stage run that produced it. */
  recordStageRunArtifact(taskId: TaskRecord['id'], artifactId: string): Promise<TaskRecord>
  /**
   * Record one Agent report; a review suggestion may move running→review, never to completed.
   */
  suggestTaskOutcome(taskId: TaskRecord['id'], suggestion: TaskSuggestion): Promise<TaskRecord>
  acquireExecution(workspaceId: WorkspaceRecord['id'], sessionId: Branded<'SessionId'>): Promise<ExecutionState>
  cancelExecution(workspaceId: WorkspaceRecord['id'], sessionId: Branded<'SessionId'>): Promise<ExecutionState>
  reorderExecutionQueue(workspaceId: WorkspaceRecord['id'], sessionIds: readonly Branded<'SessionId'>[]): Promise<ExecutionState>
  releaseExecution(workspaceId: WorkspaceRecord['id'], expected: ExecutionOwner): Promise<ExecutionState>
  beginTakeover(workspaceId: WorkspaceRecord['id'], sessionId: Branded<'SessionId'>): Promise<{ state: ExecutionState; owner: ExecutionOwner }>
  finishTakeover(workspaceId: WorkspaceRecord['id'], expected: ExecutionOwner, outcome: StopOutcome): Promise<ExecutionState>
  releaseSession(sessionId: Branded<'SessionId'>): Promise<void>
}
