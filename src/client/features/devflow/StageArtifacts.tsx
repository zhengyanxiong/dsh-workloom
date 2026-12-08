/**
 * Read-only stage artifact trace for the task paper.
 */
import type { ReactNode } from 'react'
import type { StageArtifact, TaskRecord } from 'dsh-workloom/types'
import { Tag } from '../../ui/primitives.ts'
import type { LoomKey } from '../../shared/locales.ts'
import { stageLabelKey, stageStatusKey } from './labels.ts'
import classes from './StageArtifacts.module.css'

type Translate = (key: LoomKey) => string

/**
 * Inputs for the artifact trace.
 */
export interface StageArtifactsProps {
  readonly t: Translate
  readonly task: TaskRecord
}

/**
 * First Markdown heading or text line, used as a compact artifact label.
 */
function artifactTitle(content: string): string | undefined {
  const line = content.split(/\r?\n/u).map((value) => value.trim()).find((value) => value !== '')
  if (line === undefined) return undefined
  return line.replace(/^#+\s*/u, '').slice(0, 80)
}

/**
 * Render one trace row per declared stage with its latest artifact and
 * external catalog reference.
 *
 * @param props - translator and the task carrying artifacts.
 * @returns the artifact trace, or a hint when the task has no flow.
 */
export function StageArtifacts({ t, task }: StageArtifactsProps): ReactNode {
  const flow = task.flow
  const state = task.flowState
  if (flow === undefined || state === undefined) return <p className={classes.empty}>{t('stage.noFlow')}</p>
  const artifacts = task.artifacts ?? []
  return <div className={classes.list}>
    {flow.stages.map((stage, index) => {
      const extensionId = String(stage.extensionId)
      const record = state.stages[index]
      const status = record?.status ?? 'pending'
      const artifact: StageArtifact | undefined = artifacts
        .filter((item) => String(item.stageId) === extensionId)
        .at(-1)
      const title = artifact === undefined ? undefined : artifactTitle(artifact.content)
      const summary = <span className={classes.summary}>
        <span aria-hidden className={classes.dot} data-status={status} />
        <span className={classes.stageName}>{t(stageLabelKey(extensionId))}</span>
        <span className={classes.product}>{title ?? '—'}</span>
        <code className={classes.ref}>{artifact?.externalRef ?? '—'}</code>
        <Tag tone={status === 'passed' ? 'success' : status === 'awaiting_review' ? 'warning' : status === 'failed' ? 'danger' : 'quiet'}>
          {t(stageStatusKey(status))}
        </Tag>
      </span>
      return artifact === undefined
        ? <div key={`${extensionId}:${String(index)}`} className={classes.row} data-status={status}>{summary}</div>
        : <details key={`${extensionId}:${String(index)}`} className={classes.row} data-status={status}>
            <summary className={classes.summaryButton}>{summary}</summary>
            <pre className={classes.content}>{artifact.content}</pre>
          </details>
    })}
  </div>
}
