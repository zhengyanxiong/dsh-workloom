/**
 * Host-side dev-flow stage machine.
 *
 * The machine owns orchestration: it reads the task's declared flow, applies
 * the pure domain transitions, asks the resolved project policy for stage
 * checks and the stage brief, and writes the result through a narrow store. It
 * never calls DSH or the catalog directly, so the transition table stays
 * testable with a fake.
 */
import { randomUUID } from 'node:crypto'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { StageActionRequest } from '../../api/core-requests.ts'
import type { TaskRecord } from '../../api/records.ts'
import type { StagePolicy } from '../../api/dev-profile.ts'
import type { TaskStatus } from '../../domain/task.ts'
import { currentStageRun, recordRunCheck, syncStageRuns, type StageRunContext } from '../../domain/stage-run.ts'
import {
  approveStage, completeStage, degradeToHuman, failStage, fallbackStage, pauseStage,
  rejectStage, requestReview, resolveGate, resumeStage, retryStage, startFlowState,
  type CheckResult, type FlowExtensionId, type GateCheck, type StageArtifact,
  type StageFailure, type TaskFlowState,
} from '../../domain/flow.ts'
import { approvalText, feedbackText, stageInstruction } from './stage-instruction.ts'

/** One atomic flow write the machine asks the store to commit. */
export interface StageMachineFlowUpdate {
  readonly flowState: TaskFlowState
  readonly targetStatus?: TaskStatus | undefined
  readonly actor: 'human' | 'agent'
  readonly audit: 'task.review-requested' | 'task.transitioned'
  readonly detail?: string | undefined
}

/** Narrow persistence surface; the service adapts the catalog to it. */
export interface StageMachineStore {
  readTask(taskId: string): Promise<TaskRecord | undefined>
  updateFlow(taskId: string, input: StageMachineFlowUpdate): Promise<TaskRecord>
  /** Resolved policy for one stage of one task, when the Host maintains one. */
  stagePolicy(taskId: string, stageId: string): Promise<StagePolicy | undefined>
  latestArtifact(taskId: string, stageId: FlowExtensionId): Promise<StageArtifact | undefined>
  /** Resolve live availability for this task, including task overrides. */
  isExtensionEnabled(taskId: string, extensionId: FlowExtensionId): Promise<boolean>
  /** Tasks to inspect when a catalog-wide extension is turned off. */
  listTasks(): Promise<readonly TaskRecord[]>
}

/** Delivers a rejection draft into the bound Session, when one is live. */
export type StageMachineFollowup = (sessionId: string, text: string) => void

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

function readFailure(value: unknown): StageFailure | undefined {
  if (!isRecord(value)) return undefined
  if (typeof value.id !== 'string' || value.id === '') return undefined
  if (value.severity !== 'error' && value.severity !== 'warn') return undefined
  if (typeof value.message !== 'string') return undefined
  return {
    id: value.id,
    severity: value.severity,
    message: value.message,
    ...(typeof value.file === 'string' ? { file: value.file } : {}),
  }
}

/** Validate one extension check payload without trusting its shape. */
function readCheckResult(value: unknown): CheckResult | undefined {
  if (!isRecord(value) || typeof value.ok !== 'boolean') return undefined
  if (value.failures === undefined) return { ok: value.ok, failures: [] }
  if (!Array.isArray(value.failures)) return undefined
  const failures: StageFailure[] = []
  for (const item of value.failures) {
    const failure = readFailure(item)
    if (failure === undefined) return undefined
    failures.push(failure)
  }
  return { ok: value.ok, failures }
}

function disabledFailure(extensionId: FlowExtensionId, detail?: string): StageFailure {
  return {
    id: 'extension_disabled',
    severity: 'error',
    message: detail === undefined || detail === ''
      ? `Extension "${String(extensionId)}" is disabled; enable it and retry, or fall back/take over this stage.`
      : detail,
  }
}

function latestSessionId(task: TaskRecord): string | undefined {
  return task.attempts.at(-1)?.sessionIds.at(-1)
}

/** Orchestrates one task's declared stage flow. */
export class StageMachine {
  constructor(
    private readonly store: StageMachineStore,
    private readonly followup: StageMachineFollowup,
  ) {}

  /**
   * Enter the first stage when the task's first attempt starts.
   *
   * @param taskId - task identity.
   * @returns the updated task, or the unchanged task when it has no flow.
   */
  async start(taskId: string): Promise<TaskRecord | undefined> {
    const task = await this.store.readTask(taskId)
    if (task?.flow === undefined || task.flowState === undefined) return task
    const started = startFlowState(task.flow, task.flowState)
    if (started === task.flowState) return task
    const flowState = this.withRun(task, await this.failWhenDisabled(task, started))
    const updated = await this.store.updateFlow(taskId, {
      flowState, actor: 'agent', audit: 'task.transitioned', detail: 'flow started',
    })
    await this.followupInstruction(updated)
    return updated
  }

  /**
   * Build the stage brief for the current stage's Session.
   *
   * @param taskId - task whose stage is running.
   * @param stageId - stage extension id.
   * @returns the prompt, or undefined when the stage has no policy.
   */
  private async instruction(taskId: string, stageId: string): Promise<string | undefined> {
    return (await stageInstruction(this.store, taskId, stageId))?.text
  }

  /**
   * Send one stage brief to the task's latest Session.
   *
   * @param task - updated task.
   * @param prefix - optional human-gate transition text.
   */
  private async followupInstruction(
    task: TaskRecord,
    prefix?: string,
    sessionId: string | undefined = latestSessionId(task),
  ): Promise<void> {
    const flow = task.flow
    const state = task.flowState
    if (flow === undefined || state === undefined || sessionId === undefined) return
    if (state.stages[state.current]?.status !== 'running') return
    const stage = flow.stages[state.current]
    if (stage === undefined) return
    const instruction = await this.instruction(task.id, String(stage.extensionId))
    if (instruction === undefined) return
    this.followup(sessionId, prefix === undefined ? instruction : `${prefix}\n\n${instruction}`)
  }

  /** Reviewer checklist for one stage, straight from the resolved policy. */
  private async checksOf(taskId: string, stageId: FlowExtensionId): Promise<readonly GateCheck[]> {
    return (await this.store.stagePolicy(taskId, String(stageId)))?.checks ?? []
  }

  /** Stamp the run that a transition belongs to. */
  private withRun(task: TaskRecord, state: TaskFlowState): TaskFlowState {
    const attempt = task.attempts.at(-1)
    const context: StageRunContext = {
      id: randomUUID(),
      at: new Date().toISOString(),
      ...(latestSessionId(task) === undefined ? {} : { sessionId: latestSessionId(task) }),
      ...(attempt === undefined ? {} : { attemptId: String(attempt.id) }),
      ...(task.devPolicy === undefined ? {} : {
        devPolicyRevision: task.devPolicy.revision,
        profileSources: task.devPolicy.sources,
      }),
    }
    return syncStageRuns(state, context)
  }

  private async failWhenDisabled(task: TaskRecord, state: TaskFlowState): Promise<TaskFlowState> {
    const flow = task.flow
    if (flow === undefined) return state
    const stage = flow.stages[state.current]
    if (stage === undefined) return state
    if (await this.store.isExtensionEnabled(task.id, stage.extensionId)) return state
    return failStage(flow, state, [disabledFailure(stage.extensionId)], 'machine')
  }

  /**
   * Fail running stages that depend on a newly disabled extension.
   *
   * @param extensionId - extension whose availability changed.
   * @param taskId - optional task scope; omitted scans every task.
   * @param detail - optional Host error detail for the failure message.
   * @returns the number of stages moved to `failed`.
   */
  async onExtensionDisabled(extensionId: string, taskId?: string, detail?: string): Promise<number> {
    const id = brandString<FlowExtensionId>(extensionId)
    const tasks = await this.store.listTasks()
    let changed = 0
    for (const task of tasks) {
      if (taskId !== undefined && task.id !== taskId) continue
      const flow = task.flow
      const state = task.flowState
      if (flow === undefined || state === undefined) continue
      const stage = flow.stages[state.current]
      const record = state.stages[state.current]
      if (stage?.extensionId !== id || record?.status !== 'running') continue
      if (await this.store.isExtensionEnabled(task.id, id)) continue
      const flowState = this.withRun(task, failStage(flow, state, [disabledFailure(id, detail)], 'machine'))
      await this.store.updateFlow(task.id, {
        flowState,
        actor: 'human',
        audit: 'task.transitioned',
        detail: `extension disabled: ${extensionId}`,
      })
      changed += 1
    }
    return changed
  }

  /**
   * React to a controlled API result returned by the current stage extension.
   *
   * Only `*.check` changes state: an auto gate passes or fails the stage; a
   * human gate leaves the decision to the reviewer.
   *
   * @param input - task, extension, method and decoded result.
   * @returns the updated task, or the unchanged task for non-check calls.
   */
  async onExtensionResult(input: {
    readonly taskId: string
    readonly extensionId: FlowExtensionId
    readonly method: string
    readonly result: unknown
  }): Promise<TaskRecord | undefined> {
    const task = await this.store.readTask(input.taskId)
    if (task?.flow === undefined || task.flowState === undefined) return task
    const index = task.flowState.current
    const stage = task.flow.stages[index]
    if (stage === undefined || stage.extensionId !== input.extensionId) return task
    if (!input.method.endsWith('.check')) return task
    const check = readCheckResult(input.result)
    if (check === undefined) {
      return this.onCheckFailure({
        taskId: input.taskId,
        extensionId: input.extensionId,
        message: 'the extension returned an invalid check result',
      })
    }
    const checked = recordRunCheck(task.flowState, {
      status: check.ok ? 'passed' : 'failed',
      summary: check.failures.map(failure => failure.message).join('; ').slice(0, 500),
    })
    const gate = resolveGate(task.flow, index, await this.checksOf(task.id, stage.extensionId))
    if (gate.kind === 'human') {
      if (checked === task.flowState) return task
      return this.store.updateFlow(input.taskId, {
        flowState: this.withRun(task, checked),
        actor: 'agent',
        audit: 'task.transitioned',
        detail: 'stage check recorded',
      })
    }
    if (check.ok) {
      const flowState = completeStage(task.flow, checked, 'machine')
      const last = index === task.flow.stages.length - 1
      return this.store.updateFlow(input.taskId, {
        flowState: this.withRun(task, flowState),
        ...(last ? { targetStatus: 'completed' as const } : {}),
        actor: 'agent',
        audit: 'task.transitioned',
        detail: 'auto gate passed',
      })
    }
    const flowState = failStage(task.flow, checked, check.failures, 'machine')
    return this.store.updateFlow(input.taskId, {
      flowState: this.withRun(task, flowState),
      actor: 'agent',
      audit: 'task.transitioned',
      detail: 'auto gate failed',
    })
  }

  /**
   * Degrade a broken auto gate to human review instead of failing the stage.
   *
   * @param input - task, extension and the concrete failure reason.
   * @returns the updated task, or the unchanged task when no stage is running.
   */
  async onCheckFailure(input: {
    readonly taskId: string
    readonly extensionId: FlowExtensionId
    readonly message: string
  }): Promise<TaskRecord | undefined> {
    const task = await this.store.readTask(input.taskId)
    if (task?.flow === undefined || task.flowState === undefined) return task
    const index = task.flowState.current
    const stage = task.flow.stages[index]
    if (stage === undefined || stage.extensionId !== input.extensionId) return task
    const checks = await this.checksOf(task.id, stage.extensionId)
    const note = input.message.slice(0, 2_000)
    const checked = recordRunCheck(task.flowState, { status: 'error', summary: note })
    const flowState = degradeToHuman(task.flow, checked, checks, note)
    if (flowState === checked) return task
    return this.store.updateFlow(input.taskId, {
      flowState: this.withRun(task, flowState),
      actor: 'agent',
      audit: 'task.review-requested',
      detail: note,
    })
  }

  /**
   * Move the current human gate into `awaiting_review`.
   *
   * @param input - task and the requesting Session.
   * @returns the task awaiting human approval.
   */
  async onReviewRequested(input: { readonly taskId: string; readonly sessionId: string }): Promise<TaskRecord> {
    const task = await this.requireFlow(input.taskId)
    const flow = task.flow
    const state = task.flowState
    if (flow === undefined || state === undefined) throw new Error('task has no flow')
    const index = state.current
    const stage = flow.stages[index]
    if (stage === undefined) throw new Error('task has no current stage')
    const gate = resolveGate(flow, index, await this.checksOf(task.id, stage.extensionId))
    if (gate.kind !== 'human') throw new Error('this stage uses an automatic gate')
    const artifact = await this.store.latestArtifact(input.taskId, stage.extensionId)
    if (artifact === undefined) throw new Error('submit an artifact before requesting review')
    const flowState = requestReview(flow, state, 'agent', undefined, gate.checks ?? [])
    return this.store.updateFlow(input.taskId, {
      flowState: this.withRun(task, flowState),
      actor: 'agent',
      audit: 'task.review-requested',
      detail: input.sessionId,
    })
  }

  /**
   * Apply one human stage action.
   *
   * @param request - task, action and optional rejection feedback.
   * @returns the task after the transition.
   */
  async action(request: StageActionRequest): Promise<TaskRecord> {
    const task = await this.requireFlow(request.taskId)
    const flow = task.flow
    const state = task.flowState
    if (flow === undefined || state === undefined) throw new Error('task has no flow')
    const index = state.current
    const current = state.stages[index]
    if (current === undefined) throw new Error('task has no current stage')
    switch (request.action) {
      case 'request_review':
        return this.onReviewRequested({ taskId: request.taskId, sessionId: latestSessionId(task) ?? '' })
      case 'approve': {
        const approved = approveStage(flow, state, 'user')
        const last = index === flow.stages.length - 1
        const flowState = last ? approved : await this.failWhenDisabled(task, approved)
        const updated = await this.store.updateFlow(request.taskId, {
          flowState: this.withRun(task, flowState),
          targetStatus: last ? 'completed' : 'running',
          actor: 'human',
          audit: 'task.transitioned',
          detail: 'gate approved',
        })
        // Approving a stage starts the next one in the flow state; the bound
        // Session must also receive that instruction or the Agent stays idle.
        const next = flow.stages[flowState.current]
        const sessionId = latestSessionId(updated)
        if (!last && next !== undefined && sessionId !== undefined && flowState.stages[flowState.current]?.status === 'running') {
          const instruction = await this.instruction(task.id, String(next.extensionId))
          const transition = `阶段「${String(current.extensionId)}」已由人工批准，任务已自动进入下一阶段「${String(next.extensionId)}」。`
          this.followup(sessionId, instruction === undefined ? approvalText(String(current.extensionId), String(next.extensionId)) : `${transition}\n\n${instruction}`)
        }
        return updated
      }
      case 'reject': {
        const feedback = request.feedback?.trim() ?? ''
        if (feedback === '') throw new Error('feedback is required')
        const flowState = rejectStage(flow, state, feedback, 'user')
        const updated = await this.store.updateFlow(request.taskId, {
          flowState: this.withRun(task, flowState),
          targetStatus: 'running', actor: 'human',
          audit: 'task.transitioned', detail: feedback,
        })
        const sessionId = latestSessionId(updated)
        if (sessionId !== undefined) {
          this.followup(sessionId, feedbackText(String(current.extensionId), feedback, current.gate?.checks ?? []))
        }
        return updated
      }
      case 'retry': {
        const retried = retryStage(flow, state, 'user')
        const flowState = await this.failWhenDisabled(task, retried)
        const updated = await this.store.updateFlow(request.taskId, {
          flowState: this.withRun(task, flowState), actor: 'human', audit: 'task.transitioned', detail: 'stage retried',
        })
        await this.followupInstruction(updated)
        return updated
      }
      case 'fallback': {
        const fallen = fallbackStage(flow, state, 'user')
        const flowState = await this.failWhenDisabled(task, fallen)
        const updated = await this.store.updateFlow(request.taskId, {
          flowState: this.withRun(task, flowState), actor: 'human', audit: 'task.transitioned', detail: 'stage fell back',
        })
        await this.followupInstruction(updated)
        return updated
      }
      case 'takeover':
        return this.store.updateFlow(request.taskId, {
          flowState: this.withRun(task, pauseStage(flow, state, 'user')),
          actor: 'human', audit: 'task.transitioned', detail: 'stage paused for takeover',
        })
      case 'resume': {
        const resumed = resumeStage(flow, state, 'user')
        const flowState = await this.failWhenDisabled(task, resumed)
        const updated = await this.store.updateFlow(request.taskId, {
          flowState: this.withRun(task, flowState), actor: 'human', audit: 'task.transitioned', detail: 'stage resumed',
        })
        await this.followupInstruction(updated)
        return updated
      }
    }
  }

  /**
   * Record the Session that joined a running stage and send it the brief.
   *
   * @param taskId - task whose stage is running.
   * @param sessionId - Session that just attached.
   * @param prompt - false to attach without pushing the stage brief; the caller
   *   then pre-fills the composer so a human can extend the brief first.
   * @returns the updated task, or the unchanged task when no stage is running.
   */
  async onSessionAttached(taskId: string, sessionId: string, prompt = true): Promise<TaskRecord | undefined> {
    const task = await this.store.readTask(taskId)
    if (task?.flow === undefined || task.flowState === undefined) return task
    if (task.flowState.stages[task.flowState.current]?.status !== 'running') return task
    const flowState = this.withRun(task, task.flowState)
    const updated = flowState === task.flowState
      ? task
      : await this.store.updateFlow(taskId, {
        flowState, actor: 'agent', audit: 'task.transitioned', detail: 'session attached',
      })
    if (prompt) await this.followupInstruction(updated, undefined, sessionId)
    return updated
  }

  private async requireFlow(taskId: string): Promise<TaskRecord> {
    const task = await this.store.readTask(taskId)
    if (task === undefined) throw new Error('task not found')
    if (task.flow === undefined || task.flowState === undefined) throw new Error('task has no flow')
    return task
  }

  /** Expose the current run, used by the artifact writer to tag submissions. */
  async activeRunId(taskId: string): Promise<string | undefined> {
    const task = await this.store.readTask(taskId)
    return task?.flowState === undefined ? undefined : currentStageRun(task.flowState)?.id
  }
}
