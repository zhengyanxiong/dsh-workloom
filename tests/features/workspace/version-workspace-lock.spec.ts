/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, expect, it } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import { VersionForm } from '../../../src/client/features/version/VersionForm.tsx'
import { en, type LoomKey } from '../../../src/client/shared/locales.ts'
import type { ProjectRecord, VersionRecord, VersionWorkspaceInput, WorkspacePlan, WorkspaceRecord } from 'dsh-workloom/types'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const t = (key: LoomKey): string => en[key]
const web = brandString<'loom.source'>('web')
const api = brandString<'loom.source'>('api')
const project: ProjectRecord = {
  id: brandString<'loom.project'>('p1'),
  config: { name: 'Shop', sources: [{ id: web, repo: '/repos/web', path: 'web' }, { id: api, repo: '/repos/api', path: 'api' }], modules: [] },
}
const version: VersionRecord = {
  id: brandString<VersionRecord['id']>('v1'), projectId: project.id, name: 'v1',
  sources: [{ sourceId: web, ref: 'main' }, { sourceId: api, ref: 'main' }],
}
const plan: WorkspacePlan = {
  versionId: version.id, selectedLockId: 'l1', recommendation: 'generate-lock',
  locks: [{ id: 'l1', isLatest: true, isSelected: true, coverage: 'partial', repositories: [{ sourceId: 'web', commit: 'a'.repeat(40), ref: 'main' }] }],
  missingInLock: [{ sourceId: 'api', ref: 'main' }], extraInLock: [], existing: [],
}
let root: Root | undefined
let container: HTMLDivElement | undefined
afterEach(async () => {
  await act(async () => { root?.unmount() })
  container?.remove()
  root = undefined
  container = undefined
})

it('adds a workspace to a saved version with the Lock selected in the panel', async () => {
  const added: VersionWorkspaceInput[] = []
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  const click = async (label: string): Promise<void> => {
    const target = [...container!.querySelectorAll('button')].find(button => button.textContent === label)
    if (target === undefined) throw new Error(`missing button: ${label}`)
    await act(async () => { target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
  }
  const setValue = async (label: string, value: string): Promise<void> => {
    const input = container!.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)
    if (input === null) throw new Error(`missing input: ${label}`)
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    await act(async () => { input.dispatchEvent(new Event('input', { bubbles: true })) })
  }
  await act(async () => {
    root!.render(createElement(VersionForm, {
      t, open: true, project, version,
      create: async () => ({ ok: false, error: { code: 'unused', message: 'unused' } }),
      update: async () => ({ ok: true, value: version }),
      addWorkspace: async input => { added.push(input); return { ok: true, value: { id: brandString<WorkspaceRecord['id']>('w1'), versionId: version.id, lockId: brandString<'loom.lock'>('l1'), path: '/work/demo' } } },
      inspectWorkspacePlan: async () => ({ ok: true, value: plan }),
      generateLock: async () => ({ ok: false, error: { code: 'unused', message: 'unused' } }),
      onCreated: () => undefined,
    }))
  })
  await click(en['version.workspaceAdd'])
  await act(async () => { await Promise.resolve() })
  await setValue(en['version.workspaceParentPath'], '/work')
  await setValue(en['version.workspaceName'], 'demo')
  const submit = [...container.querySelectorAll('button')].find(button => button.textContent === en['version.workspaceAdd']) as HTMLButtonElement
  expect(submit.disabled).toBe(true)
  await click(en['workspace.lock.usePartial'])
  await click(en['workspace.lock.confirmAccept'])
  expect(submit.disabled).toBe(false)
  await click(en['version.workspaceAdd'])
  expect(added).toEqual([{ mode: 'auto', parentPath: '/work', name: 'demo', branchPrefix: 'loom', lockId: 'l1', sourceIds: ['web'], allowIncomplete: true }])
})
