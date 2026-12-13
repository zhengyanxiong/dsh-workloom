/**
 * Public project, version, task and execution wire types.
 *
 * These types cross the plugin Remote boundary and contain no Host
 * implementation dependency.
 */
import type { ProjectConfig } from '../domain/project.ts'
import type { GateSpec } from '../domain/flow.ts'

/**
 * Auto-created version workspace: parent path + worktree name + branch prefix.
 */
export interface AutoVersionWorkspaceInput {
  readonly mode: 'auto'
  readonly parentPath: string
  readonly name: string
  readonly branchPrefix?: string | undefined
  /**
   * Explicit baseline for a workspace added to an existing version; omitted
   * lets the Host use the version's latest Lock.
   */
  readonly lockId?: string | undefined
  /**
   * Repository source ids pinned by the selected Lock; the Host derives one
   * branch per entry. Omitted lets the Host read them from the Lock.
   */
  readonly sourceIds?: readonly string[] | undefined
  /**
   * Create with only the selected Lock's repositories after the user
   * explicitly accepted that the workspace will miss version repositories.
   */
  readonly allowIncomplete?: boolean | undefined
}
/**
 * One existing repository directory mapped into a linked version workspace.
 */
export interface LinkedVersionRepositoryInput {
  readonly sourceId: string
  readonly targetPath: string
}
/**
 * Existing working directories bound to a version without copying.
 */
export interface LinkedVersionWorkspaceInput {
  readonly mode: 'linked'
  readonly rootPath: string
  readonly repositories: readonly LinkedVersionRepositoryInput[]
}
/**
 * One workspace created or registered while saving a version.
 */
export type VersionWorkspaceInput = AutoVersionWorkspaceInput | LinkedVersionWorkspaceInput
/**
 * Admit one project configuration.
 */
export interface CreateVersionRequest {
  readonly projectId: string
  readonly name: string
  /**
   * Trimmed human description; omitted persists an empty string, at most
   * `VERSION_DESCRIPTION_MAX_CHARS`.
   */
  readonly description?: string
  /**
   * Flattened compatibility refs; new clients also send `targets`.
   */
  readonly sources: readonly { readonly sourceId: string; readonly ref: string }[]
  /**
   * Canonical V2 refs scoped to sub-projects.
   */
  readonly targets?: readonly { readonly subProjectId: string; readonly sourceId: string; readonly ref: string }[]
  /**
   * Workspaces created/registered as part of saving the version.
   */
  readonly workspaces?: readonly VersionWorkspaceInput[]
}
/** Declared dev-flow stages submitted with a task. */
export interface TaskFlowInput {
  /** Preset identity; omitted falls back to `agentPreset`. */
  readonly presetId?: string | undefined
  readonly stages: readonly {
    readonly extensionId: string
    readonly gate?: GateSpec | undefined
  }[]
}

/**
 * Create one task under a version.
 */
export interface CreateTaskRequest {
  readonly versionId: string
  /**
   * Ready workspace bound to the version; required for V2 task creation.
   */
  readonly workspaceId?: string
  readonly title: string
  /** Per-task Agent preset; omitted inherits the project preset. */
  readonly agentPreset?: string
  readonly description?: string
  readonly moduleIds?: readonly string[]
  readonly priority?: 'low' | 'normal' | 'high'
  /** Declared dev-flow stages; omitted keeps the legacy task lifecycle. */
  readonly flow?: TaskFlowInput | undefined
}
/**
 * Replace an existing project's admitted configuration.
 */
export interface UpdateProjectRequest {
  readonly projectId: string
  readonly config: ProjectConfig
}
/**
 * Replace one version's name, description and repository refs.
 */
export interface UpdateVersionRequest {
  readonly versionId: string
  readonly name: string
  /**
   * Omitted preserves the stored description; an empty string clears it.
   */
  readonly description?: string
  readonly sources: readonly { readonly sourceId: string; readonly ref: string }[]
  /**
   * Canonical V2 targets; omitted preserves the stored targets.
   */
  readonly targets?: readonly { readonly subProjectId: string; readonly sourceId: string; readonly ref: string }[]
}
/**
 * Replace editable task metadata without changing its version or execution history.
 */
export interface UpdateTaskRequest {
  readonly taskId: string
  readonly title: string
  /** Per-task Agent preset; omitting it clears an existing override. */
  readonly agentPreset?: string
  readonly description?: string
  readonly moduleIds?: readonly string[]
  readonly priority?: 'low' | 'normal' | 'high'
  /** Declared dev-flow stages; only editable before the first attempt. */
  readonly flow?: TaskFlowInput | undefined
}
/**
 * Delete one project that no longer owns versions.
 */
export interface DeleteProjectRequest {
  readonly projectId: string
}
/**
 * Delete one version that no longer owns tasks or workspaces.
 */
export interface DeleteVersionRequest {
  readonly versionId: string
}
/**
 * Delete one task after its workspaces have been cleaned.
 */
export interface DeleteTaskRequest {
  readonly taskId: string
}
/**
 * Resolve every repository ref of one version.
 */
export interface GenerateLockRequest {
  readonly versionId: string
}

/**
 * Start the next execution round of one task.
 */
export interface StartAttemptRequest {
  readonly taskId: string
  readonly workspaceId: string
  /**
   * Allow a forked task to share a workspace whose execution is currently owned; execution
   * rights still serialize.
   */
  readonly allowBusy?: boolean
}
/**
 * Associate a native Session with one task round.
 */
export interface AttachSessionRequest {
  readonly taskId: string
  readonly sessionId: string
  /**
   * Attach without sending the stage brief. The caller then owns the first
   * message, which lets a human review and extend the brief before the Agent
   * runs.
   */
  readonly quiet?: boolean | undefined
}
/**
 * Mark a native Session as a Loom temporary Session for one prepared workspace.
 */
export interface RegisterTemporarySessionRequest {
  readonly sessionId: string
  readonly workspacePath: string
}
/**
 * Stop treating one native Session as a Loom temporary Session.
 */
export interface ForgetTemporarySessionRequest {
  readonly sessionId: string
}
/**
 * Change one task's business status.
 */
export interface TransitionTaskRequest {
  readonly taskId: string
  readonly target: 'pending' | 'running' | 'review' | 'completed' | 'failed'
  readonly actor: 'human' | 'agent'
  /**
   * Human rationale recorded when a terminal transition accepts or rejects an Agent suggestion.
   */
  readonly basis?: string
}

/**
 * One Session requesting execution access to a prepared workspace.
 */
export interface ExecutionRequest {
  readonly workspaceId: string
  readonly sessionId: string
}
/**
 * Release an exact ownership generation after its Agent turn finished.
 */
export interface ReleaseExecutionRequest extends ExecutionRequest {
  readonly generation: number
}

/** Actions a human or the Agent can take on the current flow stage. */
export type StageActionKind =
  | 'request_review' | 'approve' | 'reject' | 'retry' | 'fallback' | 'takeover' | 'resume'

/** One stage action request; `reject` requires feedback. */
export interface StageActionRequest {
  readonly taskId: string
  readonly action: StageActionKind
  /** Human correction fed back to the Agent; required when action is reject. */
  readonly feedback?: string | undefined
  readonly basis?: string | undefined
}

/** Ask for the brief the Host would inject for a task's current stage. */
export interface StageBriefRequest {
  readonly taskId: string
}

/** The current stage and the instruction text it would receive. */
export interface StageBriefView {
  readonly stageId: string
  readonly text: string
}
