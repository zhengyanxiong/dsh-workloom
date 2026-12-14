/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, expect, it } from 'vitest'
import { LoomBottomPanel } from '../../../src/client/shell/LoomBottomPanel.tsx'
import { en, type LoomKey } from '../../../src/client/shared/locales.ts'

// React's act() requires the DOM test flag; Vitest does not set it for a plain jsdom file.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const t = (key: LoomKey) => en[key]
let root: Root | undefined
let container: HTMLDivElement | undefined

afterEach(async () => {
  await act(async () => { root?.unmount() })
  container?.remove()
  root = undefined
  container = undefined
})

it('expands the Diff against the Loom panel instead of the window', async () => {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => {
    root?.render(createElement(LoomBottomPanel, {
      t, collapsed: false, height: 170, pane: 'diff' as const, audit: [], diffCount: 0, usage: undefined,
      workspaceId: undefined, loadChanges: () => Promise.reject(new Error('unused')),
      wrap: false, onToggleWrap: () => {}, onToggle: () => {}, onPane: () => {},
    }))
  })
  const open = container.querySelector<HTMLButtonElement>(`button[aria-label="${en['diff.fullscreen']}"]`)
  expect(open).not.toBeNull()
  await act(async () => { open?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
  const section = container.querySelector<HTMLElement>(`section[aria-label="${en['diff.title']}"]`)
  expect(section).not.toBeNull()
  // The dock owns `position: relative` for its collapse overlay; an expanded
  // Diff rendered inside it would be trapped in the dock and look inert.
  expect(section?.parentElement).toBe(container)
  expect(getComputedStyle(section as HTMLElement).position).toBe('absolute')
  expect((section as HTMLElement).style.inset).toMatch(/^0(px)?$/u)
  await act(async () => {
    container?.querySelector<HTMLButtonElement>(`button[aria-label="${en['diff.exitFullscreen']}"]`)
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  })
  expect(container.querySelector(`section[aria-label="${en['diff.title']}"]`)).toBeNull()
})
