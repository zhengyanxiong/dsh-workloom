/**
 * Stage playbooks: the maintained per-stage instructions, completion criteria
 * and output contract for one dev-flow stage.
 */
import type { GateCheck } from './extensions.ts'

/** One Markdown section the stage artifact must contain. */
export interface StagePlaybookOutput {
  readonly id: string
  readonly label: string
  readonly required: boolean
  readonly description: string
}

/** The editable part of one stage's playbook. */
export interface StagePlaybook {
  readonly extensionId: string
  readonly goal: string
  readonly instructions: string
  /** Additional team criteria; built-in gate checks stay code-owned. */
  readonly doneCriteria: readonly string[]
  readonly outputs: readonly StagePlaybookOutput[]
}

/** One saved playbook revision. */
export interface StagePlaybookRevision {
  readonly revision: string
  readonly savedAt: string
  readonly playbook: StagePlaybook
}

/** One stage playbook as the Settings page reads it. */
export interface StagePlaybookView {
  readonly playbook: StagePlaybook
  /** Shipped defaults, used to lock required sections and show reset state. */
  readonly builtin: StagePlaybook
  /** Static gate checks owned by the stage extension. */
  readonly gateChecks: readonly GateCheck[]
  readonly revision: string
  readonly isCustom: boolean
  readonly updatedAt?: string
  readonly revisions: readonly StagePlaybookRevision[]
}

/** Save one playbook over the current stage declaration. */
export interface SaveStagePlaybookRequest {
  readonly extensionId: string
  readonly expectedRevision: string
  readonly playbook: StagePlaybook
}

/** Reset one stage playbook to the shipped defaults. */
export interface ResetStagePlaybookRequest {
  readonly extensionId: string
  readonly expectedRevision: string
}

/** Restore one saved playbook revision. */
export interface RestoreStagePlaybookRequest {
  readonly extensionId: string
  readonly expectedRevision: string
  readonly revision: string
}

/** One successful playbook write. */
export interface StagePlaybookResult {
  readonly view: StagePlaybookView
  readonly revision: string
  readonly previousRevision: string
}
