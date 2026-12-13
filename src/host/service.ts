/** Owner-only Loom catalog Remote service with quiescent disposal. */
import { Context, Service } from '@deepseek-ai/cordis'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type {} from '@deepseek-ai/dsh-api-remote-access'
import { brandString, type Branded } from '@deepseek-ai/dsh-brand'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createCatalog, type Catalog, type TemporarySessionRecord } from './catalog.ts'
import type { ContextConfig, Config } from './service/config.ts'
import { configSchema } from './service/config.ts'
import { serviceError } from './service/errors.ts'
import { appendWorkspaceContext, reconcileWorkspaces } from './service/startup.ts'
import { isContextWindowOverflow } from './service/session-warning.ts'
import { executionRequest, ouroborosEnvironmentRequest, stageActionRequest, stageBriefRequest, workflowRunsRequest } from './service/requests.ts'
import { WorkflowMonitor } from './workflow-monitor.ts'
import { VersionContextRegistry } from './service/version-context.ts'
import { ExecutionOwnership } from './service/execution-runtime.ts'
import { registerLoomTools } from './service/tools-registration.ts'
import type { StageRuntime } from './service/stage-runtime.ts'
import { RemoteOperations } from './service/remote-operations.ts'
import '../api/remote-events.ts'
import { createFlowHost, type FlowHost } from './service/flow-host.ts'
import { createSessionPrompter } from './service/session-prompt.ts'
import type { CreateOuroborosEnvironmentRequest, OuroborosConfigView, OuroborosEnvironment, OuroborosInventory, UpdateOuroborosConfigRequest } from '../api/ouroboros.ts'
import { dispatchExtension, type ExtensionDispatchDependencies } from './service/extension-dispatch.ts'
import { callExtensionWithStages } from './service/extension-call.ts'
import type { CallExtensionRequest, CallExtensionResult, LoomExtensionDefinition, LoomExtensionHost, LoomExtensionInfo, LoomSessionId, LoomTaskId, SetExtensionEnabledRequest } from '../api/extensions.ts'
export type { ContextConfig, Config } from './service/config.ts'
import type {
  AttachSessionRequest, CatalogSnapshot, CreateTaskRequest, CreateVersionRequest, GenerateLockRequest,
  CleanupWorkspaceRequest, PrepareWorkspaceRequest, ProjectConfig, ProjectRecord, RegisterWorkspaceRequest, StartAttemptRequest, TaskRecord, TransitionTaskRequest, WorkspaceChangesRequest, WorkspaceStatusResult,
  VersionRecord, WorkspaceRecord, ExecutionRequest, ReleaseExecutionRequest, UpdateProjectRequest, UpdateVersionRequest, UpdateTaskRequest,
  DeleteProjectRequest, DeleteVersionRequest, DeleteTaskRequest, RegisterTemporarySessionRequest, ForgetTemporarySessionRequest,
InspectWorkspaceRequest, WorkspaceInspection, CommitWorkspaceRequest, WorkspaceCommitResult, UpdateWorkspaceRequest, DeleteWorkspaceRequest, ReorderExecutionQueueRequest, RepositoryBranchesRequest, WorkspaceRepositoryChangesRecord,
  WorkflowRunsRequest, WorkflowRunView, RestoreWorkspaceArtifactRequest, WorkspacePlanRequest, WorkspacePlan, StageActionRequest,
  StageBriefRequest, StageBriefView,
} from '../types.ts'
import type { Lock } from '../domain/task.ts'
import { ExecutionError, type ExecutionState } from '../domain/execution.ts'
import { resolveCommit, resolveCommitTime } from '../git/workspace.ts'
import type {} from './events.ts'
import type { LoomAgentRegistry } from './events.ts'
import {
  VERSION_CONTEXT_DEFAULTS,
  type VersionContextLimits,
} from '../shared/version-context.ts'

/** Resolve context limits from optional Cordis config, ignoring unusable values. */
function resolveContextLimits(config: ContextConfig | undefined): VersionContextLimits {
  const positive = (value: number | undefined, fallback: number): number => value !== undefined && Number.isSafeInteger(value) && value > 0 ? value : fallback
  const description = config?.maxDescriptionChars
  return {
    maxTasks: positive(config?.maxTasks, VERSION_CONTEXT_DEFAULTS.maxTasks),
    maxTitleChars: positive(config?.maxTitleChars, VERSION_CONTEXT_DEFAULTS.maxTitleChars),
    maxPathChars: positive(config?.maxPathChars, VERSION_CONTEXT_DEFAULTS.maxPathChars),
    maxDescriptionChars: description !== undefined && Number.isSafeInteger(description) && description >= 0 ? description : VERSION_CONTEXT_DEFAULTS.maxDescriptionChars,
    maxTokens: positive(config?.maxTokens, VERSION_CONTEXT_DEFAULTS.maxTokens),
  }
}

declare module '@deepseek-ai/cordis' { interface Context { loom: LoomService } }

/** Global catalog administration; Remote calls require the Host owner's principal. */
export default class LoomService extends TypertRemoteService {
  static inject = ['remoteAccess', 'typert']
  static Config = configSchema
  private readonly catalog: Promise<Catalog>
  /** Last committed snapshot, kept for synchronous Agent/Session listeners and context derivation. */
  private current: CatalogSnapshot | undefined
  private readonly pending = new Set<Promise<unknown>>()
  private readonly workspacesDir: string
  private closed = false
  private readonly contextEnabled: boolean
  private readonly contextLimits: VersionContextLimits
  /** Version-context caches and per-Session prompt registrations. */
  private readonly versionContext: VersionContextRegistry
  private readonly execution: ExecutionOwnership
  private readonly operations: RemoteOperations
  private readonly workflowMonitor = new WorkflowMonitor()
  private readonly extensionHost: LoomExtensionHost
  private readonly stageRuntime: StageRuntime
  private readonly flowHost: FlowHost
  private readonly extensionSessionBindings = new Map<string, () => void>()

  constructor(ctx: Context, config: Config) {
    super(ctx, 'loom')
    const admitted = configSchema(config)
    this.workspacesDir = admitted.workspacesDir ?? join(dirname(admitted.catalogFile), 'workspaces')
    this.contextEnabled = admitted.context?.enabled !== false
    this.contextLimits = resolveContextLimits(admitted.context)
    this.versionContext = new VersionContextRegistry({
      isEnabled: () => this.contextEnabled,
      isClosed: () => this.closed,
      snapshot: () => this.current,
      limits: () => this.contextLimits,
      getAgent: sessionId => (this.ctx.get('agents') as LoomAgentRegistry | undefined)?.get(sessionId),
    })
    this.execution = new ExecutionOwnership({
      catalog: () => this.catalog,
      isClosed: () => this.closed,
      snapshot: () => this.current,
      refresh: catalog => this.refreshSnapshot(catalog),
      getAgents: () => this.ctx.get('agents') as LoomAgentRegistry | undefined,
    })
    this.operations = new RemoteOperations(this.workspacesDir, this.versionContext)
    const flowHost = createFlowHost({
      ctx,
      catalog: () => this.catalog,
      refresh: catalog => this.refreshSnapshot(catalog),
      catalogFile: admitted.catalogFile,
      artifactsDir: join(dirname(admitted.catalogFile), 'artifacts'),
      promptSession: createSessionPrompter(ctx),
    })
    this.flowHost = flowHost
    this.extensionHost = flowHost.extensionHost
    this.stageRuntime = flowHost.stageRuntime
    mkdirSync(dirname(admitted.catalogFile), { recursive: true })
    mkdirSync(join(dirname(admitted.catalogFile), 'artifacts'), { recursive: true })
    mkdirSync(this.workspacesDir, { recursive: true })
    this.catalog = createCatalog(admitted.catalogFile, resolveCommit, resolveCommitTime)
    // Cache the loaded snapshot for synchronous Session and Agent lifecycle listeners.
    void this.catalog.then(catalog => { this.refreshSnapshot(catalog) }, () => undefined)
    ctx.effect(() => async () => {
      this.closed = true
      // Drop runtime-context registrations on the still-live Agents before the
      // service disappears, so a reloaded Host cannot inherit stale pointers.
      this.versionContext.disposeAll()
      for (const disposeBinding of this.extensionSessionBindings.values()) disposeBinding()
      this.extensionSessionBindings.clear()
      await this.extensionHost.dispose()
      await Promise.allSettled([this.catalog, ...this.pending])
    }, 'loom: settle catalog operations')
  }

  private bindExtensionSession(sessionId: string): void {
    const binding = this.versionContext.findSessionBinding(brandString<Branded<'SessionId'>>(sessionId))
    if (binding === undefined) return
    const brandedSessionId = brandString<LoomSessionId>(sessionId)
    const taskId = brandString<LoomTaskId>(binding.taskId)
    try {
      this.extensionSessionBindings.get(brandedSessionId)?.()
      const disposeBinding = this.extensionHost.bindSession({ sessionId: brandedSessionId, taskId })
      this.extensionSessionBindings.set(brandedSessionId, disposeBinding)
    } catch (error) {
      this.ctx.logger.warn(`loom: extension session binding failed: ${String(error)}`)
    }
  }

  /** Replace the synchronous snapshot cache and invalidate derived version contexts. */
  private refreshSnapshot(catalog: Catalog): void {
    try {
      this.current = catalog.snapshot()
      this.versionContext.clearDerived()
    } catch {
      // Keep the previous snapshot; a transient read failure must not fail a Remote reply or an Agent turn.
    }
  }

  async [Service.init](): Promise<void> {
    const catalog = await this.catalog
    this.refreshSnapshot(catalog)
    await this.stageRuntime.backfillArtifacts()
    this.ctx.on('session/event', (session, event) => {
      this.workflowMonitor.observe(session.id, event)
      this.reportSessionWarning(session.id, event)
    })
    this.ctx.on('session/created', session => {
      const cwd = session.header.cwd
      if (cwd === undefined) return
      const workspace = this.current?.workspaces.find(candidate => candidate.cleaned !== true && (candidate.rootPath ?? candidate.path) === cwd && candidate.mode === 'linked')
      if (workspace !== undefined) session.append('sandbox/mode', { mode: 'danger-full-access' })
    })
    this.ctx.on('agent/created', ({ agent }) => {
      this.versionContext.syncVersionContext(agent.session.id)
      this.bindExtensionSession(agent.session.id)
      appendWorkspaceContext({ agent, snapshot: this.current, warn: message => this.ctx.logger.warn(message) })
    })
    await reconcileWorkspaces(catalog, message => this.ctx.logger.warn(message))
    this.refreshSnapshot(catalog)
    // Recover contexts for Agents that already exist when the service reloads.
    const agents = this.ctx.get('agents') as LoomAgentRegistry | undefined
    for (const agent of agents?.list?.() ?? []) {
      this.versionContext.syncVersionContext(agent.session.id)
      this.bindExtensionSession(agent.session.id)
    }
    this.ctx.on('tools/pre-execute', async (exec, next) => {
      if (exec.agent === undefined) return next()
      if (exec.name === 'loom_request_takeover') {
        return {
          kind: 'ask',
          reason: 'Loom takeover stops the current workspace owner before transferring execution access.',
          displayReason: {
            en: 'Allow this Session to stop the current Loom workspace owner and take over execution?',
            zh: '允许当前会话停止原执行会话，并接管工作区执行权吗？',
          },
        }
      }
      const decision = await this.execution.admitExecution(exec.agent.session.id, exec.agent.session.header.cwd)
      return decision ?? next()
    })
    // Execution rights are held per Session, not per turn: a running turn
    // claims a free workspace, and only session disposal or an explicit release
    // gives it back. Idling between turns keeps the owner.
    this.ctx.on('agent/status', ({ agent, status }) => {
      if (status === 'running') void this.execution.claimIdleExecution(agent.session.id)
    })
    this.ctx.on('session/disposed', session => {
      this.versionContext.disposeVersionContext(session.id)
      const sessionId = brandString<LoomSessionId>(session.id)
      this.extensionSessionBindings.get(sessionId)?.()
      this.extensionSessionBindings.delete(sessionId)
      void this.execution.releaseSession(session.id)
    })
    registerLoomTools({
      ctx: this.ctx,
      catalog,
      refresh: () => this.refreshSnapshot(catalog),
      takeover: sessionId => this.execution.takeoverForAgent(sessionId),
      extensionDispatch: target => this.extensionDispatch(target),
      findSessionBinding: sessionId => this.versionContext.findSessionBinding(brandString<Branded<'SessionId'>>(sessionId)),
      stage: this.stageRuntime,
      extensionHost: this.extensionHost,
      warn: message => this.ctx.logger.warn(message),
    })
  }

  /** Host, catalog bindings and live bindings in the shape the dispatcher expects. */
  private extensionDispatch(catalog: Catalog): ExtensionDispatchDependencies {
    return {
      extensionHost: this.extensionHost, bindings: this.versionContext, liveBindings: this.extensionSessionBindings,
      policySnapshot: () => catalog.snapshot(),
    }
  }

  /**
   * Tell the Loom client when one of its Sessions cannot continue a turn.
   *
   * A context-window overflow is not a code failure: retrying repeats it, while
   * a fresh Session on the same stage carries the work forward.
   *
   * @param sessionId - Session whose turn ended.
   * @param event - the durable session event to classify.
   */
  private reportSessionWarning(sessionId: string, event: { readonly type: string; readonly data?: unknown }): void {
    if (!isContextWindowOverflow(event)) return
    if (!this.isLoomSession(sessionId)) return
    this.ctx.emit('loom/session-warning', sessionId, 'context-window')
  }

  /** Whether a Session belongs to a task round or a Loom temporary Session. */
  private isLoomSession(sessionId: string): boolean {
    return (this.current?.temporarySessions ?? []).some(temporary => temporary.sessionId === sessionId)
      || (this.current?.tasks ?? []).some(task => task.attempts.some(attempt => attempt.sessionIds.some(candidate => candidate === sessionId)))
  }

  private run<T>(operation: (catalog: Catalog) => T | Promise<T>): Promise<T> {
    if (this.ctx.invocation?.peer.principal.kind !== 'owner') throw serviceError('owner_required')
    if (this.closed) throw serviceError('loom_disposed')
    const call = this.catalog.then(async catalog => {
      if (this.closed) throw serviceError('loom_disposed')
      try {
        const result = await operation(catalog)
        this.refreshSnapshot(catalog)
        return result
      } catch (error) {
        this.refreshSnapshot(catalog)
        throw error
      }
    })
    this.pending.add(call)
    void call.then(() => this.pending.delete(call), () => this.pending.delete(call))
    return call
  }

  @Remote
  snapshot(): Promise<CatalogSnapshot> { return this.operations.snapshot(operation => this.run(operation)) }

  /**
   * Register one external Loom extension through the public service boundary.
   *
   * @param definition - the extension contract and its profile configuration.
   * @returns a disposer that removes the definition and releases its activation.
   */
  registerExtension<ProviderConfig>(definition: LoomExtensionDefinition<ProviderConfig>): () => void {
    return this.extensionHost.register(definition)
  }

  /**
   * List every registered Loom extension and the contributions it currently holds.
   *
   * @returns one entry per registered definition, including its activation state.
   */
  @Remote
  async extensions(): Promise<readonly LoomExtensionInfo[]> {
    if (this.ctx.invocation?.peer.principal.kind !== 'owner') throw serviceError('owner_required')
    if (this.closed) throw serviceError('loom_disposed')
    return this.extensionHost.listExtensions()
  }

  /**
   * Read the redacted Ouroboros connection settings.
   *
   * @returns the Settings view; the password itself never leaves the Host.
   */
  @Remote
  async ouroborosConfig(): Promise<OuroborosConfigView> {
    if (this.ctx.invocation?.peer.principal.kind !== 'owner') throw serviceError('owner_required')
    if (this.closed) throw serviceError('loom_disposed')
    return this.flowHost.ouroborosConfig()
  }

  /**
   * Read every Ouroboros project with the environments it owns.
   *
   * The Settings page needs this to warn about a project that has no
   * environment: a case in that project cannot run until one exists.
   *
   * @returns projects in Master order, each with its environments.
   */
  @Remote
  async ouroborosInventory(): Promise<OuroborosInventory> {
    if (this.ctx.invocation?.peer.principal.kind !== 'owner') throw serviceError('owner_required')
    if (this.closed) throw serviceError('loom_disposed')
    return this.flowHost.ouroborosInventory()
  }

  /**
   * Create one Ouroboros environment for a project.
   *
   * A project needs an environment before its cases can run; the Settings panel
   * offers this on a project that has none.
   *
   * @param request - project, environment identity, display name and service URL.
   * @returns the created environment.
   */
  @Remote
  async ouroborosCreateEnvironment(request: CreateOuroborosEnvironmentRequest): Promise<OuroborosEnvironment> {
    if (this.ctx.invocation?.peer.principal.kind !== 'owner') throw serviceError('owner_required')
    if (this.closed) throw serviceError('loom_disposed')
    const parsed = ouroborosEnvironmentRequest.parse(request)
    return this.flowHost.ouroborosCreateEnvironment(parsed)
  }

  /**
   * Persist and activate new Ouroboros connection settings.
   *
   * @param request - validated Settings fields; an absent password keeps the stored secret.
   * @returns the redacted settings after the save.
   */
  @Remote
  async updateOuroborosConfig(request: UpdateOuroborosConfigRequest): Promise<OuroborosConfigView> {
    if (this.ctx.invocation?.peer.principal.kind !== 'owner') throw serviceError('owner_required')
    if (this.closed) throw serviceError('loom_disposed')
    return this.flowHost.updateOuroborosConfig(request)
  }

  /**
   * Invoke one registered extension method for a trusted Session→Task binding.
   *
   * @param request - session, task, extension, method, and JSON-encoded input.
   * @returns the extension payload encoded as JSON.
   * @throws serviceError with `extension_binding_required`, `extension_input_invalid`,
   *   or `extension_call_failed`; the last keeps the extension's own code.
   */
  @Remote
  async callExtension(request: CallExtensionRequest): Promise<CallExtensionResult> {
    if (this.ctx.invocation?.peer.principal.kind !== 'owner') throw serviceError('owner_required')
    if (this.closed) throw serviceError('loom_disposed')
    return callExtensionWithStages({
      request,
      invoke: async (target, input) => dispatchExtension(this.extensionDispatch(await this.catalog), { ...target, input }),
      stage: this.stageRuntime,
      refresh: async () => { this.refreshSnapshot(await this.catalog) },
      warn: message => this.ctx.logger.warn(message),
    })
  }

  @Remote
  createProject(request: ProjectConfig): Promise<ProjectRecord> { return this.operations.createProject(operation => this.run(operation), request) }

  /**
   * Record extension availability for the catalog or for one task.
   *
   * @param request - extension id, desired availability and optional task.
   * @returns nothing; the next call resolves against the committed catalog.
   */
  @Remote
  async setExtensionEnabled(request: SetExtensionEnabledRequest): Promise<void> {
    await this.run(catalog => catalog.setExtensionEnabled(
      request.extensionId,
      request.enabled,
      request.taskId === undefined ? undefined : brandString<Branded<'loom.task'>>(request.taskId),
    ))
    // Availability is live: a running stage that just lost its extension must
    // surface a failure instead of waiting forever for a submission.
    await this.stageRuntime.onExtensionDisabled(request.extensionId, request.taskId)
  }

  @Remote
  updateProject(request: UpdateProjectRequest): Promise<ProjectRecord> { return this.operations.updateProject(operation => this.run(operation), request) }

  @Remote
  deleteProject(request: DeleteProjectRequest): Promise<void> { return this.operations.deleteProject(operation => this.run(operation), request) }

  @Remote
  createVersion(request: CreateVersionRequest): Promise<VersionRecord> { return this.operations.createVersion(operation => this.run(operation), request) }

  @Remote
  updateVersion(request: UpdateVersionRequest): Promise<VersionRecord> { return this.operations.updateVersion(operation => this.run(operation), request) }

  @Remote
  deleteVersion(request: DeleteVersionRequest): Promise<void> { return this.operations.deleteVersion(operation => this.run(operation), request) }

  @Remote
  deleteTask(request: DeleteTaskRequest): Promise<void> { return this.operations.deleteTask(operation => this.run(operation), request) }

  @Remote
  generateLock(request: GenerateLockRequest): Promise<Lock> { return this.operations.generateLock(operation => this.run(operation), request) }

  @Remote
  createTask(request: CreateTaskRequest): Promise<TaskRecord> {
    return this.operations.createTask(
      operation => this.run(operation),
      request,
      projectId => this.flowHost.resolveDevPolicy(projectId),
    )
  }

  @Remote
  updateTask(request: UpdateTaskRequest): Promise<TaskRecord> { return this.operations.updateTask(operation => this.run(operation), request) }

  @Remote
  inspectWorkspacePlan(request: WorkspacePlanRequest): Promise<WorkspacePlan> { return this.operations.inspectWorkspacePlan(operation => this.run(operation), request) }

  @Remote
  prepareWorkspace(request: PrepareWorkspaceRequest): Promise<WorkspaceRecord> { return this.operations.prepareWorkspace(operation => this.run(operation), request) }

  @Remote
  repositoryBranches(request: RepositoryBranchesRequest): Promise<{ topLevel: string; current?: string; branches: readonly string[] }> {
    return this.operations.repositoryBranches(operation => this.run(operation), request)
  }

  @Remote
  restoreWorkspaceArtifact(request: RestoreWorkspaceArtifactRequest): Promise<void> {
    return this.operations.restoreWorkspaceArtifact(operation => this.run(operation), request)
  }

  @Remote
  async workflowRuns(request: WorkflowRunsRequest): Promise<readonly WorkflowRunView[]> {
    return this.workflowMonitor.read(workflowRunsRequest.parse(request).sessionIds)
  }

  @Remote
  workspaceChanges(request: WorkspaceChangesRequest): Promise<{ repositories: WorkspaceRepositoryChangesRecord[] }> {
    return this.operations.workspaceChanges(operation => this.run(operation), request)
  }

  @Remote
  commitWorkspace(request: CommitWorkspaceRequest): Promise<WorkspaceCommitResult> { return this.operations.commitWorkspace(operation => this.run(operation), request) }

  @Remote
  inspectWorkspace(request: InspectWorkspaceRequest): Promise<WorkspaceInspection> { return this.operations.inspectWorkspace(operation => this.run(operation), request) }

  @Remote
  workspaceChangeCount(request: WorkspaceChangesRequest): Promise<number> { return this.operations.workspaceChangeCount(operation => this.run(operation), request) }

  @Remote
  workspaceStatus(request: WorkspaceChangesRequest): Promise<WorkspaceStatusResult> { return this.operations.workspaceStatus(operation => this.run(operation), request) }

  @Remote
  deleteWorkspace(request: DeleteWorkspaceRequest): Promise<void> { return this.operations.deleteWorkspace(operation => this.run(operation), request) }

  @Remote
  updateWorkspace(request: UpdateWorkspaceRequest): Promise<WorkspaceRecord> { return this.operations.updateWorkspace(operation => this.run(operation), request) }

  @Remote
  cleanupWorkspace(request: CleanupWorkspaceRequest): Promise<void> { return this.operations.cleanupWorkspace(operation => this.run(operation), request) }

  @Remote
  registerWorkspace(request: RegisterWorkspaceRequest): Promise<WorkspaceRecord> { return this.operations.registerWorkspace(operation => this.run(operation), request) }

  @Remote
  async startAttempt(request: StartAttemptRequest): Promise<TaskRecord> {
    const task = await this.operations.startAttempt(operation => this.run(operation), request)
    return (await this.stageRuntime.start(String(task.id))) ?? task
  }

  @Remote
  async attachSession(request: AttachSessionRequest): Promise<TaskRecord> {
    const task = await this.operations.attachSession(operation => this.run(operation), request)
    await this.stageRuntime.onSessionAttached(String(task.id), request.sessionId, request.quiet !== true)
    return task
  }

  /**
   * Read the brief the current stage would inject.
   *
   * Starting a task attaches its Session quietly and pre-fills the composer with
   * this text, so a human can extend the instructions before the Agent runs.
   *
   * @param request - task whose current stage brief is requested.
   * @returns the stage id and the instruction text.
   */
  @Remote
  async stageBrief(request: StageBriefRequest): Promise<StageBriefView> {
    if (this.ctx.invocation?.peer.principal.kind !== 'owner') throw serviceError('owner_required')
    if (this.closed) throw serviceError('loom_disposed')
    const parsed = stageBriefRequest.parse(request)
    const task = this.current?.tasks.find(candidate => candidate.id === parsed.taskId)
    const stage = task?.flow === undefined || task.flowState === undefined
      ? undefined
      : task.flow.stages[task.flowState.current]
    if (task === undefined || stage === undefined) throw serviceError('invalid_task', 'the task has no current stage')
    const text = await this.stageRuntime.stageBrief(String(task.id), String(stage.extensionId))
    return { stageId: String(stage.extensionId), text: text ?? '' }
  }

  @Remote
  registerTemporarySession(request: RegisterTemporarySessionRequest): Promise<TemporarySessionRecord> { return this.operations.registerTemporarySession(operation => this.run(operation), request) }

  @Remote
  forgetTemporarySession(request: ForgetTemporarySessionRequest): Promise<void> { return this.operations.forgetTemporarySession(operation => this.run(operation), request) }

  @Remote
  transitionTask(request: TransitionTaskRequest): Promise<TaskRecord> { return this.operations.transitionTask(operation => this.run(operation), request) }

  /**
   * Apply one dev-flow stage action for the current task.
   *
   * @param request - task, action and optional rejection feedback.
   * @returns the task after the stage transition.
   */
  @Remote
  async stageAction(request: StageActionRequest): Promise<TaskRecord> {
    if (this.ctx.invocation?.peer.principal.kind !== 'owner') throw serviceError('owner_required')
    if (this.closed) throw serviceError('loom_disposed')
    const parsed = stageActionRequest.parse(request)
    const call = this.stageRuntime.action(parsed)
    this.pending.add(call)
    void call.then(() => this.pending.delete(call), () => this.pending.delete(call))
    return call
  }

  @Remote
  acquireExecution(request: ExecutionRequest): Promise<ExecutionState> { return this.operations.acquireExecution(operation => this.run(operation), request) }

  @Remote
  reorderExecutionQueue(request: ReorderExecutionQueueRequest): Promise<ExecutionState> { return this.operations.reorderExecutionQueue(operation => this.run(operation), request) }

  @Remote
  cancelExecution(request: ExecutionRequest): Promise<ExecutionState> { return this.operations.cancelExecution(operation => this.run(operation), request) }

  @Remote
  releaseExecution(request: ReleaseExecutionRequest): Promise<ExecutionState> { return this.operations.releaseExecution(operation => this.run(operation), request) }
  /**
   * Stop the current owner through the Agent runtime, then confirm or block handoff.
   * @param request - workspace and the Session requesting ownership.
   * @returns the state after confirmed stop, or the blocked takeover state.
   */
  @Remote
  async takeoverExecution(request: ExecutionRequest): Promise<ExecutionState> {
    if (this.ctx.invocation?.peer.principal.kind !== 'owner') throw serviceError('owner_required')
    if (this.closed) throw serviceError('loom_disposed')
    const parsed = executionRequest.parse(request)
    const workspaceId = brandString<WorkspaceRecord['id']>(parsed.workspaceId)
    const sessionId = brandString<Branded<'SessionId'>>(parsed.sessionId)
    const call = (async () => {
      const catalog = await this.catalog
      if (this.closed) throw serviceError('loom_disposed')
      try {
        const begun = await catalog.beginTakeover(workspaceId, sessionId)
        const outcome = await this.execution.stopOwner(begun.owner.sessionId)
        try {
          return await catalog.finishTakeover(workspaceId, begun.owner, outcome)
        } catch (error) {
          if (!(error instanceof ExecutionError) || error.code !== 'stale_owner') throw error
          const settled = catalog.snapshot().executions.find(candidate => candidate.workspaceId === workspaceId)
          if (settled?.owner?.sessionId !== sessionId) throw error
          return settled
        }
      } finally {
        this.refreshSnapshot(catalog)
      }
    })()
    this.pending.add(call)
    void call.then(() => this.pending.delete(call), () => this.pending.delete(call))
    return call
  }
}
