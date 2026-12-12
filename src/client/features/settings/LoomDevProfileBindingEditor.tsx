/**
 * Editor for one project's development-profile binding.
 *
 * Reached from the binding overview, so the page keeps a back action and names
 * the project instead of asking the user to pick one again.
 */
import { useEffect, useState, type ReactNode } from 'react'
import type {
  DevProfileRef, DevProfileSummary, PolicyConflict, PolicyConflictResolution,
  ProjectDevBindingView, StagePolicyOverride,
} from 'dsh-workloom/types'
import { Button, IconChevronLeftOutlineRegular, Tag } from '../../ui/primitives.ts'
import { LoomButton } from '../../ui/Button.tsx'
import { LoomSelect } from '../../ui/Select.tsx'
import { stageLabelKey } from '../devflow/index.ts'
import type { LoomDevFlowPort } from '../../../ports/loom-host.ts'
import type { LoomKey } from '../../shared/locales.ts'
import classes from './LoomSettingsPage.module.css'

type Translate = (key: LoomKey, params?: Readonly<Record<string, string>>) => string

const STAGE_IDS = ['requirement', 'design', 'code', 'test', 'accept', 'delivery'] as const

/** Inputs for the binding editor page. */
export interface LoomDevProfileBindingEditorProps {
  readonly t: Translate
  readonly devFlow: LoomDevFlowPort
  readonly projectId: string
  readonly projectName: string
  readonly profiles: readonly DevProfileSummary[]
  readonly disabledExtensions: ReadonlySet<string>
  readonly onBack: () => void
  readonly onChanged: () => void
}

function conflictKey(stageId: string, ruleKind: string, ruleId?: string): string {
  return `${stageId}:${ruleKind}:${ruleId ?? ''}`
}

/**
 * Render and save one project's profile binding.
 *
 * @param props - translator, Host port, project identity and callbacks.
 * @returns the binding editor page.
 */
export function LoomDevProfileBindingEditor({
  t, devFlow, projectId, projectName, profiles, disabledExtensions, onBack, onChanged,
}: LoomDevProfileBindingEditorProps): ReactNode {
  const [view, setView] = useState<ProjectDevBindingView>()
  const [refs, setRefs] = useState<readonly DevProfileRef[]>([])
  const [overrides, setOverrides] = useState<Record<string, StagePolicyOverride>>({})
  const [resolutions, setResolutions] = useState<readonly PolicyConflictResolution[]>([])
  const [addId, setAddId] = useState('')
  const [overrideStage, setOverrideStage] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; text: string }>()

  useEffect(() => {
    let live = true
    setLoading(true)
    void (async () => {
      try {
        const result = await devFlow.devBinding(projectId)
        if (!live) return
        if (!result.ok) { setMessage({ tone: 'error', text: result.error.message }); return }
        setView(result.value)
        setRefs(result.value.binding.profileRefs)
        setOverrides({ ...(result.value.binding.overrides ?? {}) })
        setResolutions(result.value.binding.conflictResolutions ?? [])
      } catch (error) {
        setMessage({ tone: 'error', text: error instanceof Error ? error.message : String(error) })
      } finally {
        if (live) setLoading(false)
      }
    })()
    return () => { live = false }
  }, [projectId, devFlow])

  const available = profiles.filter(profile => !refs.some(ref => ref.profileId === profile.id))
  const overriddenStages = Object.keys(overrides)
  const blockedStages = STAGE_IDS.filter(stageId => disabledExtensions.has(stageId))

  async function save(): Promise<void> {
    if (view === undefined) return
    setSaving(true)
    try {
      const result = await devFlow.saveDevBinding({
        projectId,
        profileRefs: refs,
        ...(overriddenStages.length === 0 ? {} : { overrides }),
        ...(resolutions.length === 0 ? {} : { conflictResolutions: resolutions }),
        expectedRevision: view.binding.revision,
      })
      if (!result.ok) { setMessage({ tone: 'error', text: result.error.message }); return }
      setView(result.value)
      setRefs(result.value.binding.profileRefs)
      setOverrides({ ...(result.value.binding.overrides ?? {}) })
      setResolutions(result.value.binding.conflictResolutions ?? [])
      setMessage({ tone: 'success', text: t('settings.profileBindingSaved') })
      onChanged()
    } catch (error) {
      setMessage({ tone: 'error', text: error instanceof Error ? error.message : String(error) })
    } finally {
      setSaving(false)
    }
  }

  async function unbind(): Promise<void> {
    if (view === undefined) return
    setSaving(true)
    try {
      const result = await devFlow.deleteDevBinding({ projectId, expectedRevision: view.binding.revision })
      if (!result.ok) { setMessage({ tone: 'error', text: result.error.message }); return }
      onChanged()
      onBack()
    } finally {
      setSaving(false)
    }
  }

  function move(index: number, delta: number): void {
    const target = index + delta
    if (target < 0 || target >= refs.length) return
    const next = [...refs]
    const [item] = next.splice(index, 1)
    if (item !== undefined) next.splice(target, 0, item)
    setRefs(next)
  }

  function decide(conflict: PolicyConflict, choice: 'specific' | 'broader'): void {
    const entry: PolicyConflictResolution = {
      stageId: conflict.stageId,
      ruleKind: conflict.ruleKind,
      ...(conflict.ruleId === undefined ? {} : { ruleId: conflict.ruleId }),
      choice,
      specificRevision: conflict.specific.revision,
      broaderRevision: conflict.broader[0]?.revision,
      resolvedAt: new Date().toISOString(),
    }
    setResolutions([
      ...resolutions.filter(item => conflictKey(item.stageId, item.ruleKind, item.ruleId) !== conflictKey(conflict.stageId, conflict.ruleKind, conflict.ruleId)),
      entry,
    ])
  }

  return <div className={classes.devFlowDetail}>
    <div className={classes.devFlowDetailTop}>
      <LoomButton variant="ghost" size="sm" icon={<IconChevronLeftOutlineRegular size={12} />} onClick={onBack}>{t('settings.profileBackToBindings')}</LoomButton>
    </div>
    <header className={classes.devFlowDetailHead}>
      <div className={classes.devFlowDetailHeadText}>
        <p className={classes.devFlowDetailEyebrow}>{t('settings.profileBindings')}</p>
        <h3 className={classes.devFlowDetailTitle}>{projectName}</h3>
        <p className={classes.devFlowDetailSub}>
          {projectId}
          {view === undefined ? '' : ` · ${view.isDefault ? t('settings.profileUnbound') : t('settings.profileBindingRefCount').replace('{count}', String(refs.length))}`}
        </p>
      </div>
      <div className={classes.devFlowDetailActions}>
        {view !== undefined && view.isDefault === false && <Button variant="ghost" size="sm" onClick={() => { void unbind() }} disabled={saving}>{t('settings.profileUnbind')}</Button>}
        <Button variant="primary" size="sm" onClick={() => { void save() }} disabled={saving || loading || refs.length === 0}>{saving ? t('settings.profileSaving') : t('settings.profileBindingSave')}</Button>
      </div>
    </header>
    {message !== undefined && <p className={classes.notice} data-tone={message.tone}>{message.text}</p>}
    {blockedStages.length > 0 && <p className={classes.notice} data-tone="warning">
      {t('settings.profileExtensionBlockedHint').replace('{names}', blockedStages.map(stageId => t(stageLabelKey(stageId))).join(', '))}
    </p>}
    {loading && view === undefined
      ? <p className={classes.hint}>{t('settings.profileLoading')}</p>
      : <div className={classes.devFlowDetailBody}>
        <div className={classes.devFlowDetailMain}>
          <section className={classes.devFlowCard}>
            <div className={classes.devFlowCardHead}>
              <h4 className={classes.devFlowCardTitle}>{t('settings.profileRefs')}</h4>
              <p className={classes.devFlowCardHint}>{t('settings.profileRefsHint')}</p>
            </div>
            {refs.length === 0 && <p className={classes.hint}>{t('settings.profileBindingEmpty')}</p>}
            <ol className={classes.stagePlaybookChecks}>
              {refs.map((ref, index) => <li key={ref.profileId} className={classes.stagePlaybookCheck}>
                <span>{profiles.find(profile => profile.id === ref.profileId)?.name ?? ref.profileId}</span>
                <span className={classes.devFlowHistoryRevision}>{index + 1}</span>
                <button type="button" className={classes.devFlowLink} onClick={() => move(index, -1)}>{t('settings.profileMoveUp')}</button>
                <button type="button" className={classes.devFlowLink} onClick={() => move(index, 1)}>{t('settings.profileMoveDown')}</button>
                <button type="button" className={classes.devFlowLink} onClick={() => setRefs(refs.filter(item => item.profileId !== ref.profileId))}>{t('settings.profileRemove')}</button>
              </li>)}
            </ol>
            <div className={classes.stagePlaybookAdd}>
              <LoomSelect
                className={classes.grow}
                ariaLabel={t('settings.profileAddRef')}
                value={addId}
                options={[{ value: '', label: '—' }, ...available.map(profile => ({ value: profile.id, label: profile.name }))]}
                onChange={setAddId}
              />
              <Button variant="outline" size="sm" disabled={addId === ''} onClick={() => {
                const profile = profiles.find(candidate => candidate.id === addId)
                if (profile === undefined) return
                setRefs([...refs, { profileId: profile.id }])
                setAddId('')
              }}>{t('settings.profileAddRef')}</Button>
            </div>
          </section>
          <section className={classes.devFlowCard}>
            <div className={classes.devFlowCardHead}>
              <h4 className={classes.devFlowCardTitle}>{t('settings.profileOverride')}</h4>
              <p className={classes.devFlowCardHint}>{t('settings.profileOverrideHint')}</p>
            </div>
            {overriddenStages.length === 0 && <p className={classes.hint}>{t('settings.profileOverrideEmpty')}</p>}
            {overriddenStages.map(stageId => <div key={stageId} className={classes.devFlowCard}>
              <div className={classes.devFlowCardHead}>
                <h4 className={classes.devFlowCardTitle}>{t(stageLabelKey(stageId))}</h4>
                <button type="button" className={classes.devFlowLink} onClick={() => {
                  const next = { ...overrides }
                  delete next[stageId]
                  setOverrides(next)
                }}>{t('settings.profileRemove')}</button>
              </div>
              <input className={classes.devFlowInput} value={overrides[stageId]?.goal ?? ''} placeholder={t('settings.profileStageGoal')} onChange={event => setOverrides({ ...overrides, [stageId]: { ...overrides[stageId], goal: event.target.value, updatedAt: new Date().toISOString() } })} />
              <textarea className={classes.devFlowTextarea} rows={4} value={overrides[stageId]?.instructions ?? ''} placeholder={t('settings.profileInstructions')} onChange={event => setOverrides({ ...overrides, [stageId]: { ...overrides[stageId], instructions: event.target.value, updatedAt: new Date().toISOString() } })} />
            </div>)}
            <div className={classes.stagePlaybookAdd}>
              <LoomSelect
                className={classes.grow}
                ariaLabel={t('settings.profileOverrideStage')}
                value={overrideStage}
                options={[
                  { value: '', label: '—' },
                  ...STAGE_IDS.filter(stageId => overrides[stageId] === undefined).map(stageId => ({ value: stageId, label: t(stageLabelKey(stageId)) })),
                ]}
                onChange={setOverrideStage}
              />
              <Button variant="outline" size="sm" disabled={overrideStage === ''} onClick={() => {
                setOverrides({ ...overrides, [overrideStage]: { updatedAt: new Date().toISOString() } })
                setOverrideStage('')
              }}>{t('settings.profileOverrideAdd')}</Button>
            </div>
          </section>
          <section className={classes.devFlowCard}>
            <div className={classes.devFlowCardHead}>
              <h4 className={classes.devFlowCardTitle}>{t('settings.profileConflicts')}</h4>
              <p className={classes.devFlowCardHint}>{t('settings.profileConflictExplain')}</p>
            </div>
            {(view?.resolved.conflicts.length ?? 0) === 0
              ? <p className={classes.hint}>{t('settings.profileNoConflicts')}</p>
              : view?.resolved.conflicts.map(conflict => <div key={conflictKey(conflict.stageId, conflict.ruleKind, conflict.ruleId)} className={classes.profileConflict}>
                <div className={classes.profileConflictTitle}>
                  <Tag tone="warning">{t(stageLabelKey(conflict.stageId))}</Tag>
                  <span>{conflict.ruleKind}{conflict.ruleId === undefined ? '' : `.${conflict.ruleId}`}</span>
                </div>
                <div className={classes.profileConflictSide}>
                  <span>{t('settings.profileConflictSpecific')}</span>
                  <code>{conflict.specific.profileId} · {conflict.specific.updatedAt}</code>
                </div>
                {conflict.broader.map(side => <div key={`${side.profileId}:${side.revision}`} className={classes.profileConflictSide}>
                  <span>{t('settings.profileConflictBroader')}</span>
                  <code>{side.profileId} · {side.updatedAt}</code>
                </div>)}
                <div className={classes.profileConflictActions}>
                  <Button variant="outline" size="sm" onClick={() => decide(conflict, 'specific')}>{t('settings.profileChooseSpecific')}</Button>
                  <Button variant="outline" size="sm" onClick={() => decide(conflict, 'broader')}>{t('settings.profileChooseBroader')}</Button>
                </div>
              </div>)}
          </section>
        </div>
        <aside className={classes.devFlowDetailAside}>
          <section className={classes.devFlowCard}>
            <div className={classes.devFlowCardHead}>
              <h4 className={classes.devFlowCardTitle}>{t('settings.profileResolved')}</h4>
              <span className={classes.devFlowHistoryRevision}>{view?.resolved.status === 'conflicted' ? t('settings.profileConflicts') : view?.resolved.revision.slice(0, 8)}</span>
            </div>
            <p className={classes.devFlowCardHint}>{t('settings.profileResolvedPreviewHint')}</p>
            <p className={classes.devFlowCardHint}>{t('settings.profileResolvedHint')}</p>
            <ol className={classes.stagePlaybookChecks}>
              {STAGE_IDS.map(stageId => {
                const policy = view?.resolved.stages[stageId]
                if (policy === undefined) return null
                return <li key={stageId} className={classes.stagePlaybookCheck}>
                  <span>{t(stageLabelKey(stageId))}</span>
                  <span className={classes.devFlowHistoryRevision}>{t('settings.profileResolvedCounts')
                    .replace('{outputs}', String(policy.playbook.outputs.length))
                    .replace('{checks}', String(policy.checks.length))}</span>
                  {disabledExtensions.has(stageId) && <Tag tone="warning">{t('settings.profileStageDisabled')}</Tag>}
                </li>
              })}
            </ol>
          </section>
        </aside>
      </div>}
  </div>
}
