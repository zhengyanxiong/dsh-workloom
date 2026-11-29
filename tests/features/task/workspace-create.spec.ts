/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import type { CatalogSnapshot, Lock, ProjectRecord, TaskRecord, VersionRecord, WorkspaceRecord } from 'dsh-workloom/types'
import { ExecutionPanel, type ExecutionActions } from '../../../src/client/features/task/LoomExecution.tsx'
import { en, type LoomKey } from '../../../src/client/shared/locales.ts'

const t = (key: LoomKey) => en[key]
const versionId = brandString<'loom.version'>('v1')
const project: ProjectRecord = {
  id: brandString<'loom.project'>('p1'),
  config: {
    name: 'Shop',
    sources: [{ id: brandString<'loom.source'>('web'), repo: '/repos/web', path: 'web' }],
    modules: [],
  },
}
const version: VersionRecord = {
  id: versionId,
  projectId: project.id,
  name: 'v1',
  description: '',
  sources: [{ sourceId: brandString<'loom.source'>('web'), ref: 'main' }],
}
const lock: Lock = {
  id: brandString<'loom.lock'>('lock1'),
  versionId,
  repositories: [{ sourceId: brandString<'loom.source'>('web'), commit: 'a'.repeat(40) }],
}
const task: TaskRecord = { id: brandString<'loom.task'>('t1'), versionId, title: 'New task', status: 'pending', attempts: [] }
const snapshot: CatalogSnapshot = {
  projects: [project], versions: [version], locks: [lock], tasks: [task], workspaces: [], temporarySessions: [], audit: [], executions: [],
}
const workspace: WorkspaceRecord = {
  id: brandString<'loom.workspace'>('w1'), versionId, lockId: lock.id, path: '/work/demo', projectId: project.id,
}
const unused = () => Promise.reject(new Error('unused'))

let root: Root | undefined
afterEach(async () => {
  await act(async () => { root?.unmount() })
  root = undefined
  document.body.replaceChildren()
})

function field(label: string): HTMLInputElement {
  const found = document.body.querySelector(`input[aria-label="${label}"]`)
  if (!(found instanceof HTMLInputElement)) throw new Error(`missing input ${label}`)
  return found
}

function button(label: string): HTMLButtonElement {
  const found = [...document.body.querySelectorAll('button')].find(candidate => candidate.textContent === label)
  if (found === undefined) throw new Error(`missing button ${label}`)
  return found
}

async function mount(actions: ExecutionActions): Promise<void> {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  const container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => {
    root?.render(createElement(ExecutionPanel, { t, task, snapshot, selectedSession: undefined, actions, loadChanges: unused, wrap: false, onToggleWrap: () => {} }))
  })
}

it('creates a task workspace through a Host-joined auto request', async () => {
  const prepareWorkspace = vi.fn(() => Promise.resolve({ ok: true, value: workspace } as RemoteResult<WorkspaceRecord>))
  await mount({
    prepareWorkspace, registerWorkspace: unused, repositoryBranches: unused, inspectWorkspace: unused, pickDirectory: () => Promise.resolve(null),
    startAttempt: unused, attachSession: unused, transitionTask: unused, createSessionInWorkspace: unused, cleanupWorkspace: unused,
    acquireExecution: unused, releaseExecution: unused, takeoverExecution: unused, loadSnapshot: () => Promise.resolve({ ok: true, value: snapshot }),
    onSession: () => {}, onChanged: () => {},
  })
  await act(async () => {
    setInput(field(en['task.workspaceParent']), 'E:\\work')
    setInput(field(en['task.workspaceName']), 'demo')
  })
  await act(async () => { button(en['task.workspaceCreateSubmit']).click() })
  await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve() })
  expect(prepareWorkspace).toHaveBeenCalledWith({
    auto: { parentPath: 'E:\\work', name: 'demo' },
    versionId,
    lockId: lock.id,
    mode: 'managed',
    branches: { web: 'loom/demo' },
    requireBranches: true,
  })
  expect(prepareWorkspace.mock.calls[0]![0]).not.toHaveProperty('path')
  expect(prepareWorkspace.mock.calls[0]![0]).not.toHaveProperty('repositories')
})

function setInput(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  setter?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}
