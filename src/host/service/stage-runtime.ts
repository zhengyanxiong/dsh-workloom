/**
 * Host-side dev-flow runtime: the stage machine, its catalog store and the
 * artifact port extensions reach through controlled API calls.
 *
 * Keeping this wiring out of `LoomService` prevents the service facade from
 * growing another responsibility; the facade only delegates.
 */
import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { brandString, type Branded } from '@deepseek-ai/dsh-brand'
import type { StageActionRequest } from '../../api/core-requests.ts'
import type { TaskRecord } from '../../api/records.ts'
import type { StagePolicy } from '../../api/dev-profile.ts'
import type { OuroborosProvider } from '../../api/ouroboros.ts'
import type { StageEvidenceAccess } from '../../api/extensions.ts'
import type {
  LoomArtifactAccess,
  LoomExtensionCaller,
  LoomExtensionHost,
  LoomExtensionId,
} from '../../api/extensions.ts'
import type { Catalog } from '../catalog.ts'
import type { LoomAgent } from '../events.ts'
import { createStageArtifactAccess } from './stage-artifacts.ts'
import { createStageEvidence } from './stage-evidence.ts'
import { stageInstruction } from './stage-instruction.ts'
import type { ShellExecutorPort } from './shell-port.ts'
import { StageMachine } from './stage-machine.ts'
import type { SessionPrompter } from './session-prompt.ts'

/** Host dependencies the dev-flow runtime reads; none are plugin-owned. */
export interface StageRuntimeDeps {
  readonly catalog: () => Promise<Catalog>
  readonly extensionHost: LoomExtensionHost
  readonly getAgent: (sessionId: string) => LoomAgent | undefined
  readonly refresh: (catalog: Catalog) => void
  /** Host-owned directory that keeps one Markdown copy per stage artifact. */
  readonly artifactsDir: string
  /** Native controller prompt, which resumes an idle persisted Session. */
  readonly promptSession?: SessionPrompter | undefined
  /** Effective stage policy used for stage instructions and checks. */
  readonly stagePolicy?: ((taskId: string, stageId: string) => Promise<StagePolicy | undefined>) | undefined
  /** Resolve the sandboxed shell lazily; the composition may load it later. */
  readonly getShell?: (() => ShellExecutorPort | undefined) | undefined
  /** Ouroboros client factory; resolved lazily so Settings changes apply. */
  readonly ouroborosClient?: (() => OuroborosProvider) | undefined
  /** Host log sink for a follow-up that could not be delivered. */
  readonly warn?: ((message: string) => void) | undefined
}

/** Owns one Host's stage machine and its artifact access. */
export class StageRuntime {
  readonly machine: StageMachine

  constructor(private readonly deps: StageRuntimeDeps) {
    this.machine = new StageMachine({
      readTask: async taskId => (await this.deps.catalog()).snapshot().tasks.find(task => task.id === taskId),
      updateFlow: async (taskId, input) => {
        const catalog = await this.deps.catalog()
        const updated = await catalog.applyStageState(brandString<TaskRecord['id']>(taskId), input)
        this.deps.refresh(catalog)
        return updated
      },
      stagePolicy: async (taskId, stageId) =>
        this.deps.stagePolicy?.(taskId, String(stageId)),
      latestArtifact: async (taskId, stageId) => {
        const task = (await this.deps.catalog()).snapshot().tasks.find(candidate => candidate.id === taskId)
        return task?.artifacts?.filter(artifact => artifact.stageId === stageId).at(-1)
      },
      isExtensionEnabled: async (taskId, extensionId) => {
        const snapshot = (await this.deps.catalog()).snapshot()
        const id = String(extensionId)
        const task = snapshot.tasks.find(candidate => candidate.id === taskId)
        const explicit = task?.extensions?.[id]?.enabled ?? snapshot.extensions?.[id]?.enabled
        if (explicit !== undefined) return explicit
        return this.deps.extensionHost.listExtensions()
          .find(info => String(info.extensionId) === id)?.defaultEnabled ?? false
      },
      listTasks: async () => (await this.deps.catalog()).snapshot().tasks,
    }, (sessionId, text) => { this.followup(sessionId, text) })
  }

  /**
   * Deliver a stage follow-up, resuming the Session when it is no longer live.
   *
   * @param sessionId - bound Session identity.
   * @param text - next-stage or rejection instruction.
   */
  private followup(sessionId: string, text: string): void {
    const prompt = this.deps.promptSession
    if (prompt !== undefined) {
      void prompt(sessionId, text).catch((error: unknown) => {
        this.deps.warn?.(`loom: stage follow-up failed for ${sessionId}: ${String(error)}`)
        this.followupLiveAgent(sessionId, text)
      })
      return
    }
    this.followupLiveAgent(sessionId, text)
  }

  /** Fallback for a Host without the Session controller: wake a live Agent. */
  private followupLiveAgent(sessionId: string, text: string): void {
    this.deps.getAgent(sessionId)?.followup?.({
      id: brandString<Branded<'MessageId'>>(randomUUID()),
      role: 'user',
      source: { kind: 'user' },
      content: [{ type: 'text', text }],
    })
  }

  /**
   * Build artifact access for one controlled API call.
   *
   * @param input - registered extension and the trusted caller binding.
   * @returns the bounded, idempotent store scoped to that task and stage.
   */
  artifactAccess(input: {
    readonly extensionId: LoomExtensionId
    readonly caller: LoomExtensionCaller
  }): LoomArtifactAccess {
    const taskId = brandString<Branded<'loom.task'>>(String(input.caller.taskId))
    return createStageArtifactAccess({
      runId: () => this.machine.activeRunId(String(taskId)),
      store: {
        list: async () => {
          const catalog = await this.deps.catalog()
          const task = catalog.snapshot().tasks.find(candidate => candidate.id === taskId)
          return task?.artifacts ?? []
        },
        add: async artifact => {
          const filePath = join(
            this.deps.artifactsDir,
            String(taskId),
            String(artifact.stageId),
            `${artifact.id}.md`,
          )
          await mkdir(dirname(filePath), { recursive: true })
          await writeFile(filePath, artifact.content, { encoding: 'utf8', mode: 0o600 })
          const catalog = await this.deps.catalog()
          const stored = await catalog.addStageArtifact(taskId, { ...artifact, filePath })
          if (stored.id === artifact.id) await catalog.recordStageRunArtifact(taskId, stored.id)
          this.deps.refresh(catalog)
          return stored
        },
      },
      stageId: input.extensionId,
      externalRef: `loom:${String(taskId)}/${String(input.extensionId)}`,
    })
  }

  /**
   * Resolve the policy one stage check should validate against.
   *
   * @param taskId - owning task.
   * @param stageId - stage extension id.
   * @returns the task snapshot policy, or undefined when none is known.
   */
  stagePolicy(taskId: string, stageId: string): Promise<StagePolicy | undefined> {
    return this.deps.stagePolicy?.(taskId, stageId) ?? Promise.resolve(undefined)
  }

  /**
   * Build the brief one stage would inject, without sending it.
   *
   * A client that starts a task uses this to pre-fill the composer, so the
   * human can extend the instructions before the Agent runs.
   *
   * @param taskId - task whose resolved policy applies.
   * @param stageId - stage being entered.
   * @returns the brief text, or undefined when the stage has no policy.
   */
  async stageBrief(taskId: string, stageId: string): Promise<string | undefined> {
    return (await stageInstruction(this, taskId, stageId))?.text
  }

  /**
   * Build command and Ouroboros evidence for one controlled API call.
   *
   * @param caller - trusted Session→Task binding.
   * @returns the evidence scope for the caller's workspace.
   */
  evidenceAccess(caller: LoomExtensionCaller): StageEvidenceAccess {
    return createStageEvidence({
      catalog: this.deps.catalog,
      caller,
      shell: this.deps.getShell?.(),
      ouroboros: this.deps.ouroborosClient,
    })
  }

  /**
   * Let the stage machine observe one successful controlled API result.
   *
   * @param taskId - owning task.
   * @param extensionId - registered extension that answered.
   * @param method - controlled API method.
   * @param result - decoded payload.
   */
  async afterExtensionCall(
    taskId: string,
    extensionId: string,
    method: string,
    result: unknown,
  ): Promise<void> {
    await this.machine.onExtensionResult({
      taskId,
      extensionId: brandString<LoomExtensionId>(extensionId),
      method,
      result,
    })
  }

  /**
   * Degrade a broken check to human review.
   *
   * @param taskId - owning task.
   * @param extensionId - registered extension that failed.
   * @param message - concrete failure reason.
   */
  async onCheckFailure(taskId: string, extensionId: string, message: string): Promise<void> {
    await this.machine.onCheckFailure({
      taskId,
      extensionId: brandString<LoomExtensionId>(extensionId),
      message,
    })
  }

  /**
   * Fail running stages that depend on a newly disabled extension.
   *
   * @param extensionId - extension whose availability changed.
   * @param taskId - optional task scope; omitted scans every task.
   * @param detail - optional Host error detail.
   * @returns the number of failed stages.
   */
  async onExtensionDisabled(extensionId: string, taskId?: string, detail?: string): Promise<number> {
    return this.machine.onExtensionDisabled(extensionId, taskId, detail)
  }

  /**
   * Send the current stage's playbook when a Session joins a running stage.
   *
   * A task attempt starts before its Session exists, so this is the first point
   * where the Agent can receive the maintained stage brief.
   *
   * @param taskId - task whose running stage should be described.
   * @param sessionId - Session that just joined the task.
   * @param prompt - false to record the attachment without sending the brief.
   */
  async onSessionAttached(taskId: string, sessionId: string, prompt = true): Promise<void> {
    await this.machine.onSessionAttached(taskId, sessionId, prompt)
  }

  /**
   * Write Markdown copies for artifacts created before the Host kept files.
   *
   * One pass at startup makes the existing trace inspectable on disk without
   * changing what the UI shows for already-recorded artifacts.
   */
  async backfillArtifacts(): Promise<void> {
    const catalog = await this.deps.catalog()
    for (const task of catalog.snapshot().tasks) {
      for (const artifact of task.artifacts ?? []) {
        if (artifact.filePath !== undefined) continue
        const filePath = join(
          this.deps.artifactsDir,
          String(task.id),
          String(artifact.stageId),
          `${artifact.id}.md`,
        )
        try {
          await mkdir(dirname(filePath), { recursive: true })
          await writeFile(filePath, artifact.content, { encoding: 'utf8', mode: 0o600 })
          await catalog.attachStageArtifactFile(task.id, artifact.id, filePath)
        } catch {
          // A read-only data directory must not stop the Host from starting;
          // the artifact remains readable from the catalog.
        }
      }
    }
    this.deps.refresh(catalog)
  }

  /** Enter the first stage when a task's first attempt starts. */
  start(taskId: string): Promise<TaskRecord | undefined> {
    return this.machine.start(taskId)
  }

  /** Apply one human stage action. */
  action(request: StageActionRequest): Promise<TaskRecord> {
    return this.machine.action(request)
  }

  /** Move a human gate into `awaiting_review` after a review request. */
  onReviewRequested(input: { readonly taskId: string; readonly sessionId: string }): Promise<TaskRecord> {
    return this.machine.onReviewRequested(input)
  }
}
