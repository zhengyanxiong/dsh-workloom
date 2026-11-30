import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const source = (relative: string): Promise<string> =>
  readFile(fileURLToPath(new URL(`../../${relative}`, import.meta.url)), 'utf8')

it('leaves native semantic chrome tokens to the host theme', async () => {
  const bridge = await source('src/client/theme/LoomTheme.module.css')
  // DSH derives these from its own dark flag, and some carry fixed contrast
  // partners (the tooltip label is always white, the toast surface is dark in
  // both themes). Bridging them onto Loom ink flips that contrast under a dark
  // host, so the palette bridge must not override them.
  for (const token of [
    '--dsw-alias-tooltip-bg',
    '--dsw-alias-tooltip-label',
    '--dsw-alias-tooltip-key-bg',
    '--dsw-alias-toast-bg',
    '--dsw-alias-toast-label',
    '--dsw-alias-bg-mask-1',
    '--dsw-alias-interactive-bg-hover',
    '--dsw-alias-interactive-bg-active',
    '--dsw-alias-interactive-bg-hover-danger',
    '--dsw-alias-interactive-bg-hover-solid',
    '--dsw-alias-button-tool-bar-fill',
    '--dsw-alias-button-tool-bar-hover',
    '--dsw-alias-switch-thumb',
    '--dsw-alias-menu-icon',
  ]) {
    expect(bridge, token).not.toContain(`${token}:`)
  }
})
