/**
 * Development profile repository.
 *
 * One file owns profiles, their revision history and project bindings. Reads
 * validate every record, so a hand-edited file can never inject an invalid
 * stage contract into a prompt or a gate. The class is storage-only: prompt
 * formatting and stage transitions live elsewhere.
 */
import { readFileSync } from 'node:fs'
import type {
  DeleteDevBindingRequest, DeleteDevProfileRequest, DevProfile, DevProfileResult, DevProfileRevision,
  DevProfileSummary, DevProfileView, ProjectDevBindingSummary,
  ProjectDevBinding, ProjectDevBindingView, ResolvedDevPolicy, RestoreDevProfileRequest,
  SaveDevBindingRequest, SaveDevProfileRequest, StagePolicy,
} from '../../api/dev-profile.ts'
import { contentRevision } from '../../shared/stable-revision.ts'
import { resolveDevPolicy, type DevPolicyLayer } from '../../shared/dev-policy.ts'
import { stagePolicyFragment, type DevPolicyStageFragment } from '../../shared/dev-policy-fragments.ts'
import {
  BUILTIN_DEV_PROFILE, BUILTIN_DEV_PROFILE_ID, DEV_FLOW_STAGE_ORDER, SHIPPED_DEV_PROFILES,
  shippedDevProfile,
} from '../extensions/stage-policy-defaults.ts'
import { DevProfileError } from './dev-profile-errors.ts'
import { readProfileFile, writeProfileFile, type DevProfileFile } from './dev-profile-file.ts'
import { appendRevision, profileRevision, withRuleTimes } from './dev-profile-times.ts'
import { profileIdFrom, validateBindingInput, validateProfileInput } from './dev-profile-validate.ts'
import { implicitBinding, LEGACY_PROFILE_ID, profileIn, scopeOrder, summaryOf, usageOf } from './dev-profile-views.ts'
import type { DevProfileRepository } from './dev-profile-repository.ts'

function fragmentsOf(stages: Readonly<Record<string, StagePolicy>>): Record<string, DevPolicyStageFragment> {
  const fragments: Record<string, DevPolicyStageFragment> = {}
  for (const [stageId, policy] of Object.entries(stages)) fragments[stageId] = stagePolicyFragment(policy)
  return fragments
}

/** Read and write development profiles and their project bindings. */
export class DevProfileStore implements DevProfileRepository {
  /**
   * @param file - absolute path of the owner-only profile file.
   * @param legacyFile - optional stage-playbook file to import once.
   */
  constructor(private readonly file: string, private readonly legacyFile?: string | undefined) {}

  /** Every profile: shipped first, then user profiles. */
  list(): readonly DevProfileSummary[] {
    const file = readProfileFile(this.file)
    return [...SHIPPED_DEV_PROFILES, ...Object.values(file.profiles)].map(profile => summaryOf(profile, file))
  }

  /** Read one profile with its revision timeline. */
  view(id: string): DevProfileView {
    const file = readProfileFile(this.file)
    const profile = profileIn(file, id)
    if (profile === undefined) throw new DevProfileError('dev_profile_missing', `未知规范：${id}`)
    const shipped = shippedDevProfile(id) !== undefined
    return {
      profile,
      builtin: shipped,
      editable: !shipped,
      usedByProjects: usageOf(file, id),
      revisions: file.revisions[id] ?? [],
    }
  }

  /** Save one profile; an empty expected revision creates it. */
  save(request: SaveDevProfileRequest): DevProfileResult {
    const file = readProfileFile(this.file)
    if (request.id !== undefined && shippedDevProfile(request.id) !== undefined) {
      throw new DevProfileError('dev_profile_readonly', '内置规范只读，请复制为新规范')
    }
    const current = request.id === undefined ? undefined : profileIn(file, request.id)
    if (request.id !== undefined && current === undefined) {
      throw new DevProfileError('dev_profile_missing', `未知规范：${request.id}`)
    }
    if (request.expectedRevision !== (current?.revision ?? '')) {
      throw new DevProfileError('dev_profile_revision_conflict', '规范已被修改，请重新读取')
    }
    const admitted = validateProfileInput({
      name: request.name,
      description: request.description,
      scope: request.scope,
      ownerProjectId: request.ownerProjectId,
      stages: request.stages,
    })
    const now = new Date().toISOString()
    const taken = new Set([...SHIPPED_DEV_PROFILES.map(profile => profile.id), ...Object.keys(file.profiles)])
    const id = current?.id ?? profileIdFrom(admitted.name, taken)
    const draft: Omit<DevProfile, 'revision'> = {
      id,
      name: admitted.name,
      description: admitted.description,
      scope: admitted.scope,
      ...(admitted.ownerProjectId === undefined ? {} : { ownerProjectId: admitted.ownerProjectId }),
      stages: withRuleTimes(admitted.stages, current?.stages, now),
      createdAt: current?.createdAt ?? now,
      updatedAt: now,
    }
    const profile: DevProfile = { ...draft, revision: profileRevision(draft) }
    this.write({
      ...file,
      profiles: { ...file.profiles, [id]: profile },
      revisions: {
        ...file.revisions,
        [id]: appendRevision(file.revisions[id] ?? [], { revision: profile.revision, savedAt: now, profile }),
      },
    })
    return { view: this.view(id), revision: profile.revision, previousRevision: current?.revision ?? '' }
  }

  /** Delete one user profile; referenced profiles require unbinding first. */
  remove(request: DeleteDevProfileRequest): void {
    const file = readProfileFile(this.file)
    if (shippedDevProfile(request.id) !== undefined) {
      throw new DevProfileError('dev_profile_readonly', '内置规范不可删除')
    }
    const current = profileIn(file, request.id)
    if (current === undefined) throw new DevProfileError('dev_profile_missing', `未知规范：${request.id}`)
    if (current.revision !== request.expectedRevision) {
      throw new DevProfileError('dev_profile_revision_conflict', '规范已被修改，请重新读取')
    }
    if (usageOf(file, request.id) > 0) {
      throw new DevProfileError('dev_profile_in_use', '该规范仍被项目引用，请先解除绑定')
    }
    const profiles = { ...file.profiles }
    const revisions = { ...file.revisions }
    delete profiles[request.id]
    delete revisions[request.id]
    this.write({ ...file, profiles, revisions })
  }

  /** Read the revision timeline for one profile. */
  revisions(id: string): readonly DevProfileRevision[] {
    const file = readProfileFile(this.file)
    if (profileIn(file, id) === undefined) throw new DevProfileError('dev_profile_missing', `未知规范：${id}`)
    return file.revisions[id] ?? []
  }

  /** Restore one saved revision as the new head. */
  restore(request: RestoreDevProfileRequest): DevProfileResult {
    const view = this.view(request.id)
    if (!view.editable) throw new DevProfileError('dev_profile_readonly', '内置规范只读，请复制为新规范')
    if (view.profile.revision !== request.expectedRevision) {
      throw new DevProfileError('dev_profile_revision_conflict', '规范已被修改，请重新读取')
    }
    const target = view.revisions.find(entry => entry.revision === request.revision)
    if (target === undefined) throw new DevProfileError('dev_profile_missing', '该修订不在本地历史中')
    return this.save({
      id: request.id,
      name: target.profile.name,
      description: target.profile.description,
      scope: target.profile.scope,
      ...(target.profile.ownerProjectId === undefined ? {} : { ownerProjectId: target.profile.ownerProjectId }),
      stages: target.profile.stages,
      expectedRevision: view.profile.revision,
    })
  }

  /** Read one project binding and the policy it resolves to. */
  binding(projectId: string): ProjectDevBindingView {
    const file = readProfileFile(this.file)
    const stored = file.bindings[projectId]
    const binding = stored ?? implicitBinding(file, projectId)
    const profiles = binding.profileRefs.flatMap(ref => {
      const profile = profileIn(file, ref.profileId, ref.revision)
      return profile === undefined ? [] : [summaryOf(profile, file)]
    })
    return { projectId, binding, isDefault: stored === undefined, profiles, resolved: this.resolve(projectId) }
  }

  /** Save one project binding with its optimistic lock. */
  saveBinding(request: SaveDevBindingRequest): ProjectDevBindingView {
    const file = readProfileFile(this.file)
    const current = file.bindings[request.projectId] ?? implicitBinding(file, request.projectId)
    if (request.expectedRevision !== current.revision) {
      throw new DevProfileError('dev_profile_revision_conflict', '项目规范绑定已被修改，请重新读取')
    }
    const admitted = validateBindingInput(request)
    for (const ref of admitted.profileRefs) {
      if (profileIn(file, ref.profileId, ref.revision) === undefined) {
        throw new DevProfileError('dev_profile_missing', `未知规范引用：${ref.profileId}`)
      }
    }
    const binding: ProjectDevBinding = {
      projectId: request.projectId,
      profileRefs: admitted.profileRefs,
      ...(admitted.overrides === undefined ? {} : { overrides: admitted.overrides }),
      ...(admitted.conflictResolutions === undefined ? {} : { conflictResolutions: admitted.conflictResolutions }),
      revision: contentRevision({
        projectId: request.projectId,
        profileRefs: admitted.profileRefs,
        overrides: admitted.overrides,
        conflictResolutions: admitted.conflictResolutions,
      }),
      updatedAt: new Date().toISOString(),
    }
    this.write({ ...file, bindings: { ...file.bindings, [request.projectId]: binding } })
    return this.binding(request.projectId)
  }

  /** Read the binding overview for the requested projects. */
  bindings(projectIds: readonly string[]): readonly ProjectDevBindingSummary[] {
    const file = readProfileFile(this.file)
    return projectIds.map(projectId => {
      const stored = file.bindings[projectId]
      const binding = stored ?? implicitBinding(file, projectId)
      const resolved = this.resolveBinding(file, projectId, binding)
      return {
        projectId,
        profileRefs: binding.profileRefs.flatMap(ref => {
          const profile = profileIn(file, ref.profileId, ref.revision)
          return profile === undefined
            ? []
            : [{ profileId: profile.id, name: profile.name, revision: profile.revision }]
        }),
        isDefault: stored === undefined,
        revision: binding.revision,
        updatedAt: binding.updatedAt,
        conflictCount: resolved.conflicts.length,
        overriddenStages: Object.keys(binding.overrides ?? {}),
      }
    })
  }

  /** Remove one saved binding so the project falls back to the default. */
  removeBinding(request: DeleteDevBindingRequest): void {
    const file = readProfileFile(this.file)
    const current = file.bindings[request.projectId]
    if (current === undefined) throw new DevProfileError('dev_profile_missing', '该项目尚未绑定规范')
    if (current.revision !== request.expectedRevision) {
      throw new DevProfileError('dev_profile_revision_conflict', '项目规范绑定已被修改，请重新读取')
    }
    const bindings = { ...file.bindings }
    delete bindings[request.projectId]
    this.write({ ...file, bindings })
  }

  /** Resolve one project's effective policy. */
  resolve(projectId: string): ResolvedDevPolicy {
    const file = readProfileFile(this.file)
    return this.resolveBinding(file, projectId, file.bindings[projectId] ?? implicitBinding(file, projectId))
  }

  /** Resolve one binding against its file, without re-reading it per project. */
  private resolveBinding(
    file: DevProfileFile,
    projectId: string,
    binding: ProjectDevBinding,
  ): ResolvedDevPolicy {
    const layers: DevPolicyLayer[] = [{
      profileId: BUILTIN_DEV_PROFILE_ID,
      revision: BUILTIN_DEV_PROFILE.revision,
      scope: 0,
      order: 0,
      updatedAt: BUILTIN_DEV_PROFILE.updatedAt,
      stages: fragmentsOf(BUILTIN_DEV_PROFILE.stages),
    }]
    binding.profileRefs.forEach((ref, index) => {
      const profile = profileIn(file, ref.profileId, ref.revision)
      if (profile === undefined) return
      layers.push({
        profileId: profile.id,
        revision: profile.revision,
        scope: scopeOrder(profile.scope),
        order: index + 1,
        updatedAt: profile.updatedAt,
        stages: fragmentsOf(profile.stages),
      })
    })
    return resolveDevPolicy({
      projectId,
      layers,
      ...(binding.overrides === undefined ? {} : { overrides: binding.overrides }),
      ...(binding.conflictResolutions === undefined ? {} : { resolutions: binding.conflictResolutions }),
      stageIds: DEV_FLOW_STAGE_ORDER,
    })
  }

  /**
   * Import legacy global stage playbooks once.
   *
   * @returns true when a legacy profile was created by this call.
   */
  migrateLegacy(): boolean {
    const file = readProfileFile(this.file)
    if (file.legacyMigrated) return false
    const stages = this.readLegacyStages()
    const now = new Date().toISOString()
    const profiles = { ...file.profiles }
    if (stages !== undefined) {
      const draft: Omit<DevProfile, 'revision'> = {
        id: LEGACY_PROFILE_ID,
        name: '旧阶段手册（已迁移）',
        description: '由全局阶段手册迁移而来；确认后可复制为项目规范或删除。',
        scope: 'shared',
        stages: withRuleTimes(stages, undefined, now),
        createdAt: now,
        updatedAt: now,
      }
      profiles[LEGACY_PROFILE_ID] = { ...draft, revision: profileRevision(draft) }
    }
    this.write({ ...file, profiles, legacyMigrated: true })
    return stages !== undefined
  }

  private readLegacyStages(): Record<string, StagePolicy> | undefined {
    if (this.legacyFile === undefined) return undefined
    let raw: unknown
    try {
      raw = JSON.parse(readFileSync(this.legacyFile, 'utf8'))
    } catch {
      return undefined
    }
    if (typeof raw !== 'object' || raw === null) return undefined
    const playbooks = (raw as { playbooks?: unknown }).playbooks
    if (typeof playbooks !== 'object' || playbooks === null) return undefined
    const now = new Date().toISOString()
    const stages: Record<string, StagePolicy> = {}
    for (const stageId of DEV_FLOW_STAGE_ORDER) {
      const legacy = (playbooks as Record<string, unknown>)[stageId]
      const builtin = BUILTIN_DEV_PROFILE.stages[stageId]
      if (builtin === undefined || legacy === undefined) continue
      stages[stageId] = {
        ...builtin,
        playbook: { ...builtin.playbook, ...(typeof legacy === 'object' && legacy !== null ? legacy : {}) },
        updatedAt: now,
      }
    }
    return Object.keys(stages).length === 0 ? undefined : stages
  }

  private write(file: DevProfileFile): void {
    writeProfileFile(this.file, file)
  }
}
