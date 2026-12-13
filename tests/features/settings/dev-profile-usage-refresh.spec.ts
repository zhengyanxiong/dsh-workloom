/** @vitest-environment jsdom */
/**
 * The library must re-read profiles after a binding changes, otherwise a
 * freshly bound profile keeps reporting "used by 0 projects".
 */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import type { ProjectRecord } from '../../../src/api/index.ts'
import type { LoomDevFlowPort } from '../../../src/ports/loom-host.ts'
import { LoomDevProfilesSection } from '../../../src/client/features/settings/LoomDevProfilesSection.tsx'
import { en, type LoomKey } from '../../../src/client/shared/locales.ts'

const t = (key: LoomKey) => en[key]
let root: Root | undefined
let container: HTMLDivElement | undefined

afterEach(async () => {
  await act(async () => { root?.unmount() })
  container?.remove()
  root = undefined
  container = undefined
})

const project = { id: 'p1', config: { name: 'Shop' } } as unknown as ProjectRecord

function summary(usedByProjects: number) {
  return {
    id: 'oauth',
    name: 'OAuth profile',
    description: 'oauth',
    scope: 'shared' as const,
    revision: 'rev-1',
    stageIds: ['requirement'],
    usedByProjects,
    updatedAt: '2026-12-13T05:56:00.000Z',
    editable: true,
  }
}

function bindingView() {
  return {
    projectId: 'p1',
    isDefault: false,
    binding: {
      projectId: 'p1',
      profileRefs: [{ profileId: 'oauth' }],
      revision: 'binding-1',
      updatedAt: '2026-12-13T06:02:00.000Z',
    },
    profiles: [],
    resolved: { status: 'resolved', revision: 'resolved-1', stages: {}, conflicts: [] },
  }
}

function clickButton(label: string): void {
  const target = [...(container?.querySelectorAll('button') ?? [])].find(button => button.textContent === label)
  if (target === undefined) throw new Error(`no button labelled ${label}`)
  target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
}

it('refreshes the usage count after a binding is saved and when returning to the library', async () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  let used = 0
  const profiles = vi.fn(async () => ({ ok: true, value: [summary(used)] }))
  const devBindings = vi.fn(async () => ({
    ok: true,
    value: [{ projectId: 'p1', profileRefs: [], isDefault: true, revision: 'binding-0', updatedAt: '2026-12-13T05:00:00.000Z', conflictCount: 0, overriddenStages: [] }],
  }))
  const devBinding = vi.fn(async () => ({ ok: true, value: bindingView() }))
  const saveDevBinding = vi.fn(async () => {
    used = 1
    return { ok: true, value: bindingView() }
  })
  const deleteDevBinding = vi.fn(async () => ({ ok: true, value: undefined }))
  const port = {
    profiles,
    profile: async () => ({ ok: true, value: undefined }),
    saveProfile: async () => ({ ok: true, value: undefined }),
    deleteProfile: async () => ({ ok: true, value: undefined }),
    restoreProfile: async () => ({ ok: true, value: undefined }),
    devBinding,
    devBindings,
    saveDevBinding,
    deleteDevBinding,
  } as unknown as LoomDevFlowPort

  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => {
    root?.render(createElement(LoomDevProfilesSection, {
      t,
      devFlow: port,
      projects: [project],
      extensionCatalog: {},
      listExtensions: async () => ({ ok: true, value: [] }),
    }))
  })
  await act(async () => { await Promise.resolve() })
  expect(container.textContent).toContain(en['settings.profileUsedBy'].replace('{count}', '0'))
  expect(profiles).toHaveBeenCalledTimes(1)

  await act(async () => { clickButton(en['settings.profileBindings']) })
  await act(async () => { clickButton(en['settings.profileEditBinding']) })
  await act(async () => { await Promise.resolve() })
  expect(devBinding).toHaveBeenCalledWith('p1')

  await act(async () => { clickButton(en['settings.profileBindingSave']) })
  await act(async () => { await Promise.resolve() })
  expect(saveDevBinding).toHaveBeenCalledTimes(1)
  expect(profiles).toHaveBeenCalledTimes(2)

  await act(async () => { clickButton(en['settings.profileLibrary']) })
  await act(async () => { await Promise.resolve() })
  expect(profiles).toHaveBeenCalledTimes(3)
  expect(container.textContent).toContain(en['settings.profileUsedBy'].replace('{count}', '1'))
})
