/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, expect, it } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import { WorkspaceChoice, type WorkspaceCreationInput } from '../../../src/client/features/workspace/WorkspaceChoice.tsx'
import { en, type LoomKey } from '../../../src/client/shared/locales.ts'
import type { Lock, ProjectRecord, VersionRecord, WorkspacePlan, WorkspaceRecord } from 'dsh-workloom/types'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const t = (key: LoomKey): string => en[key]
const versionId = brandString<VersionRecord['id']>('v1')
const web = brandString<'loom.source'>('web')
const api = brandString<'loom.source'>('api')
const project: ProjectRecord = {
  id: brandString<'loom.project'>('p1'),
  config: { name: 'Shop', sources: [{ id: web, repo: '/repos/web', path: 'web' }, { id: api, repo: '/repos/api', path: 'api' }], modules: [] },
}
const version: VersionRecord = {
  id: versionId, projectId: project.id, name: 'v1',
  sources: [{ sourceId: web, ref: 'main' }, { sourceId: api, ref: 'main' }],
}
const partial: WorkspacePlan = {
  versionId, selectedLockId: 'l1', recommendation: 'generate-lock',
  locks: [{ id: 'l1', isLatest: true, isSelected: true, coverage: 'partial', repositories: [{ sourceId: 'web', commit: 'a'.repeat(40), ref: 'main' }] }],
  missingInLock: [{ sourceId: 'api', ref: 'main' }], extraInLock: [], existing: [],
}
const created: WorkspaceRecord = { id: brandString<WorkspaceRecord['id']>('w1'), versionId, lockId: brandString<Lock['id']>('l1'), path: '/work/demo' }
let root: Root | undefined
let container: HTMLDivElement | undefined
afterEach(async () => {
  await act(async () => { root?.unmount() })
  container?.remove()
  root = undefined
  container = undefined
})

it('keeps the create button disabled until the partial Lock is confirmed', async () => {
  const inputs: WorkspaceCreationInput[] = []
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => {
    root!.render(createElement(WorkspaceChoice, {
      t, ariaLabel: 'Workspace', workspaces: [], value: undefined, onChange: () => {},
      defaultName: 'demo',
      version, project,
      inspectWorkspacePlan: (async () => ({ ok: true, value: partial })) as never,
      generateLock: (async () => ({ ok: false, error: { message: 'state.error' } })) as never,
      create: async input => { inputs.push(input); return { ok: true, workspace: created } },
    }))
  })
  const parent = container.querySelector('input[aria-label="Parent directory"]') as HTMLInputElement
  expect(parent).not.toBeNull()
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(parent, '/work')
  await act(async () => { parent.dispatchEvent(new Event('input', { bubbles: true })) })
  const submit = (): HTMLButtonElement => [...container!.querySelectorAll('button')].find(candidate => candidate.textContent === en['task.workspaceCreateSubmit']) as HTMLButtonElement
  expect(submit().disabled).toBe(true)
  await act(async () => { [...container!.querySelectorAll('button')].find(candidate => candidate.textContent === en['workspace.lock.usePartial'])!.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
  await act(async () => { [...container!.querySelectorAll('button')].find(candidate => candidate.textContent === en['workspace.lock.confirmAccept'])!.dispatchEvent(new MouseEvent('click', { bubbles: true })) })
  expect(submit().disabled).toBe(false)
  await act(async () => { submit().dispatchEvent(new MouseEvent('click', { bubbles: true })) })
  expect(inputs).toEqual([expect.objectContaining({ parentPath: '/work', name: 'demo', lockId: 'l1', sourceIds: ['web'], allowIncomplete: true })])
  expect(container.textContent).not.toContain(en['task.workspaceCreateSubmit'])
})
