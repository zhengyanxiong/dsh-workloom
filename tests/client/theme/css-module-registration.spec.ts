import { readdir, readFile } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = resolve(process.cwd(), 'src/client')
const THEME = join(ROOT, 'theme/LoomTheme.tsx')
const MODULE_IMPORT = /from\s+['"]([^'"]+\.module\.css)['"]/gu
const CSSTEXT_IMPORT = /import\s*\{\s*cssText\s+as\s+\w+\s*\}\s*from\s+['"]([^'"]+\.module\.css)['"]/gu

/** Collect every TypeScript file under the client tree. */
async function sourceFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  const files: string[] = []
  for (const entry of entries) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) files.push(...await sourceFiles(path))
    else if (entry.isFile() && (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx'))) files.push(path)
  }
  return files
}

/** Resolve every module CSS specifier a source file imports. */
async function importedModules(file: string): Promise<string[]> {
  const text = await readFile(file, 'utf8')
  const found: string[] = []
  for (const match of text.matchAll(MODULE_IMPORT)) {
    const specifier = match[1]
    if (specifier !== undefined) found.push(resolve(resolve(file, '..'), specifier))
  }
  return found
}

describe('CSS module registration', () => {
  it('injects every module CSS imported by the client through LoomTheme', async () => {
    const used = new Set<string>()
    for (const file of await sourceFiles(ROOT)) {
      for (const path of await importedModules(file)) used.add(path)
    }
    const theme = await readFile(THEME, 'utf8')
    const registered = new Set<string>()
    for (const match of theme.matchAll(CSSTEXT_IMPORT)) {
      const specifier = match[1]
      if (specifier !== undefined) registered.add(resolve(resolve(THEME, '..'), specifier))
    }
    const missing = [...used].filter(path => !registered.has(path)).map(path => relative(ROOT, path)).sort()
    expect(missing).toEqual([])
  })
})
