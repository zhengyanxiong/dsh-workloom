/**
 * Boundary validation and deterministic checks for the built-in requirement stage.
 *
 * Every rejection here becomes a controlled-API failure with the Host's
 * `invalid_input` code; the checks never call a model.
 */
import {
  STAGE_ARTIFACT_MAX_CHARS,
  type CheckResult,
  type StageFailure,
} from '../../api/extensions.ts'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** One requirement artifact submission. */
export interface SubmitInput {
  readonly content: string
  readonly expectedUpdatedAt?: string | undefined
}

/** One requirement check request; omitted content reads the latest artifact. */
export interface CheckInput {
  readonly content?: string | undefined
}

/**
 * Validate one submit payload; unknown fields are rejected at the boundary.
 *
 * @param input - decoded JSON payload from `loom_call_extension`.
 * @returns the admitted submission.
 * @throws Error when a field is missing, unknown or out of bounds.
 */
export function parseSubmitInput(input: unknown): SubmitInput {
  if (!isRecord(input)) throw new Error('submit input must be an object')
  if (Object.keys(input).some((key) => key !== 'content' && key !== 'expectedUpdatedAt')) {
    throw new Error('submit input has unknown fields')
  }
  if (typeof input.content !== 'string' || input.content.trim() === '') {
    throw new Error('content is required')
  }
  if (input.content.length > STAGE_ARTIFACT_MAX_CHARS) throw new Error('content is too long')
  if (input.expectedUpdatedAt !== undefined && typeof input.expectedUpdatedAt !== 'string') {
    throw new Error('expectedUpdatedAt is invalid')
  }
  return {
    content: input.content,
    ...(input.expectedUpdatedAt === undefined ? {} : { expectedUpdatedAt: input.expectedUpdatedAt }),
  }
}

/**
 * Validate one check payload; content is optional.
 *
 * @param input - decoded JSON payload from `loom_call_extension`.
 * @returns the admitted check request.
 * @throws Error when the payload carries unknown or malformed fields.
 */
export function parseCheckInput(input: unknown): CheckInput {
  if (input === undefined || input === null) return {}
  if (!isRecord(input)) throw new Error('check input must be an object')
  if (Object.keys(input).some((key) => key !== 'content')) throw new Error('check input has unknown fields')
  if (input.content !== undefined && typeof input.content !== 'string') throw new Error('content is invalid')
  return input.content === undefined ? {} : { content: input.content }
}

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
