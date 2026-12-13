import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import { LoomTaskWorkbench } from '../../../src/client/features/task/LoomTaskWorkbench.tsx'
import { en, type LoomKey } from '../../../src/client/shared/locales.ts'
import type { ExecutionActions } from '../../../src/client/features/task/LoomExecution.tsx'
import type { CatalogSnapshot, Lock, ProjectRecord, TaskRecord, VersionRecord, WorkspaceRecord } from 'dsh-workloom/types'

const t = (key: LoomKey) => en[key]
const versionId = brandString<VersionRecord['id']>('v1')
const sourceId = brandString<'loom.source'>('web')
const lock: Lock = { id: brandString<Lock['id']>('lock1'), versionId, repositories: [{ sourceId, commit: 'a'.repeat(40) }] }
const project: ProjectRecord = {
  id: brandString<'loom.project'>('p1'),
  config: { name: 'Shop', sources: [{ id: sourceId, repo: brandString<'loom.repo'>('/repo'), path: 'web' }], modules: [] },
}
const version: VersionRecord = { id: versionId, projectId: project.id, name: 'v1', description: '', sources: [{ sourceId, ref: 'main' }] }
const workspace: WorkspaceRecord = { id: brandString<WorkspaceRecord['id']>('w1'), versionId, lockId: lock.id, path: '/tmp/loom/workspace' }
const task: TaskRecord = {
  id: brandString<TaskRecord['id']>('t1'),
  versionId,
  title: 'Checkout',
  status: 'running',
  description: 'Wire the checkout total.\n- [x] server total\n- [ ] refund copy',
  attempts: [{ id: brandString<'loom.attempt'>('a1'), lock, workspaceId: workspace.id, sessionIds: [brandString<'SessionId'>('s1')], status: 'running' }],
}
const snapshot: CatalogSnapshot = { projects: [project], versions: [version], locks: [lock], tasks: [task], workspaces: [workspace], temporarySessions: [], audit: [], executions: [] }

function render(onBack?: () => void, record: TaskRecord = task): string {
  return renderToStaticMarkup(createElement(LoomTaskWorkbench, {
    t,
    task: record,
    project,
    version,
    snapshot,
    audit: [],
    actions: {} as ExecutionActions,
    loadChanges: () => Promise.reject(new Error('unused')),
    wrap: false,
    onToggleWrap: () => {},
    attemptRows: [],
    onOpenSession: () => {},
    ...(onBack === undefined ? {} : { onBack }),
  }))
}

it('renders one task brief with checklist items and keeps execution before acceptance', () => {
  const html = render()
  expect(html).toContain('Wire the checkout total.')
  expect(html).toContain('server total')
  expect(html).toContain('refund copy')
  expect(html).not.toContain(en['workbench.noAcceptance'])
  expect(html.indexOf(en['workbench.execution'])).toBeLessThan(html.indexOf(en['workbench.decision']))
  expect(html).toContain(en['workbench.decision'])
})

it('renders the task brief as Markdown instead of its raw source', () => {
  const markdownTask: TaskRecord = {
    ...task,
    description: '## 目标\n\n**加粗** 与 `inline`\n\n1. 第一项\n2. 第二项\n\n- [x] **验收** 一项',
  }
  const html = render(undefined, markdownTask)
  expect(html).toContain('<h2')
  expect(html).toContain('<strong>加粗</strong>')
  expect(html).toContain('<code')
  expect(html).toContain('<ol')
  expect(html).toContain('验收 一项')
  expect(html).not.toContain('## 目标')
  expect(html).not.toContain('**加粗**')
  expect(html).not.toContain('**验收**')
})

it('renders the three numbered stages in reading order', () => {
  const html = render()
  expect(html).toContain('>01<')
  expect(html).toContain('>02<')
  expect(html).toContain('>03<')
  expect(html).toContain(en['workbench.description'])
  expect(html).toContain(en['workbench.decision'])
  expect(html).toContain(en['workbench.queueEmpty'])
  expect(html.indexOf(en['workbench.description'])).toBeLessThan(html.indexOf(en['workbench.decision']))
})

it('renders the back affordance only when the page owns one', () => {
  expect(render()).not.toContain(en['workbench.back'])
  expect(render(() => undefined)).toContain(en['workbench.back'])
})

it('states that task extension switches never change the global setting', () => {
  const html = render()
  // The task-scoped section must read as "this task only"; "override global"
  // reads as if the task could rewrite the global switch. Quotes in the copy
  // are HTML-escaped, so assert on the unquoted phrase.
  expect(en['workbench.extensionsHint']).toContain('apply to this task only')
  expect(en['workbench.extensionsHint']).not.toContain('override wins')
  expect(html).toContain('apply to this task only')
})
