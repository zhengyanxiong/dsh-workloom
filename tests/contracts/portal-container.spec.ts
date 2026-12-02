import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const source = (relative: string): Promise<string> =>
  readFile(fileURLToPath(new URL(`../../${relative}`, import.meta.url)), 'utf8')

/**
 * The `.loom-root` class is shared by the shell root and every portaled
 * DSH surface (menus and modals render into `document.body` with
 * `LOOM_PORTAL_CLASS`). `container-type` on that shared class applies
 * inline-size containment to the portaled `position: fixed` menu card, which
 * zeroes its intrinsic width and collapses the shrink-to-fit card to the
 * 144px `min-width`. The shell keeps its `@container` queries by carrying
 * `container-type` on its own module class instead.
 */
it('keeps container-type off the shared portal class', async () => {
  const global = await source('src/client/shell/LoomGlobalStyles.tsx')
  expect(global).not.toContain('container-type')
  expect(global).toContain('.loom-root[role=\'menu\'] { border: 0.5px solid var(--color-line) !important; }')
})

it('declares the shell container on its own root class', async () => {
  const shell = await source('src/client/shell/LoomShell.module.css')
  const root = shell.match(/\.root\s*\{[^}]*\}/u)?.[0] ?? ''
  expect(root).toContain('container-type: inline-size')
})
