/**
 * Host capabilities consumed by the Workloom client.
 *
 * The interface is DSH-shaped at the session boundary (session references and
 * draft initialization belong to DSH), but is implemented only by
 * `src/platform/dsh`. Feature code depends on this port, not on DSH services.
 */
import type { SessionBinding, SessionReference } from '@deepseek-ai/dsh-api-session-controller/client'
import type { DraftInitializationOptions, DraftInitializationResult } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { NativeFileApplication, WorkspaceFileBytes, WorkspaceFileText } from '@deepseek-ai/dsh-api-workspace-files/types'
import type { WorkspaceId } from '@deepseek-ai/dsh-workspace/types'
import type { FileDragActions } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import type {
  AttachSessionRequest, CatalogSnapshot, CleanupWorkspaceRequest, CommitWorkspaceRequest, CreateTaskRequest,
  CreateVersionRequest, DeleteProjectRequest, DeleteTaskRequest, DeleteVersionRequest, DirectoryListing,
  ExecutionRequest, ExecutionState, GenerateLockRequest, Lock, PrepareWorkspaceRequest, ProjectConfig, ProjectRecord,
  RegisterTemporarySessionRequest, RegisterWorkspaceRequest, ReleaseExecutionRequest, ReorderExecutionQueueRequest,
  RepositoryBranches, RepositoryBranchesRequest, StartAttemptRequest, TaskRecord, TemporarySessionRecord,
  TransitionTaskRequest, UpdateProjectRequest, UpdateTaskRequest, UpdateVersionRequest, UpdateWorkspaceRequest,
  VersionRecord, WorkspaceChangesRequest, WorkspaceCommitResult, WorkspaceInspection, WorkspaceRecord,
  WorkspaceRepositoryChangesRecord, WorkspaceStatusResult, InspectWorkspaceRequest, DeleteWorkspaceRequest,
  WorkflowRunsRequest, WorkflowRunView, RestoreWorkspaceArtifactRequest, WorkspacePlan, WorkspacePlanRequest,
  LoomExtensionInfo, SetExtensionEnabledRequest, StageActionRequest, StageBriefRequest, StageBriefView,
  DevFlowPersonaResult, DevFlowVariantsView, RollbackDevFlowPersonaRequest, SaveDevFlowPersonaRequest,
  
  ResetStagePlaybookRequest, RestoreStagePlaybookRequest, SaveStagePlaybookRequest, StagePlaybookResult, StagePlaybookView,
  DeleteDevBindingRequest, DeleteDevProfileRequest, DevProfileResult, DevProfileSummary, DevProfileView,
  ProjectDevBindingSummary, ProjectDevBindingView, RestoreDevProfileRequest, SaveDevBindingRequest,
  SaveDevProfileRequest,
} from '../api/index.ts'
import type { OuroborosConfigView, UpdateOuroborosConfigRequest } from '../api/ouroboros.ts'
import type { AgentPresetOption } from '../api/agent.ts'
import type { LoomJobsFace } from './loom-jobs.ts'

/**
 * One Session archive or restore attempt.
 *
 * A native archive is durable and reversible; a refusal keeps the Host code
 * so the shell can distinguish active work from an unknown Session.
 */
export type LoomSessionArchiveOutcome =
  | { readonly ok: true }
  | {
    readonly ok: false
    /** Host code, e.g. `workspace/session-active` or `session/not-found`. */
    readonly code: string
    readonly message: string
  }

/**
 * Dev-flow preset variants and persona writes over the active profile patch.
 */
export interface LoomDevFlowPort {
  variants(): Promise<RemoteResult<DevFlowVariantsView>>
  savePersona(request: SaveDevFlowPersonaRequest): Promise<RemoteResult<DevFlowPersonaResult>>
  rollbackPersona(request: RollbackDevFlowPersonaRequest): Promise<RemoteResult<DevFlowPersonaResult>>
  stagePlaybooks(): Promise<RemoteResult<readonly StagePlaybookView[]>>
  saveStagePlaybook(request: SaveStagePlaybookRequest): Promise<RemoteResult<StagePlaybookResult>>
  resetStagePlaybook(request: ResetStagePlaybookRequest): Promise<RemoteResult<StagePlaybookResult>>
  restoreStagePlaybook(request: RestoreStagePlaybookRequest): Promise<RemoteResult<StagePlaybookResult>>
  /** Reusable development profiles and their project bindings. */
  profiles(): Promise<RemoteResult<readonly DevProfileSummary[]>>
  profile(id: string): Promise<RemoteResult<DevProfileView>>
  saveProfile(request: SaveDevProfileRequest): Promise<RemoteResult<DevProfileResult>>
  deleteProfile(request: DeleteDevProfileRequest): Promise<RemoteResult<void>>
  restoreProfile(request: RestoreDevProfileRequest): Promise<RemoteResult<DevProfileResult>>
  devBinding(projectId: string): Promise<RemoteResult<ProjectDevBindingView>>
  devBindings(projectIds: readonly string[]): Promise<RemoteResult<readonly ProjectDevBindingSummary[]>>
  saveDevBinding(request: SaveDevBindingRequest): Promise<RemoteResult<ProjectDevBindingView>>
  deleteDevBinding(request: DeleteDevBindingRequest): Promise<RemoteResult<void>>
}

/**
 * Host catalog and native runtime capabilities owned by the registration context.
 */
export interface LoomHostPort {
  /** File-drag actions shared by the Workspace's image previews. */
  readonly fileDrag: FileDragActions
  retainSession(id: SessionId): SessionReference
  /**
   * Opens a native resource when a session surface is mounted; false lets the caller use the
   * Loom preview.
   */
  openResource(address: string): boolean
  loadSnapshot(): Promise<RemoteResult<CatalogSnapshot>>
  createProject(request: ProjectConfig): Promise<RemoteResult<ProjectRecord>>
  updateProject(request: UpdateProjectRequest): Promise<RemoteResult<ProjectRecord>>
  deleteProject(request: DeleteProjectRequest): Promise<RemoteResult<void>>
  createVersion(request: CreateVersionRequest): Promise<RemoteResult<VersionRecord>>
  updateVersion(request: UpdateVersionRequest): Promise<RemoteResult<VersionRecord>>
  deleteVersion(request: DeleteVersionRequest): Promise<RemoteResult<void>>
  createTask(request: CreateTaskRequest): Promise<RemoteResult<TaskRecord>>
  updateTask(request: UpdateTaskRequest): Promise<RemoteResult<TaskRecord>>
  deleteTask(request: DeleteTaskRequest): Promise<RemoteResult<void>>
  generateLock(request: GenerateLockRequest): Promise<RemoteResult<Lock>>
  prepareWorkspace(request: PrepareWorkspaceRequest): Promise<RemoteResult<WorkspaceRecord>>
  /** Read candidate Locks, their repository coverage and existing workspace drift. */
  inspectWorkspacePlan(request: WorkspacePlanRequest): Promise<RemoteResult<WorkspacePlan>>
  /**
   * Preparation used for inline add-workspace failures; must not emit a toast.
   */
  prepareWorkspaceSilent?(request: PrepareWorkspaceRequest): Promise<RemoteResult<WorkspaceRecord>>
  startAttempt(request: StartAttemptRequest): Promise<RemoteResult<TaskRecord>>
  attachSession(request: AttachSessionRequest): Promise<RemoteResult<TaskRecord>>
  registerTemporarySession(request: RegisterTemporarySessionRequest): Promise<RemoteResult<TemporarySessionRecord>>
  listAgentPresets(): Promise<RemoteResult<{ presets: readonly AgentPresetOption[] }>>
  /** Every registered Loom extension and the contributions it currently holds. */
  listExtensions(): Promise<RemoteResult<readonly LoomExtensionInfo[]>>
  /** Record extension availability for the catalog, or for one task. */
  setExtensionEnabled(request: SetExtensionEnabledRequest): Promise<RemoteResult<void>>
  /** Read the redacted Ouroboros connection settings. */
  ouroborosConfig(): Promise<RemoteResult<OuroborosConfigView>>
  /** Persist and activate new Ouroboros settings. */
  updateOuroborosConfig(request: UpdateOuroborosConfigRequest): Promise<RemoteResult<OuroborosConfigView>>
  /** Dev-flow preset variants and persona writes over the active profile patch. */
  readonly devFlow: LoomDevFlowPort
  transitionTask(request: TransitionTaskRequest): Promise<RemoteResult<TaskRecord>>
  /** Apply one dev-flow stage action (approve, reject, retry, fallback, takeover, resume). */
  stageAction(request: StageActionRequest): Promise<RemoteResult<TaskRecord>>
  /** Read the current stage brief so a start can pre-fill the composer instead of running. */
  stageBrief(request: StageBriefRequest): Promise<RemoteResult<StageBriefView>>
  registerWorkspace(request: RegisterWorkspaceRequest): Promise<RemoteResult<WorkspaceRecord>>
  repositoryBranches(request: RepositoryBranchesRequest): Promise<RemoteResult<RepositoryBranches>>
  inspectWorkspace(request: InspectWorkspaceRequest): Promise<RemoteResult<WorkspaceInspection>>
  pickDirectory(): Promise<string | null>
  listDirectory(path: string | undefined, signal: AbortSignal): Promise<RemoteResult<DirectoryListing>>
  requestDraftInitialization(binding: SessionBinding, options: DraftInitializationOptions): DraftInitializationResult
  createSessionInWorkspace(path: string, agentPreset?: string): Promise<SessionId>
  /** Resolve the Workspace's blank Session and return it as the Loom selection. */
  openWorkspaceSession(workspaceId: WorkspaceId): Promise<SessionId>
  openPath(path: string, action?: 'open' | 'reveal'): Promise<boolean>
  openPathApplications(path: string, signal: AbortSignal): Promise<RemoteResult<readonly NativeFileApplication[]>>
  openPathWith(path: string, application: string): Promise<boolean>
  readBytes(sessionId: SessionId, path: string, signal: AbortSignal): Promise<RemoteResult<WorkspaceFileBytes>>
  workspaceChanges(request: WorkspaceChangesRequest): Promise<RemoteResult<{ repositories: WorkspaceRepositoryChangesRecord[] }>>
  /** Workflow records observed in the requested Sessions. */
  workflowRuns(request: WorkflowRunsRequest): Promise<RemoteResult<readonly WorkflowRunView[]>>
  restoreWorkspaceArtifact(request: RestoreWorkspaceArtifactRequest): Promise<RemoteResult<void>>
  workspaceChangeCount(request: WorkspaceChangesRequest): Promise<RemoteResult<number>>
  workspaceStatus(request: WorkspaceChangesRequest): Promise<RemoteResult<WorkspaceStatusResult>>
  readFile(sessionId: SessionId, path: string, offset: number, signal: AbortSignal): Promise<RemoteResult<WorkspaceFileText>>
  commitWorkspace(request: CommitWorkspaceRequest): Promise<RemoteResult<WorkspaceCommitResult>>
  forkSession(request: { readonly sessionId: SessionId; readonly increaseTitle?: boolean }): Promise<SessionId>
  /**
   * Read the registry-global archived Session ids, in archive order.
   *
   * Session lists hide these rows unless the user asks to see them; the set
   * is shared with the native Workspace surfaces.
   */
  archivedSessionIds(): readonly SessionId[]
  /**
   * Archive one native Session so every Session list can hide it.
   *
   * @param sessionId - Session to archive.
   * @param options - `stopActivity` also stops the Session's running work
   *   instead of refusing the archive because of it.
   * @returns the Host outcome, including the refusal code.
   */
  archiveSession(sessionId: SessionId, options: { readonly stopActivity: boolean }): Promise<LoomSessionArchiveOutcome>
  /**
   * Restore one archived Session to its recorded list position.
   *
   * @param sessionId - Session to unarchive.
   * @returns the Host outcome, including the refusal code.
   */
  unarchiveSession(sessionId: SessionId): Promise<LoomSessionArchiveOutcome>
  /**
   * Native jobs service, when the jobs client plugin is installed.
   */
  readonly jobs?: LoomJobsFace | undefined
  updateWorkspace(request: UpdateWorkspaceRequest): Promise<RemoteResult<WorkspaceRecord>>
  deleteWorkspace(request: DeleteWorkspaceRequest): Promise<RemoteResult<void>>
  cleanupWorkspace(request: CleanupWorkspaceRequest): Promise<RemoteResult<void>>
  /**
   * Cleanup used for rollback; must not emit a user-facing success toast.
   */
  cleanupWorkspaceSilent?(request: CleanupWorkspaceRequest): Promise<RemoteResult<void>>
  acquireExecution(request: ExecutionRequest): Promise<RemoteResult<ExecutionState>>
  cancelExecution(request: ExecutionRequest): Promise<RemoteResult<ExecutionState>>
  reorderExecutionQueue(request: ReorderExecutionQueueRequest): Promise<RemoteResult<ExecutionState>>
  releaseExecution(request: ReleaseExecutionRequest): Promise<RemoteResult<ExecutionState>>
  takeoverExecution(request: ExecutionRequest): Promise<RemoteResult<ExecutionState>>
}
