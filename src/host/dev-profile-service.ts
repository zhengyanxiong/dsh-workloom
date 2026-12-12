/**
 * Remote owner for reusable development profiles and project bindings.
 *
 * Mounted beside `loomDevFlow` so profile edits keep their own namespace: the
 * profile surface can grow (binding, resolve, revisions) without turning the
 * preset service into a catch-all.
 */
import { Context } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type {
  DeleteDevBindingRequest, DeleteDevProfileRequest, DevProfileResult, DevProfileRevision,
  DevProfileSummary, DevProfileView, ProjectDevBindingSummary, ProjectDevBindingView,
  ResolvedDevPolicy, RestoreDevProfileRequest, SaveDevBindingRequest, SaveDevProfileRequest,
} from '../types.ts'
import { DevProfileError } from './service/dev-profile-errors.ts'
import { DevProfileStore } from './service/dev-profile-store.ts'
import { serviceError } from './service/errors.ts'

/** Development profile service configuration. */
export interface Config {
  /** Owner-only JSON file holding profiles, revisions and bindings. */
  readonly file: string
  /** Legacy stage-playbook file imported once. */
  readonly legacyPlaybookFile: string
}

/** Runtime schema for the service configuration. */
export const configSchema: Schema<Config> = Schema.object({
  file: Schema.string().required(),
  legacyPlaybookFile: Schema.string(),
})

/**
 * Map a store failure to a stable Remote error while preserving its code.
 *
 * @param error - store failure or an unexpected error.
 * @returns the error the Remote carrier reports.
 */
function remoteError(error: unknown): Error {
  if (error instanceof DevProfileError) return serviceError(error.code, error.message)
  return serviceError('dev_profile_failed', error instanceof Error ? error.message : String(error))
}

/** Development profile library and project bindings. */
export default class DevProfileService extends TypertRemoteService {
  static Config = configSchema
  private readonly store: DevProfileStore

  /**
   * @param ctx - Host context owning the Remote invocation.
   * @param config - owner-only profile file and optional legacy playbook file.
   */
  constructor(ctx: Context, config: Config) {
    super(ctx, 'loomDevProfiles')
    this.store = new DevProfileStore(config.file, config.legacyPlaybookFile)
  }

  /**
   * Read the whole profile library.
   *
   * @returns one summary per shipped or user profile.
   */
  @Remote
  async profiles(): Promise<readonly DevProfileSummary[]> {
    if (this.ctx.invocation?.peer.principal.kind !== 'owner') throw serviceError('owner_required')
    return this.store.list()
  }

  /**
   * Read one profile with its revision timeline.
   *
   * @param id - profile identity.
   * @returns the profile, its usage count and revisions.
   */
  @Remote
  async profile(id: string): Promise<DevProfileView> {
    if (this.ctx.invocation?.peer.principal.kind !== 'owner') throw serviceError('owner_required')
    try {
      return this.store.view(id)
    } catch (error) {
      throw remoteError(error)
    }
  }

  /**
   * Create or update one profile.
   *
   * @param request - profile fields and the expected revision.
   * @returns the refreshed view and written revision.
   */
  @Remote
  async saveProfile(request: SaveDevProfileRequest): Promise<DevProfileResult> {
    if (this.ctx.invocation?.peer.principal.kind !== 'owner') throw serviceError('owner_required')
    try {
      return this.store.save(request)
    } catch (error) {
      throw remoteError(error)
    }
  }

  /**
   * Delete one user profile.
   *
   * @param request - profile identity and expected revision.
   */
  @Remote
  async deleteProfile(request: DeleteDevProfileRequest): Promise<void> {
    if (this.ctx.invocation?.peer.principal.kind !== 'owner') throw serviceError('owner_required')
    try {
      this.store.remove(request)
    } catch (error) {
      throw remoteError(error)
    }
  }

  /**
   * Read one profile's revision timeline.
   *
   * @param id - profile identity.
   * @returns saved revisions, newest first.
   */
  @Remote
  async profileRevisions(id: string): Promise<readonly DevProfileRevision[]> {
    if (this.ctx.invocation?.peer.principal.kind !== 'owner') throw serviceError('owner_required')
    try {
      return this.store.revisions(id)
    } catch (error) {
      throw remoteError(error)
    }
  }

  /**
   * Restore one saved profile revision.
   *
   * @param request - profile, expected revision and target revision.
   * @returns the refreshed view and written revision.
   */
  @Remote
  async restoreProfile(request: RestoreDevProfileRequest): Promise<DevProfileResult> {
    if (this.ctx.invocation?.peer.principal.kind !== 'owner') throw serviceError('owner_required')
    try {
      return this.store.restore(request)
    } catch (error) {
      throw remoteError(error)
    }
  }

  /**
   * Read one project binding and the policy it resolves to.
   *
   * @param projectId - project identity.
   * @returns the binding, referenced profiles and resolved policy.
   */
  @Remote
  async binding(projectId: string): Promise<ProjectDevBindingView> {
    if (this.ctx.invocation?.peer.principal.kind !== 'owner') throw serviceError('owner_required')
    return this.store.binding(projectId)
  }

  /**
   * Save one project binding.
   *
   * @param request - refs, overrides, resolutions and expected revision.
   * @returns the refreshed binding view.
   */
  @Remote
  async saveBinding(request: SaveDevBindingRequest): Promise<ProjectDevBindingView> {
    if (this.ctx.invocation?.peer.principal.kind !== 'owner') throw serviceError('owner_required')
    try {
      return this.store.saveBinding(request)
    } catch (error) {
      throw remoteError(error)
    }
  }

  /**
   * Read the binding overview for the requested projects.
   *
   * @param projectIds - projects the Settings page is showing.
   * @returns one row per project, including whether it uses the default.
   */
  @Remote
  async bindings(projectIds: readonly string[]): Promise<readonly ProjectDevBindingSummary[]> {
    if (this.ctx.invocation?.peer.principal.kind !== 'owner') throw serviceError('owner_required')
    if (!Array.isArray(projectIds) || projectIds.length > 200) throw serviceError('dev_profile_invalid')
    return this.store.bindings(projectIds)
  }

  /**
   * Remove one project binding.
   *
   * @param request - project identity and expected revision.
   */
  @Remote
  async deleteBinding(request: DeleteDevBindingRequest): Promise<void> {
    if (this.ctx.invocation?.peer.principal.kind !== 'owner') throw serviceError('owner_required')
    try {
      this.store.removeBinding(request)
    } catch (error) {
      throw remoteError(error)
    }
  }

  /**
   * Resolve one project's effective policy.
   *
   * @param projectId - project identity.
   * @returns the resolved policy, including unresolved conflicts.
   */
  @Remote
  async resolve(projectId: string): Promise<ResolvedDevPolicy> {
    if (this.ctx.invocation?.peer.principal.kind !== 'owner') throw serviceError('owner_required')
    return this.store.resolve(projectId)
  }
}
