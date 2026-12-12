/**
 * Edit timestamps and content revisions for development profiles.
 *
 * Conflict detection compares two layers that both define the same rule. To do
 * that truthfully, a save must stamp only the rule categories it actually
 * changed; otherwise every save would look "newer" for every rule.
 */
import type { DevProfileRevision, DevProfile, StagePolicy, StagePolicyRuleCategory } from '../../api/dev-profile.ts'
import { contentRevision, stableStringify } from '../../shared/stable-revision.ts'

const REVISION_LIMIT = 20

/** Rule categories a stage policy can contribute. */
export const RULE_CATEGORIES: readonly StagePolicyRuleCategory[] = [
  'goal', 'instructions', 'outputs', 'doneCriteria', 'checks',
  'commands', 'ouroboros', 'requiredInputs', 'references', 'examples',
]

/** Read one category's rule value from a stage policy. */
export function ruleValue(policy: StagePolicy, category: StagePolicyRuleCategory): unknown {
  switch (category) {
    case 'goal': return policy.playbook.goal
    case 'instructions': return policy.playbook.instructions
    case 'outputs': return policy.playbook.outputs
    case 'doneCriteria': return policy.playbook.doneCriteria
    case 'checks': return policy.checks
    case 'commands': return policy.commands
    case 'ouroboros': return policy.ouroboros
    case 'requiredInputs': return policy.requiredInputs
    case 'references': return policy.references
    case 'examples': return policy.examples
  }
}

/**
 * Stamp a saved profile's stages with the edit time of every changed rule.
 *
 * @param stages - admitted stage policies.
 * @param previous - stages before this save, when updating.
 * @param at - save time.
 * @returns stages carrying `updatedAt` and the per-category times.
 */
export function withRuleTimes(
  stages: Readonly<Record<string, StagePolicy>>,
  previous: Readonly<Record<string, StagePolicy>> | undefined,
  at: string,
): Record<string, StagePolicy> {
  const result: Record<string, StagePolicy> = {}
  for (const [stageId, stage] of Object.entries(stages)) {
    const before = previous?.[stageId]
    const changed = before === undefined
      ? RULE_CATEGORIES
      : RULE_CATEGORIES.filter(category =>
        stableStringify(ruleValue(before, category)) !== stableStringify(ruleValue(stage, category)))
    const ruleUpdatedAt: Record<string, string> = { ...(before?.ruleUpdatedAt ?? {}) }
    for (const category of changed) ruleUpdatedAt[category] = at
    result[stageId] = { ...stage, updatedAt: at, ruleUpdatedAt }
  }
  return result
}

/** Content revision of one profile, excluding its own revision field. */
export function profileRevision(profile: Omit<DevProfile, 'revision'>): string {
  return contentRevision({
    id: profile.id,
    name: profile.name,
    description: profile.description,
    scope: profile.scope,
    ownerProjectId: profile.ownerProjectId,
    stages: profile.stages,
  })
}

/** Prepend one revision, dropping duplicates and the oldest overflow. */
export function appendRevision(
  entries: readonly DevProfileRevision[],
  entry: DevProfileRevision,
): DevProfileRevision[] {
  const seen = new Set<string>()
  return [entry, ...entries].filter(candidate => {
    if (seen.has(candidate.revision)) return false
    seen.add(candidate.revision)
    return true
  }).slice(0, REVISION_LIMIT)
}
