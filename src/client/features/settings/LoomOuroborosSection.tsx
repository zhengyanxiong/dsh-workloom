/**
 * Ouroboros connection settings owned by Workloom.
 *
 * The password is write-only: the Host returns only whether one is configured.
 * Environments are not configured here: a run resolves the environment from the
 * case's own project, so this panel only offers creating one on demand.
 */
import { useEffect, useState, type ReactNode } from 'react'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import type {
  CreateOuroborosEnvironmentRequest, OuroborosConfigView, OuroborosEnvironment, UpdateOuroborosConfigRequest,
} from 'dsh-workloom/types'
import { Button } from '../../ui/primitives.ts'
import type { LoomKey } from '../../shared/locales.ts'
import classes from './LoomOuroborosSection.module.css'

type Translate = (key: LoomKey) => string

/** Inputs for the Ouroboros settings panel. */
export interface LoomOuroborosSectionProps {
  readonly t: Translate
  readonly load: () => Promise<RemoteResult<OuroborosConfigView>>
  readonly save: (request: UpdateOuroborosConfigRequest) => Promise<RemoteResult<OuroborosConfigView>>
  /** Create an environment on demand; runs resolve the environment per project. */
  readonly createEnvironment?: ((request: CreateOuroborosEnvironmentRequest) => Promise<RemoteResult<OuroborosEnvironment>>) | undefined
}

interface Draft {
  baseUrl: string
  /** Stored value the connection still carries; not editable because runs resolve per project. */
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
 * Create one environment without listing every project.
 *
 * A project needs an environment before its cases can run. Runs resolve it from
 * the case project, so the panel only needs this on-demand form.
 *
 * @param props - translator and the create call.
 * @returns the collapsed button or the open form.
 */
function NewEnvironmentForm({ t, create }: {
  readonly t: Translate
  readonly create: (request: CreateOuroborosEnvironmentRequest) => Promise<RemoteResult<OuroborosEnvironment>>
}): ReactNode {
  const [open, setOpen] = useState(false)
  const [projectId, setProjectId] = useState('')
  const [envId, setEnvId] = useState('')
  const [name, setName] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [message, setMessage] = useState<{ readonly tone: 'error' | 'success'; readonly text: string }>()
  const [busy, setBusy] = useState(false)
  const submit = async (): Promise<void> => {
    if (projectId.trim() === '' || envId.trim() === '' || name.trim() === '' || baseUrl.trim() === '') {
      setMessage({ tone: 'error', text: t('settings.ouroborosEnvFieldsRequired') })
      return
    }
    setBusy(true); setMessage(undefined)
    try {
      const result = await create({
        projectId: projectId.trim(), envId: envId.trim(), name: name.trim(), baseUrl: baseUrl.trim(), stage: 'local',
      })
      if (!result.ok) { setMessage({ tone: 'error', text: result.error.message }); return }
      setMessage({ tone: 'success', text: t('settings.ouroborosEnvCreated').replace('{envId}', result.value.envId) })
      setProjectId(''); setEnvId(''); setName(''); setBaseUrl('')
    } catch (caught) {
      setMessage({ tone: 'error', text: caught instanceof Error ? caught.message : String(caught) })
    } finally { setBusy(false) }
  }
  if (!open) return <Button size="sm" variant="ghost" onClick={() => { setOpen(true); setMessage(undefined) }}>
    {t('settings.ouroborosCreateEnvironment')}
  </Button>
  return <div className={classes.envForm}>
    <label className={classes.envField}>
      <span className={classes.label}>{t('settings.ouroborosEnvProject')}</span>
      <input className={classes.input} value={projectId} placeholder="auth_service" onChange={event => { setProjectId(event.target.value) }} />
    </label>
    <label className={classes.envField}>
      <span className={classes.label}>{t('settings.ouroborosEnvId')}</span>
      <input className={classes.input} value={envId} placeholder="auth_service_local" onChange={event => { setEnvId(event.target.value) }} />
    </label>
    <label className={classes.envField}>
      <span className={classes.label}>{t('settings.ouroborosEnvName')}</span>
      <input className={classes.input} value={name} onChange={event => { setName(event.target.value) }} />
    </label>
    <label className={classes.envField}>
      <span className={classes.label}>{t('settings.ouroborosEnvBaseUrl')}</span>
      <input className={classes.input} value={baseUrl} placeholder="http://127.0.0.1:18090" onChange={event => { setBaseUrl(event.target.value) }} />
    </label>
    {message !== undefined && <span className={classes.message} data-tone={message.tone}>{message.text}</span>}
    <span className={classes.envActions}>
      <Button size="sm" variant="primary" disabled={busy} onClick={() => { void submit() }}>{busy ? t('settings.ouroborosSaving') : t('settings.ouroborosCreateEnvironmentSave')}</Button>
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => { setOpen(false) }}>{t('settings.ouroborosEnvCancel')}</Button>
    </span>
  </div>
}

/**
 * Render the Ouroboros connection form.
 *
 * @param props - translator plus the Remote read/write functions.
 * @returns the settings panel.
 */
export function LoomOuroborosSection({ t, load, save, createEnvironment }: LoomOuroborosSectionProps): ReactNode {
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
          {createEnvironment !== undefined && <NewEnvironmentForm t={t} create={createEnvironment} />}
          {message !== undefined && <span className={classes.message} data-tone={message.tone}>{message.text}</span>}
        </div>
      </>}
  </div>
}
