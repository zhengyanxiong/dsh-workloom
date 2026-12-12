/**
 * Stable failures raised while reading or writing dev-flow preset personas.
 */
export type DevFlowPresetErrorCode =
  | 'devflow_preset_invalid'
  | 'devflow_preset_missing'
  | 'devflow_preset_readonly'
  | 'devflow_persona_invalid'
  | 'devflow_revision_conflict'
  | 'devflow_preset_failed'

/**
 * A store failure carrying a stable code so the Remote layer can keep it.
 */
export class DevFlowPresetError extends Error {
  /**
   * @param code - stable failure code.
   * @param message - explanation for the Settings page.
   */
  constructor(readonly code: DevFlowPresetErrorCode, message: string) {
    super(message)
    this.name = 'DevFlowPresetError'
  }
}
