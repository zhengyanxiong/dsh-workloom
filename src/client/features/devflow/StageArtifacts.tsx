/**
 * Read-only stage artifact trace for the task paper.
 *
 * Each declared stage keeps one row so the reader can see empty stages as well
 * as submitted ones. Expanded content is rendered as Markdown and can open the
 * attempt's workspace diff without leaving the task.
 */
import { useState, type ReactNode } from 'react'
import type { StageArtifact, TaskRecord } from 'dsh-workloom/types'
import { Button, IconBranchOutlineRegular, Tag } from '../../ui/primitives.ts'
import { LoomMarkdown } from '../../ui/LoomMarkdown.tsx'
import { formatTimestamp } from '../../shared/format.ts'
import type { LoomKey } from '../../shared/locales.ts'
import { LoomDiff, type LoadWorkspaceChanges } from '../preview/LoomDiff.tsx'
import { stageLabelKey, stageStatusKey } from './labels.ts'
import classes from './StageArtifacts.module.css'

type Translate = (key: LoomKey) => string

/** Workspace context that enables the per-stage diff action. */
export interface StageArtifactDiff {
  readonly workspaceId: string
  readonly attemptId?: string | undefined
  readonly loadChanges: LoadWorkspaceChanges
  readonly wrap: boolean
  readonly onToggleWrap: () => void
}

/** Inputs for the artifact trace. */
export interface StageArtifactsProps {
  readonly t: Translate
  readonly task: TaskRecord
  /** Present when the task has a workspace the reader may compare. */
  readonly diff?: StageArtifactDiff | undefined
}

/** First Markdown heading or text line, used as a compact artifact label. */
function artifactTitle(content: string): string | undefined {
  const line = content.split(/\r?\n/u).map((value) => value.trim()).find((value) => value !== '')
  if (line === undefined) return undefined
  return line.replace(/^#+\s*/u, '').slice(0, 96)
}

/** Short status glyph; the status label remains in the summary for screen readers. */
const STATUS_GLYPH: Readonly<Record<string, string>> = {
  passed: '✓',
  awaiting_review: '●',
  running: '◐',
  failed: '!',
  paused: 'Ⅱ',
  skipped: '–',
  pending: '○',
}

/**
 * Render one card per declared stage with its latest artifact, provenance and
 * optional diff.
 *
 * @param props - translator, task carrying artifacts and optional workspace context.
 * @returns the artifact trace, or a hint when the task has no flow.
 */
export function StageArtifacts({ t, task, diff }: StageArtifactsProps): ReactNode {
  const [openDiff, setOpenDiff] = useState<string>()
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
      const expanded = artifact !== undefined
      const summaryBody = <>
        <span aria-hidden className={classes.mark} data-status={status}>{STATUS_GLYPH[status] ?? '○'}</span>
        <span className={classes.stageName}>{t(stageLabelKey(extensionId))}</span>
        <span className={classes.product}>{title ?? t('stage.noArtifact')}</span>
        <Tag tone={status === 'passed' ? 'success' : status === 'awaiting_review' ? 'warning' : status === 'failed' ? 'danger' : 'quiet'}>
          {t(stageStatusKey(status))}
        </Tag>
        {artifact !== undefined && <time className={classes.time} dateTime={artifact.updatedAt}>{formatTimestamp(artifact.updatedAt) ?? '—'}</time>}
        {expanded && <span aria-hidden className={classes.chevron} />}
      </>
      if (artifact === undefined) {
        return <div key={`${extensionId}:${String(index)}`} className={classes.card} data-status={status}>
          <div className={classes.summary}>{summaryBody}</div>
        </div>
      }
      const canDiff = diff !== undefined
      return <details key={`${extensionId}:${String(index)}`} className={classes.card} data-status={status} open={status === 'awaiting_review' || undefined}>
        <summary className={classes.summary}>{summaryBody}</summary>
        <div className={classes.detail}>
          <div className={classes.provenance}>
            <span>{t('stage.artifactBy').replace('{actor}', artifact.by)}</span>
            <code title={artifact.filePath ?? artifact.externalRef}>{artifact.filePath ?? artifact.externalRef}</code>
            {canDiff && <Button size="sm" variant="ghost" icon={<IconBranchOutlineRegular size={12} />} onClick={() => { setOpenDiff(current => current === extensionId ? undefined : extensionId) }}>
              {openDiff === extensionId ? t('stage.artifactDiffHide') : t('stage.artifactDiff')}
            </Button>}
          </div>
          <LoomMarkdown t={t} text={artifact.content} className={classes.markdown} />
          {canDiff && openDiff === extensionId && <div className={classes.diff}>
            <LoomDiff
              t={t}
              workspaceId={diff.workspaceId}
              {...diff.attemptId === undefined ? {} : { attemptId: diff.attemptId }}
              loadChanges={diff.loadChanges}
              wrap={diff.wrap}
              onToggleWrap={diff.onToggleWrap}
            />
          </div>}
        </div>
      </details>
    })}
  </div>
}
