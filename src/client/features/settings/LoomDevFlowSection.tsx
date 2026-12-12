/**
 * Settings section for the built-in dev-flow: a variant overview with two
 * detail pages — preset persona and the browser-local default orchestration.
 */
import { useEffect, useState, type ReactNode } from 'react'
import type { DevFlowPersona, DevFlowVariant, DevFlowVariantsView, LoomExtensionInfo, LoomExtensionTaskConfig } from 'dsh-workloom/types'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import { Tag } from '../../ui/primitives.ts'
import type { TaskFlowStageDraft } from '../devflow/index.ts'
import type { LoomDevFlowPort } from '../../../ports/loom-host.ts'
import { DEFAULT_DEV_FLOW_STAGES, type LoomPreferences } from './LoomSettings.tsx'
import { LoomDevFlowVariantList } from './LoomDevFlowVariantList.tsx'
import { LoomDevFlowVariantDetail } from './LoomDevFlowVariantDetail.tsx'
import { LoomStagePlaybookEditor } from './LoomStagePlaybookEditor.tsx'
import type { LoomKey } from '../../shared/locales.ts'
import classes from './LoomSettingsPage.module.css'

type Translate = (key: LoomKey, params?: Readonly<Record<string, string>>) => string

/** One inline result message rendered by the overview or detail page. */
interface DevFlowMessage {
  readonly tone: 'error' | 'success'
  readonly text: string
}

/** Which page the dev-flow section is showing. */
type DevFlowPage = 'overview' | 'persona' | 'stage'

/** Inputs for the dev-flow settings section. */
export interface LoomDevFlowSectionProps {
  readonly t: Translate
  readonly preferences: LoomPreferences
  readonly onChange: (preferences: LoomPreferences) => void
  readonly devFlow: LoomDevFlowPort
  readonly extensionCatalog: Readonly<Record<string, LoomExtensionTaskConfig>> | undefined
  readonly listExtensions: () => Promise<RemoteResult<readonly LoomExtensionInfo[]>>
}

/**
 * Render the variant overview and the selected variant's detail page.
 *
 * @param props - translator, preferences, the write callback and the Host port.
 * @returns the dev-flow settings panel.
 */
export function LoomDevFlowSection({ t, preferences, onChange, devFlow, extensionCatalog, listExtensions }: LoomDevFlowSectionProps): ReactNode {
  const [view, setView] = useState<DevFlowVariantsView>()
  const [selectedId, setSelectedId] = useState<string>()
  const [draft, setDraft] = useState<DevFlowPersona>()
  const [page, setPage] = useState<DevFlowPage>('overview')
  const [detailTab, setDetailTab] = useState<'role' | 'flow'>('role')
  const [stageId, setStageId] = useState<string>()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<DevFlowMessage>()
  const [disabledExtensions, setDisabledExtensions] = useState<ReadonlySet<string>>(new Set())

  function selectVariant(variant: DevFlowVariant | undefined, clearMessage = true): void {
    setSelectedId(variant?.presetId)
    setDraft(variant?.persona)
    if (clearMessage) setMessage(undefined)
  }

  async function reload(keepSelection: boolean): Promise<void> {
    setLoading(true)
    try {
      const result = await devFlow.variants()
      if (!result.ok) {
        setMessage({ tone: 'error', text: result.error.message })
        return
      }
      setView(result.value)
      const wanted = keepSelection
        ? result.value.variants.find(variant => variant.presetId === selectedId)
        : result.value.variants.find(variant => variant.presetId === preferences.devFlowVariant) ?? result.value.variants[0]
      selectVariant(wanted ?? result.value.variants[0], false)
    } catch (error) {
      setMessage({ tone: 'error', text: error instanceof Error ? error.message : String(error) })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void reload(false) }, [])

  useEffect(() => {
    let live = true
    void listExtensions().then(result => {
      if (!live) return
      const disabled = new Set<string>()
      const registered = new Set<string>()
      if (result.ok) {
        for (const info of result.value) {
          const id = String(info.extensionId)
          registered.add(id)
          const override = extensionCatalog?.[id]?.enabled
          if ((override ?? info.defaultEnabled) === false) disabled.add(id)
        }
      }
      for (const [id, config] of Object.entries(extensionCatalog ?? {})) {
        if (config.enabled === false) disabled.add(id)
      }
      for (const stages of Object.values(preferences.devFlowStagesByPreset)) {
        for (const stage of stages) if (!registered.has(stage.extensionId)) disabled.add(stage.extensionId)
      }
      setDisabledExtensions(disabled)
    }).catch(() => undefined)
    return () => { live = false }
  }, [extensionCatalog, listExtensions, preferences.devFlowStagesByPreset])

  const selected = view?.variants.find(variant => variant.presetId === selectedId)
  const stages: readonly TaskFlowStageDraft[] = selected === undefined
    ? DEFAULT_DEV_FLOW_STAGES
    : preferences.devFlowStagesByPreset[selected.presetId] ?? DEFAULT_DEV_FLOW_STAGES
  const blockedByPreset = Object.fromEntries(Object.entries(preferences.devFlowStagesByPreset).map(([presetId, presetStages]) => [
    presetId,
    presetStages.filter(stage => disabledExtensions.has(stage.extensionId)).map(stage => stage.extensionId),
  ]))

  function openVariant(presetId: string): void {
    const variant = view?.variants.find(candidate => candidate.presetId === presetId)
    selectVariant(variant)
    setDetailTab('role')
    setPage(variant === undefined ? 'overview' : 'persona')
  }

  function backToOverview(): void {
    setPage('overview')
    setMessage(undefined)
    setDraft(selected?.persona)
  }

  async function save(): Promise<void> {
    if (selected?.revision === undefined || draft === undefined) return
    setSaving(true)
    setMessage(undefined)
    try {
      const result = await devFlow.savePersona({
        presetId: selected.presetId,
        expectedRevision: selected.revision,
        persona: draft,
      })
      if (!result.ok) {
        setMessage({ tone: 'error', text: result.error.message })
        return
      }
      setMessage({ tone: 'success', text: t('settings.devFlowSaved') })
      await reload(true)
    } catch (error) {
      setMessage({ tone: 'error', text: error instanceof Error ? error.message : String(error) })
    } finally {
      setSaving(false)
    }
  }

  async function rollback(revision: string): Promise<void> {
    if (selected?.revision === undefined) return
    setSaving(true)
    setMessage(undefined)
    try {
      const result = await devFlow.rollbackPersona({
        presetId: selected.presetId,
        expectedRevision: selected.revision,
        revision,
      })
      if (!result.ok) {
        setMessage({ tone: 'error', text: result.error.message })
        return
      }
      setMessage({ tone: 'success', text: t('settings.devFlowRestored') })
      await reload(true)
    } catch (error) {
      setMessage({ tone: 'error', text: error instanceof Error ? error.message : String(error) })
    } finally {
      setSaving(false)
    }
  }

  if (page === 'persona' && selected !== undefined) {
    return <div className={classes.panel}>
      <LoomDevFlowVariantDetail
        t={t}
        variant={selected}
        draft={draft}
        saving={saving}
        isLocalDefault={preferences.devFlowVariant === selected.presetId}
        message={message}
        stages={stages}
        initialTab={detailTab}
        disabledExtensions={disabledExtensions}
        onBack={backToOverview}
        onDraftChange={setDraft}
        onSave={() => { void save() }}
        onReload={() => { void reload(true) }}
        onRollback={revision => { void rollback(revision) }}
        onOpenPlaybook={extensionId => {
          setStageId(extensionId)
          setDetailTab('flow')
          setPage('stage')
        }}
        onStagesChange={next => onChange({
          ...preferences,
          devFlowStagesByPreset: { ...preferences.devFlowStagesByPreset, [selected.presetId]: next },
        })}
        onResetStages={() => onChange({
          ...preferences,
          devFlowStagesByPreset: { ...preferences.devFlowStagesByPreset, [selected.presetId]: DEFAULT_DEV_FLOW_STAGES },
        })}
      />
    </div>
  }

  if (page === 'stage' && stageId !== undefined && selected !== undefined) {
    return <div className={classes.panel}>
      <LoomStagePlaybookEditor
        t={t}
        devFlow={devFlow}
        stageId={stageId}
        variantName={selected.name}
        onBack={() => setPage('persona')}
      />
    </div>
  }

  return <div className={classes.panel}>
    <div className={classes.devFlowShell}>
      <div className={classes.devFlowOverviewHead}>
        <div className={classes.devFlowOverviewHeadText}>
          <h3 className={classes.devFlowOverviewTitle}>{t('settings.devFlowPreset')}</h3>
          <p className={classes.hint}>{t('settings.devFlowPresetHint')}</p>
        </div>
        {view !== undefined && <Tag tone="quiet">{t('settings.devFlowVariantsCount').replace('{count}', String(view.variants.length))}</Tag>}
      </div>
      {loading && <p className={classes.hint}>{t('settings.devFlowLoading')}</p>}
      {message !== undefined && <p className={classes.notice} data-tone={message.tone}>{message.text}</p>}
      {!loading && view !== undefined && <>
        <LoomDevFlowVariantList
          t={t}
          variants={view.variants}
          defaultId={preferences.devFlowVariant}
          blockedExtensions={blockedByPreset}
          onOpen={openVariant}
          onMakeDefault={presetId => onChange({ ...preferences, devFlowVariant: presetId })}
        />
        {view.writable === false && <p className={classes.notice}>{view.reason ?? t('settings.devFlowReadOnlyHint')}</p>}
      </>}
    </div>
  </div>
}
