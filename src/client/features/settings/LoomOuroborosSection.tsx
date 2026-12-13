/**
 * Ouroboros connection settings owned by Workloom.
 *
 * The password is write-only: the Host returns only whether one is configured.
 */
import { useEffect, useState, type ReactNode } from 'react'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import type {
  CreateOuroborosEnvironmentRequest, OuroborosConfigView, OuroborosEnvironment, OuroborosInventory,
  OuroborosProjectEnvironments, UpdateOuroborosConfigRequest,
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
  /** Master projects and their environments; omitted when the Host cannot list them. */
  readonly loadInventory?: (() => Promise<RemoteResult<OuroborosInventory>>) | undefined
  /** Create an environment on a project that has none. */
  readonly createEnvironment?: ((request: CreateOuroborosEnvironmentRequest) => Promise<RemoteResult<OuroborosEnvironment>>) | undefined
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
 * Create one environment for a project that has none.
 *
 * The fields mirror the Master CLI's `create-env`: identity, display name and the
 * service URL under test; `stage` stays `local` because a Loom-created
 * environment is a local target.
 *
 * @param props - translator, owning project and the create call.
 * @returns the collapsed button or the open form.
 */
function NewEnvironmentForm({ t, project, create }: {
  readonly t: Translate
  readonly project: OuroborosProjectEnvironments
  readonly create: (request: CreateOuroborosEnvironmentRequest) => Promise<RemoteResult<OuroborosEnvironment>>
}): ReactNode {
  const [open, setOpen] = useState(false)
  const [envId, setEnvId] = useState('')
  const [name, setName] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState(false)
  const openForm = (): void => {
    setEnvId(`${project.projectId}_local`)
    setName(`${project.name}本地`)
    setBaseUrl('')
    setError(undefined)
    setOpen(true)
  }
  const submit = async (): Promise<void> => {
    const trimmedBase = baseUrl.trim()
    if (trimmedBase === '') { setError(t('settings.ouroborosEnvBaseUrlRequired')); return }
    setBusy(true); setError(undefined)
    try {
      const result = await create({ projectId: project.projectId, envId: envId.trim(), name: name.trim(), baseUrl: trimmedBase, stage: 'local' })
      if (!result.ok) { setError(result.error.message); return }
      setOpen(false)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally { setBusy(false) }
  }
  if (!open) return <button type="button" className={classes.envCreate} onClick={openForm}>{t('settings.ouroborosCreateEnvironment')}</button>
  return <div className={classes.envForm}>
    <label className={classes.envField}>
      <span className={classes.label}>{t('settings.ouroborosEnvId')}</span>
      <input className={classes.input} value={envId} onChange={event => { setEnvId(event.target.value) }} />
    </label>
    <label className={classes.envField}>
      <span className={classes.label}>{t('settings.ouroborosEnvName')}</span>
      <input className={classes.input} value={name} onChange={event => { setName(event.target.value) }} />
    </label>
    <label className={classes.envField}>
      <span className={classes.label}>{t('settings.ouroborosEnvBaseUrl')}</span>
      <input className={classes.input} value={baseUrl} placeholder="http://127.0.0.1:18090" onChange={event => { setBaseUrl(event.target.value) }} />
    </label>
    {error !== undefined && <span className={classes.message} data-tone="error">{error}</span>}
    <span className={classes.envActions}>
      <Button size="sm" variant="primary" disabled={busy} onClick={() => { void submit() }}>{busy ? t('settings.ouroborosSaving') : t('settings.ouroborosCreateEnvironmentSave')}</Button>
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => { setOpen(false) }}>{t('settings.ouroborosEnvCancel')}</Button>
    </span>
  </div>
}

/**
 * One Master project with its environments, warning when it has none./**
 * One Master project with its environments, warning when it has none.
 *
 * A case belongs to a project; that project needs at least one environment for
 * any run to execute, so a project without one is a user-actionable blocker.
 *
 * @param props - translator and the project with its environments.
 * @returns the project row.
 */
function ProjectRow({ t, project, create }: {
  readonly t: Translate
  readonly project: OuroborosProjectEnvironments
  readonly create?: ((request: CreateOuroborosEnvironmentRequest) => Promise<RemoteResult<OuroborosEnvironment>>) | undefined
}): ReactNode {
  const empty = project.environments.length === 0
  return <li className={classes.project} data-tone={empty ? 'warning' : 'ok'}>
    <span className={classes.projectHead}>
      <span className={classes.projectName}>{project.name}</span>
      <code className={classes.projectId}>{project.projectId}</code>
      {empty
        ? <span className={classes.projectWarn}>{t('settings.ouroborosNoEnvironment')}</span>
        : <span className={classes.projectMeta}>{t('settings.ouroborosEnvCount').replace('{count}', String(project.environments.length))}</span>}
      {empty && create !== undefined && <NewEnvironmentForm t={t} project={project} create={create} />}
    </span>
    {!empty && <span className={classes.envList}>
      {project.environments.map(environment => <span key={environment.envId} className={classes.env}>
        <code>{environment.envId}</code>
        <span>{environment.name}</span>
        {environment.baseUrl !== undefined && <span className={classes.envUrl}>{environment.baseUrl}</span>}
      </span>)}
    </span>}
  </li>
}

/**
 * Render the Ouroboros connection form.
 *
 * @param props - translator plus the Remote read/write functions.
 * @returns the settings panel.
 */
export function LoomOuroborosSection({ t, load, save, loadInventory, createEnvironment }: LoomOuroborosSectionProps): ReactNode {
  const [view, setView] = useState<OuroborosConfigView>()
  const [draft, setDraft] = useState<Draft>()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ readonly tone: 'error' | 'success'; readonly text: string }>()
  const [inventory, setInventory] = useState<OuroborosInventory>()
  const [inventoryError, setInventoryError] = useState<string>()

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

  async function reloadInventory(): Promise<void> {
    if (loadInventory === undefined) return
    try {
      const result = await loadInventory()
      if (!result.ok) { setInventoryError(result.error.message); return }
      setInventory(result.value)
      setInventoryError(undefined)
    } catch (error) {
      setInventoryError(error instanceof Error ? error.message : String(error))
    }
  }

  useEffect(() => { void reload() }, [])
  useEffect(() => { void reloadInventory() }, [loadInventory])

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
        {inventoryError !== undefined && <p className={classes.message} data-tone="error">
          {t('settings.ouroborosInventoryFailed').replace('{message}', inventoryError)}
        </p>}
        {inventory !== undefined && <div className={classes.inventory}>
          <span className={classes.groupLabel}>{t('settings.ouroborosEnvironments')}</span>
          <ul className={classes.projectList}>
            {inventory.projects.map(project => <ProjectRow key={project.projectId} t={t} project={project} create={createEnvironment} />)}
          </ul>
        </div>}
        <div className={classes.actions}>
          <Button size="sm" variant="primary" disabled={saving} onClick={() => { void submit() }}>{saving ? t('settings.ouroborosSaving') : t('settings.ouroborosSave')}</Button>
          <Button size="sm" variant="ghost" disabled={saving} onClick={() => { void reload() }}>{t('settings.ouroborosReload')}</Button>
          {message !== undefined && <span className={classes.message} data-tone={message.tone}>{message.text}</span>}
        </div>
      </>}
  </div>
}
