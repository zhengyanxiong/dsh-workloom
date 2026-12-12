/**
 * Layered dev-policy resolution.
 *
 * A project combines the shipped default, every referenced profile and its own
 * overrides. The more specific layer normally wins; when a broader layer edited
 * the same rule later, resolution refuses to guess and reports a conflict for a
 * human to decide. This module is pure so the algorithm is testable without a
 * Host, a catalog or a filesystem.
 */
import type {
  PolicyConflict, PolicyConflictResolution, PolicyValue, ResolvedDevPolicy, StagePolicy,
  StagePolicyCommands, StagePolicyOverride, StagePolicyRuleKind,
} from '../api/dev-profile.ts'
import type { StagePlaybookOutput } from '../api/stage-playbook.ts'
import type { GateCheck } from '../domain/flow.ts'
import { contentRevision } from './stable-revision.ts'
import { overrideFragment, stagePolicyFromFragment, type DevPolicyStageFragment } from './dev-policy-fragments.ts'
import {
  itemCandidates, newerThan, orderedIds, pick, ruleTime, uniqueValues,
  type PickContext, type Picked, type StageSource,
} from './dev-policy-rules.ts'

/** One profile as a resolution layer; `scope` grows with specificity. */
export interface DevPolicyLayer {
  readonly profileId: string
  readonly revision: string
  readonly scope: number
  readonly order: number
  readonly updatedAt: string
  /** Rule fragments, so a layer only claims the fields it actually defines. */
  readonly stages: Readonly<Record<string, DevPolicyStageFragment>>
}

/** Everything one project contributes to its resolved policy. */
export interface ResolveDevPolicyInput {
  readonly projectId: string
  /** Layers in ascending precedence order (shipped default first). */
  readonly layers: readonly DevPolicyLayer[]
  readonly overrides?: Readonly<Record<string, StagePolicyOverride>> | undefined
  readonly resolutions?: readonly PolicyConflictResolution[] | undefined
  /** Stage ids to include even when no layer defines them. */
  readonly stageIds?: readonly string[] | undefined
}

const COMMAND_KEYS = ['lint', 'typecheck', 'test', 'smoke'] as const

function assemble(input: {
  readonly stageId: string
  readonly sources: readonly StageSource[]
  readonly resolutions: readonly PolicyConflictResolution[]
}): { policy: StagePolicy; conflicts: PolicyConflict[] } {
  const { stageId, sources, resolutions } = input
  const conflicts: PolicyConflict[] = []
  let updatedAt = ''
  const track = (at: string): void => {
    if (at !== '' && (updatedAt === '' || newerThan(at, updatedAt))) updatedAt = at
  }
  const context = (kind: StagePolicyRuleKind, ruleId?: string): PickContext => ({
    stageId, kind, ...(ruleId === undefined ? {} : { ruleId }), resolutions,
  })
  const settle = <T extends PolicyValue>(picked: Picked<T>): T | undefined => {
    if (picked.conflict !== undefined) conflicts.push(picked.conflict)
    track(picked.at)
    return picked.value
  }
  const field = <T extends PolicyValue>(
    kind: StagePolicyRuleKind,
    ruleId: string | undefined,
    read: (fragment: DevPolicyStageFragment) => T | undefined,
  ): T | undefined => settle(pick(sources.flatMap(source => {
    const value = read(source.fragment)
    return value === undefined ? [] : [{ source, updatedAt: ruleTime(source, kind), value }]
  }), context(kind, ruleId)))
  const items = <T extends PolicyValue>(
    kind: 'output' | 'check',
    read: (fragment: DevPolicyStageFragment) => readonly T[] | undefined,
    idOf: (item: T) => string,
  ): T[] => {
    const values: T[] = []
    for (const id of orderedIds(sources, read, idOf)) {
      const value = settle(pick(itemCandidates(sources, kind, read, idOf, id), context(kind, id)))
      if (value !== undefined) values.push(value)
    }
    return values
  }
  const texts = (
    kind: 'doneCriterion' | 'input' | 'reference' | 'example',
    read: (fragment: DevPolicyStageFragment) => readonly string[] | undefined,
  ): string[] => {
    const values = uniqueValues(sources.flatMap(source => read(source.fragment) ?? []))
    for (const source of sources) {
      if ((read(source.fragment) ?? []).length > 0) track(ruleTime(source, kind))
    }
    return values
  }

  const commands: StagePolicyCommands = {}
  for (const key of COMMAND_KEYS) {
    const value = field('command', key, fragment => fragment.commands?.[key])
    if (value !== undefined) Object.assign(commands, { [key]: value })
  }
  const requireRealRun = field('ouroboros', 'requireRealRun', fragment => fragment.ouroboros?.requireRealRun)
  const envId = field('ouroboros', 'envId', fragment => fragment.ouroboros?.envId)
  const casePrefix = field('ouroboros', 'casePrefix', fragment => fragment.ouroboros?.casePrefix)

  const policy = stagePolicyFromFragment(stageId, {
    goal: field('goal', undefined, fragment => fragment.goal),
    instructions: field('instructions', undefined, fragment => fragment.instructions),
    outputs: items<StagePlaybookOutput>('output', fragment => fragment.outputs, item => item.id),
    doneCriteria: texts('doneCriterion', fragment => fragment.doneCriteria),
    checks: items<GateCheck>('check', fragment => fragment.checks, item => item.id),
    requiredInputs: texts('input', fragment => fragment.requiredInputs),
    ...(Object.keys(commands).length === 0 ? {} : { commands }),
    ...(requireRealRun === undefined ? {} : {
      ouroboros: {
        ...(envId === undefined ? {} : { envId }),
        ...(casePrefix === undefined ? {} : { casePrefix }),
        requireRealRun,
      },
    }),
    references: texts('reference', fragment => fragment.references),
    examples: texts('example', fragment => fragment.examples),
  }, updatedAt === '' ? '1970-01-01T00:00:00.000Z' : updatedAt)
  return { policy, conflicts }
}

/** Append the project's own override layer to the profile layers. */
function withOverrides(input: ResolveDevPolicyInput): DevPolicyLayer[] {
  const overrides = input.overrides
  if (overrides === undefined || Object.keys(overrides).length === 0) return [...input.layers]
  const stages: Record<string, DevPolicyStageFragment> = {}
  for (const [stageId, override] of Object.entries(overrides)) stages[stageId] = overrideFragment(override)
  return [...input.layers, {
    profileId: `project:${input.projectId}`,
    revision: contentRevision(overrides),
    scope: 3,
    order: input.layers.length,
    updatedAt: '',
    stages,
  }]
}

/**
 * Resolve one project's policy from its layers and user decisions.
 *
 * @param input - project, ordered layers, overrides and conflict resolutions.
 * @returns the resolved policy; `status` is `conflicted` when a human must choose.
 */
export function resolveDevPolicy(input: ResolveDevPolicyInput): ResolvedDevPolicy {
  const layers = withOverrides(input)
  const resolutions = input.resolutions ?? []
  const stageIds: string[] = []
  for (const id of input.stageIds ?? []) if (!stageIds.includes(id)) stageIds.push(id)
  for (const layer of layers) for (const id of Object.keys(layer.stages)) if (!stageIds.includes(id)) stageIds.push(id)

  const stages: Record<string, StagePolicy> = {}
  const conflicts: PolicyConflict[] = []
  for (const stageId of stageIds) {
    const sources: StageSource[] = layers.flatMap(layer => {
      const fragment = layer.stages[stageId]
      if (fragment === undefined) return []
      return [{
        profileId: layer.profileId,
        revision: layer.revision,
        scope: layer.scope,
        order: layer.order,
        layerUpdatedAt: layer.updatedAt,
        fragment,
      } satisfies StageSource]
    })
    if (sources.length === 0) continue
    const assembled = assemble({ stageId, sources, resolutions })
    stages[stageId] = assembled.policy
    conflicts.push(...assembled.conflicts)
  }
  const sources = layers
    .filter(layer => layer.scope > 0)
    .map(layer => ({ profileId: layer.profileId, revision: layer.revision }))
  const status = conflicts.length > 0 ? 'conflicted' : 'resolved'
  return {
    projectId: input.projectId,
    stages,
    sources,
    conflicts,
    status,
    revision: contentRevision({ stages, sources, conflicts, status }),
    resolvedAt: new Date().toISOString(),
  }
}
