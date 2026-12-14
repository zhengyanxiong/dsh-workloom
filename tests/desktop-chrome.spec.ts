/** The Loom shell must leave the desktop window chrome visible and draggable. */
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const shellCss = readFileSync(new URL('../src/client/shell/LoomShell.module.css', import.meta.url), 'utf8')
const panelTsx = readFileSync(new URL('../src/client/LoomPanel.tsx', import.meta.url), 'utf8')

/** Declarations of one authored rule, so a neighbour's declaration cannot satisfy an assertion. */
function ruleBody(selector: string): string {
  const start = shellCss.indexOf(`${selector} {`)
  if (start < 0) throw new Error(`missing rule: ${selector}`)
  const bodyStart = shellCss.indexOf('{', start) + 1
  return shellCss.slice(bodyStart, shellCss.indexOf('}', bodyStart))
}

it('reserves the macOS titlebar clearance for in-frame content', () => {
  expect(ruleBody(":global(html[data-platform='darwin']) .root"))
    .toContain('padding-top: var(--dsh-frame-top-clearance, 48px)')
})

it('owns the window drag over the clearance band the native header used to carry', () => {
  const rule = ruleBody(":global(html[data-platform='darwin']) .windowDrag")
  expect(rule).toContain('position: absolute')
  expect(rule).toContain('height: var(--dsh-frame-top-clearance, 48px)')
  expect(rule).toContain('pointer-events: none')
  expect(panelTsx).toContain('shell.windowDrag')
  expect(panelTsx).toContain('data-window-drag')
})

it('starts the full-bleed root at the window top so the band is real layout', () => {
  const rule = ruleBody(':global(body.loom-fullwidth) .root')
  expect(rule).toContain('position: fixed')
  expect(rule).toContain('top: 0')
  expect(rule).toContain('bottom: 0')
  expect(rule).toContain('padding-top: var(--dsh-frame-top-clearance, 0px)')
  expect(rule).toContain('pointer-events: none')
  expect(rule).toContain('background-clip: content-box')
  // The clearance is padding now: an offset would put the drag band back below
  // the traffic lights and reopen the dead strip above the topbar.
  expect(rule).not.toMatch(/(?:^|\n)\s*top:\s*var\(/u)
  expect(rule).not.toMatch(/(?:^|\n)\s*height:\s*calc\(100vh/u)
})

it('forwards pointer events to the panel so the leading controls stay clickable', () => {
  expect(ruleBody(':global(body.loom-fullwidth) .root > :not(.windowDrag)')).toContain('pointer-events: auto')
})
