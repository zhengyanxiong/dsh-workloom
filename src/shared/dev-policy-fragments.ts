/**
 * Convert between a full stage policy and the flat fragment that profiles,
 * bindings and overrides exchange.
 *
 * Keeping one flat shape makes conflict detection operate on rules (a goal,
 * one output id, one command key) instead of on nested objects, while the
 * stored profile still owns a complete `StagePolicy` per stage.
 */
import type { StagePolicy, StagePolicyCommands, StagePolicyOuroboros, StagePolicyOverride } from '../api/dev-profile.ts'
import type { StagePlaybook, StagePlaybookOutput } from '../api/stage-playbook.ts'
import type { GateCheck } from '../domain/flow.ts'

/** One stage's field set, as a layer defines it. */
export interface DevPolicyStageFragment {
  readonly goal?: string | undefined
  readonly instructions?: string | undefined
  readonly outputs?: readonly StagePlaybookOutput[] | undefined
  readonly doneCriteria?: readonly string[] | undefined
  readonly checks?: readonly GateCheck[] | undefined
  readonly requiredInputs?: readonly string[] | undefined
  readonly commands?: StagePolicyCommands | undefined
  readonly ouroboros?: StagePolicyOuroboros | undefined
  readonly references?: readonly string[] | undefined
  readonly examples?: readonly string[] | undefined
  readonly updatedAt?: string | undefined
  readonly ruleUpdatedAt?: StagePolicy['ruleUpdatedAt']
}

/** Flatten one full policy into its rule fields. */
export function stagePolicyFragment(policy: StagePolicy): DevPolicyStageFragment {
  return {
    goal: policy.playbook.goal,
    instructions: policy.playbook.instructions,
    outputs: policy.playbook.outputs,
    doneCriteria: policy.playbook.doneCriteria,
    checks: policy.checks,
    requiredInputs: policy.requiredInputs,
    ...(policy.commands === undefined ? {} : { commands: policy.commands }),
    ...(policy.ouroboros === undefined ? {} : { ouroboros: policy.ouroboros }),
    references: policy.references,
    examples: policy.examples,
    updatedAt: policy.updatedAt,
    ...(policy.ruleUpdatedAt === undefined ? {} : { ruleUpdatedAt: policy.ruleUpdatedAt }),
  }
}

/** Normalize one user-authored override into the same flat shape. */
export function overrideFragment(override: StagePolicyOverride): DevPolicyStageFragment {
  return {
    ...(override.goal === undefined ? {} : { goal: override.goal }),
    ...(override.instructions === undefined ? {} : { instructions: override.instructions }),
    ...(override.outputs === undefined ? {} : { outputs: override.outputs }),
    ...(override.doneCriteria === undefined ? {} : { doneCriteria: override.doneCriteria }),
    ...(override.checks === undefined ? {} : { checks: override.checks }),
    ...(override.requiredInputs === undefined ? {} : { requiredInputs: override.requiredInputs }),
    ...(override.commands === undefined ? {} : { commands: override.commands }),
    ...(override.ouroboros === undefined ? {} : { ouroboros: override.ouroboros }),
    ...(override.references === undefined ? {} : { references: override.references }),
    ...(override.examples === undefined ? {} : { examples: override.examples }),
    updatedAt: override.updatedAt ?? '',
  }
}

/** Assemble one resolved stage policy from its chosen rules. */
export function stagePolicyFromFragment(
  stageId: string,
  fragment: DevPolicyStageFragment,
  updatedAt: string,
): StagePolicy {
  const playbook: StagePlaybook = {
    extensionId: stageId,
    goal: fragment.goal ?? '',
    instructions: fragment.instructions ?? '',
    doneCriteria: fragment.doneCriteria ?? [],
    outputs: fragment.outputs ?? [],
  }
  return {
    playbook,
    checks: fragment.checks ?? [],
    requiredInputs: fragment.requiredInputs ?? [],
    ...(fragment.commands === undefined ? {} : { commands: fragment.commands }),
    ...(fragment.ouroboros === undefined ? {} : { ouroboros: fragment.ouroboros }),
    references: fragment.references ?? [],
    examples: fragment.examples ?? [],
    updatedAt,
  }
}
