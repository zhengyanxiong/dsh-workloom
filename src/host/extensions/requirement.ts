/**
 * Built-in requirement stage.
 *
 * It shares the submit/list/check contract with the other stages; the
 * requirement output contract and its acceptance evidence come from the
 * resolved project policy, not from a stage-local section list.
 */
import { createStageExtension } from './stage-extension.ts'

/** Stable extension identity used by task flows and the preset skill. */
export const REQUIREMENT_EXTENSION_ID = 'requirement'

/**
 * Build the built-in requirement extension definition.
 *
 * @returns the definition registered with the Loom extension host at startup.
 */
export function createRequirementExtension() {
  return createStageExtension(REQUIREMENT_EXTENSION_ID)
}
