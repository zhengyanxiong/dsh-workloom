/** The stage pane must keep every section in its own grid row. */
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const paneCss = readFileSync(
  new URL('../src/client/features/devflow/StageFlowPane.module.css', import.meta.url),
  'utf8',
)

/**
 * Every authored rule body for one selector, including the narrow-screen override.
 * @param selector - exact class selector as authored.
 * @returns the declaration blocks, in source order.
 */
function ruleBodies(selector: string): string[] {
  const bodies: string[] = []
  let from = 0
  while (true) {
    const start = paneCss.indexOf(`${selector} {`, from)
    if (start < 0) return bodies
    const open = paneCss.indexOf('{', start)
    const close = paneCss.indexOf('}', open)
    bodies.push(paneCss.slice(open + 1, close))
    from = close + 1
  }
}

/** Whether any rule for the selector declares the exact declaration. */
function declares(selector: string, declaration: string): boolean {
  return ruleBodies(selector).some(body => body.includes(declaration))
}

it('sizes the pane rows explicitly so a short pane cannot collapse the rail', () => {
  // Only implicit auto rows let the rail shrink to its label height; the
  // stepper then overflowed into the run history and both columns overlapped.
  expect(declares('.body', 'grid-template-rows: max-content minmax(0, 1fr)')).toBe(true)
  expect(declares('.body', 'align-content: start')).toBe(true)
})

it('places the run history under the rail and the activity column over both rows', () => {
  expect(declares('.railSection', 'grid-row: 1')).toBe(true)
  expect(declares('.runsSection', 'grid-row: 2')).toBe(true)
  expect(declares('.timelineSection', 'grid-row: 1 / span 2')).toBe(true)
})

it('scrolls the run list inside its own row instead of over the rail', () => {
  expect(declares('.runsSection', 'overflow: hidden')).toBe(true)
  expect(declares('.runs', 'overflow-y: auto')).toBe(true)
  expect(declares('.runs', 'min-height: 0')).toBe(true)
})

it('shares one time column across activity rows', () => {
  // Two-day-old rows carry the full stamp; a fixed 48px clock column wrapped it
  // onto three lines and knocked the time out of alignment.
  expect(declares('.timeline', 'grid-template-columns: max-content minmax(0, 1fr)')).toBe(true)
  expect(declares('.event', 'grid-template-columns: subgrid')).toBe(true)
})

it('draws the activity connector per row instead of on the scrollport', () => {
  // A track sized to the scrollport stopped short of the last rows and the
  // current row's background cut it, so long activity lists showed a broken line.
  expect(paneCss).toContain('.event::after')
  expect(paneCss).toContain('.event:last-child::after')
  expect(paneCss).not.toContain('.timeline::before')
})

it('stacks the three sections in one scrollable column on a narrow screen', () => {
  expect(declares('.body', 'overflow-y: auto')).toBe(true)
  expect(declares('.runsSection', 'grid-row: 2')).toBe(true)
  expect(declares('.timelineSection', 'grid-row: 3')).toBe(true)
})
