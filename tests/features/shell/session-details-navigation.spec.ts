/** @vitest-environment jsdom */
import { act, createElement, Fragment, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, expect, it } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { CatalogSnapshot, Lock, ProjectRecord, TaskRecord, VersionRecord, WorkspaceRecord } from 'dsh-workloom/types'
import { en, type LoomKey } from '../../../src/client/shared/locales.ts'
import type { LoomRouteContentProps } from '../../../src/client/shell/LoomRouteContent.tsx'
import { LoomRouteContent } from '../../../src/client/shell/LoomRouteContent.tsx'
import type { LoomRoute } from '../../../src/client/shell/router.ts'
import { useLoomSelection } from '../../../src/client/shell/useLoomSelection.ts'
import { DEFAULT_PREFERENCES } from '../../../src/client/features/settings/LoomSettings.tsx'
import type { ExecutionActions } from '../../../src/client/features/task/LoomExecution.tsx'
import { deriveVersionContext } from '../../../src/shared/version-context.ts'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const t = (key: LoomKey) => en[key]
const sourceId = brandString<'loom.source'>('web')
const project: ProjectRecord = {
  id: brandString<'loom.project'>('p1'),
  config: { name: 'Shop', sources: [{ id: sourceId, repo: '/repo/web', path: '.' }], modules: [] },
}
const version: VersionRecord = {
  id: brandString<'loom.version'>('v1'),
  projectId: project.id,
  name: 'v1',
  description: '',
  sources: [{ sourceId, ref: 'main' }],
}
const lock: Lock = { id: brandString<'loom.lock'>('lock1'), versionId: version.id, repositories: [{ sourceId, commit: 'a'.repeat(40) }] }
const workspace: WorkspaceRecord = { id: brandString<'loom.workspace'>('w1'), versionId: version.id, lockId: lock.id, path: '/tmp/loom/workspace' }
const sessionId = brandString<SessionId>('session-demo')
const task: TaskRecord = {
  id: brandString<'loom.task'>('t1'),
  versionId: version.id,
  workspaceId: workspace.id,
  title: 'Checkout total',
  status: 'running',
  priority: 'high',
  description: 'Fix the checkout total.',
  attempts: [{ id: brandString<'loom.attempt'>('a1'), lock, workspaceId: workspace.id, sessionIds: [sessionId], status: 'running' }],
}
const snapshot: CatalogSnapshot = {
  projects: [project], versions: [version], locks: [lock], tasks: [task], workspaces: [workspace],
  temporarySessions: [], audit: [], executions: [],
}

let root: Root | undefined
let container: HTMLDivElement | undefined
afterEach(async () => {
  await act(async () => { root?.unmount() })
  container?.remove()
  root = undefined
  container = undefined
})

const unusedPromise = (): Promise<never> => Promise.reject(new Error('unused'))

/** Route content wired through the real selection hook, like the Loom shell. */
function Harness(): JSX.Element {
  const [route, setRoute] = useState<LoomRoute>('session')
  const [view, setView] = useState<'workbench' | 'kanban'>('workbench')
  const [selectedProject, setProject] = useState<ProjectRecord['id']>()
  const [selectedVersion, setVersion] = useState<VersionRecord['id']>()
  const [selectedTask, setTask] = useState<TaskRecord | undefined>(task)
  const [selected, setSelected] = useState<SessionId | undefined>(sessionId)
  const [executionSession, setExecutionSession] = useState<SessionId | undefined>(sessionId)
  const [preferences, setPreferences] = useState(DEFAULT_PREFERENCES)
  const selection = useLoomSelection({
    snapshot,
    boundRows: [],
    selected,
    displayVersion: selectedVersion === version.id ? version : undefined,
    displayVersionProject: selectedVersion === version.id ? project : undefined,
    setProject,
    setVersion,
    setTask,
    setSelected,
    setExecutionSession,
    setView,
    setPaletteOpen: () => {},
    navigate: setRoute,
    retrySession: () => {},
    openCreate: () => {},
  })
  const props: LoomRouteContentProps = {
    t,
    agentPresets: [],
    route,
    view,
    snapshot,
    preferences,
    setPreferences,
    activeCount: 0,
    pinnedProjects: [],
    updatePreferences: setPreferences,
    displayProject: selectedProject === project.id ? project : undefined,
    displayVersion: selectedVersion === version.id ? version : undefined,
    displayVersionProject: selectedVersion === version.id ? project : undefined,
    detailTask: selectedTask,
    detailAttemptRows: [],
    detailModules: [],
    headerTitle: selectedTask?.title ?? '',
    detailPriority: 'high',
    selected,
    available: false,
    failure: undefined,
    held: undefined,
    executionSession,
    liveTaskIds: new Set<string>(),
    filter: {},
    filterProject: '',
    filterVersion: '',
    filterStatus: '',
    filterPriority: '',
    filterModule: '',
    kbSearch: '',
    kbMode: 'flat',
    currentProject: selectedProject === project.id ? project : undefined,
    currentVersion: selectedVersion === version.id ? version : undefined,
    auditRows: [],
    execution: {} as ExecutionActions,
    loadTaskChanges: unusedPromise,
    generateLock: unusedPromise,
    workspaceStatus: unusedPromise,
    openPath: unusedPromise,
    restoreWorkspaceArtifact: unusedPromise,
    versionContext: deriveVersionContext(snapshot, version.id),
    SessionProvider: () => null,
    renderSlot: () => null,
    setProject,
    setVersion,
    setTask,
    setSelected,
    setExecutionSession,
    setPinnedProjects: () => {},
    setFilterProject: () => {},
    setFilterVersion: () => {},
    setFilterStatus: () => {},
    setFilterPriority: () => {},
    setFilterModule: () => {},
    setKbSearch: () => {},
    setKbMode: () => {},
    setAttempt: () => {},
    setCreate: () => {},
    selectTask: selection.selectTask,
    selectSession: selection.selectSession,
    openAttemptSession: selection.openAttemptSession,
    openCreate: () => {},
    openEdit: () => {},
    navigate: setRoute,
    moveTask: unusedPromise,
    createVersionFor: () => undefined,
    createTaskForVersion: () => {},
    togglePreviewWrap: () => {},
    extensionCatalog: undefined,
    listExtensions: async () => ({ ok: true, value: [] }),
    setExtensionEnabled: async () => ({ ok: true, value: undefined }),
  }
  return createElement(Fragment, null,
    createElement('span', { 'data-loom-test-route': true }, route),
    createElement('span', { 'data-loom-test-selected': true }, selected === undefined ? '' : String(selected)),
    createElement(LoomRouteContent, props),
  )
}

it('opens the task detail from the session route instead of closing the session panel', async () => {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => { root?.render(createElement(Harness)) })

  expect(container.querySelector('[data-loom-test-route]')?.textContent).toBe('session')
  expect(container.textContent).toContain(en['session.close'])
  const details = [...container.querySelectorAll('button')].find(button => button.textContent === en['task.details'])
  expect(details).not.toBeUndefined()

  await act(async () => { details?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })

  expect(container.querySelector('[data-loom-test-route]')?.textContent).toBe('task')
  expect(container.querySelector('[data-loom-test-selected]')?.textContent).toBe('')
  expect(container.querySelector('h1')?.textContent).toBe(task.title)
  expect(container.textContent).toContain(en['workbench.description'])
  expect(container.textContent).not.toContain(en['session.close'])
})
