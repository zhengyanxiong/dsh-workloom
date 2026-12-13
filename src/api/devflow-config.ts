/**
 * Dev-flow preset variant and persona configuration.
 *
 * Persona text belongs to `@deepseek-ai/dsh-persona` inside one preset row.
 * Workloom exposes a narrow read/write surface over the active profile patch;
 * it never re-implements the persona plugin or the preset registry.
 */

/**
 * One preset's persona, matching the four fields of `@deepseek-ai/dsh-persona`.
 */
export interface DevFlowPersona {
  readonly prefix: string
  readonly suffix: string
  readonly complete: boolean
  readonly includeRuntimeContext: boolean
}

/**
 * One revision kept for the revision timeline and rollback.
 */
export interface DevFlowRevision {
  /** Content revision of the preset row at the time of the save. */
  readonly revision: string
  /** ISO timestamp written by the Host. */
  readonly savedAt: string
  readonly persona: DevFlowPersona
}

/**
 * One shipped dev-flow preset variant.
 */
export interface DevFlowVariant {
  /** Preset identity stored on projects, tasks and sessions. */
  readonly presetId: string
  /** Loader row id owning the declaration. */
  readonly rowId: string
  readonly name: string
  readonly description?: string
  /** Whether the agent-preset registry selects this variant by default. */
  readonly isDefault: boolean
  /** Persona text; absent when the Host cannot inspect the declaration. */
  readonly persona?: DevFlowPersona
  /** Content revision of the preset row; absent when it cannot be inspected. */
  readonly revision?: string
  /** Whether this Host can write the persona to the profile patch. */
  readonly editable: boolean
  /** Why the preset cannot compose a session; absent when it can. */
  readonly broken?: string
  /** Recent saves, newest first. */
  readonly revisions: readonly DevFlowRevision[]
}

/**
 * Result of reading the variant catalog.
 */
export interface DevFlowVariantsView {
  readonly variants: readonly DevFlowVariant[]
  /**
   * Whether persona writes are available. False means the Host is missing the
   * profile config editor, so the page stays read-only instead of pretending.
   */
  readonly writable: boolean
  readonly reason?: string
}

/**
 * Save one persona over the current preset declaration.
 */
export interface SaveDevFlowPersonaRequest {
  readonly presetId: string
  /** Revision the editor started from; a mismatch is rejected. */
  readonly expectedRevision: string
  readonly persona: DevFlowPersona
}

/**
 * Restore one persona revision from the timeline.
 */
export interface RollbackDevFlowPersonaRequest {
  readonly presetId: string
  /** Revision the editor started from; a mismatch is rejected. */
  readonly expectedRevision: string
  /** Revision from {@link DevFlowRevision} to restore. */
  readonly revision: string
}

/**
 * One successful persona write.
 */
export interface DevFlowPersonaResult {
  readonly variant: DevFlowVariant
  readonly revision: string
  /** Revision that was current before this write. */
  readonly previousRevision: string
  /** The Host never needs a restart: the config editor reconciles the profile. */
  readonly restarting: boolean
}
