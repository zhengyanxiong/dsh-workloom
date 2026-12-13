/**
 * Owner-only persistence format for development profiles.
 *
 * Profiles, their revision history and project bindings live in one JSON file
 * beside the Loom catalog. The shape mirrors the future SQLite tables (profile,
 * profile revision, binding, binding override) so a repository swap can keep
 * the same semantics.
 */
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { DevProfile, DevProfileRevision, ProjectDevBinding, StagePolicy } from '../../api/dev-profile.ts'
import { DEV_FLOW_STAGE_ORDER } from '../extensions/stage-policy-defaults.ts'
import { validateBindingInput, validateStagePolicy } from './dev-profile-validate.ts'

/** One persisted profile file. */
export interface DevProfileFile {
  readonly version: 1
  readonly profiles: Record<string, DevProfile>
  readonly revisions: Record<string, DevProfileRevision[]>
  readonly bindings: Record<string, ProjectDevBinding>
  /** Whether legacy stage playbooks were already imported. */
  readonly legacyMigrated: boolean
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** Empty file used when nothing was persisted yet. */
export function emptyProfileFile(): DevProfileFile {
  return { version: 1, profiles: {}, revisions: {}, bindings: {}, legacyMigrated: false }
}

function readProfile(value: unknown): DevProfile | undefined {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.name !== 'string') return undefined
  const scope = value.scope
  if (scope !== 'builtin' && scope !== 'shared' && scope !== 'project') return undefined
  if (!isRecord(value.stages)) return undefined
  const stages: Record<string, StagePolicy> = {}
  for (const stageId of DEV_FLOW_STAGE_ORDER) {
    const stage = value.stages[stageId]
    if (stage === undefined) continue
    try {
      stages[stageId] = validateStagePolicy(stage, stageId)
    } catch {
      return undefined
    }
  }
  if (Object.keys(stages).length === 0) return undefined
  return {
    id: value.id,
    name: value.name,
    description: typeof value.description === 'string' ? value.description : '',
    scope,
    ...(typeof value.ownerProjectId === 'string' ? { ownerProjectId: value.ownerProjectId } : {}),
    revision: typeof value.revision === 'string' ? value.revision : '',
    stages,
    createdAt: typeof value.createdAt === 'string' ? value.createdAt : new Date().toISOString(),
    updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : new Date().toISOString(),
  }
}

function readRevision(value: unknown): DevProfileRevision | undefined {
  if (!isRecord(value) || typeof value.revision !== 'string' || typeof value.savedAt !== 'string') return undefined
  const profile = readProfile(value.profile)
  return profile === undefined ? undefined : { revision: value.revision, savedAt: value.savedAt, profile }
}

function readBinding(projectId: string, value: unknown): ProjectDevBinding | undefined {
  if (!isRecord(value)) return undefined
  try {
    const admitted = validateBindingInput({
      profileRefs: value.profileRefs,
      overrides: value.overrides,
      conflictResolutions: value.conflictResolutions,
    })
    return {
      projectId,
      ...admitted,
      revision: typeof value.revision === 'string' ? value.revision : '',
      updatedAt: typeof value.updatedAt === 'string' ? value.updatedAt : new Date().toISOString(),
    }
  } catch {
    return undefined
  }
}

/**
 * Read and validate one profile file.
 *
 * @param file - absolute path of the owner-only JSON file.
 * @returns the parsed file; malformed entries are dropped, never overwritten.
 */
export function readProfileFile(file: string): DevProfileFile {
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return emptyProfileFile()
  }
  if (!isRecord(raw) || raw.version !== 1) return emptyProfileFile()
  const profiles: Record<string, DevProfile> = {}
  if (isRecord(raw.profiles)) {
    for (const [id, value] of Object.entries(raw.profiles)) {
      const profile = readProfile(value)
      if (profile !== undefined && profile.id === id) profiles[id] = profile
    }
  }
  const revisions: Record<string, DevProfileRevision[]> = {}
  if (isRecord(raw.revisions)) {
    for (const [id, entries] of Object.entries(raw.revisions)) {
      if (!Array.isArray(entries) || profiles[id] === undefined) continue
      revisions[id] = entries.flatMap(entry => {
        const revision = readRevision(entry)
        return revision === undefined ? [] : [revision]
      }).slice(0, 20)
    }
  }
  const bindings: Record<string, ProjectDevBinding> = {}
  if (isRecord(raw.bindings)) {
    for (const [projectId, value] of Object.entries(raw.bindings)) {
      const binding = readBinding(projectId, value)
      if (binding !== undefined) bindings[projectId] = binding
    }
  }
  return { version: 1, profiles, revisions, bindings, legacyMigrated: raw.legacyMigrated === true }
}

/**
 * Atomically replace one profile file with owner-only permissions.
 *
 * @param file - absolute target path.
 * @param value - file to persist.
 */
export function writeProfileFile(file: string, value: DevProfileFile): void {
  mkdirSync(dirname(file), { recursive: true })
  const temporary = `${file}.tmp`
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  renameSync(temporary, file)
  chmodSync(file, 0o600)
}
