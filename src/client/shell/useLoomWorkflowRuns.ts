/**
 * Reads the Host workflow-run fold for the Sessions of one run graph.
 *
 * `tool-workflow/*` records only arrive during a turn, so the fold is static
 * while no Session runs: the poller parks itself in that state and re-reads
 * once per transition instead of ticking forever. Hidden documents skip the
 * periodic reads and refresh when they become visible again.
 */
import { useEffect, useState } from 'react'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import type { WorkflowRunsRequest, WorkflowRunView } from 'dsh-workloom/types'

/** Cadence while a Session runs; run members start and finish during a turn. */
export const LOOM_WORKFLOW_RUNS_MS = 3_000

/** Inputs of the workflow-run poller. */
export interface LoomWorkflowRunsOptions {
  /** Host Remote method that folds the observed runs. */
  readonly workflowRuns: (request: WorkflowRunsRequest) => Promise<RemoteResult<readonly WorkflowRunView[]>>
  /** NUL-joined Session ids in the run graph; empty parks the poller. */
  readonly sessionKey: string
  /** True while a bound Session runs. */
  readonly live: boolean
}

/**
 * Poll the workflow-run fold for one run graph.
 *
 * @param options - Host reader, Session key and the running flag.
 * @returns the latest run views, empty when no Session is in the graph.
 */
export function useLoomWorkflowRuns(options: LoomWorkflowRunsOptions): readonly WorkflowRunView[] {
  const { workflowRuns, sessionKey, live } = options
  const [views, setViews] = useState<readonly WorkflowRunView[]>([])
  useEffect(() => {
    if (sessionKey === '') { setViews([]); return }
    let active = true
    const sessionIds = sessionKey.split('\u0000')
    /** Read once more; a periodic read skips while the document is hidden. */
    const load = (force: boolean): void => {
      if (!active || (!force && document.visibilityState !== 'visible')) return
      workflowRuns({ sessionIds }).then((result) => {
        if (active && result.ok) setViews(result.value)
      }, () => { /* the next read retries while the run graph stays mounted */ })
    }
    load(true)
    const onVisibilityChange = (): void => {
      if (document.visibilityState === 'visible') load(false)
    }
    document.addEventListener('visibilitychange', onVisibilityChange)
    const timer = live ? window.setInterval(() => load(false), LOOM_WORKFLOW_RUNS_MS) : 0
    return () => {
      active = false
      if (timer !== 0) window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [workflowRuns, sessionKey, live])
  return views
}
