/**
 * Whole-workspace comparison rendered inside the Loom right aside.
 *
 * The bottom panel keeps the split tree/hunks layout; the aside is narrow, so
 * the same `LoomDiff` switches to a stacked tree above the selected hunks.
 */
import type { CSSProperties, ReactNode } from 'react'
import { Button, IconCloseOutlineRegular, IconFullscreenOutlineRegular } from '../../ui/primitives.ts'
import type { LoomKey } from '../../shared/locales.ts'
import { LoomDiff, type LoadWorkspaceChanges } from './LoomDiff.tsx'
import { COLORS } from '../../ui/tokens.ts'

type Translate = (key: LoomKey) => string

/** Inputs for the aside's workspace comparison. */
export interface LoomChangesPreviewProps {
  readonly t: Translate
  readonly workspaceId: string | undefined
  readonly attemptId?: string | undefined
  /** Workspace root shown beside the title for orientation. */
  readonly workspaceRoot?: string | undefined
  readonly loadChanges: LoadWorkspaceChanges
  readonly wrap: boolean
  readonly onToggleWrap: () => void
  readonly onClose: () => void
  readonly fullscreen: boolean
  readonly onToggleFullscreen: () => void
}

const header: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  padding: '9px 12px',
  borderBottom: `0.5px solid ${COLORS.border}`,
  flex: 'none',
  minWidth: 0,
}

const title: CSSProperties = { flex: 'none', fontSize: 'var(--text-compact-size)' }
const path: CSSProperties = {
  minWidth: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  color: COLORS.faint,
  fontFamily: 'ui-monospace, monospace',
  fontSize: 'var(--text-nano-size)',
}
const actions: CSSProperties = { marginLeft: 'auto', display: 'inline-flex', alignItems: 'center', gap: 2, flex: 'none' }
const body: CSSProperties = { flex: 1, minHeight: 0, overflow: 'hidden' }

/**
 * Render the workspace comparison in the aside.
 *
 * @param props - task workspace, change reader and preview controls.
 * @returns the aside comparison.
 */
export function LoomChangesPreview({
  t, workspaceId, attemptId, workspaceRoot, loadChanges, wrap, onToggleWrap, onClose, fullscreen, onToggleFullscreen,
}: LoomChangesPreviewProps): ReactNode {
  return <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0, flex: 1 }}>
    <div style={header}>
      <strong style={title}>{t('diff.changesTitle')}</strong>
      {workspaceRoot !== undefined && <span style={path} title={workspaceRoot}>{workspaceRoot}</span>}
      <span style={actions}>
        <Button
          size="sm"
          variant="ghost"
          aria-label={fullscreen ? t('diff.exitFullscreen') : t('diff.fullscreen')}
          title={fullscreen ? t('diff.exitFullscreen') : t('diff.fullscreen')}
          onClick={onToggleFullscreen}
          style={{ width: 26, height: 26, padding: 0, justifyContent: 'center' }}
        >
          <IconFullscreenOutlineRegular size={13} />
        </Button>
        <Button
          size="sm"
          variant="ghost"
          aria-label={t('form.close')}
          title={t('form.close')}
          onClick={onClose}
          style={{ width: 26, height: 26, padding: 0, justifyContent: 'center' }}
        >
          <IconCloseOutlineRegular size={13} />
        </Button>
      </span>
    </div>
    <div style={body}>
      <LoomDiff
        t={t}
        workspaceId={workspaceId}
        attemptId={attemptId}
        loadChanges={loadChanges}
        wrap={wrap}
        onToggleWrap={onToggleWrap}
        layout="stacked"
      />
    </div>
  </div>
}
