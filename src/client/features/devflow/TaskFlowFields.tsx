/**
 * Task-form controls for a declared dev-flow stage list.
 */
import type { ReactNode } from 'react'
import { Button, Switch } from '../../ui/primitives.ts'
import { LoomSelect } from '../../ui/Select.tsx'
import { LoomSegmented } from '../../ui/Segmented.tsx'
import type { LoomKey } from '../../shared/locales.ts'
import { stageLabelKey } from './labels.ts'
import classes from './TaskFlowFields.module.css'

type Translate = (key: LoomKey) => string

/**
 * One stage in the task form's draft flow.
 */
export interface TaskFlowStageDraft {
  readonly extensionId: string
  readonly gate: 'auto' | 'human'
}

const STAGE_IDS = ['requirement', 'design', 'code', 'test', 'accept', 'delivery'] as const

/**
 * Inputs for the flow controls.
 */
export interface TaskFlowFieldsProps {
  readonly t: Translate
  readonly enabled: boolean
  readonly stages: readonly TaskFlowStageDraft[]
  readonly onEnabledChange: (enabled: boolean) => void
  readonly onStagesChange: (stages: readonly TaskFlowStageDraft[]) => void
}

/**
 * Render the optional flow declaration: a switch plus one row per stage.
 *
 * @param props - translator, current draft and change callbacks.
 * @returns the stage-list editor.
 */
export function TaskFlowFields({ t, enabled, stages, onEnabledChange, onStagesChange }: TaskFlowFieldsProps): ReactNode {
  const used = new Set(stages.map((stage) => stage.extensionId))
  const nextStage = STAGE_IDS.find((id) => !used.has(id))
  function update(index: number, patch: Partial<TaskFlowStageDraft>): void {
    onStagesChange(stages.map((stage, offset) => offset === index ? { ...stage, ...patch } : stage))
  }
  return <section className={classes.section} aria-label={t('task.flow')}>
    <div className={classes.head}>
      <span className={classes.label}>{t('task.flow')}</span>
      <Switch checked={enabled} onChange={onEnabledChange} label={t('task.flow')} />
    </div>
    <p className={classes.hint}>{t('task.flowHint')}</p>
    {enabled && <>
      {stages.map((stage, index) => <div key={`${stage.extensionId}:${String(index)}`} className={classes.row}>
        <LoomSelect
          block
          ariaLabel={t('task.flowStage')}
          value={stage.extensionId}
          options={STAGE_IDS.map((id) => ({ value: id, label: t(stageLabelKey(id)) }))}
          onChange={(value) => update(index, { extensionId: value })}
        />
        <LoomSegmented
          ariaLabel={t('task.flowGate')}
          value={stage.gate}
          options={[
            { value: 'human', label: t('stage.gate.human') },
            { value: 'auto', label: t('stage.gate.auto') },
          ]}
          onChange={(value) => update(index, { gate: value === 'auto' ? 'auto' : 'human' })}
        />
        <Button type="button" variant="ghost" size="sm" onClick={() => onStagesChange(stages.filter((_, offset) => offset !== index))}>
          {t('task.flowRemoveStage')}
        </Button>
      </div>)}
      {nextStage !== undefined && <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => onStagesChange([...stages, { extensionId: nextStage, gate: 'human' }])}
      >{t('task.flowAddStage')}</Button>}
      {stages.length === 0 && <p className={classes.hint}>{t('task.flowEmpty')}</p>}
    </>}
  </section>
}
