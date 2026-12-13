/**
 * Informational hover card for a dev-flow stage node.
 */
import type { TaskRecord } from 'dsh-workloom/types'
import { Tag } from '../../ui/primitives.ts'
import type { LoomKey } from '../../shared/locales.ts'
import { gateLabelKey, stageLabelKey, stageStatusKey } from './labels.ts'
import classes from './StageHover.module.css'

type Translate = (key: LoomKey) => string

/** Inputs for one stage hover card. */
export interface StageHoverContentProps {
  readonly t: Translate
  readonly task: TaskRecord
  readonly extensionId: string
  /** Flow index, or undefined when the stage is not part of the task flow. */
  readonly index: number | undefined
}

/** First heading/text line, used as a compact artifact title. */
function artifactTitle(content: string): string {
  const line = content.split(/\r?\n/u).map((value) => value.trim()).find((value) => value !== '')
  return line === undefined ? '—' : line.replace(/^#+\s*/u, '').slice(0, 80)
}

/**
 * Render the stage gate checks and latest artifact for hover/focus.
 *
 * @param props - translator, task, stage id and optional flow index.
 * @returns the hover card content.
 */
export function StageHoverContent({ t, task, extensionId, index }: StageHoverContentProps) {
  const inFlow = index !== undefined
  const record = index === undefined ? undefined : task.flowState?.stages[index]
  const status = record?.status ?? 'pending'
  const checks = record?.gate?.checks ?? []
  const artifact = task.artifacts?.filter((item) => String(item.stageId) === extensionId).at(-1)
  return <div className={classes.card} role="tooltip">
    <div className={classes.head}>
      <strong className={classes.title}>{t(stageLabelKey(extensionId))}</strong>
      {inFlow ? <>
        <Tag tone={status === 'passed' ? 'success' : status === 'failed' ? 'danger' : status === 'awaiting_review' ? 'warning' : 'quiet'}>
          {t(stageStatusKey(status))}
        </Tag>
        {record?.gate === undefined ? null : <Tag tone="quiet">{t(gateLabelKey(record.gate.kind))}</Tag>}
      </> : <Tag tone="quiet">{t('stage.notConfigured')}</Tag>}
    </div>
    {!inFlow && <p className={classes.muted}>{t('stage.notConfigured')}</p>}
    {inFlow && checks.length > 0 && <section className={classes.section}>
      <span className={classes.label}>{t('stage.reviewBasis')}</span>
      <ol className={classes.checks}>{checks.map((check, checkIndex) => <li key={check.id}>
        <span aria-hidden className={classes.checkIndex}>{String(checkIndex + 1)}</span>
        <span><strong className={classes.checkId}>{check.id}</strong> {check.label}</span>
      </li>)}</ol>
    </section>}
    {inFlow && checks.length === 0 && <p className={classes.muted}>{t('stage.noChecks')}</p>}
    {inFlow && <section className={classes.section}>
      <span className={classes.label}>{t('stage.reviewArtifact')}</span>
      {artifact === undefined
        ? <p className={classes.muted}>{t('stage.noArtifact')}</p>
        : <>
            <div className={classes.artifactHead}>
              <span>{artifactTitle(artifact.content)}</span>
              <code className={classes.ref}>{artifact.externalRef ?? '—'}</code>
            </div>
            <pre className={classes.preview}>{artifact.content.slice(0, 260)}</pre>
          </>}
    </section>}
  </div>
}
