/**
 * Two-card choice between the six-stage development flow and a plain session.
 *
 * The cards replace the old preset chips: the Agent preset and the flow are
 * separate decisions, so the copy can describe what each option actually does.
 */
import type { ReactNode } from 'react'
import type { LoomKey } from '../../shared/locales.ts'
import classes from './DevFlowVariant.module.css'

type Translate = (key: LoomKey) => string

/** Inputs for the dev-flow variant cards. */
export interface DevFlowVariantProps {
  readonly t: Translate
  readonly enabled: boolean
  readonly onChange: (enabled: boolean) => void
}

/**
 * Render the standard-flow / plain-session choice.
 *
 * @param props - translator, current choice and the change callback.
 * @returns a two-card radio group.
 */
export function DevFlowVariant({ t, enabled, onChange }: DevFlowVariantProps): ReactNode {
  return <div className={classes.grid} role="radiogroup" aria-label={t('task.devFlowTitle')}>
    <button
      type="button"
      role="radio"
      aria-checked={enabled}
      className={classes.card}
      data-selected={enabled ? 'true' : undefined}
      onClick={() => onChange(true)}
    >
      <span className={classes.radio} aria-hidden />
      <span className={classes.body}>
        <span className={classes.title}>{t('task.devFlowStandard')}</span>
        <span className={classes.desc}>{t('task.devFlowStandardHint')}</span>
      </span>
      <span className={classes.badge}>{t('task.devFlowRecommended')}</span>
    </button>
    <button
      type="button"
      role="radio"
      aria-checked={!enabled}
      className={classes.card}
      data-selected={!enabled ? 'true' : undefined}
      onClick={() => onChange(false)}
    >
      <span className={classes.radio} aria-hidden />
      <span className={classes.body}>
        <span className={classes.title}>{t('task.devFlowNone')}</span>
        <span className={classes.desc}>{t('task.devFlowNoneHint')}</span>
      </span>
    </button>
  </div>
}
