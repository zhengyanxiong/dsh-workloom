/**
 * Storage seam for development profiles.
 *
 * The Host only depends on this interface; the shipped implementation is an
 * owner-only JSON file beside the catalog. A future SQLite repository replaces
 * the implementation without touching prompt injection, gate checks or the
 * Settings page.
 */
import type {
  DeleteDevProfileRequest, DevProfileResult, DevProfileRevision, DevProfileSummary, DevProfileView,
  ProjectDevBindingView, ResolvedDevPolicy, RestoreDevProfileRequest, SaveDevBindingRequest,
  SaveDevProfileRequest,
} from '../../api/dev-profile.ts'

/** Read and write profiles, their revisions and project bindings. */
export interface DevProfileRepository {
  /** Every profile: shipped first, then user profiles. */
  list(): readonly DevProfileSummary[]
  /** One profile with its revision timeline. */
  view(id: string): DevProfileView
  /** Create (empty expected revision) or update one profile. */
  save(request: SaveDevProfileRequest): DevProfileResult
  /** Delete one user profile that no binding references. */
  remove(request: DeleteDevProfileRequest): void
  /** Revision timeline for one profile. */
  revisions(id: string): readonly DevProfileRevision[]
  /** Restore one saved revision as the new head. */
  restore(request: RestoreDevProfileRequest): DevProfileResult
  /** One project binding plus the policy it resolves to. */
  binding(projectId: string): ProjectDevBindingView
  /** Replace one project binding. */
  saveBinding(request: SaveDevBindingRequest): ProjectDevBindingView
  /** Resolve one project's effective policy. */
  resolve(projectId: string): ResolvedDevPolicy
}
