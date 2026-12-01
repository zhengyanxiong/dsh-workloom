/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, expect, it } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import { WorkspaceLockPanel, type WorkspaceLockSelection } from '../../../src/client/features/workspace/WorkspaceLockPanel.tsx'
import { en, type LoomKey } from '../../../src/client/shared/locales.ts'
import type { Lock, ProjectRecord, VersionRecord, WorkspacePlan } from 'dsh-workloom/types'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const t = (key: LoomKey, params?: Readonly<Record<string, string>>): string => {
  let text: string = en[key]
  for (const [name, value] of Object.entries(params ?? {})) text = text.replaceAll(`{${name}}`, value)
  return text
}
const versionId = brandString<VersionRecord['id']>('v1')
const project: ProjectRecord = {
  id: brandString<'loom.project'>('p1'),
  config: {
    name: 'Shop',
    sources: [
      { id: brandString<'loom.source'>('web'), repo: '/repos/web', path: 'web' },
      { id: brandString<'loom.source'>('api'), repo: '/repos/api', path: 'api' },
    ],
    modules: [],
  },
}
const version: VersionRecord = {
  id: versionId,
  projectId: project.id,
  name: 'v1',
  sources: [
    { sourceId: brandString<'loom.source'>('web'), ref: 'main' },
    { sourceId: brandString<'loom.source'>('api'), ref: 'main' },
  ],
}
const partialLock: WorkspacePlan['locks'][number] = {
  id: 'l1', isLatest: true, isSelected: true, coverage: 'partial',
  repositories: [{ sourceId: 'web', commit: 'a'.repeat(40), ref: 'main' }],
}
const fullLock: WorkspacePlan['locks'][number] = {
  id: 'l2', isLatest: true, isSelected: true, coverage: 'full',
  repositories: [
    { sourceId: 'web', commit: 'a'.repeat(40), ref: 'main' },
    { sourceId: 'api', commit: 'b'.repeat(40), ref: 'main' },
  ],
}
const partialPlan: WorkspacePlan = {
  versionId, selectedLockId: 'l1', locks: [partialLock],
  missingInLock: [{ sourceId: 'api', ref: 'main' }], extraInLock: [], existing: [], recommendation: 'generate-lock',
}
const emptyPlan: WorkspacePlan = {
  versionId, locks: [],
  missingInLock: [{ sourceId: 'web', ref: 'main' }, { sourceId: 'api', ref: 'main' }], extraInLock: [], existing: [], recommendation: 'generate-lock',
}
const completePlan: WorkspacePlan = {
  versionId, selectedLockId: 'l2', locks: [{ ...partialLock, isLatest: false, isSelected: false }, fullLock],
  missingInLock: [], extraInLock: [], existing: [], recommendation: 'create',
}

let root: Root | undefined
let container: HTMLDivElement | undefined
afterEach(async () => {
  await act(async () => { root?.unmount() })
  container?.remove()
  root = undefined
  container = undefined
})

/** Render the panel and wait for its initial plan request. */
async function render(inspect: (request: unknown) => Promise<unknown>, generateLock: (request: unknown) => Promise<unknown>, selections: (WorkspaceLockSelection | undefined)[] = []): Promise<void> {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => {
    root!.render(createElement(WorkspaceLockPanel, {
      t, version, project,
      inspect: inspect as never,
      generateLock: generateLock as never,
      onSelectionChange: selection => { selections.push(selection) },
    }))
  })
}
const button = (label: string): HTMLButtonElement => {
  const found = [...container!.querySelectorAll('button')].find(candidate => candidate.textContent === label)
  if (found === undefined) throw new Error(`missing button: ${label}`)
  return found as HTMLButtonElement
}

it('shows the selected Lock, its missing repositories and blocks without an acknowledgement', async () => {
  const selections: (WorkspaceLockSelection | undefined)[] = []
  await render(async () => ({ ok: true, value: partialPlan }), async () => ({ ok: false, error: { message: 'state.error' } }), selections)
  expect(container!.textContent).toContain('api')
  expect(container!.textContent).toContain(en['workspace.lock.missingCount'].replace('{count}', '1'))
  expect(container!.textContent).toContain(en['workspace.lock.saveBlocked'].replace('{count}', '1'))
  expect(container!.textContent).toContain(en['workspace.lock.notInLock'])
  expect(selections.at(-1)).toEqual({ lockId: 'l1', sourceIds: ['web'], complete: false, allowIncomplete: false })
})

it('requires the second confirmation before submitting a partial workspace', async () => {
  const selections: (WorkspaceLockSelection | undefined)[] = []
  await render(async () => ({ ok: true, value: partialPlan }), async () => ({ ok: false, error: { message: 'state.error' } }), selections)
  await act(async () => { button(en['workspace.lock.usePartial']).click() })
  expect(container!.textContent).toContain(en['workspace.lock.confirmTitle'])
  expect(selections.at(-1)).toMatchObject({ allowIncomplete: false })
  await act(async () => { button(en['workspace.lock.confirmAccept']).click() })
  expect(container!.textContent).toContain(en['workspace.lock.degraded'].replace('{lock}', '1').replace('{sources}', 'api'))
  expect(selections.at(-1)).toEqual({ lockId: 'l1', sourceIds: ['web'], complete: false, allowIncomplete: true })
})

it('generates a new Lock and submits the complete selection', async () => {
  const requests: unknown[] = []
  const inspect = async (request: unknown): Promise<unknown> => {
    requests.push(request)
    return { ok: true, value: requests.length === 1 ? partialPlan : completePlan }
  }
  const generated: unknown[] = []
  const selections: (WorkspaceLockSelection | undefined)[] = []
  await render(inspect, async request => {
    generated.push(request)
    return { ok: true, value: { id: brandString<'loom.lock'>('l2'), versionId, repositories: [] } satisfies Lock }
  }, selections)
  await act(async () => { button(en['workspace.lock.generate']).click() })
  expect(generated).toEqual([{ versionId }])
  expect(requests.at(-1)).toEqual({ versionId, lockId: 'l2' })
  expect(selections.at(-1)).toEqual({ lockId: 'l2', sourceIds: ['web', 'api'], complete: true, allowIncomplete: false })
  expect(container!.textContent).toContain(en['workspace.lock.generatedBody'].replace('{index}', '2').replace('{count}', '2'))
})

it('offers to generate the first Lock for a version that has none', async () => {
  const requests: unknown[] = []
  const inspect = async (request: unknown): Promise<unknown> => {
    requests.push(request)
    return { ok: true, value: requests.length === 1 ? emptyPlan : completePlan }
  }
  const generated: unknown[] = []
  const selections: (WorkspaceLockSelection | undefined)[] = []
  await render(inspect, async request => {
    generated.push(request)
    return { ok: true, value: { id: brandString<'loom.lock'>('l2'), versionId, repositories: [] } satisfies Lock }
  }, selections)
  expect(container!.textContent).toContain(en['workspace.lock.none'])
  expect(selections.at(-1)).toBeUndefined()
  await act(async () => { button(en['workspace.lock.generate']).click() })
  expect(generated).toEqual([{ versionId }])
  expect(selections.at(-1)).toEqual({ lockId: 'l2', sourceIds: ['web', 'api'], complete: true, allowIncomplete: false })
})
