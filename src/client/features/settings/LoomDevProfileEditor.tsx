/**
 * Editor for one reusable development profile.
 *
 * A profile owns one policy per dev-flow stage. The editor keeps the whole
 * stage map in memory and saves it with the profile revision as an optimistic
 * lock, so two open Settings pages cannot silently overwrite each other.
 */
import { useEffect, useState, type ReactNode } from 'react'
import type { DevProfile, DevProfileScope, DevProfileView, StagePolicy } from 'dsh-workloom/types'
import { Button, IconChevronLeftOutlineRegular, Tag } from '../../ui/primitives.ts'
import { LoomButton } from '../../ui/Button.tsx'
import { LoomSelect } from '../../ui/Select.tsx'
import { stageLabelKey } from '../devflow/index.ts'
import { formatTimestamp } from '../../shared/format.ts'
import { formatStagePolicyPrompt } from '../../../shared/dev-profile-prompt.ts'
import type { LoomDevFlowPort } from '../../../ports/loom-host.ts'
import type { LoomKey } from '../../shared/locales.ts'
import { LoomDevProfileStageForm } from './LoomDevProfileStageForm.tsx'
import classes from './LoomSettingsPage.module.css'

type Translate = (key: LoomKey, params?: Readonly<Record<string, string>>) => string

const STAGE_IDS = ['requirement', 'design', 'code', 'test', 'accept', 'delivery'] as const

/** Inputs for the profile editor page. */
export interface LoomDevProfileEditorProps {
  readonly t: Translate
  readonly devFlow: LoomDevFlowPort
  /** Existing profile to edit; absent creates a new one. */
  readonly profileId?: string | undefined
  /** Source profile when copying an existing one into a new profile. */
  readonly copyFrom?: DevProfile | undefined
  /** Stage extension ids the Host currently cannot run. */
  readonly disabledExtensions: ReadonlySet<string>
  readonly onBack: () => void
  readonly onSaved?: (() => void) | undefined
}

interface Message {
  readonly tone: 'error' | 'success'
  readonly text: string
}

/**
 * Render and save one development profile.
 *
 * @param props - translator, Host port, optional profile and back action.
 * @returns the editor page.
 */
export function LoomDevProfileEditor({ t, devFlow, profileId, copyFrom, disabledExtensions, onBack, onSaved }: LoomDevProfileEditorProps): ReactNode {
  const [view, setView] = useState<DevProfileView>()
  const [name, setName] = useState(copyFrom?.name ?? '')
  const [description, setDescription] = useState(copyFrom?.description ?? '')
  const [scope, setScope] = useState<DevProfileScope>(copyFrom?.scope === 'project' ? 'project' : 'shared')
  const [stages, setStages] = useState<Record<string, StagePolicy>>({})
  const [stageId, setStageId] = useState<string>('requirement')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<Message>()

  useEffect(() => {
    let live = true
    setLoading(true)
    void (async () => {
      try {
        if (profileId !== undefined) {
          const result = await devFlow.profile(profileId)
          if (!live) return
          if (!result.ok) { setMessage({ tone: 'error', text: result.error.message }); return }
          setView(result.value)
          setName(result.value.profile.name)
          setDescription(result.value.profile.description)
          setStages({ ...result.value.profile.stages })
          return
        }
        if (copyFrom !== undefined) {
          setName(`${copyFrom.name} ${t('settings.profileCopySuffix')}`)
          setDescription(copyFrom.description)
          setStages({ ...copyFrom.stages })
          return
        }
        const builtin = await devFlow.profile('builtin-default')
        if (!live) return
        if (!builtin.ok) { setMessage({ tone: 'error', text: builtin.error.message }); return }
        setStages({ ...builtin.value.profile.stages })
      } finally {
        if (live) setLoading(false)
      }
    })()
    return () => { live = false }
  }, [profileId, copyFrom, devFlow])

  const current = stages[stageId]
  const editable = view === undefined || view.editable

  async function save(): Promise<void> {
    setSaving(true)
    setMessage(undefined)
    try {
      const result = await devFlow.saveProfile({
        ...(profileId === undefined ? {} : { id: profileId }),
        name,
        description,
        scope,
        stages,
        expectedRevision: view?.profile.revision ?? '',
      })
      if (!result.ok) { setMessage({ tone: 'error', text: result.error.message }); return }
      setView(result.value.view)
      setMessage({ tone: 'success', text: t('settings.profileSaved') })
      onSaved?.()
    } catch (error) {
      setMessage({ tone: 'error', text: error instanceof Error ? error.message : String(error) })
    } finally {
      setSaving(false)
    }
  }

  async function restore(revision: string): Promise<void> {
    if (view === undefined) return
    setSaving(true)
    setMessage(undefined)
    try {
      const result = await devFlow.restoreProfile({ id: view.profile.id, expectedRevision: view.profile.revision, revision })
      if (!result.ok) { setMessage({ tone: 'error', text: result.error.message }); return }
      setView(result.value.view)
      setStages({ ...result.value.view.profile.stages })
      setMessage({ tone: 'success', text: t('settings.profileRestored') })
    } catch (error) {
      setMessage({ tone: 'error', text: error instanceof Error ? error.message : String(error) })
    } finally {
      setSaving(false)
    }
  }

  async function remove(): Promise<void> {
    if (view === undefined) return
    setSaving(true)
    try {
      const result = await devFlow.deleteProfile({ id: view.profile.id, expectedRevision: view.profile.revision })
      if (!result.ok) { setMessage({ tone: 'error', text: result.error.message }); return }
      onSaved?.()
      onBack()
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <p className={classes.hint}>{t('settings.profileLoading')}</p>
  const preview = current === undefined ? undefined : formatStagePolicyPrompt(stageId, current)
  return <div className={classes.devFlowDetail}>
    <div className={classes.devFlowDetailTop}>
      <LoomButton variant="ghost" size="sm" icon={<IconChevronLeftOutlineRegular size={12} />} onClick={onBack}>{t('settings.profileBack')}</LoomButton>
    </div>
    <header className={classes.devFlowDetailHead}>
      <div className={classes.devFlowDetailHeadText}>
        <p className={classes.devFlowDetailEyebrow}>{t('settings.devProfiles')}</p>
        <h3 className={classes.devFlowDetailTitle}>{view?.profile.name ?? name}</h3>
        <p className={classes.devFlowDetailSub}>
          {view === undefined ? t('settings.profileCreateHint') : `${view.profile.id} · ${view.profile.revision.slice(0, 8)}`}
        </p>
      </div>
      <div className={classes.devFlowDetailActions}>
        {view !== undefined && view.editable && <Button variant="ghost" size="sm" onClick={() => { void remove() }} disabled={saving}>{t('settings.profileDelete')}</Button>}
        <Button variant="primary" size="sm" onClick={() => { void save() }} disabled={saving || !editable}>{saving ? t('settings.profileSaving') : t('settings.profileSave')}</Button>
      </div>
    </header>
    {message !== undefined && <p className={classes.notice} data-tone={message.tone}>{message.text}</p>}
    <div className={classes.devFlowDetailBody}>
      <div className={classes.devFlowDetailMain}>
        <section className={classes.devFlowCard}>
          <div className={classes.devFlowCardHead}><h4 className={classes.devFlowCardTitle}>{t('settings.profileName')}</h4></div>
          <label className={classes.devFlowField}>
            <span className={classes.devFlowFieldLabel}>{t('settings.profileName')}</span>
            <input className={classes.devFlowInput} value={name} maxLength={80} placeholder={t('settings.profileNamePlaceholder')} onChange={event => setName(event.target.value)} />
          </label>
          <label className={classes.devFlowField}>
            <span className={classes.devFlowFieldLabel}>{t('settings.profileDescription')}</span>
            <input className={classes.devFlowInput} value={description} maxLength={400} placeholder={t('settings.profileDescriptionPlaceholder')} onChange={event => setDescription(event.target.value)} />
          </label>
          <label className={classes.devFlowField}>
            <span className={classes.devFlowFieldLabel}>{t('settings.profileScope')}</span>
            <LoomSelect
              block
              ariaLabel={t('settings.profileScope')}
              value={scope}
              options={[
                { value: 'shared', label: t('settings.profileShared') },
                { value: 'project', label: t('settings.profileProject') },
              ]}
              onChange={value => setScope(value === 'project' ? 'project' : 'shared')}
            />
            <span className={classes.devFlowCardHint}>{scope === 'project' ? t('settings.profileScopeProjectHint') : t('settings.profileScopeSharedHint')}</span>
          </label>
        </section>
        <div className={classes.devFlowTabs} role="tablist" aria-label={t('settings.devFlowStagesAndGates')}>
          {STAGE_IDS.map(id => {
            const blocked = disabledExtensions.has(id)
            const label = t(stageLabelKey(id))
            return <button
              key={id}
              type="button"
              role="tab"
              aria-selected={id === stageId}
              aria-label={blocked ? `${label} · ${t('settings.profileStageDisabled')}` : label}
              className={`${classes.devFlowTab} ${id === stageId ? classes.devFlowTabActive : ''}`}
              onClick={() => setStageId(id)}
            >
              {label}
              {blocked && <span aria-hidden className={classes.devFlowTabAlert} />}
            </button>
          })}
        </div>
        {disabledExtensions.has(stageId) && <p className={classes.notice} data-tone="warning">
          {t('settings.profileExtensionBlockedHint').replace('{names}', t(stageLabelKey(stageId)))}
        </p>}
        {current === undefined
          ? <p className={classes.hint}>{t('settings.profileEmpty')}</p>
          : <LoomDevProfileStageForm
            t={t}
            policy={current}
            onChange={policy => setStages({ ...stages, [stageId]: policy })}
          />}
        <section className={classes.devFlowCard}>
          <div className={classes.devFlowCardHead}>
            <h4 className={classes.devFlowCardTitle}>{t('settings.profilePreview')}</h4>
            <p className={classes.devFlowCardHint}>{preview === undefined ? t('settings.profilePreviewHint') : t('settings.profileBudget').replace('{chars}', String(preview.budget.chars)).replace('{tokens}', String(preview.budget.estimatedTokens))}</p>
          </div>
          {preview !== undefined && preview.budget.trimmed && <p className={classes.notice} data-tone="warning">{t('settings.profileBudgetTrimmed').replace('{parts}', preview.budget.trimmedParts.join(', '))}</p>}
          <pre className={classes.stagePlaybookPreview}>{preview?.text ?? ''}</pre>
        </section>
      </div>
      <aside className={classes.devFlowDetailAside}>
        <section className={classes.devFlowCard}>
          <div className={classes.devFlowCardHead}><h4 className={classes.devFlowCardTitle}>{t('settings.profileHistory')}</h4></div>
          {(view?.revisions.length ?? 0) === 0
            ? <p className={classes.hint}>{t('settings.profileHistoryEmpty')}</p>
            : <ol className={classes.devFlowHistoryList}>
              {view?.revisions.map(entry => <li key={entry.revision} className={classes.devFlowHistoryRow}>
                <span className={classes.devFlowHistoryTime}>{formatTimestamp(entry.savedAt) ?? entry.savedAt}</span>
                <span className={classes.devFlowHistoryRevision}>{entry.revision.slice(0, 8)}</span>
                {entry.revision === view?.profile.revision
                  ? <span className={classes.devFlowHistoryCurrent}>{t('settings.profileCurrent')}</span>
                  : <button type="button" className={classes.devFlowLink} disabled={saving} onClick={() => { void restore(entry.revision) }}>{t('settings.profileRestore')}</button>}
              </li>)}
            </ol>}
        </section>
        <section className={classes.devFlowCard}>
          <div className={classes.devFlowCardHead}><h4 className={classes.devFlowCardTitle}>{t('settings.profileUsedBy').replace('{count}', String(view?.usedByProjects ?? 0))}</h4></div>
          {view !== undefined && view.builtin && <Tag tone="quiet">{t('settings.profileBuiltin')}</Tag>}
        </section>
      </aside>
    </div>
  </div>
}
