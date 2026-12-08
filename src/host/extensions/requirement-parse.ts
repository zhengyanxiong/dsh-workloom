import type { CheckResult, StageFailure } from '../../api/extensions.ts'

export type { CheckInput, SubmitInput } from './artifact-input.ts'
export { parseCheckInput, parseSubmitInput } from './artifact-input.ts'

/**
 * Run the deterministic requirement quality checks.
 *
 * @param content - submitted requirement Markdown.
 * @returns the structured result with one failure per missing element.
 */
export function checkRequirement(content: string): CheckResult {
  const text = content.trim()
  if (text === '') {
    return { ok: false, failures: [{ id: 'empty', severity: 'error', message: '需求产物为空' }] }
  }
  const failures: StageFailure[] = []
  const hasGoal = /##\s*目标/u.test(text)
  const hasAcceptanceHeading = /##\s*验收标准/u.test(text)
  if (!hasGoal || !hasAcceptanceHeading) {
    failures.push({
      id: 'verifiable',
      severity: 'error',
      message: '缺少「目标」或「验收标准」章节，需求不可验证',
    })
  }
  if (!/##\s*边界/u.test(text) && !/不做什么/u.test(text)) {
    failures.push({ id: 'scope', severity: 'error', message: '缺少「边界」章节或「不做什么」说明' })
  }
  if (!/##\s*验收标准[\s\S]*?(?:^|\n)\s*[-*]\s+\S/u.test(text)) {
    failures.push({ id: 'acceptance', severity: 'error', message: '验收标准至少需要一条可核对条目' })
  }
  return { ok: failures.length === 0, failures }
}
