/**
 * Project binding page for development profiles.
 *
 * A project references profiles in priority order, may override individual
 * stage fields, and has to decide every conflict the resolver reports before a
 * new task can start.
 */
import { useEffect, useState, type ReactNode } from 'react'
import type {
  DevProfileRef, DevProfileSummary, ProjectDevBindingView, ProjectRecord,
  StagePolicyOverride, PolicyConflictResolution, PolicyConflict,
} from 'dsh-workloom/types'
import { Button, Tag } from '../../ui/primitives.ts'
import { LoomSelect } from '../../ui/Select.tsx'
import { stageLabelKey } from '../devflow/index.ts'
import type { LoomDevFlowPort } from '../../../ports/loom-host.ts'
import type { LoomKey } from '../../shared/locales.ts'
import classes from './LoomSettingsPage.module.css'

type Translate = (key: LoomKey, params?: Readonly<Record<string, string>>) => string

const STAGE_IDS = ['requirement', 'design', 'code', 'test', 'accept', 'delivery'] as const

/** Inputs for the project binding page. */
export interface LoomDevProfileBindingProps {
  readonly t: Translate
  readonly devFlow: LoomDevFlowPort
  readonly projects: readonly ProjectRecord[]
  readonly profiles: readonly DevProfileSummary[]
  /** Stage extension ids the Host currently cannot run. */
  readonly disabledExtensions: ReadonlySet<string>
}

function conflictKey(stageId: string, ruleKind: string, ruleId?: string): string {
  return `${stageId}:${ruleKind}:${ruleId ?? ''}`
}

/**
 * Render the project binding editor with its resolved policy preview.
 *
 * @param props - translator, Host port, projects and the profile library.
 * @returns the binding page.
 */
export function LoomDevProfileBinding({ t, devFlow, projects, profiles, disabledExtensions }: LoomDevProfileBindingProps): ReactNode {
  const [projectId, setProjectId] = useState<string>(projects[0]?.id ?? '')
  const [view, setView] = useState<ProjectDevBindingView>()
  const [refs, setRefs] = useState<readonly DevProfileRef[]>([])
  const [overrides, setOverrides] = useState<Record<string, StagePolicyOverride>>({})
  const [resolutions, setResolutions] = useState<readonly PolicyConflictResolution[]>([])
  const [addId, setAddId] = useState('')
  const [overrideStage, setOverrideStage] = useState('')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ tone: 'error' | 'success'; text: string }>()

  async function load(id: string): Promise<void> {
    if (id === '') return
    setLoading(true)
    try {
      const result = await devFlow.devBinding(id)
      if (!result.ok) { setMessage({ tone: 'error', text: result.error.message }); return }
      setView(result.value)
      setRefs(result.value.binding.profileRefs)
      setOverrides({ ...(result.value.binding.overrides ?? {}) })
      setResolutions(result.value.binding.conflictResolutions ?? [])
      setMessage(undefined)
    } catch (error) {
      setMessage({ tone: 'error', text: error instanceof Error ? error.message : String(error) })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void load(projectId) }, [projectId])

  const available = profiles.filter(profile => !refs.some(ref => ref.profileId === profile.id))
  const overriddenStages = Object.keys(overrides)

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
    } catch (error) {
      setMessage({ tone: 'error', text: error instanceof Error ? error.message : String(error) })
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

  if (projects.length === 0) return <p className={classes.hint}>{t('settings.profileNoProjects')}</p>
  const blockedStages = STAGE_IDS.filter(stageId => disabledExtensions.has(stageId))

  return <div className={classes.devFlowDetailMain}>
    {blockedStages.length > 0 && <p className={classes.notice} data-tone="warning">
      {t('settings.profileExtensionBlockedHint').replace('{names}', blockedStages.map(stageId => t(stageLabelKey(stageId))).join(', '))}
    </p>}
    <section className={classes.devFlowCard}>
      <div className={classes.devFlowCardHead}>
        <h4 className={classes.devFlowCardTitle}>{t('settings.profileProjectPick')}</h4>
        <p className={classes.devFlowCardHint}>{view?.isDefault === true ? t('settings.profileDefaultBinding') : view?.binding.revision.slice(0, 8)}</p>
      </div>
      <LoomSelect
        block
        ariaLabel={t('settings.profileProjectPick')}
        value={projectId}
        options={projects.map(project => ({ value: project.id, label: project.config.name }))}
        onChange={setProjectId}
      />
      {message !== undefined && <p className={classes.notice} data-tone={message.tone}>{message.text}</p>}
      {loading && <p className={classes.hint}>{t('settings.profileLoading')}</p>}
    </section>
    <section className={classes.devFlowCard}>
      <div className={classes.devFlowCardHead}>
        <h4 className={classes.devFlowCardTitle}>{t('settings.profileRefs')}</h4>
        <p className={classes.devFlowCardHint}>{t('settings.profileResolvedHint')}</p>
      </div>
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
        ? <p className={classes.hint}>{t('settings.profileResolved')}</p>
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
    <section className={classes.devFlowCard}>
      <div className={classes.devFlowCardHead}>
        <h4 className={classes.devFlowCardTitle}>{t('settings.profileResolved')}</h4>
        <span className={classes.devFlowCardHint}>{view?.resolved.status === 'conflicted' ? t('settings.profileConflicts') : view?.resolved.revision.slice(0, 8)}</span>
      </div>
      <ol className={classes.stagePlaybookChecks}>
        {STAGE_IDS.map(stageId => {
          const policy = view?.resolved.stages[stageId]
          if (policy === undefined) return null
          const blocked = disabledExtensions.has(stageId)
          return <li key={stageId} className={classes.stagePlaybookCheck}>
            <span>{t(stageLabelKey(stageId))}</span>
            <span className={classes.devFlowHistoryRevision}>{policy.playbook.outputs.length} · {policy.checks.length}</span>
            {blocked && <Tag tone="warning">{t('settings.profileStageDisabled')}</Tag>}
          </li>
        })}
      </ol>
      <div className={classes.devFlowDetailActions}>
        <Button variant="primary" size="sm" onClick={() => { void save() }} disabled={saving || view === undefined}>{saving ? t('settings.profileSaving') : t('settings.profileBindingSave')}</Button>
      </div>
    </section>
  </div>
}
