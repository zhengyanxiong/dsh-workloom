/**
 * Read and write dev-flow preset personas through the DSH profile config editor.
 *
 * The preset declarations themselves are ordinary `@deepseek-ai/dsh-agent-preset`
 * rows. Persona edits are config overrides in the active profile patch, so this
 * module delegates the atomic write, HMR reconciliation and failure rollback to
 * `configEditor` instead of writing YAML itself.
 */
import { createHash } from 'node:crypto'
import type { DevFlowPersona, DevFlowPersonaResult, DevFlowVariantsView, RollbackDevFlowPersonaRequest, SaveDevFlowPersonaRequest } from '../../api/devflow-config.ts'
import { DevFlowPresetError } from './devflow-errors.ts'
import { DEV_FLOW_PRESET_ID, PRESET_PLUGIN, isRecord, parseDevFlowPersona, personaOf, withPersona } from './devflow-persona.ts'
import { REVISION_LIMIT, readRevisionFile, writeRevisionFile } from './devflow-revisions.ts'

export { DevFlowPresetError, type DevFlowPresetErrorCode } from './devflow-errors.ts'
export { PERSONA_TEXT_LIMIT, parseDevFlowPersona } from './devflow-persona.ts'

/** One Loader entry as the config editor addresses it. */
export interface ConfigEditorEntry {
  readonly options: {
    readonly id: string
    readonly name?: string | undefined
    readonly config?: unknown
  }
}

/**
 * The narrow `configEditor` surface this module uses.
 */
export interface ConfigEditorPort {
  entries(): readonly ConfigEditorEntry[]
  edit(
    entry: ConfigEditorEntry,
    change: (current: Record<string, unknown>, inherited: Record<string, unknown>) => Record<string, unknown>,
  ): Promise<void>
}

/**
 * The preset-registry metadata this module merges into the variant list.
 */
export interface PresetRegistryPort {
  readonly defaultId?: string | undefined
  list(): Promise<readonly {
    readonly id: string
    readonly name?: string | undefined
    readonly description?: string | undefined
    readonly order?: number | undefined
    readonly broken?: string | undefined
  }[]>
}

/** Stable JSON used only for content revisions. */
function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  if (isRecord(value)) {
    const keys = Object.keys(value).sort()
    return `{${keys.map(key => `${JSON.stringify(key)}:${stableJson(value[key])}`).join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

/** Content revision of one preset declaration. */
function revisionOf(config: Record<string, unknown>): string {
  return createHash('sha256').update(stableJson(config)).digest('hex').slice(0, 16)
}

/** One matched preset row with its parsed declaration. */
interface PresetEntry {
  readonly entry: ConfigEditorEntry
  readonly presetId: string
  readonly config: Record<string, unknown>
}

/** Candidate rows supplied by the config editor. */
function presetEntries(editor: ConfigEditorPort): PresetEntry[] {
  return editor.entries().flatMap((entry): PresetEntry[] => {
    if (entry.options.name !== PRESET_PLUGIN || !isRecord(entry.options.config)) return []
    const presetId = entry.options.config.id
    if (typeof presetId !== 'string' || !DEV_FLOW_PRESET_ID.test(presetId)) return []
    return [{ entry, presetId, config: entry.options.config }]
  })
}

/**
 * Variant catalog and persona writer over the active profile patch.
 */
export class DevFlowPresetStore {
  /**
   * @param editor - reads the profile config editor, when mounted.
   * @param registry - reads preset metadata and the registry default.
   * @param historyFile - owner-only JSON file holding revision snapshots.
   */
  constructor(
    private readonly editor: () => ConfigEditorPort | undefined,
    private readonly registry: () => PresetRegistryPort | undefined,
    private readonly historyFile: string,
  ) {}

  /** Read every dev-flow preset, its persona, revision and history. */
  async view(): Promise<DevFlowVariantsView> {
    const editor = this.editor()
    const registry = this.registry()
    const history = readRevisionFile(this.historyFile)
    const metadata = new Map<string, { name?: string | undefined; description?: string | undefined; broken?: string | undefined }>()
    let defaultId: string | undefined
    if (registry !== undefined) {
      defaultId = registry.defaultId
      for (const row of await registry.list()) metadata.set(row.id, row)
    }
    if (editor === undefined) {
      const variants = [...metadata.entries()]
        .filter(([presetId]) => DEV_FLOW_PRESET_ID.test(presetId))
        .map(([presetId, row]) => ({
          presetId,
          rowId: presetId,
          name: row.name ?? presetId,
          ...(row.description === undefined ? {} : { description: row.description }),
          isDefault: presetId === defaultId,
          editable: false,
          ...(row.broken === undefined ? {} : { broken: row.broken }),
          revisions: history.presets[presetId] ?? [],
        }))
      return {
        variants,
        writable: false,
        reason: 'the profile config editor is not mounted; persona stays read-only',
      }
    }
    const variants = presetEntries(editor).map(({ entry, presetId, config }) => {
      const row = metadata.get(presetId)
      const presetName = typeof config.name === 'string' ? config.name : undefined
      const description = row?.description ?? (typeof config.description === 'string' ? config.description : undefined)
      const persona = personaOf(config)
      return {
        presetId,
        rowId: entry.options.id,
        name: row?.name ?? presetName ?? presetId,
        ...(description === undefined ? {} : { description }),
        isDefault: presetId === defaultId,
        ...(persona === undefined ? {} : { persona }),
        revision: revisionOf(config),
        editable: persona !== undefined,
        ...(row?.broken === undefined ? {} : { broken: row.broken }),
        revisions: history.presets[presetId] ?? [],
      }
    })
    return { variants, writable: true }
  }

  /**
   * Save one persona through the config editor.
   *
   * @param request - preset, expected revision and persona.
   * @returns the updated variant and the revision written.
   */
  async save(request: SaveDevFlowPersonaRequest): Promise<DevFlowPersonaResult> {
    const persona = parseDevFlowPersona(request.persona)
    return this.write(request.presetId, request.expectedRevision, persona)
  }

  /**
   * Restore a persona snapshot from the revision timeline.
   *
   * @param request - preset, expected current revision and target snapshot.
   * @returns the updated variant and the revision written.
   */
  async rollback(request: RollbackDevFlowPersonaRequest): Promise<DevFlowPersonaResult> {
    const history = readRevisionFile(this.historyFile)
    const target = (history.presets[request.presetId] ?? []).find(entry => entry.revision === request.revision)
    if (target === undefined) {
      throw new DevFlowPresetError('devflow_revision_conflict', 'the requested revision is not in the local timeline')
    }
    return this.write(request.presetId, request.expectedRevision, target.persona)
  }

  private async write(presetId: string, expectedRevision: string, persona: DevFlowPersona): Promise<DevFlowPersonaResult> {
    if (!DEV_FLOW_PRESET_ID.test(presetId)) {
      throw new DevFlowPresetError('devflow_preset_invalid', 'unknown dev-flow preset id')
    }
    const editor = this.editor()
    if (editor === undefined) {
      throw new DevFlowPresetError('devflow_preset_readonly', 'the profile config editor is not mounted')
    }
    const target = presetEntries(editor).find(candidate => candidate.presetId === presetId)
    if (target === undefined) {
      throw new DevFlowPresetError('devflow_preset_missing', `preset ${presetId} is not declared in this profile`)
    }
    const previousRevision = revisionOf(target.config)
    const previousPersona = personaOf(target.config)
    if (previousRevision !== expectedRevision) {
      throw new DevFlowPresetError('devflow_revision_conflict', 'the preset changed since this page loaded; reload and try again')
    }
    try {
      await editor.edit(target.entry, current => withPersona(current, persona))
    } catch (error) {
      if (error instanceof DevFlowPresetError) throw error
      throw new DevFlowPresetError('devflow_preset_failed', error instanceof Error ? error.message : String(error))
    }
    const next = presetEntries(editor).find(candidate => candidate.presetId === presetId)
    if (next === undefined) {
      throw new DevFlowPresetError('devflow_preset_failed', 'the preset disappeared after the profile reload')
    }
    const revision = revisionOf(next.config)
    const history = readRevisionFile(this.historyFile)
    const entries = history.presets[presetId] ?? []
    const savedAt = new Date().toISOString()
    const snapshots = [
      { revision, savedAt, persona },
      ...(previousPersona === undefined || previousRevision === revision
        ? []
        : [{ revision: previousRevision, savedAt, persona: previousPersona }]),
      ...entries,
    ]
    const seen = new Set<string>()
    history.presets[presetId] = snapshots.filter(entry => {
      if (seen.has(entry.revision)) return false
      seen.add(entry.revision)
      return true
    }).slice(0, REVISION_LIMIT)
    writeRevisionFile(this.historyFile, history)
    const view = await this.view()
    const variant = view.variants.find(candidate => candidate.presetId === presetId)
    if (variant === undefined) {
      throw new DevFlowPresetError('devflow_preset_failed', 'the preset is missing from the refreshed catalog')
    }
    return { variant, revision, previousRevision, restarting: false }
  }
}
