/**
 * Shared boundary validation for stage artifact submissions.
 */
import { STAGE_ARTIFACT_MAX_CHARS } from '../../api/extensions.ts'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** One stage artifact submission. */
export interface SubmitInput {
  readonly content: string
  readonly expectedUpdatedAt?: string | undefined
}

/** One stage check request; omitted content reads the latest artifact. */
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
 * Validate an empty profile config object.
 *
 * @param value - profile config supplied by the bundle patch.
 * @returns the admitted empty config.
 * @throws Error when the config carries any field.
 */
export function validateEmptyProfileConfig(value: unknown): Record<string, never> {
  if (typeof value !== 'object' || value === null || Object.keys(value).length > 0) {
    throw new Error('stage profile config must be empty')
  }
  return {}
}
