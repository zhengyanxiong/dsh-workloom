/**
 * Task-form card editor for a declared dev-flow stage list.
 */
import type { ReactNode } from 'react'
import {
  Button,
  IconChevronDownOutlineRegular,
  IconCloseOutlineRegular,
  Switch,
} from '../../ui/primitives.ts'
import { LoomSegmented } from '../../ui/Segmented.tsx'
import type { LoomKey } from '../../shared/locales.ts'
import { DEV_FLOW_STAGE_IDS, stageLabelKey } from './labels.ts'
import classes from './TaskFlowFields.module.css'

type Translate = (key: LoomKey) => string

/** One stage in the task form's draft flow. */
export interface TaskFlowStageDraft {
  readonly extensionId: string
  readonly gate: 'auto' | 'human'
}

const PRODUCT_LABEL: Readonly<Record<string, LoomKey>> = {
  requirement: 'stage.product.requirement',
  design: 'stage.product.design',
  code: 'stage.product.code',
  test: 'stage.product.test',
  accept: 'stage.product.accept',
  delivery: 'stage.product.delivery',
}

/** Inputs for the flow controls. */
export interface TaskFlowFieldsProps {
  readonly t: Translate
  readonly enabled: boolean
  readonly stages: readonly TaskFlowStageDraft[]
  readonly onEnabledChange: (enabled: boolean) => void
  readonly onStagesChange: (stages: readonly TaskFlowStageDraft[]) => void
  /** Hide the enable switch when the host page already owns the toggle. */
  readonly showSwitch?: boolean | undefined
  /** Open the maintained playbook for one stage when the host supports it. */
  readonly onOpenPlaybook?: ((extensionId: string) => void) | undefined
}

/**
 * Render the optional flow declaration as ordered stage cards.
 *
 * @param props - translator, current draft and change callbacks.
 * @returns the stage-card editor.
 */
export function TaskFlowFields({ t, enabled, stages, onEnabledChange, onStagesChange, showSwitch = true, onOpenPlaybook }: TaskFlowFieldsProps): ReactNode {
  const used = new Set(stages.map((stage) => stage.extensionId))
  const nextStage = DEV_FLOW_STAGE_IDS.find((id) => !used.has(id))
  function update(index: number, patch: Partial<TaskFlowStageDraft>): void {
    onStagesChange(stages.map((stage, offset) => offset === index ? { ...stage, ...patch } : stage))
  }
  function move(index: number, delta: number): void {
    const target = index + delta
    if (target < 0 || target >= stages.length) return
    const next = [...stages]
    const [item] = next.splice(index, 1)
    if (item === undefined) return
    next.splice(target, 0, item)
    onStagesChange(next)
  }
  return <section className={classes.section} aria-label={t('task.flow')}>
    <div className={classes.head}>
      <span className={classes.label}>{t('task.flow')}</span>
      <span className={classes.count}>{t('task.flowCount').replace('{count}', String(stages.length))}</span>
      {showSwitch && <Switch checked={enabled} onChange={onEnabledChange} label={t('task.flow')} />}
    </div>
    <p className={classes.hint}>{t('task.flowHint')}</p>
    {enabled && <>
      <div className={classes.cards}>
        {stages.map((stage, index) => <article key={stage.extensionId} className={classes.card}>
          <span aria-hidden className={classes.index}>{String(index + 1)}</span>
          <div className={classes.body}>
            <span className={classes.name}>{t(stageLabelKey(stage.extensionId))}</span>
            <span className={classes.product}>{t(PRODUCT_LABEL[stage.extensionId] ?? 'task.flowStage')}</span>
          </div>
          <div className={classes.controls}>
            {onOpenPlaybook !== undefined && <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => onOpenPlaybook(stage.extensionId)}
            >{t('settings.stagePlaybook')}</Button>}
            <LoomSegmented
              ariaLabel={t('task.flowGate')}
              value={stage.gate}
              options={[
                { value: 'human', label: t('stage.gate.human') },
                { value: 'auto', label: t('stage.gate.auto') },
              ]}
              onChange={(value) => update(index, { gate: value === 'auto' ? 'auto' : 'human' })}
            />
            <Button
              type="button"
              size="sm"
              variant="ghost"
              icon={<span className={classes.up}><IconChevronDownOutlineRegular size={12} /></span>}
              aria-label={t('task.flowMoveUp')}
              title={t('task.flowMoveUp')}
              disabled={index === 0}
              onClick={() => move(index, -1)}
            />
            <Button
              type="button"
              size="sm"
              variant="ghost"
              icon={<IconChevronDownOutlineRegular size={12} />}
              aria-label={t('task.flowMoveDown')}
              title={t('task.flowMoveDown')}
              disabled={index === stages.length - 1}
              onClick={() => move(index, 1)}
            />
            <Button
              type="button"
              size="sm"
              variant="ghost"
              icon={<IconCloseOutlineRegular size={12} />}
              aria-label={t('task.flowRemoveStage')}
              title={t('task.flowRemoveStage')}
              onClick={() => onStagesChange(stages.filter((_, offset) => offset !== index))}
            />
          </div>
        </article>)}
      </div>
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
