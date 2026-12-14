/**
 * Bottom-pane observation of the task's stage flow.
 */
import type { ReactNode } from 'react'
import type { StageActor, StageHistoryKind, TaskRecord } from 'dsh-workloom/types'
import { formatWhen } from '../../shared/format.ts'
import type { LoomKey } from '../../shared/locales.ts'
import {
  DEV_FLOW_STAGE_IDS,
  actorLabelKey,
  historyLabelKey,
  stageLabelKey,
  stageStatusKey,
} from './labels.ts'
import classes from './StageFlowPane.module.css'

type Translate = (key: LoomKey) => string

/**
 * Inputs for the stage observation pane.
 */
export interface StageFlowPaneProps {
  readonly t: Translate
  readonly task: TaskRecord | undefined
  /** Open the gate card that decides the current stage; omitted when it cannot be reached. */
  readonly onOpenGate?: (() => void) | undefined
}

/** Artifact provenance uses `human` where stage transitions use `user`. */
function actorOf(by: 'agent' | 'human' | 'machine'): StageActor {
  return by === 'human' ? 'user' : by
}

/**
 * Map a history kind onto the timeline dot tone.
 */
const EVENT_TONE: Readonly<Record<StageHistoryKind, string>> = {
  stage_enter: 'accent',
  gate_request: 'warning',
  gate_approve: 'success',
  gate_fail: 'danger',
  gate_reject: 'warning',
  stage_retry: 'muted',
}

/**
 * Render the built-in six-stage rail, the current stage summary, the approval
 * basis of an awaiting stage and a compact activity timeline.
 *
 * @param props - translator, the selected task and the gate navigation intent.
 * @returns the observation pane, or a no-flow hint.
 */
export function StageFlowPane({ t, task, onOpenGate }: StageFlowPaneProps): ReactNode {
  const flow = task?.flow
  const state = task?.flowState
  if (flow === undefined || state === undefined) return <p className={classes.empty}>{t('stage.noFlow')}</p>
  const declared = flow.stages.map((stage) => String(stage.extensionId))
  const sequence = [
    ...DEV_FLOW_STAGE_IDS,
    ...declared.filter((id) => !DEV_FLOW_STAGE_IDS.includes(id)),
  ]
  const current = state.stages[state.current]
  const stageName = current === undefined ? '—' : t(stageLabelKey(String(current.extensionId)))
  const statusText = current === undefined ? '—' : t(stageStatusKey(current.status))
  const failures = state.stages.reduce((total, stage) => total + (stage.failures?.length ?? 0), 0)
  const awaiting = state.stages.filter((stage) => stage.status === 'awaiting_review').length
  // Newest activity first: the decision a person has to make is the last thing
  // that happened, not the oldest entry scrolled off the top.
  const history = [...state.history].reverse()
  const run = current?.runs?.find(item => item.id === current.currentRunId)
  const runs = current?.runs ?? []
  const checks = current?.gate?.checks ?? []
  const artifact = current === undefined || task === undefined
    ? undefined
    : task.artifacts?.filter(candidate => candidate.stageId === current.extensionId).at(-1)
  const reviewing = current?.status === 'awaiting_review'
  return <div className={classes.pane}>
    <header className={classes.header} data-status={current?.status ?? 'pending'}>
      <span aria-hidden className={classes.statusDot} />
      <span className={classes.title}>{t('stage.title').replace('{stage}', stageName)}</span>
      <span className={classes.status}>{statusText}</span>
      {run !== undefined && <span className={classes.stat}>{t('stage.run').replace('{iteration}', String(run.iteration))}</span>}
      {run?.devPolicyRevision !== undefined && <span className={classes.stat}>{t('stage.runPolicy').replace('{revision}', run.devPolicyRevision.slice(0, 8))}</span>}
      <span aria-hidden className={classes.sep} />
      {awaiting > 0 && <span className={classes.stat} data-tone="warning">{t('stage.pendingCount').replace('{count}', String(awaiting))}</span>}
      <span className={classes.stat} data-tone={failures > 0 ? 'danger' : 'quiet'}>
        {failures > 0 ? t('stage.failureCount').replace('{count}', String(failures)) : t('stage.noFailuresShort')}
      </span>
      {awaiting > 0
        ? onOpenGate === undefined
          ? <span className={classes.action}>{t('stage.awaitingYou')} →</span>
          : <button type="button" className={classes.actionButton} onClick={onOpenGate}>{t('stage.awaitingYou')} →</button>
        : <span className={classes.count}>{t('stage.position').replace('{current}', String(state.current + 1)).replace('{total}', String(flow.stages.length))}</span>}
    </header>

    {reviewing && <section className={classes.gateStrip} aria-label={t('stage.reviewBasis')}>
      <div className={classes.gateChecksBlock}>
        <span className={classes.sectionLabel}>{t('stage.reviewBasis')}</span>
        {checks.length === 0
          ? <span className={classes.gateEmpty}>{t('stage.noChecks')}</span>
          : <ol className={classes.gateChecks}>
            {checks.map((check, index) => <li key={check.id} className={classes.gateCheck}>
              <span aria-hidden className={classes.gateCheckIndex}>{String(index + 1)}</span>
              <span>{check.label}</span>
            </li>)}
          </ol>}
      </div>
      <div className={classes.gateArtifact}>
        <span className={classes.sectionLabel}>{t('stage.reviewArtifact')}</span>
        {artifact === undefined
          ? <span className={classes.gateEmpty}>{t('stage.noArtifact')}</span>
          : <span className={classes.gateArtifactLine}>
            <span>{t('stage.artifactBy').replace('{actor}', t(actorLabelKey(actorOf(artifact.by))))}</span>
            <time data-loom-time dateTime={artifact.at}>{formatWhen(artifact.at) ?? '—'}</time>
          </span>}
      </div>
    </section>}

    <div className={classes.body}>
      <section className={classes.railSection}>
        <div className={classes.sectionLabel}>{t('stage.stepper')}</div>
        <ol className={classes.rail} aria-label={t('stage.stepper')}>
          {sequence.map((extensionId, index) => {
            const flowIndex = declared.indexOf(extensionId)
            const inFlow = flowIndex !== -1
            const record = inFlow ? state.stages[flowIndex] : undefined
            const status = record?.status ?? 'pending'
            return <li
              key={`${extensionId}:${String(index)}`}
              className={classes.step}
              data-status={inFlow ? status : 'not_configured'}
              data-configured={inFlow ? 'true' : 'false'}
            >
              <span className={classes.circle} aria-hidden>
                {status === 'passed' ? '✓' : String(index + 1)}
              </span>
              <span className={classes.stepName}>{t(stageLabelKey(extensionId))}</span>
              <span className={classes.stepStatus}>{inFlow ? t(stageStatusKey(status)) : t('stage.notConfigured')}</span>
            </li>
          })}
        </ol>
      </section>

      <section className={classes.timelineSection}>
        <div className={classes.timelineHead}>
          <span className={classes.sectionLabel}>{t('stage.history.title')}</span>
          <span className={classes.timelineCount}>{String(state.history.length)}</span>
        </div>
        {history.length === 0
          ? <p className={classes.empty}>{t('stage.history.empty')}</p>
          : <ol className={classes.timeline}>{history.map((entry, index) => <li
            key={`${entry.at}:${String(index)}`}
            className={classes.event}
            data-tone={EVENT_TONE[entry.kind]}
            data-current={index === 0 ? 'true' : undefined}
          >
            <time className={classes.time} data-loom-time dateTime={entry.at}>{formatWhen(entry.at) ?? '—'}</time>
            <span className={classes.eventBody}>
              <span className={classes.eventTitle}>
                {t(historyLabelKey(entry.kind))}
                {/* Entries recorded before stages were tracked carry no stage. */}
                {entry.stageId !== undefined && <span className={classes.eventStage}>{t(stageLabelKey(entry.stageId))}</span>}
              </span>
              <span className={classes.eventDetail}>
                {t(actorLabelKey(entry.by))} · {t(stageStatusKey(entry.from))} → {t(stageStatusKey(entry.to))}
                {entry.note === undefined ? '' : ` · ${entry.note}`}
              </span>
            </span>
          </li>)}</ol>}
      </section>

      <section className={classes.runsSection}>
        <div className={classes.timelineHead}>
          <span className={classes.sectionLabel}>{t('stage.runHistory')}</span>
          <span className={classes.timelineCount}>{String(runs.length)}</span>
        </div>
        {runs.length === 0
          ? <p className={classes.empty}>{t('stage.runEmpty')}</p>
          : <ol className={classes.runs}>
            {runs.map(item => <li key={item.id} className={classes.run} data-status={item.status}>
              <span className={classes.runIteration}>#{String(item.iteration)}</span>
              <span className={classes.runStatus}>{t(stageStatusKey(item.status === 'cancelled' ? 'skipped' : item.status === 'awaiting_review' ? 'awaiting_review' : item.status))}</span>
              {item.devPolicyRevision !== undefined && <span className={classes.runMeta}>{item.devPolicyRevision.slice(0, 8)}</span>}
              {item.artifactIds.length > 0 && <span className={classes.runMeta}>{item.artifactIds.length} artifacts</span>}
            </li>)}
          </ol>}
      </section>
    </div>
  </div>
}
