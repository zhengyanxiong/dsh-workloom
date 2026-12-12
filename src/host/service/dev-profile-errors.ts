/**
 * Stable failures raised while reading or writing development profiles.
 */
export type DevProfileErrorCode =
  | 'dev_profile_invalid'
  | 'dev_profile_missing'
  | 'dev_profile_revision_conflict'
  | 'dev_profile_in_use'
  | 'dev_profile_readonly'
  | 'dev_profile_split'
  | 'dev_profile_failed'

/** A profile failure carrying a stable code for the Remote layer. */
export class DevProfileError extends Error {
  /**
   * @param code - stable failure code.
   * @param message - explanation for the Settings page.
   */
  constructor(readonly code: DevProfileErrorCode, message: string) {
    super(message)
    this.name = 'DevProfileError'
  }
}
