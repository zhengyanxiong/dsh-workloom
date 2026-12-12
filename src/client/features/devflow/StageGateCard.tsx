/**
 * Human gate, failure and takeover controls for the current dev-flow stage.
 */
import { useState, type ReactNode } from 'react'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import type { StageActionRequest, StageRecord, TaskRecord } from 'dsh-workloom/types'
import { Button, IconWarningTriangleOutlineRegular, Tag } from '../../ui/primitives.ts'
import { LoomMarkdown } from '../../ui/LoomMarkdown.tsx'
import type { LoomKey } from '../../shared/locales.ts'
import { gateLabelKey, stageLabelKey, stageStatusKey } from './labels.ts'
import classes from './StageGateCard.module.css'

type Translate = (key: LoomKey) => string

/**
 * Inputs for the current-stage gate card.
 */
export interface StageGateCardProps {
  readonly t: Translate
  readonly task: TaskRecord
  readonly stage: StageRecord
  readonly stageAction: (request: StageActionRequest) => Promise<RemoteResult<TaskRecord>>
  readonly onChanged: () => void
  /** Whether the bound Agent Session is still producing work. */
  readonly agentRunning?: boolean | undefined
}

/**
 * Render the current stage's gate: a status banner, approval checklist and
 * artifact for a human gate, structured failures for a failed stage, or resume
 * controls when paused.
 *
 * @param props - translator, task, current stage and the Host action.
 * @returns the gate card for the current stage.
 */
export function StageGateCard({ t, task, stage, stageAction, onChanged, agentRunning = false }: StageGateCardProps): ReactNode {
  const [feedback, setFeedback] = useState('')
  const [pending, setPending] = useState<StageActionRequest['action']>()
  const [error, setError] = useState<string>()
  const artifact = task.artifacts?.filter((item) => item.stageId === stage.extensionId).at(-1)
  const checks = stage.gate?.checks ?? []
  const stageName = t(stageLabelKey(String(stage.extensionId)))
  const gateKind = t(gateLabelKey(stage.gate?.kind ?? 'human'))
  const status = t(stageStatusKey(stage.status))
  const currentRun = stage.runs?.find(item => item.id === stage.currentRunId)

  async function run(action: StageActionRequest['action']): Promise<void> {
    if (action === 'reject' && feedback.trim() === '') {
      setError(t('stage.feedbackRequired'))
      return
    }
    setError(undefined)
    setPending(action)
    try {
      const result = await stageAction({
        taskId: task.id,
        action,
        ...(action === 'reject' ? { feedback: feedback.trim() } : {}),
      })
      if (!result.ok) {
        setError(result.error.message)
        return
      }
      setFeedback('')
      onChanged()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setPending(undefined)
    }
  }

  return <section className={classes.card} aria-label={t('stage.reviewTitle')}>
    <header className={classes.banner} data-status={stage.status} data-kind={stage.gate?.kind ?? 'human'}>
      <span className={classes.bannerTitle}>{stageName} {t('stage.gateSuffix')} · {status}</span>
      <span className={classes.bannerMeta}>{gateKind}</span>
      {currentRun !== undefined && <span className={classes.bannerMeta}>{t('stage.run').replace('{iteration}', String(currentRun.iteration))}</span>}
      {currentRun?.devPolicyRevision !== undefined && <span className={classes.bannerMeta}>{t('stage.runPolicy').replace('{revision}', currentRun.devPolicyRevision.slice(0, 8))}</span>}
      {stage.status === 'awaiting_review' && <Tag tone="warning">{t('stage.awaitingYou')}</Tag>}
    </header>
    {stage.status === 'awaiting_review' && <p className={classes.bannerHint}>{t('stage.reviewHint')}</p>}

    {stage.status === 'awaiting_review' && <>
      <div className={classes.checksBox}>
        <span className={classes.checksTitle}>
          {t('stage.reviewBasis')} · {stageName} {t('stage.gateSuffix')} {t('stage.checksSuffix')}
        </span>
        {checks.length === 0
          ? <p className={classes.muted}>{t('stage.noChecks')}</p>
          : <ol className={classes.checks}>{checks.map((check, index) => <li key={check.id}>
            <span aria-hidden className={classes.checkIndex}>{String(index + 1)}</span>
            <span><strong className={classes.checkId}>{check.id}</strong> {check.label}</span>
          </li>)}</ol>}
      </div>
      <div className={classes.block}>
        <span className={classes.label}>{t('stage.reviewArtifact')}</span>
        {artifact === undefined
          ? <p className={classes.muted}>{t('stage.noArtifact')}</p>
          : <div className={classes.artifact}><LoomMarkdown t={t} text={artifact.content} /></div>}
      </div>
      <label className={classes.block}>
        <span className={classes.label}>{t('stage.feedback')}</span>
        <textarea
          className={classes.textarea}
          aria-label={t('stage.feedback')}
          placeholder={t('stage.feedbackPlaceholder')}
          value={feedback}
          onChange={(event) => { setFeedback(event.currentTarget.value); setError(undefined) }}
        />
      </label>
      <div className={classes.actions}>
        <Button size="sm" variant="primary" disabled={pending !== undefined} onClick={() => { void run('approve') }}>
          {pending === 'approve' ? t('stage.approving') : t('stage.approve')}
        </Button>
        <Button size="sm" variant="outline" className={classes.danger} disabled={pending !== undefined} onClick={() => { void run('reject') }}>
          {pending === 'reject' ? t('stage.rejecting') : t('stage.reject')}
        </Button>
      </div>
    </>}

    {stage.status === 'failed' && <>
      <div className={classes.block}>
        <span className={classes.label}>{t('stage.failures')}</span>
        {stage.failures === undefined || stage.failures.length === 0
          ? <p className={classes.muted}>{t('stage.noFailures')}</p>
          : <ul className={classes.failures}>{stage.failures.map((failure) => <li key={failure.id}>
            <span aria-hidden className={classes.failureMark}><IconWarningTriangleOutlineRegular size={12} /></span>
            <span><strong>{failure.id}</strong>{failure.file === undefined ? '' : ` · ${failure.file}`} · {failure.message}</span>
          </li>)}</ul>}
      </div>
      <div className={classes.actions}>
        <Button size="sm" variant="outline" disabled={pending !== undefined} onClick={() => { void run('retry') }}>{t('stage.retry')}</Button>
        <Button size="sm" variant="outline" disabled={pending !== undefined} onClick={() => { void run('fallback') }}>{t('stage.fallback')}</Button>
        <Button size="sm" variant="ghost" disabled={pending !== undefined} onClick={() => { void run('takeover') }}>{t('stage.takeover')}</Button>
      </div>
    </>}

    {stage.status === 'paused' && <div className={classes.actions}>
      <Button size="sm" variant="outline" disabled={pending !== undefined} onClick={() => { void run('resume') }}>{t('stage.resume')}</Button>
    </div>}

    {stage.status === 'running' && (stage.gate?.kind ?? 'human') === 'human' && <>
      <p className={classes.waitingHint}>
        {agentRunning
          ? t('stage.agentRunningHint')
          : artifact === undefined
            ? t('stage.requestReviewNoArtifact')
            : t('stage.requestReviewReady')}
      </p>
      <div className={classes.actions}>
        <Button
          size="sm"
          variant="outline"
          disabled={pending !== undefined || agentRunning || artifact === undefined}
          onClick={() => { void run('request_review') }}
        >
          {agentRunning ? t('stage.agentRunning') : t('stage.requestReview')}
        </Button>
      </div>
    </>}

    {stage.status === 'passed' && <p className={classes.passed}>
      {stage.completionBasis === 'user' ? t('stage.completion.user') : t('stage.completion.auto')}
    </p>}

    {error !== undefined && <p role="alert" className={classes.error}><IconWarningTriangleOutlineRegular size={12} /> {error}</p>}
  </section>
}
