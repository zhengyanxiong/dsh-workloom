/**
 * Baseline Lock selector shared by every isolated-workspace creation form.
 *
 * The panel makes the Lock that a new workspace will use visible, reports which
 * version repositories it misses, and offers the two acknowledged exits from an
 * incomplete coverage: generate a new Lock, or confirm a partial workspace.
 */
import { useEffect, useRef, useState, type CSSProperties, type JSX } from 'react'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import type {
  GenerateLockRequest, Lock, ProjectRecord, VersionRecord, WorkspacePlan, WorkspacePlanRequest,
} from 'dsh-workloom/types'
import { Button, IconInfoOutlineRegular } from '../../ui/primitives.ts'
import { COLORS } from '../../ui/tokens.ts'
import { LoomSelect } from '../../ui/Select.tsx'
import { formatTimestamp } from '../../shared/format.ts'
import type { LoomKey } from '../../shared/locales.ts'
import { branchError, card, field, fieldLabel, hint, mono } from '../forms/styles.ts'

type Translate = (key: LoomKey, params?: Readonly<Record<string, string>>) => string

/** One admissible baseline choice for a new workspace. */
export interface WorkspaceLockSelection {
  readonly lockId: string
  /** Repository ids pinned by the Lock; one branch is created per entry. */
  readonly sourceIds: readonly string[]
  /** False when the Lock misses at least one version repository. */
  readonly complete: boolean
  /** The user explicitly accepted a partial workspace in the second confirmation. */
  readonly allowIncomplete: boolean
}

/** Inputs for {@link WorkspaceLockPanel}. */
export interface WorkspaceLockPanelProps {
  readonly t: Translate
  readonly version: VersionRecord
  readonly project: ProjectRecord
  readonly inspect: (request: WorkspacePlanRequest) => Promise<RemoteResult<WorkspacePlan>>
  readonly generateLock: (request: GenerateLockRequest) => Promise<RemoteResult<Lock>>
  readonly onSelectionChange: (selection: WorkspaceLockSelection | undefined) => void
  /** Refresh the surrounding catalog after a new Lock was generated. */
  readonly onLockGenerated?: (() => void) | undefined
}

const warnBox: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 8, padding: '11px 12px', borderRadius: 8, border: `0.5px solid color-mix(in srgb, ${COLORS.warn} 45%, transparent)`, background: `color-mix(in srgb, ${COLORS.warn} 9%, transparent)` }
const okBox: CSSProperties = { display: 'flex', flexDirection: 'column', gap: 6, padding: '10px 12px', borderRadius: 8, border: `0.5px solid color-mix(in srgb, ${COLORS.green} 40%, transparent)`, background: `color-mix(in srgb, ${COLORS.green} 8%, transparent)`, color: COLORS.text, fontSize: 'var(--text-small-size)', lineHeight: 1.55 }
const title: CSSProperties = { margin: 0, display: 'flex', alignItems: 'flex-start', gap: 6, color: COLORS.text, fontSize: 'var(--text-compact-size)', fontWeight: 500, lineHeight: 1.45 }
const actions: CSSProperties = { display: 'flex', gap: 8, flexWrap: 'wrap' }
const tag: CSSProperties = { display: 'inline-flex', alignItems: 'center', padding: '1px 7px', borderRadius: 999, border: `0.5px solid ${COLORS.border}`, color: COLORS.faint, fontSize: 'var(--text-label-size)', lineHeight: 1.5 }
const tagLatest: CSSProperties = { ...tag, color: COLORS.green, borderColor: `color-mix(in srgb, ${COLORS.green} 40%, transparent)` }
const tagMissing: CSSProperties = { ...tag, color: COLORS.error, borderColor: `color-mix(in srgb, ${COLORS.error} 40%, transparent)` }
const tagGenerated: CSSProperties = { ...tag, color: COLORS.accent, borderColor: `color-mix(in srgb, ${COLORS.accent} 40%, transparent)` }
const repoList: CSSProperties = { display: 'flex', flexDirection: 'column', borderRadius: 8, border: `0.5px solid ${COLORS.border}`, overflow: 'hidden', background: COLORS.panel }
const repoHead: CSSProperties = { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8, padding: '9px 12px', borderBottom: `0.5px solid ${COLORS.border}`, background: COLORS.panel2, color: COLORS.dim, fontSize: 'var(--text-small-size)', fontWeight: 500 }
const repoRow: CSSProperties = { display: 'flex', alignItems: 'center', gap: 9, minWidth: 0, padding: '8px 12px', borderTop: `0.5px solid ${COLORS.border}`, color: COLORS.text, fontSize: 'var(--text-small-size)' }
const repoRef: CSSProperties = { ...mono, color: COLORS.faint, minWidth: 0, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }
const repoCommit: CSSProperties = { ...mono, color: COLORS.dim, flex: 'none' }

/**
 * Build the selection a parent form submits from one plan.
 * @param plan - latest host plan.
 * @param lockId - selected Lock, or the plan's own selection.
 * @param acknowledged - whether the user accepted a partial workspace.
 * @returns the submission selection, or undefined when no Lock exists.
 */
function selectionOf(plan: WorkspacePlan, lockId: string | undefined, acknowledged: boolean): WorkspaceLockSelection | undefined {
  const lock = plan.locks.find(candidate => candidate.id === lockId)
    ?? plan.locks.find(candidate => candidate.isSelected)
    ?? plan.locks.at(-1)
  if (lock === undefined) return undefined
  const partial = lock.coverage === 'partial'
  return {
    lockId: lock.id,
    sourceIds: lock.repositories.map(repository => repository.sourceId),
    complete: !partial,
    allowIncomplete: partial && acknowledged,
  }
}

/**
 * Render the baseline Lock selector, its coverage warning and the repository list.
 * @param props - version, host inspection actions and selection callback.
 * @returns the panel.
 */
export function WorkspaceLockPanel({ t, version, project, inspect, generateLock, onSelectionChange, onLockGenerated }: WorkspaceLockPanelProps): JSX.Element {
  const [plan, setPlan] = useState<WorkspacePlan>()
  const [selectedId, setSelectedId] = useState<string>()
  const [generatedId, setGeneratedId] = useState<string>()
  const [confirming, setConfirming] = useState(false)
  const [acknowledged, setAcknowledged] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string>()
  const notify = useRef(onSelectionChange)
  notify.current = onSelectionChange
  const sourceName = (sourceId: string): string => {
    const source = project.config.sources.find(candidate => String(candidate.id) === sourceId)
    return source?.path === undefined || source.path === '' ? sourceId : source.path
  }
  const selected = plan?.locks.find(lock => lock.id === selectedId) ?? plan?.locks.find(lock => lock.isSelected) ?? plan?.locks.at(-1)
  const missing = plan?.missingInLock ?? []
  const partial = selected?.coverage === 'partial'
  const missingNames = missing.map(entry => sourceName(entry.sourceId)).join(', ')
  const versionCount = version.sources.length
  const indexOf = (lockId: string | undefined): number => (plan?.locks.findIndex(lock => lock.id === lockId) ?? -1) + 1
  async function load(lockId?: string): Promise<void> {
    setFailure(undefined)
    try {
      const result = await inspect({ versionId: version.id, ...(lockId === undefined ? {} : { lockId }) })
      if (!result.ok) { setFailure(result.error.message); notify.current(undefined); return }
      setPlan(result.value)
      setSelectedId(result.value.selectedLockId)
      notify.current(selectionOf(result.value, result.value.selectedLockId, false))
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error))
      notify.current(undefined)
    }
  }
  useEffect(() => {
    setPlan(undefined); setSelectedId(undefined); setGeneratedId(undefined); setConfirming(false); setAcknowledged(false)
    void load()
    // The panel rescans whenever the version changes; host actions are stable.
  }, [version.id])
  async function choose(lockId: string): Promise<void> {
    if (lockId === selectedId) return
    setBusy(true); setAcknowledged(false); setConfirming(false)
    try { await load(lockId) } finally { setBusy(false) }
  }
  async function generate(): Promise<void> {
    setBusy(true); setFailure(undefined)
    try {
      const created = await generateLock({ versionId: version.id })
      if (!created.ok) { setFailure(created.error.message); return }
      setGeneratedId(String(created.value.id)); setAcknowledged(false); setConfirming(false)
      await load(String(created.value.id))
      onLockGenerated?.()
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error))
    } finally { setBusy(false) }
  }
  function acceptPartial(): void {
    if (!partial) return
    setAcknowledged(true); setConfirming(false)
    if (plan !== undefined) notify.current(selectionOf(plan, selectedId, true))
  }
  const options = (plan?.locks ?? []).map((lock, index) => {
    const suffix = [lock.coverage === 'partial' ? t('workspace.lock.missingCount', { count: String(missingIn(lock, version)) }) : undefined, lock.isLatest ? t('workspace.lock.latest') : undefined]
      .filter((part): part is string => part !== undefined)
    return {
      value: lock.id,
      label: `${t('workspace.lock.option', { index: String(index + 1), time: formatTimestamp(lock.createdAt) ?? '', count: String(lock.repositories.length) })}${suffix.length === 0 ? '' : ` · ${suffix.join(' · ')}`}`,
    }
  })
  return <div style={card}>
    <div style={field}>
      <span style={fieldLabel}>{t('workspace.lock.baseline')} <span style={tag}>{t('workspace.lock.baselineHint')}</span></span>
      {plan === undefined
        ? <p style={hint}>{failure === undefined ? t('workspace.lock.loading') : t('workspace.lock.loadFailed', { detail: failure })}</p>
        : plan.locks.length === 0
          ? <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <p style={branchError}><IconInfoOutlineRegular size={13} />{t('workspace.lock.none')}</p>
              <div style={actions}><Button type="button" variant="primary" disabled={busy} onClick={() => { void generate() }}>{busy ? t('workspace.lock.generating') : t('workspace.lock.generate')}</Button></div>
            </div>
          : <LoomSelect block ariaLabel={t('workspace.lock.baseline')} value={selected?.id ?? ''} options={options} disabled={busy} onChange={value => { void choose(value) }} />}
    </div>
    {plan !== undefined && plan.locks.length > 0 && <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
      {selected?.isLatest === true && <span style={tagLatest}>{t('workspace.lock.latest')}</span>}
      {selected?.coverage === 'partial' && <span style={tagMissing}>{t('workspace.lock.missingCount', { count: String(missing.length) })}</span>}
      {selectedId !== undefined && selectedId === generatedId && <span style={tagGenerated}>{t('workspace.lock.generated')}</span>}
      <span style={hint}>{plan.locks.length > 1 ? t('workspace.lock.countHint', { count: String(plan.locks.length) }) : t('workspace.lock.baselineHint')}</span>
    </div>}
    {plan !== undefined && partial && !acknowledged && !confirming && <div style={warnBox}>
      <p style={title}><IconInfoOutlineRegular size={14} />{t('workspace.lock.missingTitle', { sources: missingNames })}</p>
      <p style={{ margin: 0, color: COLORS.dim, fontSize: 'var(--text-small-size)', lineHeight: 1.6 }}>
        {t('workspace.lock.missingBody', { version: String(versionCount), lock: String(selected?.repositories.length ?? 0), sources: missingNames })}
      </p>
      {plan.recommendation === 'choose-lock' && <p style={hint}>{t('workspace.lock.chooseHint', { sources: missingNames })}</p>}
      <div style={actions}>
        <Button type="button" variant="primary" disabled={busy} onClick={() => { void generate() }}>{busy ? t('workspace.lock.generating') : t('workspace.lock.generate')}</Button>
        <Button type="button" variant="outline" disabled={busy} onClick={() => setConfirming(true)}>{t('workspace.lock.usePartial')}</Button>
      </div>
    </div>}
    {plan !== undefined && selected?.coverage !== 'partial' && selected !== undefined && <div style={okBox}>
      {selectedId === generatedId && generatedId !== undefined
        ? t('workspace.lock.generatedBody', { index: String(indexOf(generatedId)), count: String(selected.repositories.length) })
        : t('workspace.lock.fullTitle', { count: String(versionCount) })}
    </div>}
    {acknowledged && partial && <div style={warnBox}>
      <p style={title}><IconInfoOutlineRegular size={14} />{t('workspace.lock.degraded', { lock: String(selected?.repositories.length ?? 0), sources: missingNames })}</p>
      <p style={{ margin: 0, color: COLORS.dim, fontSize: 'var(--text-small-size)', lineHeight: 1.6 }}>{t('workspace.lock.confirmNote', { sources: missingNames })}</p>
    </div>}
    {confirming && partial && <div role="alert" style={warnBox}>
      <p style={title}>{t('workspace.lock.confirmTitle')}</p>
      <p style={{ margin: 0, color: COLORS.dim, fontSize: 'var(--text-small-size)', lineHeight: 1.6 }}>{t('workspace.lock.confirmBody', { lock: String(selected?.repositories.length ?? 0), version: String(versionCount) })}</p>
      <p style={{ margin: 0, color: COLORS.error, fontSize: 'var(--text-small-size)', lineHeight: 1.6 }}>{t('workspace.lock.confirmMissing', { sources: missingNames })}</p>
      <p style={{ margin: 0, color: COLORS.dim, fontSize: 'var(--text-small-size)', lineHeight: 1.6 }}>{t('workspace.lock.confirmNote', { sources: missingNames })}</p>
      <div style={actions}>
        <Button type="button" variant="primary" disabled={busy} onClick={acceptPartial}>{t('workspace.lock.confirmAccept')}</Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={() => setConfirming(false)}>{t('form.cancel')}</Button>
      </div>
    </div>}
    {plan !== undefined && selected !== undefined && <div style={repoList}>
      <div style={repoHead}>
        <span>{t('workspace.lock.reposTitle')}</span>
        <span style={mono}>{t('workspace.lock.reposCount', { included: String(selected.repositories.length - extraCount(selected, version)), total: String(versionCount) })}</span>
      </div>
      {version.sources.map(source => {
        const pinned = selected.repositories.find(repository => repository.sourceId === String(source.sourceId))
        return <label key={String(source.sourceId)} style={{ ...repoRow, ...(pinned === undefined ? { color: COLORS.faint } : {}) }}>
          <input type="checkbox" checked={pinned !== undefined} disabled aria-label={sourceName(String(source.sourceId))} />
          <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sourceName(String(source.sourceId))}</span>
          <span style={repoRef}>{source.ref}</span>
          {pinned === undefined
            ? <span style={tagMissing}>{t('workspace.lock.notInLock')}</span>
            : <span style={repoCommit}>{pinned.commit.slice(0, 7)}</span>}
        </label>
      })}
    </div>}
    {plan !== undefined && partial && !acknowledged && <p style={hint}>{t('workspace.lock.saveBlocked', { count: String(missing.length) })}</p>}
    {plan !== undefined && (!partial || acknowledged) && <p style={hint}>{t('workspace.lock.ready', { count: String(selected?.repositories.length ?? 0) })}</p>}
    {failure !== undefined && plan !== undefined && <p style={branchError}><IconInfoOutlineRegular size={13} />{t('workspace.lock.loadFailed', { detail: failure })}</p>}
  </div>
}

/**
 * Count how many repositories a Lock pins that the version does not list.
 * @param lock - selected Lock.
 * @param version - owning version.
 * @returns the extra repository count.
 */
function extraCount(lock: WorkspacePlan['locks'][number], version: VersionRecord): number {
  const versionIds = new Set(version.sources.map(source => String(source.sourceId)))
  return lock.repositories.filter(repository => !versionIds.has(repository.sourceId)).length
}

/**
 * Count the version repositories a candidate Lock misses.
 * @param lock - candidate Lock.
 * @param version - owning version.
 * @returns missing repository count for the option label.
 */
function missingIn(lock: WorkspacePlan['locks'][number], version: VersionRecord): number {
  const pinned = new Set(lock.repositories.map(repository => repository.sourceId))
  return version.sources.filter(source => !pinned.has(String(source.sourceId))).length
}
