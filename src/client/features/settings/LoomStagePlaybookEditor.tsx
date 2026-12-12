/**
 * Stage playbook detail page: the maintained how-to, completion criteria and
 * output contract for one dev-flow stage.
 */
import { useEffect, useState, type ReactNode } from 'react'
import type { StagePlaybook, StagePlaybookOutput, StagePlaybookView } from 'dsh-workloom/types'
import { Button, IconChevronLeftOutlineRegular } from '../../ui/primitives.ts'
import { LoomButton } from '../../ui/Button.tsx'
import { stageLabelKey } from '../devflow/index.ts'
import { formatTimestamp } from '../../shared/format.ts'
import { formatStagePlaybookPrompt } from '../../../shared/stage-playbook.ts'
import type { LoomDevFlowPort } from '../../../ports/loom-host.ts'
import type { LoomKey } from '../../shared/locales.ts'
import classes from './LoomSettingsPage.module.css'

type Translate = (key: LoomKey, params?: Readonly<Record<string, string>>) => string

/** Inputs for the stage playbook detail page. */
export interface LoomStagePlaybookEditorProps {
  readonly t: Translate
  readonly devFlow: LoomDevFlowPort
  readonly stageId: string
  readonly variantName: string
  readonly onBack: () => void
}

interface Message {
  readonly tone: 'error' | 'success'
  readonly text: string
}

/** Update one output description without changing its locked id or label. */
function updateOutput(outputs: readonly StagePlaybookOutput[], id: string, description: string): readonly StagePlaybookOutput[] {
  return outputs.map(output => output.id === id ? { ...output, description } : output)
}

/**
 * Render and save one stage playbook.
 *
 * @param props - translator, Host port, stage identity and back action.
 * @returns the stage playbook page.
 */
export function LoomStagePlaybookEditor({ t, devFlow, stageId, variantName, onBack }: LoomStagePlaybookEditorProps): ReactNode {
  const [view, setView] = useState<StagePlaybookView>()
  const [draft, setDraft] = useState<StagePlaybook>()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [criterion, setCriterion] = useState('')
  const [message, setMessage] = useState<Message>()

  async function reload(): Promise<void> {
    setLoading(true)
    try {
      const result = await devFlow.stagePlaybooks()
      if (!result.ok) {
        setMessage({ tone: 'error', text: result.error.message })
        return
      }
      const found = result.value.find(entry => entry.playbook.extensionId === stageId)
      if (found === undefined) {
        setMessage({ tone: 'error', text: t('settings.stagePlaybookLoadFailed') })
        return
      }
      setView(found)
      setDraft(found.playbook)
    } catch (error) {
      setMessage({ tone: 'error', text: error instanceof Error ? error.message : String(error) })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void reload() }, [stageId])

  async function save(): Promise<void> {
    if (view === undefined || draft === undefined) return
    setSaving(true)
    setMessage(undefined)
    try {
      const result = await devFlow.saveStagePlaybook({
        extensionId: stageId,
        expectedRevision: view.revision,
        playbook: draft,
      })
      if (!result.ok) {
        setMessage({ tone: 'error', text: result.error.message })
        return
      }
      setView(result.value.view)
      setDraft(result.value.view.playbook)
      setMessage({ tone: 'success', text: t('settings.stagePlaybookSaved') })
    } catch (error) {
      setMessage({ tone: 'error', text: error instanceof Error ? error.message : String(error) })
    } finally {
      setSaving(false)
    }
  }

  async function reset(): Promise<void> {
    if (view === undefined) return
    setSaving(true)
    setMessage(undefined)
    try {
      const result = await devFlow.resetStagePlaybook({ extensionId: stageId, expectedRevision: view.revision })
      if (!result.ok) {
        setMessage({ tone: 'error', text: result.error.message })
        return
      }
      setView(result.value.view)
      setDraft(result.value.view.playbook)
      setMessage({ tone: 'success', text: t('settings.stagePlaybookResetDone') })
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
      const result = await devFlow.restoreStagePlaybook({ extensionId: stageId, expectedRevision: view.revision, revision })
      if (!result.ok) {
        setMessage({ tone: 'error', text: result.error.message })
        return
      }
      setView(result.value.view)
      setDraft(result.value.view.playbook)
      setMessage({ tone: 'success', text: t('settings.stagePlaybookRestored') })
    } catch (error) {
      setMessage({ tone: 'error', text: error instanceof Error ? error.message : String(error) })
    } finally {
      setSaving(false)
    }
  }

  function addCriterion(): void {
    if (draft === undefined) return
    const text = criterion.trim()
    if (text === '') return
    setDraft({ ...draft, doneCriteria: [...draft.doneCriteria, text] })
    setCriterion('')
  }

  if (loading && view === undefined) return <p className={classes.hint}>{t('settings.stagePlaybookLoading')}</p>
  if (view === undefined || draft === undefined) {
    return <div className={classes.devFlowDetail}>
      <div className={classes.devFlowDetailTop}>
        <LoomButton variant="ghost" size="sm" icon={<IconChevronLeftOutlineRegular size={12} />} onClick={onBack}>{t('settings.stagePlaybookBack')}</LoomButton>
      </div>
      {message !== undefined && <p className={classes.notice} data-tone={message.tone}>{message.text}</p>}
    </div>
  }

  const stageName = t(stageLabelKey(stageId))
  return <div className={classes.devFlowDetail}>
    <div className={classes.devFlowDetailTop}>
      <LoomButton variant="ghost" size="sm" icon={<IconChevronLeftOutlineRegular size={12} />} onClick={onBack}>{t('settings.stagePlaybookBack')}</LoomButton>
    </div>
    <header className={classes.devFlowDetailHead}>
      <div className={classes.devFlowDetailHeadText}>
        <p className={classes.devFlowDetailEyebrow}>{variantName} · {t('settings.stagePlaybook')}</p>
        <h3 className={classes.devFlowDetailTitle}>{stageName}</h3>
        <p className={classes.devFlowDetailSub}>{stageId} · {view.revision} · {view.isCustom ? t('settings.stagePlaybookCustomTag') : t('settings.stagePlaybookBuiltinTag')}</p>
      </div>
      <div className={classes.devFlowDetailActions}>
        <Button variant="ghost" size="sm" onClick={reset} disabled={saving}>{t('settings.stagePlaybookReset')}</Button>
        <Button variant="primary" size="sm" onClick={save} disabled={saving}>{saving ? t('settings.stagePlaybookSaving') : t('settings.stagePlaybookSave')}</Button>
      </div>
    </header>
    {message !== undefined && <p className={classes.notice} data-tone={message.tone}>{message.text}</p>}
    <div className={classes.devFlowDetailBody}>
      <div className={classes.devFlowDetailMain}>
        <section className={classes.devFlowCard}>
          <div className={classes.devFlowCardHead}>
            <h4 className={classes.devFlowCardTitle}>{t('settings.stagePlaybookGoal')}</h4>
            <p className={classes.devFlowCardHint}>{t('settings.stagePlaybookHint')}</p>
          </div>
          <input className={classes.devFlowInput} value={draft.goal} maxLength={500} placeholder={t('settings.stagePlaybookGoalPlaceholder')} onChange={event => setDraft({ ...draft, goal: event.target.value })} />
          <label className={classes.devFlowField}>
            <span className={classes.devFlowFieldLabel}>{t('settings.stagePlaybookInstructions')}</span>
            <textarea className={classes.devFlowTextarea} value={draft.instructions} rows={8} maxLength={4_000} onChange={event => setDraft({ ...draft, instructions: event.target.value })} />
          </label>
        </section>
        <section className={classes.devFlowCard}>
          <div className={classes.devFlowCardHead}>
            <h4 className={classes.devFlowCardTitle}>{t('settings.stagePlaybookDone')}</h4>
            <p className={classes.devFlowCardHint}>{t('settings.stagePlaybookBuiltinChecks')}</p>
          </div>
          <ul className={classes.stagePlaybookChecks}>
            {view.gateChecks.map(check => <li key={check.id} className={classes.stagePlaybookCheck}>{check.label}</li>)}
          </ul>
          <ul className={classes.stagePlaybookChecks}>
            {draft.doneCriteria.map((item, index) => <li key={`${item}-${String(index)}`} className={classes.stagePlaybookCheck}>
              <span>{item}</span>
              <button type="button" className={classes.devFlowLink} onClick={() => setDraft({ ...draft, doneCriteria: draft.doneCriteria.filter((_, offset) => offset !== index) })}>{t('settings.stagePlaybookRemove')}</button>
            </li>)}
          </ul>
          <div className={classes.stagePlaybookAdd}>
            <input className={classes.devFlowInput} value={criterion} maxLength={300} placeholder={t('settings.stagePlaybookCriterionPlaceholder')} onChange={event => setCriterion(event.target.value)} />
            <Button variant="outline" size="sm" onClick={addCriterion}>{t('settings.stagePlaybookAddCriterion')}</Button>
          </div>
        </section>
        <section className={classes.devFlowCard}>
          <div className={classes.devFlowCardHead}>
            <h4 className={classes.devFlowCardTitle}>{t('settings.stagePlaybookOutputs')}</h4>
            <p className={classes.devFlowCardHint}>{t('settings.stagePlaybookOutputsHint')}</p>
          </div>
          {draft.outputs.map(output => <div key={output.id} className={classes.stagePlaybookOutput}>
            <div className={classes.stagePlaybookOutputHead}>
              <code className={classes.stagePlaybookOutputLabel}>## {output.label}</code>
              <span className={classes.stagePlaybookOutputMeta}>{output.required ? t('settings.stagePlaybookRequired') : t('settings.stagePlaybookOptional')}</span>
            </div>
            <textarea className={classes.devFlowTextarea} value={output.description} rows={2} maxLength={500} onChange={event => setDraft({ ...draft, outputs: updateOutput(draft.outputs, output.id, event.target.value) })} />
          </div>)}
        </section>
        <section className={classes.devFlowCard}>
          <div className={classes.devFlowCardHead}>
            <h4 className={classes.devFlowCardTitle}>{t('settings.stagePlaybookPreview')}</h4>
            <p className={classes.devFlowCardHint}>{t('settings.stagePlaybookPreviewHint')}</p>
          </div>
          <pre className={classes.stagePlaybookPreview}>{formatStagePlaybookPrompt(draft, view.gateChecks)}</pre>
        </section>
      </div>
      <aside className={classes.devFlowDetailAside}>
        <section className={classes.devFlowCard}>
          <div className={classes.devFlowCardHead}>
            <h4 className={classes.devFlowCardTitle}>{t('settings.stagePlaybookHistory')}</h4>
            <p className={classes.devFlowCardHint}>{t('settings.stagePlaybookHistoryHint')}</p>
          </div>
          {view.revisions.length === 0
            ? <p className={classes.hint}>{t('settings.stagePlaybookHistoryEmpty')}</p>
            : <ol className={classes.devFlowHistoryList}>
              {view.revisions.map(entry => <li key={entry.revision} className={classes.devFlowHistoryRow}>
                <span className={classes.devFlowHistoryTime}>{formatTimestamp(entry.savedAt) ?? entry.savedAt}</span>
                <span className={classes.devFlowHistoryRevision}>{entry.revision.slice(0, 8)}</span>
                {entry.revision === view.revision
                  ? <span className={classes.devFlowHistoryCurrent}>{t('settings.stagePlaybookCurrent')}</span>
                  : <button type="button" className={classes.devFlowLink} disabled={saving} onClick={() => { void restore(entry.revision) }}>{t('settings.stagePlaybookRestore')}</button>}
              </li>)}
            </ol>}
        </section>
      </aside>
    </div>
  </div>
}
