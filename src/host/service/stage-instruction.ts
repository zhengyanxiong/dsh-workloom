/**
 * Stage instruction text and human-gate continuation copy.
 *
 * The stage machine asks for these strings; keeping them here keeps the
 * transition table readable and gives the prompt builder one entry point.
 */
import type { StagePolicy } from '../../api/dev-profile.ts'
import type { GateCheck } from '../../domain/flow.ts'
import { formatStagePolicyPrompt, type StagePrompt } from '../../shared/dev-profile-prompt.ts'

/** Minimal store surface the instruction builder needs. */
export interface StageInstructionStore {
  stagePolicy(taskId: string, stageId: string): Promise<StagePolicy | undefined>
}

/**
 * Build the brief the Agent receives when it enters one stage.
 *
 * @param store - policy reader bound to the task.
 * @param taskId - task whose resolved policy applies.
 * @param stageId - stage being entered.
 * @returns the prompt, or undefined when the stage has no policy at all.
 */
export async function stageInstruction(
  store: StageInstructionStore,
  taskId: string,
  stageId: string,
): Promise<StagePrompt | undefined> {
  const policy = await store.stagePolicy(taskId, stageId)
  if (policy === undefined) return undefined
  return formatStagePolicyPrompt(stageId, policy)
}

/**
 * Compose the rework message after a human rejects a stage.
 *
 * @param stageId - rejected stage.
 * @param feedback - reviewer feedback.
 * @param checks - reviewer checklist for that stage.
 * @returns the instruction for the bound Session.
 */
export function feedbackText(stageId: string, feedback: string, checks: readonly GateCheck[]): string {
  const lines = [`当前阶段「${stageId}」被驳回，请根据以下反馈继续修改并重新提交：`, feedback]
  if (checks.length > 0) {
    lines.push('', '未完成检查项：', ...checks.map(check => `- ${check.label}（${check.id}）`))
  }
  return lines.join('\n')
}

/**
 * Compose the fallback continuation when no policy exists for the next stage.
 *
 * @param approved - stage that just passed.
 * @param next - stage the task entered.
 * @returns a generic next-stage instruction.
 */
export function approvalText(approved: string, next: string): string {
  return [
    `阶段「${approved}」已由人工批准，任务已自动进入下一阶段「${next}」。`,
    `请继续执行「${next}」阶段：按该阶段规范完成工作，通过 loom_call_extension 提交产物，运行阶段检查，然后请求人工审批。`,
  ].join('\n')
}
