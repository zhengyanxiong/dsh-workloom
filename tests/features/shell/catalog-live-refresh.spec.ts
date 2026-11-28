/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import type { ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import type { CatalogSnapshot, WorkflowRunView, WorkflowRunsRequest } from 'dsh-workloom/types'
import {
  LOOM_CATALOG_IDLE_MS, LOOM_CATALOG_LIVE_MS, useLoomCatalog,
} from '../../../src/client/shell/useLoomCatalog.ts'
import {
  LOOM_WORKFLOW_RUNS_MS, useLoomWorkflowRuns,
} from '../../../src/client/shell/useLoomWorkflowRuns.ts'

// React's act() requires the DOM test flag; Vitest does not set it for a plain jsdom file.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const emptySnapshot: CatalogSnapshot = {
  projects: [], versions: [], locks: [], tasks: [], workspaces: [],
  temporarySessions: [], audit: [], executions: [],
}
const runView: WorkflowRunView = { sessionId: 's1', runId: 'run-1', name: 'workflow', status: 'running', phases: [] }

/** Build one successful Remote result. */
function ok<T>(value: T): RemoteResult<T> {
  return { ok: true, value }
}

/** Override the jsdom visibility and notify listeners like the browser would. */
async function setVisibility(state: 'visible' | 'hidden'): Promise<void> {
  await act(async () => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: state })
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

let root: Root | undefined
let container: HTMLDivElement | undefined

beforeEach(() => { vi.useFakeTimers() })

afterEach(async () => {
  await act(async () => { root?.unmount() })
  container?.remove()
  root = undefined
  container = undefined
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
  vi.useRealTimers()
})

/** Mount one probe component into a fresh container. */
async function mount(element: ReactElement): Promise<void> {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => { root?.render(element) })
}

/** Re-render the probe with new props. */
async function rerender(element: ReactElement): Promise<void> {
  await act(async () => { root?.render(element) })
}

/** Advance the mocked clock by one delay and flush the resulting promises. */
async function tick(delay: number): Promise<void> {
  await act(async () => { vi.advanceTimersByTime(delay) })
}

interface CatalogProbeProps {
  readonly loadSnapshot: () => Promise<RemoteResult<CatalogSnapshot>>
  readonly runningKey: string
}

function CatalogProbe({ loadSnapshot, runningKey }: CatalogProbeProps): ReactElement {
  const { catalog } = useLoomCatalog(loadSnapshot, runningKey)
  const status = catalog.status
  return createElement('div', { 'data-status': status })
}

it('reads the catalog again when the running set changes and then uses the live cadence', async () => {
  let calls = 0
  const loadSnapshot = (): Promise<RemoteResult<CatalogSnapshot>> => {
    calls += 1
    return Promise.resolve(ok(emptySnapshot))
  }
  await mount(createElement(CatalogProbe, { loadSnapshot, runningKey: '' }))
  expect(calls).toBe(1)

  await tick(LOOM_CATALOG_IDLE_MS)
  expect(calls).toBe(2)
  await tick(LOOM_CATALOG_IDLE_MS - 1)
  expect(calls).toBe(2)
  await tick(1)
  expect(calls).toBe(3)

  // A Session starts: the panel reads immediately instead of waiting a tick.
  await rerender(createElement(CatalogProbe, { loadSnapshot, runningKey: 's1' }))
  expect(calls).toBe(4)
  await tick(LOOM_CATALOG_LIVE_MS - 1)
  expect(calls).toBe(4)
  await tick(1)
  expect(calls).toBe(5)

  // The last Session stops: one final read, then the idle cadence returns.
  await rerender(createElement(CatalogProbe, { loadSnapshot, runningKey: '' }))
  expect(calls).toBe(6)
  await tick(LOOM_CATALOG_LIVE_MS)
  expect(calls).toBe(6)
  await tick(LOOM_CATALOG_IDLE_MS - LOOM_CATALOG_LIVE_MS)
  expect(calls).toBe(7)
})

it('skips periodic catalog reads while hidden and refreshes when visible again', async () => {
  let calls = 0
  const loadSnapshot = (): Promise<RemoteResult<CatalogSnapshot>> => {
    calls += 1
    return Promise.resolve(ok(emptySnapshot))
  }
  await mount(createElement(CatalogProbe, { loadSnapshot, runningKey: '' }))
  expect(calls).toBe(1)
  await tick(LOOM_CATALOG_IDLE_MS)
  expect(calls).toBe(2)

  await setVisibility('hidden')
  await tick(LOOM_CATALOG_IDLE_MS * 3)
  expect(calls).toBe(2)

  await setVisibility('visible')
  expect(calls).toBe(3)
})

it('keeps the last catalog when a refresh fails', async () => {
  let calls = 0
  const loadSnapshot = (): Promise<RemoteResult<CatalogSnapshot>> => {
    calls += 1
    return calls === 1 ? Promise.resolve(ok(emptySnapshot)) : Promise.reject(new Error('offline'))
  }
  await mount(createElement(CatalogProbe, { loadSnapshot, runningKey: '' }))
  expect(container?.querySelector('div')?.getAttribute('data-status')).toBe('ready')
  await tick(LOOM_CATALOG_IDLE_MS)
  expect(calls).toBe(2)
  // A failed refresh keeps the mounted snapshot instead of degrading to an error.
  expect(container?.querySelector('div')?.getAttribute('data-status')).toBe('ready')
})

interface RunsProbeProps {
  readonly workflowRuns: (request: WorkflowRunsRequest) => Promise<RemoteResult<readonly WorkflowRunView[]>>
  readonly sessionKey: string
  readonly live: boolean
}

function RunsProbe({ workflowRuns, sessionKey, live }: RunsProbeProps): ReactElement {
  const views = useLoomWorkflowRuns({ workflowRuns, sessionKey, live })
  return createElement('span', { 'data-views': String(views.length) })
}

it('parks the workflow-run read while no Session runs and polls during a turn', async () => {
  const requests: (readonly string[])[] = []
  const workflowRuns = (request: WorkflowRunsRequest): Promise<RemoteResult<readonly WorkflowRunView[]>> => {
    requests.push(request.sessionIds)
    return Promise.resolve(ok([runView]))
  }
  await mount(createElement(RunsProbe, { workflowRuns, sessionKey: 's1\u0000s2', live: false }))
  expect(requests).toHaveLength(1)
  expect(requests[0]).toEqual(['s1', 's2'])
  expect(container?.querySelector('span')?.getAttribute('data-views')).toBe('1')
  await tick(LOOM_WORKFLOW_RUNS_MS * 3)
  expect(requests).toHaveLength(1)

  await rerender(createElement(RunsProbe, { workflowRuns, sessionKey: 's1\u0000s2', live: true }))
  expect(requests).toHaveLength(2)
  await tick(LOOM_WORKFLOW_RUNS_MS)
  expect(requests).toHaveLength(3)
  await tick(LOOM_WORKFLOW_RUNS_MS)
  expect(requests).toHaveLength(4)

  await rerender(createElement(RunsProbe, { workflowRuns, sessionKey: 's1\u0000s2', live: false }))
  expect(requests).toHaveLength(5)
  await tick(LOOM_WORKFLOW_RUNS_MS * 2)
  expect(requests).toHaveLength(5)
})

it('does not read workflow runs without a Session in the graph', async () => {
  const workflowRuns = (): Promise<RemoteResult<readonly WorkflowRunView[]>> => Promise.resolve(ok([runView]))
  await mount(createElement(RunsProbe, { workflowRuns, sessionKey: '', live: true }))
  expect(container?.querySelector('span')?.getAttribute('data-views')).toBe('0')
  await tick(LOOM_WORKFLOW_RUNS_MS)
  expect(container?.querySelector('span')?.getAttribute('data-views')).toBe('0')
})

it('skips periodic workflow-run reads while hidden and refreshes when visible again', async () => {
  let reads = 0
  const workflowRuns = (): Promise<RemoteResult<readonly WorkflowRunView[]>> => {
    reads += 1
    return Promise.resolve(ok([runView]))
  }
  await mount(createElement(RunsProbe, { workflowRuns, sessionKey: 's1', live: true }))
  expect(reads).toBe(1)
  await tick(LOOM_WORKFLOW_RUNS_MS)
  expect(reads).toBe(2)

  await setVisibility('hidden')
  await tick(LOOM_WORKFLOW_RUNS_MS * 3)
  expect(reads).toBe(2)

  await setVisibility('visible')
  expect(reads).toBe(3)
})
