/**
 * Settings overview for the built-in dev-flow and its browser-local default flow.
 */
import { Tag } from '../../ui/primitives.ts'
import { TaskFlowFields, type TaskFlowStageDraft } from '../devflow/index.ts'
import type { LoomPreferences } from './LoomSettings.tsx'
import type { LoomKey } from '../../shared/locales.ts'
import classes from './LoomSettingsPage.module.css'

type Translate = (key: LoomKey) => string

/** Inputs for the dev-flow settings section. */
export interface LoomDevFlowSectionProps {
  readonly t: Translate
  readonly preferences: LoomPreferences
  readonly onChange: (preferences: LoomPreferences) => void
}

/**
 * Render the preset/persona summary and the editable default stage flow.
 *
 * @param props - translator, current preferences and the change callback.
 * @returns the dev-flow settings panel.
 */
export function LoomDevFlowSection({ t, preferences, onChange }: LoomDevFlowSectionProps): JSX.Element {
  const stages: readonly TaskFlowStageDraft[] = preferences.devFlowStages
  return <div className={classes.panel}>
    <div className={classes.devFlowRow}>
      <span className={classes.devFlowLabel}>{t('settings.devFlowPreset')}</span>
      <strong className={classes.devFlowName}>dev-flow-standard</strong>
      <Tag tone="quiet">{t('settings.devFlowPresetBuiltin')}</Tag>
    </div>
    <p className={classes.hint}>{t('settings.devFlowPresetHint')}</p>
    <div className={classes.devFlowRow}>
      <span className={classes.devFlowLabel}>{t('settings.devFlowPersona')}</span>
      <span className={classes.devFlowName}>{t('settings.devFlowPersonaReadOnly')}</span>
    </div>
    <div className={classes.devFlowFlow}>
      <TaskFlowFields
        t={t}
        enabled
        showSwitch={false}
        stages={stages}
        onEnabledChange={() => undefined}
        onStagesChange={next => onChange({ ...preferences, devFlowStages: next })}
      />
    </div>
    <p className={classes.hint}>{t('settings.devFlowFlowHint')}</p>
    <p className={classes.hint}>{t('settings.devFlowExtensionsHint')}</p>
  </div>
}
