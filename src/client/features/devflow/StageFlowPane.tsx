/**
 * Bottom-pane observation of the task's stage flow.
 */
import type { ReactNode } from 'react'
import type { StageHistoryKind, TaskRecord } from 'dsh-workloom/types'
import { formatClock } from '../../shared/format.ts'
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
 * Render the built-in six-stage rail, the current stage summary and a compact
 * activity timeline.
 *
 * @param props - translator and the selected task.
 * @returns the observation pane, or a no-flow hint.
 */
export function StageFlowPane({ t, task }: StageFlowPaneProps): ReactNode {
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
  const history = state.history
  const run = current?.runs?.find(item => item.id === current.currentRunId)
  const runs = current?.runs ?? []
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
        ? <span className={classes.action}>{t('stage.awaitingYou')} →</span>
        : <span className={classes.count}>{t('stage.position').replace('{current}', String(state.current + 1)).replace('{total}', String(flow.stages.length))}</span>}
    </header>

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
            data-current={index === history.length - 1 ? 'true' : undefined}
          >
            <time className={classes.time} data-loom-time dateTime={entry.at}>{formatClock(entry.at) ?? '—'}</time>
            <span className={classes.eventBody}>
              <span className={classes.eventTitle}>{t(historyLabelKey(entry.kind))}</span>
              <span className={classes.eventDetail}>
                {t(stageStatusKey(entry.from))} → {t(stageStatusKey(entry.to))} · {t(actorLabelKey(entry.by))}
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
