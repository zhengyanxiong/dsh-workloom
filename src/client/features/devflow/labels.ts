/**
 * Locale keys for dev-flow stages and gates.
 *
 * The maps keep JSX free of dynamic key construction so the translator remains
 * typed and every stage has an explicit fallback.
 */
import type { LoomKey } from '../../shared/locales.ts'
import type { GateKind, StageActor, StageHistoryKind, StageStatus } from 'dsh-workloom/types'

const STAGE_LABEL: Readonly<Record<string, LoomKey>> = {
  requirement: 'stage.requirement',
  design: 'stage.design',
  code: 'stage.code',
  test: 'stage.test',
  accept: 'stage.accept',
  delivery: 'stage.delivery',
}

/**
 * Built-in presentation order, derived from the label map so the two cannot drift.
 */
export const DEV_FLOW_STAGE_IDS = Object.keys(STAGE_LABEL) as readonly string[]

const STAGE_STATUS: Readonly<Record<StageStatus, LoomKey>> = {
  pending: 'stage.status.pending',
  running: 'stage.status.running',
  awaiting_review: 'stage.status.awaiting_review',
  passed: 'stage.status.passed',
  failed: 'stage.status.failed',
  skipped: 'stage.status.skipped',
  paused: 'stage.status.paused',
}

const GATE_LABEL: Readonly<Record<GateKind, LoomKey>> = {
  auto: 'stage.gate.auto',
  human: 'stage.gate.human',
}

const HISTORY_LABEL: Readonly<Record<StageHistoryKind, LoomKey>> = {
  gate_request: 'stage.history.gate_request',
  gate_approve: 'stage.history.gate_approve',
  gate_fail: 'stage.history.gate_fail',
  gate_reject: 'stage.history.gate_reject',
  stage_enter: 'stage.history.stage_enter',
  stage_retry: 'stage.history.stage_retry',
}

const ACTOR_LABEL: Readonly<Record<StageActor, LoomKey>> = {
  user: 'stage.actor.user',
  agent: 'stage.actor.agent',
  machine: 'stage.actor.machine',
}

/**
 * Resolve one stage label.
 *
 * @param extensionId - stage extension identity.
 * @returns the locale key for the stage, or the unknown fallback.
 */
export function stageLabelKey(extensionId: string): LoomKey {
  return STAGE_LABEL[extensionId] ?? 'stage.unknown'
}

/**
 * Resolve one stage status label.
 *
 * @param status - stage sub-state.
 * @returns the locale key for the status.
 */
export function stageStatusKey(status: StageStatus): LoomKey {
  return STAGE_STATUS[status]
}

/**
 * Resolve one gate-type label.
 *
 * @param kind - automatic or human gate.
 * @returns the locale key for the gate.
 */
export function gateLabelKey(kind: GateKind): LoomKey {
  return GATE_LABEL[kind]
}

/**
 * Resolve one stage-history event label.
 *
 * @param kind - history event kind.
 * @returns the locale key for the event.
 */
export function historyLabelKey(kind: StageHistoryKind): LoomKey {
  return HISTORY_LABEL[kind]
}

/**
 * Resolve one actor label.
 *
 * @param actor - actor that caused the transition.
 * @returns the locale key for the actor.
 */
export function actorLabelKey(actor: StageActor): LoomKey {
  return ACTOR_LABEL[actor]
}
