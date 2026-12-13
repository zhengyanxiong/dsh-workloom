/**
 * Read-only projections over one development-profile file.
 *
 * Kept apart from the write repository so listing, usage counts and the
 * implicit migration binding stay small and easy to test with a fixture file.
 */
import type {
  DevProfile, DevProfileRef, DevProfileScope, DevProfileSummary, ProjectDevBinding,
} from '../../api/dev-profile.ts'
import { contentRevision } from '../../shared/stable-revision.ts'
import { DEV_FLOW_STAGE_ORDER, shippedDevProfile } from '../extensions/stage-policy-defaults.ts'
import type { DevProfileFile } from './dev-profile-file.ts'

/** Profile id created when legacy global stage playbooks are imported. */
export const LEGACY_PROFILE_ID = 'legacy-custom'

/** Map a profile scope to its resolution precedence. */
export function scopeOrder(scope: DevProfileScope): number {
  return scope === 'project' ? 2 : scope === 'shared' ? 1 : 0
}

/**
 * Read one profile, preferring the shipped declaration for builtin ids.
 *
 * @param file - parsed profile file.
 * @param id - profile identity.
 * @param revision - optional pinned revision for a user profile.
 * @returns the profile, or undefined when it does not exist.
 */
export function profileIn(file: DevProfileFile, id: string, revision?: string): DevProfile | undefined {
  const shipped = shippedDevProfile(id)
  if (shipped !== undefined) return shipped
  const current = file.profiles[id]
  if (current === undefined || revision === undefined || revision === '') return current
  return file.revisions[id]?.find(entry => entry.revision === revision)?.profile ?? current
}

/** Number of stored bindings that reference one profile. */
export function usageOf(file: DevProfileFile, id: string): number {
  return Object.values(file.bindings).filter(binding =>
    binding.profileRefs.some(ref => ref.profileId === id)).length
}

/** Library row for one profile. */
export function summaryOf(profile: DevProfile, file: DevProfileFile): DevProfileSummary {
  const shipped = shippedDevProfile(profile.id) !== undefined
  return {
    id: profile.id,
    name: profile.name,
    description: profile.description,
    scope: profile.scope,
    ...(profile.ownerProjectId === undefined ? {} : { ownerProjectId: profile.ownerProjectId }),
    revision: profile.revision,
    stageIds: DEV_FLOW_STAGE_ORDER.filter(stageId => profile.stages[stageId] !== undefined),
    usedByProjects: usageOf(file, profile.id),
    updatedAt: profile.updatedAt,
    editable: !shipped,
  }
}

/**
 * Binding a project uses before it saves one explicitly.
 *
 * Projects created before profiles existed ran on the global stage playbooks.
 * When those were migrated, the implicit binding keeps applying them until the
 * user binds the project explicitly.
 *
 * @param file - parsed profile file.
 * @param projectId - project identity.
 * @returns a stable default binding.
 */
export function implicitBinding(file: DevProfileFile, projectId: string): ProjectDevBinding {
  const legacy = file.profiles[LEGACY_PROFILE_ID]
  const profileRefs: DevProfileRef[] = legacy === undefined
    ? []
    : [{ profileId: LEGACY_PROFILE_ID, revision: legacy.revision }]
  return {
    projectId,
    profileRefs,
    revision: contentRevision({ projectId, profileRefs, overrides: undefined }),
    updatedAt: '1970-01-01T00:00:00.000Z',
  }
}
