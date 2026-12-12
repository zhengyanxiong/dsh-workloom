/**
 * Detail page for one dev-flow preset variant.
 *
 * Persona and orchestration belong to the same preset: the role tab edits the
 * four persona fields and the flow tab edits that variant's stage order/gates.
 */
import { useState, type ReactNode } from 'react'
import type { DevFlowPersona, DevFlowVariant } from 'dsh-workloom/types'
import { Button, IconChevronLeftOutlineRegular, Switch, Tag } from '../../ui/primitives.ts'
import { LoomButton } from '../../ui/Button.tsx'
import { TaskFlowFields, type TaskFlowStageDraft } from '../devflow/index.ts'
import { formatTimestamp } from '../../shared/format.ts'
import type { LoomKey } from '../../shared/locales.ts'
import classes from './LoomSettingsPage.module.css'

type Translate = (key: LoomKey, params?: Readonly<Record<string, string>>) => string

/** Inputs for the variant detail page. */
export interface LoomDevFlowVariantDetailProps {
  readonly t: Translate
  readonly variant: DevFlowVariant | undefined
  readonly draft: DevFlowPersona | undefined
  readonly saving: boolean
  /** Inline save/restore result from the section. */
  readonly message?: { readonly tone: 'error' | 'success'; readonly text: string } | undefined
  /** Whether this variant is the Loom-local new-task default. */
  readonly isLocalDefault: boolean
  /** This variant's persisted stage order and gates. */
  readonly stages: readonly TaskFlowStageDraft[]
  /** Stage extension ids that are currently disabled. */
  readonly disabledExtensions: ReadonlySet<string>
  /** Open the maintained playbook for one stage. */
  readonly onOpenPlaybook: (extensionId: string) => void
  readonly onBack: () => void
  readonly onDraftChange: (persona: DevFlowPersona) => void
  readonly onSave: () => void
  readonly onReload: () => void
  readonly onRollback: (revision: string) => void
  readonly onStagesChange: (stages: readonly TaskFlowStageDraft[]) => void
  readonly onResetStages: () => void
  /** Initial content tab; the stage playbook page returns to orchestration. */
  readonly initialTab?: DetailTab | undefined
}

/** The two content tabs of one variant detail page. */
type DetailTab = 'role' | 'flow'

/**
 * Render the persona and orchestration for one preset variant.
 *
 * @param props - selected variant, draft, this variant's stages and callbacks.
 * @returns the variant detail page, or an explanatory state before a variant exists.
 */
export function LoomDevFlowVariantDetail({ t, variant, draft, saving, message, isLocalDefault, stages, disabledExtensions, onOpenPlaybook, onBack, onDraftChange, onSave, onReload, onRollback, onStagesChange, onResetStages, initialTab }: LoomDevFlowVariantDetailProps): ReactNode {
  const [tab, setTab] = useState<DetailTab>(initialTab ?? 'role')
  if (variant === undefined) return <p className={classes.hint}>{t('settings.devFlowVariantPick')}</p>
  if (draft === undefined) {
    return <div className={classes.devFlowDetail}>
      <div className={classes.devFlowDetailTop}>
        <LoomButton variant="ghost" size="sm" icon={<IconChevronLeftOutlineRegular size={12} />} onClick={onBack}>{t('settings.devFlowBackToList')}</LoomButton>
      </div>
      <p className={classes.notice}>{t('settings.devFlowPersonaUnavailable')}</p>
    </div>
  }
  const revision = variant.revision === undefined ? undefined : variant.revision.slice(0, 8)
  const blocked = stages.filter(stage => disabledExtensions.has(stage.extensionId)).map(stage => stage.extensionId)
  return <div className={classes.devFlowDetail}>
    <div className={classes.devFlowDetailTop}>
      <LoomButton variant="ghost" size="sm" icon={<IconChevronLeftOutlineRegular size={12} />} onClick={onBack}>{t('settings.devFlowBackToList')}</LoomButton>
    </div>
    <header className={classes.devFlowDetailHead}>
      <div className={classes.devFlowDetailHeadText}>
        <p className={classes.devFlowDetailEyebrow}>{tab === 'role' ? t('settings.devFlowDetailEyebrow') : t('settings.devFlowDetailFlowEyebrow')}</p>
        <h3 className={classes.devFlowDetailTitle}>{variant.name}</h3>
        <p className={classes.devFlowDetailSub}>{variant.presetId}{revision === undefined ? '' : ` · ${revision}`}</p>
        <div className={classes.devFlowDetailTags}>
          {variant.isDefault && <Tag tone="quiet">{t('settings.devFlowRegistryDefault')}</Tag>}
          {isLocalDefault && <Tag tone="solid">{t('settings.devFlowLocalDefault')}</Tag>}
          {variant.broken !== undefined && <Tag tone="danger">{t('settings.devFlowBroken')}</Tag>}
        </div>
      </div>
      <div className={classes.devFlowDetailActions}>
        {tab === 'role'
          ? <>
            <Button variant="ghost" size="sm" onClick={onReload} disabled={saving}>{t('settings.devFlowReload')}</Button>
            <Button variant="primary" size="sm" onClick={onSave} disabled={saving || !variant.editable}>{saving ? t('settings.devFlowSaving') : t('settings.devFlowSave')}</Button>
          </>
          : <Button variant="ghost" size="sm" onClick={onResetStages}>{t('settings.devFlowFlowReset')}</Button>}
      </div>
    </header>
    <div className={classes.devFlowTabs} role="tablist" aria-label={t('settings.devFlowVariantTabs')}>
      <button
        type="button"
        role="tab"
        aria-selected={tab === 'role'}
        className={tab === 'role' ? classes.devFlowTabActive : classes.devFlowTab}
        onClick={() => setTab('role')}
      >{t('settings.devFlowPersonaSection')}</button>
      <button
        type="button"
        role="tab"
        aria-selected={tab === 'flow'}
        className={tab === 'flow' ? classes.devFlowTabActive : classes.devFlowTab}
        onClick={() => setTab('flow')}
      >{t('settings.devFlowOrchestration')}</button>
    </div>
    {tab === 'role'
      ? <>
        {message !== undefined && <p className={classes.notice} data-tone={message.tone}>{message.text}</p>}
        {!variant.editable && <p className={classes.notice}>{t('settings.devFlowPersonaUnavailable')}</p>}
        <div className={classes.devFlowDetailBody}>
          <div className={classes.devFlowDetailMain}>
            <section className={classes.devFlowCard} aria-label={t('settings.devFlowPersonaSection')}>
              <div className={classes.devFlowCardHead}>
                <h4 className={classes.devFlowCardTitle}>{t('settings.devFlowPersonaFields')}</h4>
                <p className={classes.devFlowCardHint}>{t('settings.devFlowPersonaIntro')}</p>
              </div>
              <label className={classes.devFlowField}>
                <span className={classes.devFlowFieldLabel}>{t('settings.devFlowPrefix')}</span>
                <textarea
                  className={classes.devFlowTextarea}
                  value={draft.prefix}
                  rows={7}
                  maxLength={20_000}
                  disabled={!variant.editable || saving}
                  onChange={event => onDraftChange({ ...draft, prefix: event.target.value })}
                />
                <span className={classes.hint}>{t('settings.devFlowPrefixHint')}</span>
              </label>
              <label className={classes.devFlowField}>
                <span className={classes.devFlowFieldLabel}>{t('settings.devFlowSuffix')}</span>
                <textarea
                  className={classes.devFlowTextarea}
                  value={draft.suffix}
                  rows={3}
                  maxLength={20_000}
                  disabled={!variant.editable || saving}
                  onChange={event => onDraftChange({ ...draft, suffix: event.target.value })}
                />
                <span className={classes.hint}>{t('settings.devFlowSuffixHint')}</span>
              </label>
            </section>
            <section className={classes.devFlowCard} aria-label={t('settings.devFlowPromptPolicy')}>
              <div className={classes.devFlowCardHead}>
                <h4 className={classes.devFlowCardTitle}>{t('settings.devFlowPromptPolicy')}</h4>
              </div>
              <div className={classes.devFlowToggles}>
                <div className={classes.devFlowToggle}>
                  <Switch
                    checked={draft.complete}
                    disabled={!variant.editable || saving}
                    label={t('settings.devFlowComplete')}
                    onChange={next => onDraftChange({ ...draft, complete: next })}
                  />
                  <span className={classes.devFlowToggleText}>
                    <span className={classes.devFlowToggleLabel}>{t('settings.devFlowComplete')}</span>
                    <span className={classes.devFlowToggleHint}>{t('settings.devFlowCompleteDesc')}</span>
                  </span>
                </div>
                <div className={classes.devFlowToggle}>
                  <Switch
                    checked={draft.includeRuntimeContext}
                    disabled={!variant.editable || saving}
                    label={t('settings.devFlowRuntimeContext')}
                    onChange={next => onDraftChange({ ...draft, includeRuntimeContext: next })}
                  />
                  <span className={classes.devFlowToggleText}>
                    <span className={classes.devFlowToggleLabel}>{t('settings.devFlowRuntimeContext')}</span>
                    <span className={classes.devFlowToggleHint}>{t('settings.devFlowRuntimeContextDesc')}</span>
                  </span>
                </div>
              </div>
            </section>
          </div>
          <aside className={classes.devFlowDetailAside}>
            <section className={classes.devFlowCard} aria-label={t('settings.devFlowHistory')}>
              <div className={classes.devFlowCardHead}>
                <h4 className={classes.devFlowCardTitle}>{t('settings.devFlowHistory')}</h4>
                <p className={classes.devFlowCardHint}>{t('settings.devFlowHistoryHint')}</p>
              </div>
              {variant.revisions.length === 0
                ? <p className={classes.hint}>{t('settings.devFlowHistoryEmpty')}</p>
                : <ol className={classes.devFlowHistoryList}>
                  {variant.revisions.map(entry => <li key={entry.revision} className={classes.devFlowHistoryRow}>
                    <span className={classes.devFlowHistoryTime}>{formatTimestamp(entry.savedAt) ?? entry.savedAt}</span>
                    <span className={classes.devFlowHistoryRevision}>{entry.revision.slice(0, 8)}</span>
                    {entry.revision === variant.revision
                      ? <span className={classes.devFlowHistoryCurrent}>{t('settings.devFlowCurrent')}</span>
                      : <button type="button" className={classes.devFlowLink} disabled={saving || !variant.editable} onClick={() => onRollback(entry.revision)}>{t('settings.devFlowRestore')}</button>}
                  </li>)}
                </ol>}
            </section>
          </aside>
        </div>
      </>
      : <div className={classes.devFlowDetailBody}>
        <div className={classes.devFlowDetailMain}>
          {blocked.length > 0 && <p className={classes.notice} data-tone="warning">{t('settings.devFlowExtensionBlockedHint').replace('{names}', blocked.join(', '))}</p>}
          <section className={classes.devFlowCard} aria-label={t('settings.devFlowOrchestration')}>
            <div className={classes.devFlowCardHead}>
              <h4 className={classes.devFlowCardTitle}>{t('settings.devFlowStagesAndGates')}</h4>
              <p className={classes.devFlowCardHint}>{t('settings.devFlowFlowHint')}</p>
            </div>
            <TaskFlowFields
              t={t}
              enabled
              showSwitch={false}
              stages={stages}
              onEnabledChange={() => undefined}
              onStagesChange={onStagesChange}
              onOpenPlaybook={onOpenPlaybook}
            />
            <p className={classes.hint}>{t('settings.devFlowExtensionsHint')}</p>
          </section>
        </div>
      </div>}
  </div>
}
