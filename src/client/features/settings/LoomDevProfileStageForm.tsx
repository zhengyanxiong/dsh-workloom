/**
 * One stage policy form inside the development-profile editor.
 *
 * The form owns no persistence: it receives the current policy and reports the
 * next one, so the editor can keep the whole stage map and save atomically.
 */
import { useState, type ReactNode } from 'react'
import type { StagePolicy, StagePolicyCommands } from 'dsh-workloom/types'
import { Button } from '../../ui/primitives.ts'
import type { LoomKey } from '../../shared/locales.ts'
import classes from './LoomSettingsPage.module.css'

type Translate = (key: LoomKey, params?: Readonly<Record<string, string>>) => string

/** Commands the code stage check really executes, in order. */
const COMMANDS = ['lint', 'typecheck', 'test'] as const

/** Inputs for one stage policy form. */
export interface LoomDevProfileStageFormProps {
  readonly t: Translate
  readonly policy: StagePolicy
  readonly onChange: (policy: StagePolicy) => void
}

/** Replace one list item by index. */
function replaceAt<T>(items: readonly T[], index: number, value: T): T[] {
  return items.map((item, offset) => offset === index ? value : item)
}

/** Remove one list item by index. */
function removeAt<T>(items: readonly T[], index: number): T[] {
  return items.filter((_, offset) => offset !== index)
}

/**
 * Render the editable fields of one stage policy.
 *
 * @param props - translator, current policy and the change callback.
 * @returns the stage policy form.
 */
export function LoomDevProfileStageForm({ t, policy, onChange }: LoomDevProfileStageFormProps): ReactNode {
  const [pending, setPending] = useState<Record<string, string>>({})
  const set = (key: string, value: string): void => { setPending({ ...pending, [key]: value }) }
  const take = (key: string): string => {
    const value = pending[key] ?? ''
    setPending({ ...pending, [key]: '' })
    return value.trim()
  }
  const append = (key: 'input' | 'criterion' | 'reference' | 'example', value: string): void => {
    const text = value.trim()
    if (text === '') return
    if (key === 'input') onChange({ ...policy, requiredInputs: [...policy.requiredInputs, text] })
    if (key === 'criterion') onChange({ ...policy, playbook: { ...policy.playbook, doneCriteria: [...policy.playbook.doneCriteria, text] } })
    if (key === 'reference') onChange({ ...policy, references: [...policy.references, text] })
    if (key === 'example') onChange({ ...policy, examples: [...policy.examples, text] })
  }
  const playbook = (patch: Partial<StagePolicy['playbook']>): void => {
    onChange({ ...policy, playbook: { ...policy.playbook, ...patch } })
  }
  const commands = (patch: Partial<StagePolicyCommands>): void => {
    onChange({ ...policy, commands: { ...policy.commands, ...patch } })
  }
  // Commands are the code stage's evidence contract and Ouroboros is the test
  // stage's; other stages never consume either, so their forms stay short.
  const stageId = policy.playbook.extensionId
  const ouroboros = (patch: Partial<NonNullable<StagePolicy['ouroboros']>>): void => {
    onChange({
      ...policy,
      ouroboros: {
        ...(policy.ouroboros?.envId === undefined ? {} : { envId: policy.ouroboros.envId }),
        ...(policy.ouroboros?.casePrefix === undefined ? {} : { casePrefix: policy.ouroboros.casePrefix }),
        requireRealRun: policy.ouroboros?.requireRealRun ?? true,
        ...patch,
      },
    })
  }
  return <>
    <section className={classes.devFlowCard}>
      <div className={classes.devFlowCardHead}><h4 className={classes.devFlowCardTitle}>{t('settings.profileStageGoal')}</h4></div>
      <input className={classes.devFlowInput} value={policy.playbook.goal} maxLength={500} onChange={event => playbook({ goal: event.target.value })} />
      <label className={classes.devFlowField}>
        <span className={classes.devFlowFieldLabel}>{t('settings.profileInstructions')}</span>
        <textarea className={classes.devFlowTextarea} rows={7} maxLength={4000} value={policy.playbook.instructions} onChange={event => playbook({ instructions: event.target.value })} />
      </label>
    </section>
    <section className={classes.devFlowCard}>
      <div className={classes.devFlowCardHead}>
        <h4 className={classes.devFlowCardTitle}>{t('settings.profileOutputs')}</h4>
        <p className={classes.devFlowCardHint}>{t('settings.profileOutputsHint')}</p>
      </div>
      {policy.playbook.outputs.map((output, index) => <div key={output.id} className={classes.stagePlaybookOutput}>
        <div className={classes.stagePlaybookOutputHead}>
          <span className={classes.stagePlaybookOutputLabel}>{`#${String(index + 1)}`}</span>
          <label className={classes.stagePlaybookOutputRequired}>
            <input type="checkbox" checked={output.required} onChange={event => playbook({ outputs: replaceAt(policy.playbook.outputs, index, { ...output, required: event.target.checked }) })} />
            <span>{t('settings.profileRequiredSection')}</span>
          </label>
        </div>
        <label className={classes.devFlowField}>
          <span className={classes.devFlowFieldLabel}>{t('settings.profileOutputTitle')}</span>
          <input className={classes.devFlowInput} value={output.label} maxLength={80} placeholder={t('settings.profileOutputTitlePlaceholder')} onChange={event => playbook({ outputs: replaceAt(policy.playbook.outputs, index, { ...output, label: event.target.value }) })} />
        </label>
        <label className={classes.devFlowField}>
          <span className={classes.devFlowFieldLabel}>{t('settings.profileOutputDescription')}</span>
          <textarea className={classes.devFlowTextarea} rows={2} maxLength={500} value={output.description} placeholder={t('settings.profileOutputDescriptionPlaceholder')} onChange={event => playbook({ outputs: replaceAt(policy.playbook.outputs, index, { ...output, description: event.target.value }) })} />
        </label>
      </div>)}
    </section>
    <section className={classes.devFlowCard}>
      <div className={classes.devFlowCardHead}><h4 className={classes.devFlowCardTitle}>{t('settings.profileChecks')}</h4></div>
      <ul className={classes.stagePlaybookChecks}>
        {policy.checks.map((check, index) => <li key={check.id} className={classes.stagePlaybookCheck}>
          <input className={classes.devFlowInput} value={check.label} maxLength={200} onChange={event => onChange({ ...policy, checks: replaceAt(policy.checks, index, { ...check, label: event.target.value }) })} />
          <button type="button" className={classes.devFlowLink} onClick={() => onChange({ ...policy, checks: removeAt(policy.checks, index) })}>{t('settings.profileRemove')}</button>
        </li>)}
      </ul>
      <div className={classes.stagePlaybookAdd}>
        <input className={classes.devFlowInput} value={pending.check ?? ''} onChange={event => set('check', event.target.value)} />
        <Button variant="outline" size="sm" onClick={() => {
          const label = take('check')
          if (label === '') return
          onChange({ ...policy, checks: [...policy.checks, { id: `check-${String(policy.checks.length + 1)}`, label }] })
        }}>{t('settings.profileAdd')}</Button>
      </div>
    </section>
    <section className={classes.devFlowCard}>
      <div className={classes.devFlowCardHead}><h4 className={classes.devFlowCardTitle}>{t('settings.profileInputs')}</h4></div>
      <ul className={classes.stagePlaybookChecks}>
        {policy.requiredInputs.map((item, index) => <li key={`${item}-${String(index)}`} className={classes.stagePlaybookCheck}>
          <span>{item}</span>
          <button type="button" className={classes.devFlowLink} onClick={() => onChange({ ...policy, requiredInputs: removeAt(policy.requiredInputs, index) })}>{t('settings.profileRemove')}</button>
        </li>)}
      </ul>
      <div className={classes.stagePlaybookAdd}>
        <input className={classes.devFlowInput} value={pending.input ?? ''} onChange={event => set('input', event.target.value)} />
        <Button variant="outline" size="sm" onClick={() => append('input', take('input'))}>{t('settings.profileAdd')}</Button>
      </div>
    </section>
    <section className={classes.devFlowCard}>
      <div className={classes.devFlowCardHead}><h4 className={classes.devFlowCardTitle}>{t('settings.profileDone')}</h4></div>
      <ul className={classes.stagePlaybookChecks}>
        {policy.playbook.doneCriteria.map((item, index) => <li key={`${item}-${String(index)}`} className={classes.stagePlaybookCheck}>
          <span>{item}</span>
          <button type="button" className={classes.devFlowLink} onClick={() => playbook({ doneCriteria: removeAt(policy.playbook.doneCriteria, index) })}>{t('settings.profileRemove')}</button>
        </li>)}
      </ul>
      <div className={classes.stagePlaybookAdd}>
        <input className={classes.devFlowInput} value={pending.criterion ?? ''} onChange={event => set('criterion', event.target.value)} />
        <Button variant="outline" size="sm" onClick={() => append('criterion', take('criterion'))}>{t('settings.profileAdd')}</Button>
      </div>
    </section>
    {stageId === 'code' && <section className={classes.devFlowCard}>
      <div className={classes.devFlowCardHead}>
        <h4 className={classes.devFlowCardTitle}>{t('settings.profileCommands')}</h4>
        <p className={classes.devFlowCardHint}>{t('settings.profileCommandsHint')}</p>
      </div>
      <div className={classes.devFlowToggles}>
        {COMMANDS.map(key => <label key={key} className={classes.devFlowField}>
          <span className={classes.devFlowFieldLabel}>{key}</span>
          <input className={classes.devFlowInput} value={policy.commands?.[key] ?? ''} maxLength={200} onChange={event => commands({ [key]: event.target.value === '' ? undefined : event.target.value })} />
        </label>)}
      </div>
    </section>}
    {stageId === 'test' && <section className={classes.devFlowCard}>
      <div className={classes.devFlowCardHead}>
        <h4 className={classes.devFlowCardTitle}>{t('settings.profileOuroboros')}</h4>
        <p className={classes.devFlowCardHint}>{t('settings.profileOuroborosHint')}</p>
      </div>
      <label className={classes.devFlowToggle}>
        <input type="checkbox" checked={policy.ouroboros?.requireRealRun ?? false} onChange={event => ouroboros({ requireRealRun: event.target.checked })} />
        <span className={classes.devFlowToggleLabel}>{t('settings.profileRequireRun')}</span>
      </label>
    </section>}
    <section className={classes.devFlowCard}>
      <div className={classes.devFlowCardHead}>
        <h4 className={classes.devFlowCardTitle}>{t('settings.profileReferences')}</h4>
        <p className={classes.devFlowCardHint}>{t('settings.profileReferencesHint')}</p>
      </div>
      <ul className={classes.stagePlaybookChecks}>
        {policy.references.map((item, index) => <li key={`${item}-${String(index)}`} className={classes.stagePlaybookCheck}>
          <code>{item}</code>
          <button type="button" className={classes.devFlowLink} onClick={() => onChange({ ...policy, references: removeAt(policy.references, index) })}>{t('settings.profileRemove')}</button>
        </li>)}
      </ul>
      <div className={classes.stagePlaybookAdd}>
        <input className={classes.devFlowInput} value={pending.reference ?? ''} placeholder={t('settings.profileReferencePlaceholder')} onChange={event => set('reference', event.target.value)} />
        <Button variant="outline" size="sm" onClick={() => append('reference', take('reference'))}>{t('settings.profileAdd')}</Button>
      </div>
      <div className={classes.devFlowCardHead}>
        <h4 className={classes.devFlowCardTitle}>{t('settings.profileExamples')}</h4>
        <p className={classes.devFlowCardHint}>{t('settings.profileExamplesHint')}</p>
      </div>
      <ul className={classes.stagePlaybookChecks}>
        {policy.examples.map((item, index) => <li key={`${item}-${String(index)}`} className={classes.stagePlaybookCheck}>
          <code>{item}</code>
          <button type="button" className={classes.devFlowLink} onClick={() => onChange({ ...policy, examples: removeAt(policy.examples, index) })}>{t('settings.profileRemove')}</button>
        </li>)}
      </ul>
      <div className={classes.stagePlaybookAdd}>
        <input className={classes.devFlowInput} value={pending.example ?? ''} placeholder={t('settings.profileExamplePlaceholder')} onChange={event => set('example', event.target.value)} />
        <Button variant="outline" size="sm" onClick={() => append('example', take('example'))}>{t('settings.profileAdd')}</Button>
      </div>
    </section>
  </>
}
