/**
 * Host-side dev-flow stage machine.
 *
 * The machine owns orchestration: it reads the task's declared flow, applies
 * the pure domain transitions, asks the extension host for gate checks and
 * artifacts, and writes the result through a narrow store. It never calls DSH
 * or the catalog directly, so the transition table stays testable with a fake.
 */
import type { StageActionRequest } from '../../api/core-requests.ts'
import type { TaskRecord } from '../../api/records.ts'
import type { TaskStatus } from '../../domain/task.ts'
import {
  approveStage, completeStage, degradeToHuman, failStage, fallbackStage, pauseStage,
  rejectStage, requestReview, resolveGate, resumeStage, retryStage, startFlowState,
  type CheckResult, type FlowExtensionId, type GateCheck, type StageArtifact,
  type StageFailure, type TaskFlowState,
} from '../../domain/flow.ts'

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
  extensionChecks(extensionId: FlowExtensionId): Promise<readonly GateCheck[]>
  latestArtifact(taskId: string, stageId: FlowExtensionId): Promise<StageArtifact | undefined>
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

function latestSessionId(task: TaskRecord): string | undefined {
  return task.attempts.at(-1)?.sessionIds.at(-1)
}

function feedbackText(stageId: FlowExtensionId, feedback: string, checks: readonly GateCheck[]): string {
  const lines = [
    `当前阶段「${String(stageId)}」被驳回，请根据以下反馈继续修改并重新提交：`,
    feedback,
  ]
  if (checks.length > 0) {
    lines.push('', '未完成检查项：', ...checks.map((check) => `- ${check.label}（${check.id}）`))
  }
  return lines.join('\n')
}

/**
 * Build the continuation prompt sent after a human approves a stage.
 *
 * @param approved - stage that just passed.
 * @param next - stage the task entered.
 * @returns the follow-up instruction for the bound Session.
 */
function approvalText(approved: FlowExtensionId, next: FlowExtensionId): string {
  return [
    `阶段「${String(approved)}」已由人工批准，任务已自动进入下一阶段「${String(next)}」。`,
    `请继续执行「${String(next)}」阶段：按该阶段 skill 完成工作，通过 loom_call_extension 提交产物，运行阶段检查，然后请求人工审批。`,
  ].join('\n')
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
    const flowState = startFlowState(task.flow, task.flowState)
    if (flowState === task.flowState) return task
    return this.store.updateFlow(taskId, {
      flowState, actor: 'agent', audit: 'task.transitioned', detail: 'flow started',
    })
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
    const gate = resolveGate(task.flow, index, await this.store.extensionChecks(stage.extensionId))
    if (gate.kind === 'human') return task
    if (check.ok) {
      const flowState = completeStage(task.flow, task.flowState, 'machine')
      const last = index === task.flow.stages.length - 1
      return this.store.updateFlow(input.taskId, {
        flowState,
        ...(last ? { targetStatus: 'completed' as const } : {}),
        actor: 'agent',
        audit: 'task.transitioned',
        detail: 'auto gate passed',
      })
    }
    const flowState = failStage(task.flow, task.flowState, check.failures, 'machine')
    return this.store.updateFlow(input.taskId, {
      flowState, actor: 'agent', audit: 'task.transitioned', detail: 'auto gate failed',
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
    const checks = await this.store.extensionChecks(stage.extensionId)
    const note = input.message.slice(0, 2_000)
    const flowState = degradeToHuman(task.flow, task.flowState, checks, note)
    if (flowState === task.flowState) return task
    return this.store.updateFlow(input.taskId, {
      flowState,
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
    const gate = resolveGate(flow, index, await this.store.extensionChecks(stage.extensionId))
    if (gate.kind !== 'human') throw new Error('this stage uses an automatic gate')
    const artifact = await this.store.latestArtifact(input.taskId, stage.extensionId)
    if (artifact === undefined) throw new Error('submit an artifact before requesting review')
    const flowState = requestReview(flow, state, 'agent', undefined, gate.checks ?? [])
    return this.store.updateFlow(input.taskId, {
      flowState,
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
        const flowState = approveStage(flow, state, 'user')
        const last = index === flow.stages.length - 1
        const updated = await this.store.updateFlow(request.taskId, {
          flowState,
          targetStatus: last ? 'completed' : 'running',
          actor: 'human',
          audit: 'task.transitioned',
          detail: 'gate approved',
        })
        // Approving a stage starts the next one in the flow state; the bound
        // Session must also receive that instruction or the Agent stays idle.
        const next = flow.stages[flowState.current]
        const sessionId = latestSessionId(updated)
        if (!last && next !== undefined && sessionId !== undefined) {
          this.followup(sessionId, approvalText(current.extensionId, next.extensionId))
        }
        return updated
      }
      case 'reject': {
        const feedback = request.feedback?.trim() ?? ''
        if (feedback === '') throw new Error('feedback is required')
        const flowState = rejectStage(flow, state, feedback, 'user')
        const updated = await this.store.updateFlow(request.taskId, {
          flowState, targetStatus: 'running', actor: 'human',
          audit: 'task.transitioned', detail: feedback,
        })
        const sessionId = latestSessionId(updated)
        if (sessionId !== undefined) {
          this.followup(sessionId, feedbackText(current.extensionId, feedback, current.gate?.checks ?? []))
        }
        return updated
      }
      case 'retry':
        return this.store.updateFlow(request.taskId, {
          flowState: retryStage(flow, state, 'user'),
          actor: 'human', audit: 'task.transitioned', detail: 'stage retried',
        })
      case 'fallback':
        return this.store.updateFlow(request.taskId, {
          flowState: fallbackStage(flow, state, 'user'),
          actor: 'human', audit: 'task.transitioned', detail: 'stage fell back',
        })
      case 'takeover':
        return this.store.updateFlow(request.taskId, {
          flowState: pauseStage(flow, state, 'user'),
          actor: 'human', audit: 'task.transitioned', detail: 'stage paused for takeover',
        })
      case 'resume':
        return this.store.updateFlow(request.taskId, {
          flowState: resumeStage(flow, state, 'user'),
          actor: 'human', audit: 'task.transitioned', detail: 'stage resumed',
        })
    }
  }

  private async requireFlow(taskId: string): Promise<TaskRecord> {
    const task = await this.store.readTask(taskId)
    if (task === undefined) throw new Error('task not found')
    if (task.flow === undefined || task.flowState === undefined) throw new Error('task has no flow')
    return task
  }
}
