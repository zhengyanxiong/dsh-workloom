/**
 * Owns the Host catalog snapshot and its refresh cadence.
 *
 * The catalog is loaded once per mount and re-read whenever the attempt counter
 * or the running-Session key changes; a cadence tick then covers writes that no
 * native event announces. The previous snapshot stays visible while a refresh
 * runs so the open task form never loses its in-progress state.
 */
import { useEffect, useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import type { CatalogSnapshot } from 'dsh-workloom/types'

/** Idle cadence; no Session runs, so only external writes can move the catalog. */
export const LOOM_CATALOG_IDLE_MS = 10_000

/** Running cadence; a Session runs, so execution ownership can change underneath. */
export const LOOM_CATALOG_LIVE_MS = 4_000

/** Loadable catalog state; only `ready` carries a snapshot. */
export type CatalogState =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'ready'; readonly snapshot: CatalogSnapshot }

/** Catalog hook surface consumed by the shell. */
export interface LoomCatalog {
  readonly catalog: CatalogState
  readonly snapshot: CatalogSnapshot | undefined
  readonly attempt: number
  readonly setAttempt: Dispatch<SetStateAction<number>>
  readonly setCatalog: Dispatch<SetStateAction<CatalogState>>
}

/**
 * Load and refresh the Host catalog.
 *
 * @param loadSnapshot - Host snapshot loader, stable across the component lifetime.
 * @param runningKey - Identity of the running Session set; a change reads
 *   immediately and selects the running cadence, while an empty key parks the
 *   idle cadence. Native Session status is immediate, so execution ownership
 *   appears without waiting for the next tick.
 * @returns the catalog state, derived snapshot, refresh counter and its setter.
 */
export function useLoomCatalog(
  loadSnapshot: () => Promise<RemoteResult<CatalogSnapshot>>,
  runningKey = '',
): LoomCatalog {
  const [catalog, setCatalog] = useState<CatalogState>({ status: 'loading' })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    let timer = 0
    /** Publish one loader outcome; a failed refresh keeps the current snapshot. */
    const apply = (result: RemoteResult<CatalogSnapshot>): void => {
      if (!active) return
      if (result.ok) {
        setCatalog({ status: 'ready', snapshot: result.value })
        return
      }
      setCatalog(current => current.status === 'ready' ? current : { status: 'error' })
    }
    /**
     * Read the catalog; periodic ticks skip while the document is hidden and
     * deferred reads resume from the visibility listener.
     */
    const load = (force: boolean): void => {
      if (!active || (!force && document.visibilityState !== 'visible')) return
      loadSnapshot().then(apply, () => {
        if (active) setCatalog(current => current.status === 'ready' ? current : { status: 'error' })
      })
    }
    // Keep the current snapshot visible while a refresh runs; clearing it
    // unmounts the open task form and loses its in-progress state.
    setCatalog(current => current.status === 'ready' ? current : { status: 'loading' })
    load(true)
    const schedule = (): void => {
      const delay = runningKey === '' ? LOOM_CATALOG_IDLE_MS : LOOM_CATALOG_LIVE_MS
      timer = window.setTimeout(() => { load(false); schedule() }, delay)
    }
    schedule()
    const onVisibilityChange = (): void => {
      if (document.visibilityState === 'visible') load(false)
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      active = false
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [loadSnapshot, attempt, runningKey])
  const snapshot = catalog.status === 'ready' ? catalog.snapshot : undefined
  return { catalog, snapshot, attempt, setAttempt, setCatalog }
}
