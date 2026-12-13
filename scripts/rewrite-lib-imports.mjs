/**
 * Rewrite `.ts` relative specifiers in the compiled public surface to `.js`.
 *
 * `allowImportingTsExtensions` lets source import sibling modules by their real
 * filename; declaration emit keeps that spelling, which a consumer cannot
 * resolve. The runtime files sit beside the declarations, so `.js` resolves both.
 */
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const lib = fileURLToPath(new URL('../lib', import.meta.url))

/** @param {string} dir @returns {Promise<string[]>} */
async function files(dir) {
  const entries = await readdir(dir, { withFileTypes: true })
  const found = []
  for (const entry of entries) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) found.push(...await files(path))
    else if (entry.name.endsWith('.js') || entry.name.endsWith('.d.ts')) found.push(path)
  }
  return found
}

for (const file of await files(lib)) {
  const before = await readFile(file, 'utf8')
  const after = before.replace(/(from\s+['"])(\.{1,2}\/[^'"]+)\.tsx?(['"])/gu, '$1$2.js$3')
  if (after !== before) await writeFile(file, after)
}
