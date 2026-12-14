import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { LoomBottomPanel } from '../src/client/shell/LoomBottomPanel.tsx'
import { en, type LoomKey } from '../src/client/shared/locales.ts'
const t = (key: LoomKey) => en[key]
const props = {
  t, collapsed: false, height: 170, pane: 'diff' as const, audit: [], diffCount: 0, usage: undefined,
  workspaceId: 'w1', loadChanges: () => Promise.reject(new Error('unused')),
  wrap: false, onToggleWrap: () => {},
  onToggle: () => {}, onPane: () => {},
}
it('offers an expanded Diff from the bottom Diff pane', () => {
  const html = renderToStaticMarkup(createElement(LoomBottomPanel, props))
  expect(html).toContain(en['diff.fullscreen'])
  expect(html).toContain(en['diff.loading'])
})
it('does not mount the Diff reader while the panel is collapsed', () => {
  const html = renderToStaticMarkup(createElement(LoomBottomPanel, { ...props, collapsed: true }))
  expect(html).not.toContain(en['diff.loading'])
})
it('renders a changed-file count as an informational capsule tag', () => {
  const html = renderToStaticMarkup(createElement(LoomBottomPanel, { ...props, diffCount: 82 }))
  expect(html).toContain('data-tone="info"')
  expect(html).toMatch(/>82<\/span>/u)
})
it('hides the changed-file tag when nothing changed', () => {
  const html = renderToStaticMarkup(createElement(LoomBottomPanel, props))
  expect(html).not.toContain('data-tone="info"')
})
it('flags a stage awaiting review on the stage tab', () => {
  const html = renderToStaticMarkup(createElement(LoomBottomPanel, { ...props, stagePendingCount: 1 }))
  expect(html).toContain('data-tone="warning"')
  expect(html).toMatch(/>1<\/span>/u)
})

it('hides the stage hint when no stage awaits review', () => {
  const html = renderToStaticMarkup(createElement(LoomBottomPanel, props))
  expect(html).not.toContain('data-tone="warning"')
})

it('lets the sessions pane follow the dragged panel height', () => {
  const html = renderToStaticMarkup(createElement(LoomBottomPanel, { ...props, pane: 'sessions', height: 170 }))
  expect(html).toContain('height:170px')
  expect(html).not.toContain('height:420px')
})

it('leaves other panes without the Diff-only control', () => {
  const html = renderToStaticMarkup(createElement(LoomBottomPanel, { ...props, pane: 'audit' }))
  expect(html).not.toContain(en['diff.fullscreen'])
})
