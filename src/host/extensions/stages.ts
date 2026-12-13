/**
 * Built-in design, code, test, accept and delivery stage extensions.
 *
 * Their behaviour is shared: each registers submit/list/check and delegates the
 * contract to the resolved project policy. The test stage still executes through
 * the Ouroboros capability; it does not duplicate the provider.
 */
import { createStageExtension } from './stage-extension.ts'

/** Non-requirement stage ids, in flow order. */
export const ADDITIONAL_STAGE_IDS = ['design', 'code', 'test', 'accept', 'delivery'] as const

/**
 * Build the five non-requirement stage definitions.
 *
 * @returns the definitions registered with the Loom extension host.
 */
export function createAdditionalStageExtensions() {
  return ADDITIONAL_STAGE_IDS.map(createStageExtension)
}
