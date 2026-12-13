/**
 * Owner-only revision history for dev-flow preset personas.
 *
 * The profile patch is the source of truth; this file only keeps recent
 * snapshots so the Settings page can show and restore earlier personas.
 */
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { DevFlowPersona, DevFlowRevision } from '../../api/devflow-config.ts'
import { DEV_FLOW_PRESET_ID, isRecord, parseDevFlowPersona } from './devflow-persona.ts'

/** Revisions kept per preset for the timeline. */
export const REVISION_LIMIT = 20

/** Persisted revision history; only this module reads it. */
export interface RevisionFile {
  version: 1
  presets: Record<string, DevFlowRevision[]>
}

/** An empty history document. */
export function emptyRevisionFile(): RevisionFile {
  return { version: 1, presets: {} }
}

/**
 * Read the revision file, dropping malformed rows instead of failing startup.
 *
 * @param file - absolute path of the history JSON file.
 * @returns a usable history document.
 */
export function readRevisionFile(file: string): RevisionFile {
  try {
    const raw: unknown = JSON.parse(readFileSync(file, 'utf8'))
    if (!isRecord(raw) || raw.version !== 1 || !isRecord(raw.presets)) return emptyRevisionFile()
    const presets: Record<string, DevFlowRevision[]> = {}
    for (const [presetId, entries] of Object.entries(raw.presets)) {
      if (!DEV_FLOW_PRESET_ID.test(presetId) || !Array.isArray(entries)) continue
      presets[presetId] = entries.flatMap((entry): DevFlowRevision[] => {
        if (!isRecord(entry) || typeof entry.revision !== 'string' || typeof entry.savedAt !== 'string' || !isRecord(entry.persona)) return []
        try {
          return [{ revision: entry.revision, savedAt: entry.savedAt, persona: parseDevFlowPersona(entry.persona as unknown as DevFlowPersona) }]
        } catch {
          return []
        }
      }).slice(0, REVISION_LIMIT)
    }
    return { version: 1, presets }
  } catch {
    return emptyRevisionFile()
  }
}

/**
 * Write the revision history atomically with owner-only permissions.
 *
 * @param file - absolute path of the history JSON file.
 * @param value - history document to persist.
 */
export function writeRevisionFile(file: string, value: RevisionFile): void {
  mkdirSync(dirname(file), { recursive: true })
  const temporary = `${file}.tmp`
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  renameSync(temporary, file)
  chmodSync(file, 0o600)
}
