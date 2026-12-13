/**
 * Render one resolved stage policy as the Agent's stage brief.
 *
 * Only the current stage is rendered, and the rendered text is budgeted: a
 * project can maintain detailed guidance without letting one stage instruction
 * swallow the conversation context. References and examples are paths, never
 * file contents; the Agent reads those on demand.
 */
import type { StagePolicy } from '../api/dev-profile.ts'

/** Default prompt budget: about 6k tokens of mixed Chinese and code. */
export const STAGE_PROMPT_MAX_CHARS = 12_000

/** What one rendered stage brief costs. */
export interface StagePromptBudget {
  readonly chars: number
  readonly estimatedTokens: number
  readonly trimmed: boolean
  /** Sections reduced to fit the budget, in the order they were cut. */
  readonly trimmedParts: readonly string[]
}

/** One rendered stage brief. */
export interface StagePrompt {
  readonly text: string
  readonly budget: StagePromptBudget
}

interface RenderInput {
  readonly stageId: string
  readonly goal: string
  readonly instructions: string
  readonly inputs: readonly string[]
  readonly criteria: readonly string[]
  readonly outputs: readonly { readonly label: string; readonly description: string }[]
  readonly commands: readonly (readonly [string, string])[]
  readonly references: readonly string[]
  readonly examples: readonly string[]
}

function render(input: RenderInput): string {
  const lines = [`当前阶段：${input.stageId}`, '', '目标：', input.goal]
  if (input.instructions.trim() !== '') lines.push('', '做法：', input.instructions)
  if (input.inputs.length > 0) {
    lines.push('', '开始前需要读取：', ...input.inputs.map(item => `- ${item}（用 <stage>.list 读取完整产物）`))
  }
  if (input.criteria.length > 0) lines.push('', '完成标准：', ...input.criteria.map(item => `- ${item}`))
  if (input.outputs.length > 0) {
    lines.push('', '输出：必须包含以下章节')
    for (const output of input.outputs) {
      lines.push(`## ${output.label}${output.description === '' ? '' : `\n${output.description}`}`)
    }
  }
  if (input.commands.length > 0) {
    lines.push('', '项目命令：', ...input.commands.map(([key, value]) => `- ${key}: ${value}`))
  }
  if (input.references.length > 0) lines.push('', '项目规范文件（按路径自行读取，不要复制全文）：', ...input.references.map(item => `- ${item}`))
  if (input.examples.length > 0) lines.push('', '示例产物（按路径自行读取）：', ...input.examples.map(item => `- ${item}`))
  lines.push('', `提交方式：通过 loom_call_extension 调用 ${input.stageId}.submit，运行 ${input.stageId}.check，然后 loom_request_review；人工门禁需要等待审批。`)
  return lines.join('\n')
}

function estimatedTokens(chars: number): number {
  return Math.ceil(chars / 2)
}

/**
 * Compose the stage brief the Agent receives for one stage.
 *
 * @param stageId - stage the Agent is entering.
 * @param policy - resolved policy for that stage.
 * @param maxChars - hard prompt budget; defaults to {@link STAGE_PROMPT_MAX_CHARS}.
 * @returns the rendered text and what the budget had to trim.
 */
export function formatStagePolicyPrompt(
  stageId: string,
  policy: StagePolicy,
  maxChars = STAGE_PROMPT_MAX_CHARS,
): StagePrompt {
  const trimmedParts: string[] = []
  const criteria = [
    ...policy.checks.map(check => `[检查] ${check.label}`),
    ...policy.playbook.doneCriteria.slice(0, 10),
  ]
  let inputs = policy.requiredInputs.slice(0, 8)
  let references = policy.references.slice(0, 8)
  let examples = policy.examples.slice(0, 1)
  let instructions = policy.playbook.instructions.length > 4_000
    ? policy.playbook.instructions.slice(0, 4_000)
    : policy.playbook.instructions
  let outputs = policy.playbook.outputs.slice(0, 12).map(output => ({
    label: output.label,
    description: output.description.length > 300 ? output.description.slice(0, 300) : output.description,
  }))
  const goal = policy.playbook.goal.length > 200 ? policy.playbook.goal.slice(0, 200) : policy.playbook.goal
  // Only the code stage's check executes project commands; another stage's
  // brief must not promise commands nothing verifies.
  const commands = stageId !== 'code'
    ? []
    : (['lint', 'typecheck', 'test'] as const).flatMap(key => {
      const value = policy.commands?.[key]
      return value === undefined ? [] : [[key, value] as const]
    })

  const build = (): string => render({
    stageId, goal, instructions, inputs, criteria, outputs, commands, references, examples,
  })
  let text = build()
  const trim = (part: string, apply: () => void): void => {
    if (text.length <= maxChars) return
    apply()
    trimmedParts.push(part)
    text = build()
  }
  trim('examples', () => { examples = [] })
  trim('references', () => { references = references.slice(0, 4) })
  trim('references', () => { references = [] })
  trim('requiredInputs', () => { inputs = [] })
  trim('instructions', () => { instructions = instructions.slice(0, 2_000) })
  trim('instructions', () => { instructions = '' })
  trim('outputDescriptions', () => { outputs = outputs.map(output => ({ label: output.label, description: '' })) })
  if (text.length > maxChars) text = `${text.slice(0, maxChars)}\n…（阶段指令已按预算截断）`
  return {
    text,
    budget: {
      chars: text.length,
      estimatedTokens: estimatedTokens(text.length),
      trimmed: trimmedParts.length > 0,
      trimmedParts,
    },
  }
}
