/**
 * Reusable development profiles.
 *
 * A profile owns one policy per dev-flow stage: what the stage is for, how to
 * work, what artifact it must produce, which checks a reviewer sees, and which
 * project commands apply. Projects reference profiles through a binding, and a
 * task freezes the resolved policy so later edits never rewrite history.
 */
import type { GateCheck } from '../domain/flow.ts'
import type { StagePlaybook, StagePlaybookOutput } from './stage-playbook.ts'

/** Where a profile comes from and how widely it may be reused. */
export type DevProfileScope = 'builtin' | 'shared' | 'project'

/** Project commands the code and test stages may run. */
export interface StagePolicyCommands {
  readonly lint?: string | undefined
  readonly typecheck?: string | undefined
  readonly test?: string | undefined
  readonly smoke?: string | undefined
}

/** Ouroboros requirement for the test stage. */
export interface StagePolicyOuroboros {
  /**
   * Legacy environment id.
   *
   * Ouroboros resolves the environment itself, so Settings no longer asks for
   * it; the field stays optional so older saved profiles still load.
   */
  readonly envId?: string | undefined
  /** Legacy case prefix; resolved automatically like {@link envId}. */
  readonly casePrefix?: string | undefined
  readonly requireRealRun: boolean
}

/** Rule categories whose edit time participates in conflict detection. */
export type StagePolicyRuleCategory =
  | 'goal' | 'instructions' | 'outputs' | 'doneCriteria' | 'checks'
  | 'commands' | 'ouroboros' | 'requiredInputs' | 'references' | 'examples'

/** Per-category edit times; a missing entry falls back to `updatedAt`. */
export type StagePolicyRuleTimes = Partial<Record<StagePolicyRuleCategory, string>>

/** Everything one stage requires, for one project. */
export interface StagePolicy {
  /** Stage brief: goal, how-to, extra criteria and the output contract. */
  readonly playbook: StagePlaybook
  /** Reviewer-facing checks; replaces the extension's static checklist. */
  readonly checks: readonly GateCheck[]
  /** Artifacts the stage must read before it starts. */
  readonly requiredInputs: readonly string[]
  readonly commands?: StagePolicyCommands | undefined
  readonly ouroboros?: StagePolicyOuroboros | undefined
  /** Repository files the Agent should read instead of copying into the prompt. */
  readonly references: readonly string[]
  /** Example artifacts; only the path is injected. */
  readonly examples: readonly string[]
  /** Last edit time of this stage, used as the default rule time. */
  readonly updatedAt: string
  readonly ruleUpdatedAt?: StagePolicyRuleTimes | undefined
}

/** One editable field set layered over a project's profiles. */
export interface StagePolicyOverride {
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
}

/** One reusable profile. */
export interface DevProfile {
  readonly id: string
  readonly name: string
  readonly description: string
  readonly scope: DevProfileScope
  /** Project that owns a `project`-scoped profile. */
  readonly ownerProjectId?: string | undefined
  readonly revision: string
  /** Policy per dev-flow stage id; stages absent here fall back to builtin. */
  readonly stages: Readonly<Record<string, StagePolicy>>
  readonly createdAt: string
  readonly updatedAt: string
}

/** One saved profile snapshot kept for rollback. */
export interface DevProfileRevision {
  readonly revision: string
  readonly savedAt: string
  readonly profile: DevProfile
}

/** One row of the profile library. */
export interface DevProfileSummary {
  readonly id: string
  readonly name: string
  readonly description: string
  readonly scope: DevProfileScope
  readonly ownerProjectId?: string | undefined
  readonly revision: string
  /** Stage ids the profile declares, in flow order. */
  readonly stageIds: readonly string[]
  /** Number of project bindings that reference this profile. */
  readonly usedByProjects: number
  readonly updatedAt: string
  /** False for shipped profiles; copy one to customize it. */
  readonly editable: boolean
}

/** One profile with its revision timeline. */
export interface DevProfileView {
  readonly profile: DevProfile
  readonly builtin: boolean
  readonly editable: boolean
  readonly usedByProjects: number
  readonly revisions: readonly DevProfileRevision[]
}

/** One reference from a project binding to a profile. */
export interface DevProfileRef {
  readonly profileId: string
  /** Pin one revision; omitted follows the latest. */
  readonly revision?: string | undefined
}

/** Wire-safe value one conflict side carries for its rule kind. */
export type PolicyValue = string | boolean | StagePlaybookOutput | GateCheck

/** A user decision for one detected conflict. */
export interface PolicyConflictResolution {
  readonly stageId: string
  readonly ruleKind: StagePolicyRuleKind
  readonly ruleId?: string | undefined
  readonly choice: 'specific' | 'broader' | 'manual'
  readonly specificRevision?: string | undefined
  readonly broaderRevision?: string | undefined
  /** Manual value for a scalar rule; item rules pick a side instead. */
  readonly manualValue?: string | boolean | undefined
  readonly resolvedAt: string
}

/** How a project applies profiles and its own overrides. */
export interface ProjectDevBinding {
  readonly projectId: string
  readonly profileRefs: readonly DevProfileRef[]
  readonly overrides?: Readonly<Record<string, StagePolicyOverride>> | undefined
  readonly conflictResolutions?: readonly PolicyConflictResolution[] | undefined
  readonly revision: string
  readonly updatedAt: string
}

/** One rule that a broader-scoped profile updated after a more specific one. */
export interface PolicyConflict {
  readonly stageId: string
  readonly ruleKind: StagePolicyRuleKind
  readonly ruleId?: string | undefined
  readonly specific: PolicyConflictSide
  readonly broader: readonly PolicyConflictSide[]
}

/** One side of a reported conflict. */
export interface PolicyConflictSide {
  readonly profileId: string
  readonly revision: string
  readonly updatedAt: string
  readonly value: PolicyValue
}

/** The rule kinds conflict detection understands. */
export type StagePolicyRuleKind =
  | 'goal' | 'instructions' | 'output' | 'doneCriterion' | 'check'
  | 'command' | 'ouroboros' | 'input' | 'reference' | 'example'

/** Final policy for a project, frozen onto each task that uses it. */
export interface ResolvedDevPolicy {
  readonly projectId: string
  readonly stages: Readonly<Record<string, StagePolicy>>
  readonly sources: readonly { readonly profileId: string; readonly revision: string }[]
  readonly conflicts: readonly PolicyConflict[]
  readonly status: 'resolved' | 'conflicted'
  readonly revision: string
  readonly resolvedAt: string
}

/** Create or replace one profile. */
export interface SaveDevProfileRequest {
  /** Absent creates a profile with a Host-generated id. */
  readonly id?: string | undefined
  readonly name: string
  readonly description: string
  readonly scope: DevProfileScope
  readonly ownerProjectId?: string | undefined
  readonly stages: Readonly<Record<string, StagePolicy>>
  /** Current revision; empty creates, a mismatch is rejected. */
  readonly expectedRevision: string
}

/** Delete one editable profile. */
export interface DeleteDevProfileRequest {
  readonly id: string
  readonly expectedRevision: string
}

/** Restore one saved profile revision as the new head. */
export interface RestoreDevProfileRequest {
  readonly id: string
  readonly expectedRevision: string
  readonly revision: string
}

/** One successful profile write. */
export interface DevProfileResult {
  readonly view: DevProfileView
  readonly revision: string
  readonly previousRevision: string
}

/** Save one project binding and receive its resolved policy. */
export interface SaveDevBindingRequest {
  readonly projectId: string
  readonly profileRefs: readonly DevProfileRef[]
  readonly overrides?: Readonly<Record<string, StagePolicyOverride>> | undefined
  readonly conflictResolutions?: readonly PolicyConflictResolution[] | undefined
  /** Current binding revision; empty creates, a mismatch is rejected. */
  readonly expectedRevision: string
}

/** One referenced profile as a binding summary shows it. */
export interface DevProfileRefSummary {
  readonly profileId: string
  readonly name: string
  readonly revision: string
}

/** Project binding row for the overview list. */
export interface ProjectDevBindingSummary {
  readonly projectId: string
  /** Referenced profiles; empty when the project inherits the default. */
  readonly profileRefs: readonly DevProfileRefSummary[]
  /** True when the project never saved a binding. */
  readonly isDefault: boolean
  readonly revision: string
  readonly updatedAt: string
  /** Unresolved rule conflicts that block new tasks. */
  readonly conflictCount: number
  /** Stage ids with a project-level override. */
  readonly overriddenStages: readonly string[]
}

/** Remove one project binding and fall back to the implicit default. */
export interface DeleteDevBindingRequest {
  readonly projectId: string
  readonly expectedRevision: string
}

/** One project binding plus the profiles and policy it resolves to. */
export interface ProjectDevBindingView {
  readonly projectId: string
  readonly binding: ProjectDevBinding
  /** False when the project has no stored binding yet. */
  readonly isDefault: boolean
  readonly profiles: readonly DevProfileSummary[]
  readonly resolved: ResolvedDevPolicy
}
