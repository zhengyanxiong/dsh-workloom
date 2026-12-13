/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import type { LoomExtensionInfo, SetExtensionEnabledRequest } from 'dsh-workloom/types'
import { LoomExtensionsSection } from '../../../src/client/features/settings/LoomExtensionsSection.tsx'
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

const extension: LoomExtensionInfo = {
  extensionId: 'requirement',
  defaultEnabled: true,
  gateChecks: [],
  activated: false,
  methods: [],
  capabilities: [],
}

it('flips the switch optimistically and refreshes the catalog after the write', async () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  let resolveWrite: (value: RemoteResult<void>) => void = () => undefined
  const write = new Promise<RemoteResult<void>>(resolve => { resolveWrite = resolve })
  const setExtensionEnabled = vi.fn((_request: SetExtensionEnabledRequest) => write)
  const onChanged = vi.fn()
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => {
    root?.render(createElement(LoomExtensionsSection, {
      t,
      catalog: { requirement: { enabled: true } },
      listExtensions: async () => ({ ok: true, value: [extension] }),
      setExtensionEnabled,
      onChanged,
    }))
  })
  await act(async () => { await Promise.resolve() })
  const switchButton = container.querySelector<HTMLButtonElement>('[role="switch"]')
  expect(switchButton?.getAttribute('aria-checked')).toBe('true')
  await act(async () => {
    switchButton?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  })
  expect(switchButton?.getAttribute('aria-checked')).toBe('false')
  expect(setExtensionEnabled).toHaveBeenCalledWith({ extensionId: 'requirement', enabled: false })
  expect(onChanged).not.toHaveBeenCalled()
  await act(async () => { resolveWrite({ ok: true, value: undefined }); await write })
  expect(onChanged).toHaveBeenCalledTimes(1)
})

it('shows an activated extension with its contributions in task scope', async () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => {
    root?.render(createElement(LoomExtensionsSection, {
      t,
      catalog: undefined,
      taskOverrides: undefined,
      taskId: 'task-1',
      listExtensions: async () => ({
        ok: true,
        value: [{
          extensionId: 'requirement',
          defaultEnabled: true,
          activated: true,
          methods: [
            { method: 'requirement.submit', summary: '提交本阶段产物' },
            { method: 'requirement.list' },
            { method: 'requirement.check' },
          ],
          capabilities: [{ kind: 'api', extensionId: 'requirement', method: 'requirement.submit' }],
        }],
      }),
      setExtensionEnabled: async () => ({ ok: true, value: undefined }),
    }))
  })
  await act(async () => { await Promise.resolve() })
  const text = container.textContent ?? ''
  expect(text).toContain(`3 ${en['settings.extensionMethods']}`)
  expect(text).toContain(en['settings.extensionInherit'])
  expect(text).not.toContain(en['settings.extensionInactive'])
  // Expanding shows each method with its extension-authored summary, and the
  // capability kind reads as a word instead of the raw discriminator.
  const expand = container.querySelector<HTMLButtonElement>('button[aria-expanded="false"]')
  await act(async () => { expand?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
  const detail = container.textContent ?? ''
  expect(detail).toContain('requirement.submit')
  expect(detail).toContain('提交本阶段产物')
  expect(detail).toContain(`${en['settings.capabilityApi']} · requirement.submit`)
})
