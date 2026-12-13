/**
 * Compact numbered preview of a task's declared stage order.
 */
import type { ReactNode } from 'react'
import type { LoomKey } from '../../shared/locales.ts'
import { stageLabelKey } from './labels.ts'
import classes from './DevFlowRibbon.module.css'

type Translate = (key: LoomKey) => string

/** Inputs for the stage-order ribbon. */
export interface DevFlowRibbonProps {
  readonly t: Translate
  readonly stages: readonly { readonly extensionId: string }[]
  /** Optional trailing control, such as the advanced editor toggle. */
  readonly action?: ReactNode
}

/**
 * Render stage names as numbered nodes joined by arrows.
 *
 * @param props - translator, stage order and an optional action.
 * @returns the ribbon, or a hint when no stage is declared.
 */
export function DevFlowRibbon({ t, stages, action }: DevFlowRibbonProps): ReactNode {
  if (stages.length === 0) return <p className={classes.empty}>{t('task.flowEmpty')}</p>
  return <div className={classes.row}>
    <ol className={classes.rail} aria-label={t('task.flow')}>
      {stages.map((stage, index) => <li key={`${stage.extensionId}:${String(index)}`} className={classes.node}>
        <span aria-hidden className={classes.index}>{String(index + 1)}</span>
        <span className={classes.name}>{t(stageLabelKey(stage.extensionId))}</span>
      </li>)}
    </ol>
    {action !== undefined && <span className={classes.action}>{action}</span>}
  </div>
}
