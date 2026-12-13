import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { LoomCollapseHint, LoomCollapseScrim } from '../src/client/shell/LoomCollapseOverlay.tsx'
import { en } from '../src/client/shared/locales.ts'

const t = (key: keyof typeof en): string => en[key]

it('tints only the dock that is about to close', () => {
  const sidebar = renderToStaticMarkup(createElement(LoomCollapseScrim, { pane: 'sidebar', leaving: false }))
  expect(sidebar).toContain('data-loom-collapse-scrim="sidebar"')
  expect(sidebar).not.toContain('data-leaving')
  const leaving = renderToStaticMarkup(createElement(LoomCollapseScrim, { pane: 'bottom', leaving: true }))
  expect(leaving).toContain('data-leaving="true"')
})

it('puts the release copy at the pointer without a surface of its own', () => {
  const hint = renderToStaticMarkup(createElement(LoomCollapseHint, { pane: 'aside', x: 320, y: 180, t }))
  expect(hint).toContain(en['layout.collapseAside'])
  expect(hint).toContain('data-pane="aside"')
  expect(hint).toContain('left:320px')
  expect(hint).toContain('top:180px')
})
