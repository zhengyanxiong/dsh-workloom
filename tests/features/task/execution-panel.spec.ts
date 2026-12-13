import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { brandNumber, brandString } from '@deepseek-ai/dsh-brand'
import { ExecutionPanel, taskDraftPrompt, type ExecutionActions } from '../../../src/client/features/task/LoomExecution.tsx'
import { en, type LoomKey } from '../../../src/client/shared/locales.ts'
import { failureKey } from '../../../src/client/ui/failure.ts'
import type { CatalogSnapshot, Lock, ProjectRecord, TaskRecord, VersionRecord, WorkspaceRecord } from 'dsh-workloom/types'
const t = (key: LoomKey) => en[key]
const versionId = brandString<VersionRecord['id']>('v1')
const lock: Lock = {
  id: brandString<Lock['id']>('lock1'),
  versionId,
  repositories: [{ sourceId: brandString<'loom.source'>('web'), commit: 'a'.repeat(40) }],
}
const workspace: WorkspaceRecord = {
  id: brandString<WorkspaceRecord['id']>('w1'),
  versionId,
  lockId: lock.id,
  path: '/tmp/loom/workspace',
}
const project: ProjectRecord = {
  id: brandString<'loom.project'>('p1'),
  config: { name: 'Shop', sources: [{ id: brandString<'loom.source'>('web'), repo: brandString<'loom.repo'>('/repo'), path: 'web' }], modules: [] },
}
const snapshot: CatalogSnapshot = {
  projects: [project],
  versions: [{ id: versionId, projectId: brandString<'loom.project'>('p1'), name: 'v1', sources: [{ sourceId: lock.repositories[0]!.sourceId, ref: 'main' }] }],
  locks: [lock],
  tasks: [],
  workspaces: [workspace],
  temporarySessions: [],
  audit: [],
  executions: [],
}
const pending: TaskRecord = { id: brandString<TaskRecord['id']>('t1'), versionId, title: 'Checkout', status: 'pending', attempts: [] }
const running: TaskRecord = {
  ...pending,
  status: 'running',
  attempts: [{
    id: brandString<'loom.attempt'>('a1'), lock, workspaceId: workspace.id,
    sessionIds: [brandString<'SessionId'>('s1')], status: 'running',
  }],
}
const actions: ExecutionActions = {
  prepareWorkspace: () => Promise.reject(new Error('unused')),
  registerWorkspace: () => Promise.reject(new Error('unused')),
  repositoryBranches: () => Promise.reject(new Error('unused')),
  inspectWorkspace: () => Promise.reject(new Error('unused')),
  pickDirectory: () => Promise.resolve(null),
  startAttempt: () => Promise.reject(new Error('unused')),
  attachSession: () => Promise.reject(new Error('unused')),
  transitionTask: () => Promise.reject(new Error('unused')),
  createSessionInWorkspace: () => Promise.reject(new Error('unused')),
  cleanupWorkspace: () => Promise.reject(new Error('unused')),
  acquireExecution: () => Promise.reject(new Error('unused')),
  releaseExecution: () => Promise.reject(new Error('unused')),
  takeoverExecution: () => Promise.reject(new Error('unused')),
  loadSnapshot: () => Promise.reject(new Error('unused')),
  onSession: () => {},
  onChanged: () => {},
}
const diffProps = {
  loadChanges: () => Promise.reject(new Error('unused')),
  wrap: false,
  onToggleWrap: () => {},
}
it('offers only existing workspaces for a startable task', () => {
  const html = renderToStaticMarkup(createElement(ExecutionPanel, { t, task: pending, snapshot, selectedSession: undefined, actions, ...diffProps }))
  expect(html).toContain(en['task.start'])
  expect(html).toContain(en['task.workspace'])
  expect(html).toContain(workspace.path)
  expect(html).not.toContain(en['workspace.mode.managed'])
  expect(html).not.toContain(en['workspace.mode.direct'])
  expect(html).not.toContain(en['task.accept'])
})
it('does not offer workspace creation controls inside a task', () => {
  const html = renderToStaticMarkup(createElement(ExecutionPanel, { t, task: pending, snapshot, selectedSession: undefined, actions, ...diffProps }))
  expect(html).not.toContain(en['workspace.mode.managed'])
  expect(html).not.toContain(en['workspace.mode.direct'])
  expect(html).not.toContain(en['workspace.mode.linked'])
  expect(html).not.toContain(en['workspace.new'])
  expect(html).not.toContain('Create independent workspace')
})
it('asks for a workspace and offers creating an independent one from the task', () => {
  const html = renderToStaticMarkup(createElement(ExecutionPanel, { t, task: pending, snapshot: { ...snapshot, workspaces: [], locks: [] }, selectedSession: undefined, actions, ...diffProps }))
  expect(html).toContain(en['task.workspaceRequired'])
  expect(html).toContain(en['task.workspaceCreateSubmit'])
  expect(html).toContain(en['task.workspaceConcurrentHint'])
  expect(html).not.toContain(en['workspace.mode.managed'])
})
it('shows the running round and session controls without duplicating task transitions', () => {
  const html = renderToStaticMarkup(createElement(ExecutionPanel, { t, task: running, snapshot, selectedSession: undefined, actions, ...diffProps }))
  expect(html).toContain(workspace.path)
  expect(html).toContain(en['session.continue'])
  expect(html).not.toContain(en['task.review'])
  expect(html).not.toContain(en['task.accept'])
  expect(html).not.toContain(en['task.fail'])
  expect(html).toContain(en['workspace.cleanup'])
  expect(html).not.toContain(en['task.start'])
})
it('gives execution controls a primary, neutral and destructive hierarchy', () => {
  const html = renderToStaticMarkup(createElement(ExecutionPanel, { t, task: running, snapshot, selectedSession: undefined, actions, ...diffProps }))
  expect(html).toContain('data-variant="primary"')
  expect(html).toContain('data-variant="secondary"')
  expect(html).toContain('data-variant="danger"')
})

it('leaves review transitions to the outcome panel and does not duplicate them here', () => {
  const html = renderToStaticMarkup(createElement(ExecutionPanel, { t, task: { ...running, status: 'review' }, snapshot, selectedSession: undefined, actions, ...diffProps }))
  expect(html).toContain(en['session.continue'])
  expect(html).not.toContain(en['task.continue'])
  expect(html).not.toContain(en['task.accept'])
  expect(html).not.toContain(en['task.fail'])
})

it('shows waiting and takeover controls when another Session owns the workspace', () => {
  const owner = { workspaceId: workspace.id, sessionId: brandString<'SessionId'>('s2'), generation: brandNumber<'loom.execution-generation'>(1) }
  const withExecution: CatalogSnapshot = {
    ...snapshot,
    executions: [{ workspaceId: workspace.id, generation: brandNumber<'loom.execution-generation'>(1), owner, waiting: [brandString<'SessionId'>('s1')], takeover: null }],
  }
  const html = renderToStaticMarkup(createElement(ExecutionPanel, { t, task: running, snapshot: withExecution, selectedSession: undefined, actions, ...diffProps }))
  expect(html).toContain(en['execution.owner'])
  expect(html).toContain(en['execution.waiting'])
  expect(html).toContain(en['execution.takeover'])
  expect(html).not.toContain(en['execution.release'])
})
it('shows release for the owning Session', () => {
  const owner = { workspaceId: workspace.id, sessionId: brandString<'SessionId'>('s1'), generation: brandNumber<'loom.execution-generation'>(2) }
  const withExecution: CatalogSnapshot = {
    ...snapshot,
    executions: [{ workspaceId: workspace.id, generation: brandNumber<'loom.execution-generation'>(2), owner, waiting: [], takeover: null }],
  }
  const html = renderToStaticMarkup(createElement(ExecutionPanel, { t, task: running, snapshot: withExecution, selectedSession: undefined, actions, ...diffProps }))
  expect(html).toContain(en['execution.release'])
  expect(html).not.toContain(en['execution.wait'])
})

it('offers a failed task its retained matching workspace for a new attempt', () => {
  const failed: TaskRecord = {
    ...pending,
    status: 'failed',
    attempts: [{ id: brandString<'loom.attempt'>('a1'), lock, workspaceId: workspace.id, sessionIds: [], status: 'failed' }],
  }
  const html = renderToStaticMarkup(createElement(ExecutionPanel, { t, task: failed, snapshot, selectedSession: undefined, actions, ...diffProps }))
  expect(html).toContain(workspace.path)
  expect(html).toContain(en['task.start'])
  expect(html).not.toContain(en['workspace.mode.managed'])
})
it('does not offer a cleaned workspace', () => {
  const failed: TaskRecord = {
    ...pending,
    status: 'failed',
    attempts: [{ id: brandString<'loom.attempt'>('a1'), lock, workspaceId: workspace.id, sessionIds: [], status: 'failed' }],
  }
  const html = renderToStaticMarkup(createElement(ExecutionPanel, {
    t, task: failed, selectedSession: undefined, actions, ...diffProps,
    snapshot: { ...snapshot, workspaces: [{ ...workspace, cleaned: true }] },
  }))
  expect(html).not.toContain(`<option value="${workspace.id}"`)
  expect(html).not.toContain(en['workspace.shareWarning'])
})
it('offers an idle workspace owned by another task in the same version', () => {
  const other: TaskRecord = {
    ...pending,
    id: brandString<TaskRecord['id']>('t2'),
    status: 'completed',
    title: 'Other',
    attempts: [{ id: brandString<'loom.attempt'>('a2'), lock, workspaceId: workspace.id, sessionIds: [], status: 'completed' }],
  }
  const html = renderToStaticMarkup(createElement(ExecutionPanel, {
    t, task: pending, selectedSession: undefined, actions, ...diffProps,
    snapshot: { ...snapshot, tasks: [pending, other] },
  }))
  expect(html).toContain(workspace.path)
  expect(html).not.toContain(en['workspace.busy'])
})
it('offers a busy workspace so the new Session can queue for execution', () => {
  const other: TaskRecord = {
    ...pending,
    id: brandString<TaskRecord['id']>('t2'),
    status: 'running',
    title: 'Other',
    attempts: [{ id: brandString<'loom.attempt'>('a2'), lock, workspaceId: workspace.id, sessionIds: [], status: 'running' }],
  }
  const owner = { workspaceId: workspace.id, sessionId: brandString<'SessionId'>('s2'), generation: brandNumber<'loom.execution-generation'>(1) }
  const html = renderToStaticMarkup(createElement(ExecutionPanel, {
    t, task: pending, selectedSession: undefined, actions, ...diffProps,
    snapshot: { ...snapshot, tasks: [pending, other], executions: [{ workspaceId: workspace.id, generation: brandNumber<'loom.execution-generation'>(1), owner, waiting: [], takeover: null }] },
  }))
  expect(html).toContain(workspace.path)
  expect(html).toContain(en['task.start'])
  expect(html).not.toContain(en['workspace.busy'])
})

it('acts for the selected Session rather than the task’s last attached Session', () => {
  const owner = { workspaceId: workspace.id, sessionId: brandString<'SessionId'>('s1'), generation: brandNumber<'loom.execution-generation'>(1) }
  const withExecution: CatalogSnapshot = {
    ...snapshot,
    executions: [{ workspaceId: workspace.id, generation: brandNumber<'loom.execution-generation'>(1), owner, waiting: [], takeover: null }],
  }
  const html = renderToStaticMarkup(createElement(ExecutionPanel, {
    t, task: running, snapshot: withExecution, selectedSession: brandString<'SessionId'>('s2'), actions, ...diffProps,
  }))
  expect(html).toContain(en['execution.takeover'])
  expect(html).not.toContain(en['execution.release'])
})

it('explains known workspace failures instead of only showing a code', () => {
  expect(failureKey('existing_root')).toBe('error.existingRoot')
  expect(failureKey('workspace_path_registered')).toBe('error.pathRegistered')
  expect(failureKey('existing_root; rollback: failed')).toBe('error.existingRoot')
  expect(failureKey('invalid_repository: /tmp/repo (spawn git ENOENT)')).toBe('error.invalidRepository')
  expect(failureKey('git_not_found: /tmp/repo')).toBe('error.gitNotFound')
  expect(failureKey('unmapped_failure')).toBeUndefined()
})

it('builds the composer draft from the task title and optional requirements', () => {
  const draft = taskDraftPrompt(t, { ...pending, description: 'Verify totals' })
  expect(draft).toContain(pending.title)
  expect(draft).toContain('Verify totals')
  expect(draft).toContain(en['task.draftTitle'])
  expect(draft).toContain(en['task.draftDescription'])
  expect(taskDraftPrompt(t, pending)).not.toContain(en['task.draftDescription'])
})

it('appends the current stage brief to the composer draft', () => {
  const draft = taskDraftPrompt(t, { ...pending, description: 'Verify totals' }, '当前阶段：requirement')
  expect(draft).toContain(pending.title)
  expect(draft).toContain('Verify totals')
  expect(draft).toContain(en['task.draftStageBrief'])
  expect(draft).toContain('当前阶段：requirement')
  expect(taskDraftPrompt(t, pending, '   ')).not.toContain(en['task.draftStageBrief'])
})

it('reports that the version must provide a workspace', () => {
  const html = renderToStaticMarkup(createElement(ExecutionPanel, {
    t, task: pending, snapshot: { ...snapshot, workspaces: [], locks: [] }, selectedSession: undefined, actions, ...diffProps,
  }))
  expect(html).toContain(en['task.workspaceRequired'])
  expect(html).not.toContain(en['source.branch'])
  expect(html).not.toContain(en['workspace.mode.managedHint'])
})

it('defaults the start preset to the project and honors a per-task override', () => {
  const agentPresets = [{ id: 'ptc', isDefault: false, name: 'PTC' }, { id: 'minimal', isDefault: false, name: 'Minimal' }]
  const presetProject: ProjectRecord = { ...project, config: { ...project.config, agentPreset: 'ptc' } }
  const presetSnapshot: CatalogSnapshot = { ...snapshot, projects: [presetProject] }
  const inherited = renderToStaticMarkup(createElement(ExecutionPanel, { t, task: pending, snapshot: presetSnapshot, agentPresets, selectedSession: undefined, actions, ...diffProps }))
  expect(inherited).toContain(en['task.agentPreset'])
  expect(inherited).toContain(en['task.agentPresetProjectDefault'].replace('{name}', 'PTC'))
  const overriddenTask: TaskRecord = { ...pending, agentPreset: 'minimal' }
  const overridden = renderToStaticMarkup(createElement(ExecutionPanel, { t, task: overriddenTask, snapshot: presetSnapshot, agentPresets, selectedSession: undefined, actions, ...diffProps }))
  expect(overridden).toContain('Minimal')
})

it('exposes a preset selector when creating a new session for a running task', () => {
  const agentPresets = [{ id: 'ptc', isDefault: false, name: 'PTC' }]
  const presetProject: ProjectRecord = { ...project, config: { ...project.config, agentPreset: 'ptc' } }
  const html = renderToStaticMarkup(createElement(ExecutionPanel, { t, task: running, snapshot: { ...snapshot, projects: [presetProject] }, agentPresets, selectedSession: undefined, actions, ...diffProps }))
  expect(html).toContain(en['session.agentPreset'])
  expect(html).toContain(en['session.agentPresetHint'])
  expect(html).toContain('PTC')
})
