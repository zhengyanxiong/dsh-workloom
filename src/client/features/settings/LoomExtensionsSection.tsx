/** Extension availability and contribution details shared by the settings page and the task workbench. */
import { useEffect, useState, type JSX } from 'react'
import type { ExtensionCapability, LoomExtensionInfo, LoomExtensionTaskConfig, SetExtensionEnabledRequest } from 'dsh-workloom/types'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import { Switch } from '../../ui/primitives.ts'
import type { LoomKey } from '../../shared/locales.ts'
import classes from './LoomSettingsPage.module.css'
import rowClasses from './LoomSettings.module.css'

type Translate = (key: LoomKey) => string

/** Inputs for the extension rows. */
export interface LoomExtensionsSectionProps {
  readonly t: Translate
  /** Catalog-wide availability; an absent entry means the registered default applies. */
  readonly catalog: Readonly<Record<string, LoomExtensionTaskConfig>> | undefined
  /** Task-scoped overrides; pass together with `taskId` to render the tri-state control. */
  readonly taskOverrides?: Readonly<Record<string, LoomExtensionTaskConfig>> | undefined
  readonly taskId?: string | undefined
  readonly listExtensions: () => Promise<RemoteResult<readonly LoomExtensionInfo[]>>
  readonly setExtensionEnabled: (request: SetExtensionEnabledRequest) => Promise<RemoteResult<void>>
  /** Re-read the catalog after a successful write so badges and flows agree. */
  readonly onChanged?: (() => void) | undefined
}

/**
 * Name the payload a declarative contribution carries.
 *
 * @param capability - one registered capability.
 * @returns the contribution kind and the id it owns.
 */
function capabilityDetail(capability: ExtensionCapability, t: Translate): string {
  switch (capability.kind) {
    case 'service': return `${t('settings.capabilityService')} · ${capability.serviceId}`
    case 'tool': return `${t('settings.capabilityTool')} · ${capability.toolName}`
    case 'projection': return `${t('settings.capabilityProjection')} · ${capability.projectionKey}`
    case 'event': return `${t('settings.capabilityEvent')} · ${capability.eventName}`
    case 'api': return `${t('settings.capabilityApi')} · ${capability.method}`
    case 'ui': return `${t('settings.capabilityUi')} · ${capability.slot} · ${capability.viewId}`
  }
}

/**
 * List every registered extension, its contributions and its availability.
 *
 * Without `taskId` the switch writes the catalog-wide value. With `taskId` the
 * select writes a task override, and "inherit" removes it again so the catalog
 * value applies.
 *
 * @param props - translator, catalog state, optional task scope and the Host calls.
 * @returns the extension rows, or one message when none exist.
 */
export function LoomExtensionsSection({ t, catalog, taskOverrides, taskId, listExtensions, setExtensionEnabled, onChanged }: LoomExtensionsSectionProps): JSX.Element {
  const [registered, setRegistered] = useState<readonly LoomExtensionInfo[] | undefined>(undefined)
  const [overrides, setOverrides] = useState<Readonly<Record<string, boolean>>>({})
  const [taskState, setTaskState] = useState<Readonly<Record<string, boolean | null>>>({})
  const [expanded, setExpanded] = useState<string | undefined>(undefined)
  const [error, setError] = useState<string | undefined>(undefined)

  useEffect(() => {
    let live = true
    void listExtensions().then(result => {
      if (!live) return
      if (result.ok) setRegistered(result.value)
      else setError(t('settings.extensionLoadFailed'))
    }, () => { if (live) setError(t('settings.extensionLoadFailed')) })
    return () => { live = false }
  }, [listExtensions, t])

  const toggleGlobal = async (id: string, next: boolean): Promise<void> => {
    setOverrides(current => ({ ...current, [id]: next }))
    setError(undefined)
    try {
      const result = await setExtensionEnabled({ extensionId: id, enabled: next })
      if (!result.ok) throw new Error(result.error.message)
      onChanged?.()
    } catch {
      setOverrides(current => {
        const reverted = { ...current }
        delete reverted[id]
        return reverted
      })
      setError(t('settings.extensionToggleFailed'))
    }
  }

  const toggleTask = async (id: string, next: boolean | null): Promise<void> => {
    setTaskState(current => ({ ...current, [id]: next }))
    setError(undefined)
    try {
      const result = await setExtensionEnabled({ extensionId: id, enabled: next, ...(taskId === undefined ? {} : { taskId }) })
      if (!result.ok) throw new Error(result.error.message)
      onChanged?.()
    } catch {
      setTaskState(current => {
        const reverted = { ...current }
        delete reverted[id]
        return reverted
      })
      setError(t('settings.extensionToggleFailed'))
    }
  }

  if (error !== undefined) return <p role="alert" className={classes.hint}>{error}</p>
  if (registered === undefined) return <p className={classes.hint}>{t('settings.extensionsLoading')}</p>
  if (registered.length === 0) return <p className={classes.hint}>{t('settings.extensionsEmpty')}</p>

  return <div className={classes.panel}>
    <p className={classes.hint}>{t('settings.extensionsToggleHint')}</p>
    {registered.map((info, index) => {
      const id = String(info.extensionId)
      const open = expanded === id
      const globalEnabled = overrides[id] ?? catalog?.[id]?.enabled ?? info.defaultEnabled
      const override = taskState[id] !== undefined ? taskState[id] : taskOverrides?.[id]?.enabled
      const enabled = override ?? globalEnabled
      const scoped = taskId !== undefined
      // A registered extension is activated by the Host at registration, so its
      // contributions are readable before any Session resolves a policy; the
      // inactive branch only covers an extension whose activation failed.
      const meta = info.activated
        ? [
          `${info.methods.length} ${t('settings.extensionMethods')}`,
          `${info.capabilities.length} ${t('settings.extensionCapabilities')}`,
          scoped
            ? (override === undefined || override === null ? t('settings.extensionInherit') : t('settings.extensionOverridden'))
            : t('settings.extensionActivated'),
        ].join(' · ')
        : [
          t('settings.extensionInactive'),
          t('settings.extensionInactiveHint'),
          info.defaultEnabled ? t('settings.extensionDefaultOn') : t('settings.extensionDefaultOff'),
        ].join(' · ')
      return <div key={id} className={`${rowClasses.row} ${index < registered.length - 1 ? rowClasses.rowDivider : ''}`}>
        <div className={rowClasses.rowText}>
          <button
            type="button"
            aria-expanded={open}
            aria-label={`${open ? t('settings.extensionCollapse') : t('settings.extensionExpand')} ${id}`}
            className={classes.extToggle}
            onClick={() => setExpanded(open ? undefined : id)}
          >
            <span aria-hidden className={classes.extChevron}>{open ? '▾' : '▸'}</span>
            <span className={rowClasses.rowLabel}>{id}</span>
          </button>
          <span className={rowClasses.rowDescription}>{meta}</span>
          {open && <div className={classes.extDetails}>
            <span className={classes.extGroup}>{t('settings.extensionDetailMethods')}</span>
            {info.methods.length === 0
              ? <span className={classes.extEmpty}>{t('settings.extensionDetailEmpty')}</span>
              : info.methods.map(entry => <div key={entry.method} className={classes.extMethod}>
                <code className={classes.extItem}>{entry.method}</code>
                {entry.summary !== undefined && <span className={classes.extSummary}>{entry.summary}</span>}
              </div>)}
            <span className={classes.extGroup}>{t('settings.extensionDetailCapabilities')}</span>
            {info.capabilities.length === 0
              ? <span className={classes.extEmpty}>{t('settings.extensionDetailEmpty')}</span>
              : info.capabilities.map(capability => <code key={capabilityDetail(capability, t)} className={classes.extItem}>{capabilityDetail(capability, t)}</code>)}
          </div>}
        </div>
        {scoped
          ? <select
            className={classes.extSelect}
            aria-label={id}
            value={override === true ? 'on' : override === false ? 'off' : 'inherit'}
            onChange={event => {
              const value = event.currentTarget.value
              void toggleTask(id, value === 'inherit' ? null : value === 'on')
            }}
          >
            <option value="inherit">{t('settings.extensionInherit')}</option>
            <option value="on">{t('settings.extensionForceOn')}</option>
            <option value="off">{t('settings.extensionForceOff')}</option>
          </select>
          : <Switch checked={enabled} onChange={next => void toggleGlobal(id, next)} label={id} />}
      </div>
    })}
  </div>
}
