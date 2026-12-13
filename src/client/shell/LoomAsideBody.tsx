/**
 * Body of the right aside: turn review, file preview, workspace comparison, or
 * the task context panel when no preview is open.
 */
import type { CSSProperties, ReactNode } from 'react'
import { Button, IconCloseOutlineRegular, type FileDragActions } from '../ui/primitives.ts'
import { COLORS } from '../ui/tokens.ts'
import { metaLine } from '../ui/styles.ts'
import type { LoomPreviewTarget, LoomReviewTarget } from '../features/preview/preview.ts'
import { LoomChangesPreview } from '../features/preview/LoomChangesPreview.tsx'
import { LoomFilePreview, type ReadWorkspaceApplications, type ReadWorkspaceFile, type ReadWorkspaceFileBytes } from '../features/preview/LoomFilePreview.tsx'
import { LoomReviewPreview } from '../features/preview/LoomReviewPreview.tsx'
import type { LoadWorkspaceChanges } from '../features/preview/LoomDiff.tsx'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { LoomKey } from '../shared/locales.ts'

type Translate = (key: LoomKey, params?: Readonly<Record<string, string | number>>) => string

const previewHeader: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '9px 12px',
  borderBottom: `0.5px solid ${COLORS.border}`,
  flex: 'none',
}

/** Inputs for the right aside body. */
export interface LoomAsideBodyProps {
  readonly t: Translate
  readonly review: LoomReviewTarget | undefined
  readonly preview: LoomPreviewTarget | undefined
  /** Only the file preview's two tabs; `changes` has its own branch. */
  readonly previewFileMode: 'diff' | 'file'
  readonly workspaceId: string | undefined
  readonly workspaceRoot: string | undefined
  readonly attemptId: string | undefined
  readonly sessionId: SessionId | undefined
  readonly loadChanges: LoadWorkspaceChanges
  readonly readFile: ReadWorkspaceFile
  readonly readBytes: ReadWorkspaceFileBytes
  readonly openPath: (path: string, action?: 'open' | 'reveal') => Promise<boolean>
  /** File-drag actions used by Markdown image previews. */
  readonly fileDrag: FileDragActions
  readonly applications: ReadWorkspaceApplications
  readonly openWith: (path: string, application: string) => Promise<boolean>
  readonly onOpenReviewFile: (path: string) => void
  readonly onClose: () => void
  readonly fullscreen: boolean
  readonly onToggleFullscreen: () => void
  readonly wrap: boolean
  readonly onToggleWrap: () => void
  /** Context panel rendered when no preview is active. */
  readonly context: ReactNode
}

/**
 * Render the aside body.
 *
 * @param props - preview targets, readers and the fallback context panel.
 * @returns the active preview or the context panel.
 */
export function LoomAsideBody({
  t, review, preview, previewFileMode, workspaceId, workspaceRoot, attemptId, sessionId,
  loadChanges, readFile, readBytes, openPath, applications, openWith, fileDrag, onOpenReviewFile,
  onClose, fullscreen, onToggleFullscreen, wrap, onToggleWrap, context,
}: LoomAsideBodyProps): ReactNode {
  if (review !== undefined) {
    return <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}>
      <div style={previewHeader}>
        <strong style={{ fontSize: 'var(--text-compact-size)' }}>{t('diff.preview')}</strong>
        <span style={{ ...metaLine, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t('review.title', { turn: String(review.turn) })}</span>
        <Button size="sm" variant="ghost" icon={<IconCloseOutlineRegular />} aria-label={t('form.close')} title={t('form.close')} onClick={onClose} style={{ marginLeft: 'auto', width: 26, height: 26, padding: 0, justifyContent: 'center' }} />
      </div>
      <LoomReviewPreview
        t={t}
        sessionId={review.sessionId}
        seq={review.seq}
        initialIndex={review.index}
        wrap={wrap}
        onToggleWrap={onToggleWrap}
        onOpenFile={onOpenReviewFile}
        fullscreen={fullscreen}
        onToggleFullscreen={onToggleFullscreen}
      />
    </div>
  }
  if (preview !== undefined && preview.mode === 'changes') {
    return <LoomChangesPreview
      t={t}
      workspaceId={workspaceId}
      attemptId={attemptId}
      workspaceRoot={workspaceRoot}
      loadChanges={loadChanges}
      wrap={wrap}
      onToggleWrap={onToggleWrap}
      onClose={onClose}
      fullscreen={fullscreen}
      onToggleFullscreen={onToggleFullscreen}
    />
  }
  if (preview !== undefined) {
    return <LoomFilePreview
      t={t}
      workspaceId={workspaceId}
      workspaceRoot={workspaceRoot}
      attemptId={attemptId}
      sessionId={sessionId}
      filePath={preview.path}
      initialMode={previewFileMode}
      loadChanges={loadChanges}
      readFile={readFile}
      readBytes={readBytes}
      openPath={openPath}
      fileDrag={fileDrag}
      applications={applications}
      openWith={openWith}
      onClose={onClose}
      fullscreen={fullscreen}
      onToggleFullscreen={onToggleFullscreen}
      wrap={wrap}
      onToggleWrap={onToggleWrap}
    />
  }
  return <>{context}</>
}
