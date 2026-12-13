import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { LoomCollapseOverlay } from '../src/client/shell/LoomCollapseOverlay.tsx'
import { en } from '../src/client/shared/locales.ts'

const t = (key: keyof typeof en): string => en[key]

it('names the dock a collapse drag will close', () => {
  const sidebar = renderToStaticMarkup(createElement(LoomCollapseOverlay, { pane: 'sidebar', leaving: false, t }))
  expect(sidebar).toContain(en['layout.collapseSidebar'])
  expect(sidebar).toContain('data-loom-collapse-overlay="sidebar"')
  expect(sidebar).toContain('data-pane="sidebar"')
})

it('marks the scrim as leaving while the dock closes', () => {
  const aside = renderToStaticMarkup(createElement(LoomCollapseOverlay, { pane: 'aside', leaving: true, t }))
  expect(aside).toContain(en['layout.collapseAside'])
  expect(aside).toContain('data-leaving="true"')
  expect(aside).toContain('data-pane="aside"')
})
