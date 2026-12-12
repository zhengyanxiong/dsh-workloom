/**
 * Render one stage playbook as the instruction the Host sends when a stage
 * starts or a human gate advances into it.
 */
import type { StagePlaybook } from '../api/stage-playbook.ts'

/**
 * Compose the stage brief the Agent receives for one stage.
 *
 * @param playbook - maintained stage goal, how-to, criteria and outputs.
 * @param gateChecks - code-owned checks for that stage.
 * @returns the prompt text; bounded by the playbook validation limits.
 */
export function formatStagePlaybookPrompt(
  playbook: StagePlaybook,
  gateChecks: readonly { readonly id: string; readonly label: string }[],
): string {
  const criteria = [
    ...gateChecks.map(check => `- [内置] ${check.label}`),
    ...playbook.doneCriteria.map(criterion => `- ${criterion}`),
  ]
  return [
    `当前阶段：${playbook.extensionId}`,
    '',
    '目标：',
    playbook.goal,
    '',
    '做法：',
    playbook.instructions,
    '',
    '完成标准：',
    ...(criteria.length === 0 ? ['- 按阶段检查项完成'] : criteria),
    '',
    '输出：必须包含以下章节',
    ...playbook.outputs.map(output => `## ${output.label}\n${output.description}`),
    '',
    `提交方式：通过 loom_call_extension 调用 ${playbook.extensionId}.submit，运行 ${playbook.extensionId}.check，然后 loom_request_review；人工门禁需要等待审批。`,
  ].join('\n')
}
