/**
 * Ouroboros connection settings owned by Workloom.
 *
 * The password is write-only: the Host returns only whether one is configured.
 */
import { useEffect, useState, type ReactNode } from 'react'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import type { OuroborosConfigView, UpdateOuroborosConfigRequest } from 'dsh-workloom/types'
import { Button } from '../../ui/primitives.ts'
import type { LoomKey } from '../../shared/locales.ts'
import classes from './LoomOuroborosSection.module.css'

type Translate = (key: LoomKey) => string

/** Inputs for the Ouroboros settings panel. */
export interface LoomOuroborosSectionProps {
  readonly t: Translate
  readonly load: () => Promise<RemoteResult<OuroborosConfigView>>
  readonly save: (request: UpdateOuroborosConfigRequest) => Promise<RemoteResult<OuroborosConfigView>>
}

interface Draft {
  baseUrl: string
  envId: string
  username: string
  deadlineMs: string
  password: string
}

function draftOf(view: OuroborosConfigView): Draft {
  return {
    baseUrl: view.baseUrl,
    envId: view.envId,
    username: view.username,
    deadlineMs: String(view.deadlineMs),
    password: '',
  }
}

/**
 * Render the Ouroboros connection form.
 *
 * @param props - translator plus the Remote read/write functions.
 * @returns the settings panel.
 */
export function LoomOuroborosSection({ t, load, save }: LoomOuroborosSectionProps): ReactNode {
  const [view, setView] = useState<OuroborosConfigView>()
  const [draft, setDraft] = useState<Draft>()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ readonly tone: 'error' | 'success'; readonly text: string }>()

  function apply(next: OuroborosConfigView): void {
    setView(next)
    setDraft(draftOf(next))
  }

  async function reload(): Promise<void> {
    setLoading(true)
    setMessage(undefined)
    try {
      const result = await load()
      if (!result.ok) { setMessage({ tone: 'error', text: result.error.message }); return }
      apply(result.value)
    } catch (error) {
      setMessage({ tone: 'error', text: error instanceof Error ? error.message : String(error) })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void reload() }, [])

  async function submit(): Promise<void> {
    if (draft === undefined) return
    const deadlineMs = Number(draft.deadlineMs)
    if (!Number.isSafeInteger(deadlineMs) || deadlineMs < 100 || deadlineMs > 300_000) {
      setMessage({ tone: 'error', text: t('settings.ouroborosDeadlineInvalid') })
      return
    }
    setSaving(true)
    setMessage(undefined)
    try {
      const result = await save({
        baseUrl: draft.baseUrl.trim(),
        envId: draft.envId.trim(),
        username: draft.username.trim(),
        deadlineMs,
        ...(draft.password === '' ? {} : { password: draft.password }),
      })
      if (!result.ok) { setMessage({ tone: 'error', text: result.error.message }); return }
      apply(result.value)
      setMessage({ tone: 'success', text: t('settings.ouroborosSaved') })
    } catch (error) {
      setMessage({ tone: 'error', text: error instanceof Error ? error.message : String(error) })
    } finally {
      setSaving(false)
    }
  }

  const source = view === undefined
    ? undefined
    : view.passwordSource === 'config'
      ? t('settings.ouroborosSourceConfig')
      : view.passwordSource === 'env'
        ? t('settings.ouroborosSourceEnv').replace('{name}', view.passwordEnv)
        : t('settings.ouroborosSourceNone')

  return <div className={classes.panel}>
    <div className={classes.status} data-tone={view?.passwordSource ?? 'none'}>
      <span aria-hidden className={classes.dot} />
      <span>{source ?? t('settings.ouroborosLoading')}</span>
    </div>
    {draft === undefined || loading
      ? <p className={classes.muted}>{t('settings.ouroborosLoading')}</p>
      : <>
        <div className={classes.grid}>
          <label className={classes.field}>
            <span className={classes.label}>{t('settings.ouroborosBaseUrl')}</span>
            <input className={classes.input} value={draft.baseUrl} placeholder="http://127.0.0.1:8000/api/v1" onChange={event => { setDraft({ ...draft, baseUrl: event.target.value }) }} />
          </label>
          <label className={classes.field}>
            <span className={classes.label}>{t('settings.ouroborosEnvId')}</span>
            <input className={classes.input} value={draft.envId} placeholder="self_local" onChange={event => { setDraft({ ...draft, envId: event.target.value }) }} />
          </label>
          <label className={classes.field}>
            <span className={classes.label}>{t('settings.ouroborosUsername')}</span>
            <input className={classes.input} value={draft.username} autoComplete="username" onChange={event => { setDraft({ ...draft, username: event.target.value }) }} />
          </label>
          <label className={classes.field}>
            <span className={classes.label}>{t('settings.ouroborosPassword')}</span>
            <input
              className={classes.input}
              type="password"
              autoComplete="current-password"
              value={draft.password}
              placeholder={view?.passwordSet === true ? t('settings.ouroborosPasswordKeep') : t('settings.ouroborosPasswordPlaceholder')}
              onChange={event => { setDraft({ ...draft, password: event.target.value }) }}
            />
          </label>
          <label className={classes.field}>
            <span className={classes.label}>{t('settings.ouroborosDeadline')}</span>
            <input className={classes.input} type="number" min={100} max={300000} step={100} value={draft.deadlineMs} onChange={event => { setDraft({ ...draft, deadlineMs: event.target.value }) }} />
          </label>
        </div>
        <p className={classes.hint}>{t('settings.ouroborosPasswordHint')}</p>
        <div className={classes.actions}>
          <Button size="sm" variant="primary" disabled={saving} onClick={() => { void submit() }}>{saving ? t('settings.ouroborosSaving') : t('settings.ouroborosSave')}</Button>
          <Button size="sm" variant="ghost" disabled={saving} onClick={() => { void reload() }}>{t('settings.ouroborosReload')}</Button>
          {message !== undefined && <span className={classes.message} data-tone={message.tone}>{message.text}</span>}
        </div>
      </>}
  </div>
}
