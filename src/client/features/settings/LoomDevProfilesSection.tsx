/**
 * Settings section for reusable development profiles.
 *
 * Two tabs: the profile library and the per-project binding that resolves those
 * profiles into one effective stage policy.
 */
import { useEffect, useState, type ReactNode } from 'react'
import type {
  DevProfile, DevProfileSummary, LoomExtensionInfo, LoomExtensionTaskConfig, ProjectRecord,
} from 'dsh-workloom/types'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import { Button, Tag } from '../../ui/primitives.ts'
import type { LoomDevFlowPort } from '../../../ports/loom-host.ts'
import { formatTimestamp } from '../../shared/format.ts'
import type { LoomKey } from '../../shared/locales.ts'
import { LoomDevProfileEditor } from './LoomDevProfileEditor.tsx'
import { LoomDevProfileBinding } from './LoomDevProfileBinding.tsx'
import { disabledExtensionIds } from './extension-availability.ts'
import classes from './LoomSettingsPage.module.css'

type Translate = (key: LoomKey, params?: Readonly<Record<string, string>>) => string

/** Inputs for the development-profile settings section. */
export interface LoomDevProfilesSectionProps {
  readonly t: Translate
  readonly devFlow: LoomDevFlowPort
  readonly projects: readonly ProjectRecord[]
  readonly extensionCatalog: Readonly<Record<string, LoomExtensionTaskConfig>> | undefined
  readonly listExtensions: () => Promise<RemoteResult<readonly LoomExtensionInfo[]>>
}

type Page =
  | { readonly kind: 'list' }
  | { readonly kind: 'editor'; readonly profileId?: string; readonly copyFrom?: DevProfile }

type Tab = 'library' | 'bindings'

function scopeLabel(t: Translate, scope: DevProfileSummary['scope']): string {
  if (scope === 'builtin') return t('settings.profileBuiltin')
  if (scope === 'project') return t('settings.profileProject')
  return t('settings.profileShared')
}

/**
 * Render the profile library and project binding tabs.
 *
 * @param props - translator, Host port and the projects a binding may target.
 * @returns the development-profile section.
 */
export function LoomDevProfilesSection({ t, devFlow, projects, extensionCatalog, listExtensions }: LoomDevProfilesSectionProps): ReactNode {
  const [tab, setTab] = useState<Tab>('library')
  const [page, setPage] = useState<Page>({ kind: 'list' })
  const [rows, setRows] = useState<readonly DevProfileSummary[]>()
  const [loading, setLoading] = useState(true)
  const [message, setMessage] = useState<string>()
  const [disabledExtensions, setDisabledExtensions] = useState<ReadonlySet<string>>(new Set())

  async function reload(): Promise<void> {
    setLoading(true)
    try {
      const result = await devFlow.profiles()
      if (!result.ok) { setMessage(result.error.message); return }
      setRows(result.value)
      setMessage(undefined)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { if (tab === 'library') void reload() }, [tab])

  useEffect(() => {
    let live = true
    const referenced = (rows ?? []).flatMap(row => row.stageIds)
    void disabledExtensionIds({ listExtensions, catalog: extensionCatalog, referenced }).then(disabled => {
      if (live) setDisabledExtensions(disabled)
    })
    return () => { live = false }
  }, [rows, extensionCatalog, listExtensions])

  if (page.kind === 'editor') {
    return <div className={classes.panel}>
      <LoomDevProfileEditor
        t={t}
        devFlow={devFlow}
        {...(page.profileId === undefined ? {} : { profileId: page.profileId })}
        {...(page.copyFrom === undefined ? {} : { copyFrom: page.copyFrom })}
        disabledExtensions={disabledExtensions}
        onBack={() => setPage({ kind: 'list' })}
        onSaved={() => { void reload() }}
      />
    </div>
  }

  return <div className={classes.panel}>
    <div className={classes.devFlowShell}>
      <div className={classes.devFlowOverviewHead}>
        <div className={classes.devFlowOverviewHeadText}>
          <h3 className={classes.devFlowOverviewTitle}>{t('settings.devProfiles')}</h3>
          <p className={classes.hint}>{t('settings.devProfilesHint')}</p>
        </div>
        <div className={classes.devFlowDetailActions}>
          <Button variant="outline" size="sm" onClick={() => setPage({ kind: 'editor' })}>{t('settings.profileNew')}</Button>
        </div>
      </div>
      <div className={classes.devFlowTabs} role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'library'} className={`${classes.devFlowTab} ${tab === 'library' ? classes.devFlowTabActive : ''}`} onClick={() => setTab('library')}>{t('settings.profileLibrary')}</button>
        <button type="button" role="tab" aria-selected={tab === 'bindings'} className={`${classes.devFlowTab} ${tab === 'bindings' ? classes.devFlowTabActive : ''}`} onClick={() => setTab('bindings')}>{t('settings.profileBindings')}</button>
      </div>
      {message !== undefined && <p className={classes.notice} data-tone="error">{message}</p>}
      {tab === 'library'
        ? loading && rows === undefined
          ? <p className={classes.hint}>{t('settings.profileLoading')}</p>
          : (rows?.length ?? 0) === 0
            ? <p className={classes.hint}>{t('settings.profileEmpty')}</p>
            : <div className={classes.devFlowVariants} role="list">
              {rows?.map(row => {
                const blocked = row.stageIds.filter(stageId => disabledExtensions.has(stageId))
                return <article key={row.id} className={classes.devFlowVariant} role="listitem">
                <button type="button" className={classes.devFlowVariantMain} onClick={() => setPage({ kind: 'editor', profileId: row.id })}>
                  <span className={classes.devFlowVariantText}>
                    <span className={classes.devFlowVariantHead}>
                      <span className={classes.devFlowVariantName}>{row.name}</span>
                      <Tag tone="quiet">{scopeLabel(t, row.scope)}</Tag>
                      {!row.editable && <Tag tone="quiet">{t('settings.profileReadonly')}</Tag>}
                      {blocked.length > 0 && <Tag tone="warning">{t('settings.profileExtensionBlockedCount').replace('{count}', String(blocked.length))}</Tag>}
                    </span>
                    <span className={classes.devFlowVariantId}>{row.id}</span>
                    <span className={classes.devFlowVariantDescription}>{row.description}</span>
                  </span>
                  <span className={classes.devFlowVariantAside}>
                    <span className={classes.devFlowVariantMeta}>{t('settings.profileStageCount').replace('{count}', String(row.stageIds.length))}</span>
                    <span className={classes.devFlowVariantMeta}>{t('settings.profileUsedBy').replace('{count}', String(row.usedByProjects))}</span>
                    <span className={classes.devFlowVariantMeta}>{formatTimestamp(row.updatedAt) ?? row.revision.slice(0, 8)}</span>
                  </span>
                </button>
                <div className={classes.devFlowVariantFoot}>
                  <span className={classes.devFlowVariantFootText}>{row.revision.slice(0, 8)}</span>
                  <button type="button" className={classes.devFlowLink} onClick={() => {
                    void (async () => {
                      const result = await devFlow.profile(row.id)
                      if (!result.ok) { setMessage(result.error.message); return }
                      setPage({ kind: 'editor', copyFrom: result.value.profile })
                    })()
                  }}>{t('settings.profileCopy')}</button>
                </div>
              </article>
              })}</div>
        : <LoomDevProfileBinding
          t={t}
          devFlow={devFlow}
          projects={projects}
          profiles={rows ?? []}
          disabledExtensions={disabledExtensions}
          onChanged={() => { void reload() }}
        />}
    </div>
  </div>
}
