/**
 * Project binding overview.
 *
 * The first screen lists every project, what it references and whether it still
 * uses the default. Editing one binding opens its own page; removing a binding
 * is an explicit action here instead of "save with no profiles".
 */
import { useEffect, useState, type ReactNode } from 'react'
import type { DevProfileSummary, ProjectDevBindingSummary, ProjectRecord } from 'dsh-workloom/types'
import { Button, Tag } from '../../ui/primitives.ts'
import type { LoomDevFlowPort } from '../../../ports/loom-host.ts'
import type { LoomKey } from '../../shared/locales.ts'
import { LoomDevProfileBindingEditor } from './LoomDevProfileBindingEditor.tsx'
import classes from './LoomSettingsPage.module.css'

type Translate = (key: LoomKey, params?: Readonly<Record<string, string>>) => string

/** Inputs for the project binding section. */
export interface LoomDevProfileBindingProps {
  readonly t: Translate
  readonly devFlow: LoomDevFlowPort
  readonly projects: readonly ProjectRecord[]
  readonly profiles: readonly DevProfileSummary[]
  /** Stage extension ids the Host currently cannot run. */
  readonly disabledExtensions: ReadonlySet<string>
  /** Notify the library so a saved or removed binding updates its usage count. */
  readonly onChanged?: (() => void) | undefined
}

/**
 * Render the binding overview and open one project's editor.
 *
 * @param props - translator, Host port, projects and the profile library.
 * @returns the binding overview or the selected editor.
 */
export function LoomDevProfileBinding({ t, devFlow, projects, profiles, disabledExtensions, onChanged }: LoomDevProfileBindingProps): ReactNode {
  const [summaries, setSummaries] = useState<readonly ProjectDevBindingSummary[]>()
  const [selectedId, setSelectedId] = useState<string>()
  const [confirmId, setConfirmId] = useState<string>()
  const [busyId, setBusyId] = useState<string>()
  const [error, setError] = useState<string>()

  async function reload(): Promise<void> {
    if (projects.length === 0) return
    try {
      const result = await devFlow.devBindings(projects.map(project => project.id))
      if (!result.ok) { setError(result.error.message); return }
      setSummaries(result.value)
      setError(undefined)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    }
  }

  useEffect(() => { void reload() }, [devFlow, projects])

  const selected = projects.find(project => project.id === selectedId)
  if (selected !== undefined) {
    return <LoomDevProfileBindingEditor
      t={t}
      devFlow={devFlow}
      projectId={selected.id}
      projectName={selected.config.name}
      profiles={profiles}
      disabledExtensions={disabledExtensions}
      onBack={() => setSelectedId(undefined)}
      onChanged={() => { void reload(); onChanged?.() }}
    />
  }

  async function unbind(projectId: string): Promise<void> {
    const summary = summaries?.find(row => row.projectId === projectId)
    if (summary === undefined || summary.isDefault) return
    setBusyId(projectId)
    try {
      const result = await devFlow.deleteDevBinding({ projectId, expectedRevision: summary.revision })
      if (!result.ok) { setError(result.error.message); return }
      setConfirmId(undefined)
      await reload()
      onChanged?.()
    } finally {
      setBusyId(undefined)
    }
  }

  if (projects.length === 0) return <p className={classes.hint}>{t('settings.profileNoProjects')}</p>

  return <div className={classes.devFlowDetailMain}>
    <p className={classes.hint}>{t('settings.profileBindingOverviewHint')}</p>
    {error !== undefined && <p className={classes.notice} data-tone="error">{error}</p>}
    {summaries === undefined && <p className={classes.hint}>{t('settings.profileBindingLoading')}</p>}
    <div className={classes.devFlowVariants} role="list">
      {projects.map(project => {
        const summary = summaries?.find(row => row.projectId === project.id)
        const unbound = summary !== undefined && (summary.isDefault || summary.profileRefs.length === 0)
        const canUnbind = summary !== undefined && !summary.isDefault
        const names = summary?.profileRefs.map(ref => ref.name).join(' + ') ?? ''
        return <article key={project.id} className={classes.devFlowVariant} role="listitem">
          <button type="button" className={classes.devFlowVariantMain} onClick={() => setSelectedId(project.id)}>
            <span className={classes.devFlowVariantText}>
              <span className={classes.devFlowVariantHead}>
                <span className={classes.devFlowVariantName}>{project.config.name}</span>
                {unbound && <Tag tone="quiet">{t('settings.profileUnbound')}</Tag>}
                {(summary?.conflictCount ?? 0) > 0 && <Tag tone="warning">{t('settings.profileConflictCount').replace('{count}', String(summary?.conflictCount ?? 0))}</Tag>}
              </span>
              <span className={classes.devFlowVariantId}>{project.id}</span>
              <span className={classes.devFlowVariantDescription}>
                {summary === undefined
                  ? t('settings.profileBindingLoading')
                  : unbound ? t('settings.profileUnbound') : names}
              </span>
            </span>
            <span className={classes.devFlowVariantAside}>
              <span className={classes.devFlowVariantMeta}>
                {unbound
                  ? '—'
                  : t('settings.profileBindingRefCount').replace('{count}', String(summary?.profileRefs.length ?? 0))}
              </span>
              {!unbound && (summary?.overriddenStages.length ?? 0) > 0 && <span className={classes.devFlowVariantMeta}>
                {t('settings.profileBindingOverrideCount').replace('{count}', String(summary?.overriddenStages.length ?? 0))}
              </span>}
            </span>
          </button>
          <div className={classes.devFlowVariantFoot}>
            <span className={classes.devFlowVariantFootText}>{summary === undefined ? '—' : summary.revision.slice(0, 8)}</span>
            <button type="button" className={classes.devFlowLink} onClick={() => setSelectedId(project.id)}>{t('settings.profileEditBinding')}</button>
            {canUnbind && <button type="button" className={classes.devFlowLink} disabled={busyId === project.id} onClick={() => setConfirmId(project.id)}>{t('settings.profileUnbind')}</button>}
          </div>
          {confirmId === project.id && <div className={classes.profileConflictActions}>
            <span className={classes.hint}>{t('settings.profileUnbindConfirm')}</span>
            <Button variant="outline" size="sm" disabled={busyId === project.id} onClick={() => { void unbind(project.id) }}>{t('settings.profileUnbindConfirmAction')}</Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirmId(undefined)}>{t('settings.profileUnbindCancel')}</Button>
          </div>}
        </article>
      })}
    </div>
  </div>
}
