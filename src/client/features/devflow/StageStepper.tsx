/**
 * Numbered stage progress strip rendered under the task header.
 */
import { useState, type ReactNode } from 'react'
import type { TaskRecord } from 'dsh-workloom/types'
import { IconCheckOutlineRegular } from '../../ui/primitives.ts'
import type { LoomKey } from '../../shared/locales.ts'
import { DEV_FLOW_STAGE_IDS, gateLabelKey, stageLabelKey, stageStatusKey } from './labels.ts'
import { StageHoverContent } from './StageHover.tsx'
import classes from './StageStepper.module.css'

type Translate = (key: LoomKey) => string

/**
 * Inputs for the stage strip.
 */
export interface StageStepperProps {
  readonly t: Translate
  readonly task: TaskRecord
}

/**
 * Render every declared stage as a numbered node with a completion mark and a
 * highlighted current step, matching the task-detail prototype.
 *
 * @param props - translator and the task carrying flow state.
 * @returns the ordered stage strip, or null when the task has no flow.
 */
export function StageStepper({ t, task }: StageStepperProps): ReactNode {
  const flow = task.flow
  const state = task.flowState
  const [hovered, setHovered] = useState<number | null>(null)
  if (flow === undefined || state === undefined) return null
  const declared = flow.stages.map((stage) => String(stage.extensionId))
  const sequence = [
    ...DEV_FLOW_STAGE_IDS,
    ...declared.filter((id) => !DEV_FLOW_STAGE_IDS.includes(id)),
  ]
  return <ol className={classes.stepper} aria-label={t('stage.stepper')}>
    {sequence.map((extensionId, sequenceIndex) => {
      const flowIndex = declared.indexOf(extensionId)
      const inFlow = flowIndex !== -1
      const record = inFlow ? state.stages[flowIndex] : undefined
      const status = record?.status ?? 'pending'
      const current = inFlow && flowIndex === state.current
      const gate = record?.gate
      return <li
        key={`${extensionId}:${String(sequenceIndex)}`}
        className={classes.item}
        data-status={inFlow ? status : 'not_configured'}
        data-configured={inFlow ? 'true' : 'false'}
        data-current={current ? 'true' : undefined}
        title={gate === undefined ? undefined : t(gateLabelKey(gate.kind))}
        tabIndex={0}
        onMouseEnter={() => setHovered(sequenceIndex)}
        onMouseLeave={() => setHovered(null)}
        onFocus={() => setHovered(sequenceIndex)}
        onBlur={() => setHovered(null)}
      >
        <span className={classes.marker} aria-hidden>
          {status === 'passed' ? <IconCheckOutlineRegular size={12} /> : String(sequenceIndex + 1)}
        </span>
        <span className={classes.name}>{t(stageLabelKey(extensionId))}</span>
        <span className={classes.srOnly}>{inFlow ? t(stageStatusKey(status)) : t('stage.notConfigured')}</span>
        {sequenceIndex < sequence.length - 1 && <span aria-hidden className={classes.line} />}
        {hovered === sequenceIndex && (
          <StageHoverContent t={t} task={task} extensionId={extensionId} index={inFlow ? flowIndex : undefined} />
        )}
      </li>
    })}
  </ol>
}
