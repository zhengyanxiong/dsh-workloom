/**
 * Layered rule selection for development policies.
 *
 * A rule is one goal, one output id, one command key or one check id. This
 * module decides which layer owns a rule and when a newer broader edit has to
 * become a user-decided conflict; resolution and assembly live in
 * `dev-policy.ts`.
 */
import type {
  PolicyConflict, PolicyConflictResolution, PolicyConflictSide, PolicyValue, StagePolicyRuleCategory,
  StagePolicyRuleKind,
} from '../api/dev-profile.ts'
import type { DevPolicyStageFragment } from './dev-policy-fragments.ts'
import { stableStringify } from './stable-revision.ts'

/** Rule category that owns each conflict kind. */
const RULE_CATEGORY: Readonly<Record<StagePolicyRuleKind, StagePolicyRuleCategory>> = {
  goal: 'goal',
  instructions: 'instructions',
  output: 'outputs',
  doneCriterion: 'doneCriteria',
  check: 'checks',
  command: 'commands',
  ouroboros: 'ouroboros',
  input: 'requiredInputs',
  reference: 'references',
  example: 'examples',
}

export interface StageSource {
  readonly profileId: string
  readonly revision: string
  readonly scope: number
  readonly order: number
  readonly layerUpdatedAt: string
  readonly fragment: DevPolicyStageFragment
}

export interface Candidate<T extends PolicyValue> {
  readonly source: StageSource
  readonly updatedAt: string
  readonly value: T
}

export interface PickContext {
  readonly stageId: string
  readonly kind: StagePolicyRuleKind
  readonly ruleId?: string | undefined
  readonly resolutions: readonly PolicyConflictResolution[]
}

export interface Picked<T extends PolicyValue> {
  readonly value: T | undefined
  readonly at: string
  readonly conflict?: PolicyConflict
}

export function compareIso(left: string, right: string): number {
  return left === right ? 0 : left < right ? -1 : 1
}

export function newerThan(left: string, right: string): boolean {
  return compareIso(left, right) > 0
}

export function ruleTime(source: StageSource, kind: StagePolicyRuleKind): string {
  const stamped = source.fragment.ruleUpdatedAt?.[RULE_CATEGORY[kind]]
  return stamped ?? source.fragment.updatedAt ?? source.layerUpdatedAt
}

function side<T extends PolicyValue>(candidate: Candidate<T>): PolicyConflictSide {
  return {
    profileId: candidate.source.profileId,
    revision: candidate.source.revision,
    updatedAt: candidate.updatedAt,
    value: candidate.value,
  }
}

function rank<T extends PolicyValue>(left: Candidate<T>, right: Candidate<T>): number {
  return right.source.scope - left.source.scope
    || compareIso(right.updatedAt, left.updatedAt)
    || right.source.order - left.source.order
}

function resolutionFor(
  context: PickContext,
  specific: Candidate<PolicyValue>,
  broader: readonly Candidate<PolicyValue>[],
): PolicyConflictResolution | undefined {
  return context.resolutions.find(resolution =>
    resolution.stageId === context.stageId
    && resolution.ruleKind === context.kind
    && resolution.ruleId === context.ruleId
    && (resolution.specificRevision === undefined || resolution.specificRevision === specific.source.revision)
    && (resolution.broaderRevision === undefined || broader.some(item => item.source.revision === resolution.broaderRevision)))
}

export function pick<T extends PolicyValue>(candidates: readonly Candidate<T>[], context: PickContext): Picked<T> {
  if (candidates.length === 0) return { value: undefined, at: '' }
  const ranked = [...candidates].sort(rank)
  const specific = ranked[0]!
  // Equal values are not a conflict: a broader layer that saved the same text
  // later did not change the rule.
  const specificValue = stableStringify(specific.value)
  if (candidates.every(candidate => stableStringify(candidate.value) === specificValue)) {
    return { value: specific.value, at: specific.updatedAt }
  }
  const broader = ranked.filter(candidate =>
    candidate.source.scope < specific.source.scope
    && newerThan(candidate.updatedAt, specific.updatedAt)
    // A broader layer that saved the identical value did not change the rule.
    && stableStringify(candidate.value) !== specificValue)
  if (broader.length === 0) return { value: specific.value, at: specific.updatedAt }
  const conflict: PolicyConflict = {
    stageId: context.stageId,
    ruleKind: context.kind,
    ...(context.ruleId === undefined ? {} : { ruleId: context.ruleId }),
    specific: side(specific),
    broader: broader.map(side),
  }
  const resolution = resolutionFor(context, specific, broader)
  if (resolution === undefined) return { value: specific.value, at: specific.updatedAt, conflict }
  if (resolution.choice === 'broader') {
    const chosen = [...broader].sort(rank)[0]!
    return { value: chosen.value, at: chosen.updatedAt }
  }
  // The stored manual value is re-admitted by the profile validator for its rule kind.
  if (resolution.choice === 'manual') return { value: resolution.manualValue as T, at: specific.updatedAt }
  return { value: specific.value, at: specific.updatedAt }
}

export function itemCandidates<T extends PolicyValue>(
  sources: readonly StageSource[],
  kind: StagePolicyRuleKind,
  read: (fragment: DevPolicyStageFragment) => readonly T[] | undefined,
  idOf: (item: T) => string,
  id: string,
): Candidate<T>[] {
  const candidates: Candidate<T>[] = []
  for (const source of sources) {
    const item = read(source.fragment)?.find(candidate => idOf(candidate) === id)
    if (item === undefined) continue
    candidates.push({ source, updatedAt: ruleTime(source, kind), value: item })
  }
  return candidates
}

export function orderedIds<T extends PolicyValue>(
  sources: readonly StageSource[],
  read: (fragment: DevPolicyStageFragment) => readonly T[] | undefined,
  idOf: (item: T) => string,
): string[] {
  const ids: string[] = []
  for (const source of sources) for (const item of read(source.fragment) ?? []) {
    const id = idOf(item)
    if (!ids.includes(id)) ids.push(id)
  }
  return ids
}

export function uniqueValues(values: readonly string[]): string[] {
  return values.filter((value, index) => values.indexOf(value) === index)
}
