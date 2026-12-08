/**
 * Host-side dev-flow runtime: the stage machine, its catalog store and the
 * artifact port extensions reach through controlled API calls.
 *
 * Keeping this wiring out of `LoomService` prevents the service facade from
 * growing another responsibility; the facade only delegates.
 */
import { randomUUID } from 'node:crypto'
import { brandString, type Branded } from '@deepseek-ai/dsh-brand'
import type { StageActionRequest } from '../../api/core-requests.ts'
import type { TaskRecord } from '../../api/records.ts'
import type {
  LoomArtifactAccess,
  LoomExtensionCaller,
  LoomExtensionHost,
  LoomExtensionId,
} from '../../api/extensions.ts'
import type { Catalog } from '../catalog.ts'
import type { LoomAgent } from '../events.ts'
import { createStageArtifactAccess } from './stage-artifacts.ts'
import { StageMachine } from './stage-machine.ts'

/** Host dependencies the dev-flow runtime reads; none are plugin-owned. */
export interface StageRuntimeDeps {
  readonly catalog: () => Promise<Catalog>
  readonly extensionHost: LoomExtensionHost
  readonly getAgent: (sessionId: string) => LoomAgent | undefined
  readonly refresh: (catalog: Catalog) => void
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
      extensionChecks: async extensionId =>
        this.deps.extensionHost.listExtensions().find(info => info.extensionId === extensionId)?.gateChecks ?? [],
      latestArtifact: async (taskId, stageId) => {
        const task = (await this.deps.catalog()).snapshot().tasks.find(candidate => candidate.id === taskId)
        return task?.artifacts?.filter(artifact => artifact.stageId === stageId).at(-1)
      },
    }, (sessionId, text) => {
      this.deps.getAgent(sessionId)?.followup?.({
        id: brandString<Branded<'MessageId'>>(randomUUID()),
        role: 'user',
        source: { kind: 'user' },
        content: [{ type: 'text', text }],
      })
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
      store: {
        list: async () => {
          const catalog = await this.deps.catalog()
          const task = catalog.snapshot().tasks.find(candidate => candidate.id === taskId)
          return task?.artifacts ?? []
        },
        add: async artifact => (await this.deps.catalog()).addStageArtifact(taskId, {
          stageId: artifact.stageId,
          content: artifact.content,
          by: artifact.by,
          externalRef: artifact.externalRef,
        }),
      },
      stageId: input.extensionId,
      externalRef: `loom:${String(taskId)}/${String(input.extensionId)}`,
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
