import { mkdtemp, mkdir, readdir, readFile, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import {
  archiveWorkspaceTemp, isWorkspaceArchivePath, pruneWorkspaceArchives, restoreWorkspaceArtifact,
} from '../../src/host/service/artifacts.ts'

const roots: string[] = []
async function fixture(): Promise<{ base: string; root: string; archive: string }> {
  const base = await mkdtemp(join(tmpdir(), 'loom-artifacts-test-'))
  roots.push(base)
  return { base, root: join(base, 'workspace'), archive: join(base, 'artifacts', 'p1', 'w1') }
}
afterEach(async () => {
  for (const base of roots.splice(0)) {
    if (!resolve(base).startsWith(join(tmpdir(), 'loom-artifacts-test-'))) throw new Error('unsafe test cleanup')
    await rm(base, { recursive: true, force: true })
  }
})

it('copies .loomtmp into the project archive and keeps the source files', async () => {
  const f = await fixture()
  await mkdir(join(f.root, '.loomtmp', 'nested', 'empty'), { recursive: true })
  await writeFile(join(f.root, '.loomtmp', 'nested', 'result.txt'), 'temporary output')
  const archived = await archiveWorkspaceTemp(f.root, f.archive)
  expect(archived).toBeDefined()
  expect(await readFile(join(archived!.path, 'nested', 'result.txt'), 'utf8')).toBe('temporary output')
  expect((await stat(join(archived!.path, 'nested', 'empty'))).isDirectory()).toBe(true)
  expect(await readFile(join(f.root, '.loomtmp', 'nested', 'result.txt'), 'utf8')).toBe('temporary output')
})

it('does not create an archive when .loomtmp is missing or empty', async () => {
  const f = await fixture()
  await mkdir(f.root, { recursive: true })
  expect(await archiveWorkspaceTemp(f.root, f.archive)).toBeUndefined()
  await mkdir(join(f.root, '.loomtmp'), { recursive: true })
  expect(await archiveWorkspaceTemp(f.root, f.archive)).toBeUndefined()
})

it('preserves a symlinked scratch entry', async () => {
  const f = await fixture()
  await mkdir(join(f.root, '.loomtmp'), { recursive: true })
  await writeFile(join(f.root, 'target.txt'), 'linked')
  await symlink(join(f.root, 'target.txt'), join(f.root, '.loomtmp', 'link.txt'))
  const archived = await archiveWorkspaceTemp(f.root, f.archive)
  expect(await readFile(join(archived!.path, 'link.txt'), 'utf8')).toBe('linked')
})

it('reports every copied file so long archives can show progress', async () => {
  const f = await fixture()
  await mkdir(join(f.root, '.loomtmp'), { recursive: true })
  await writeFile(join(f.root, '.loomtmp', 'one.txt'), 'one')
  await writeFile(join(f.root, '.loomtmp', 'two.txt'), 'two')
  const progress: { done: number; total: number }[] = []
  const archived = await archiveWorkspaceTemp(f.root, f.archive, { onProgress: next => progress.push(next) })
  expect(archived).toMatchObject({ files: 2 })
  expect(progress.at(-1)).toMatchObject({ done: 2, total: 2 })
  // The persisted progress schema is strict: extra byte counters would fail a catalog write.
  expect(Object.keys(progress.at(-1)!).sort()).toEqual(['done', 'total'])
})

it('reuses an identical archive instead of copying the same tree again', async () => {
  const f = await fixture()
  await mkdir(join(f.root, '.loomtmp'), { recursive: true })
  await writeFile(join(f.root, '.loomtmp', 'result.txt'), 'temporary output')
  const first = await archiveWorkspaceTemp(f.root, f.archive)
  expect(first).toMatchObject({ reused: false })
  expect(await readdir(f.archive)).toHaveLength(1)
  let seen: string | undefined
  const second = await archiveWorkspaceTemp(f.root, f.archive, {
    findReusable: tree => {
      seen = tree.fingerprint
      return tree.fingerprint === first!.fingerprint ? first!.path : undefined
    },
  })
  expect(seen).toBe(first!.fingerprint)
  expect(second).toEqual({ path: first!.path, fingerprint: first!.fingerprint, files: 1, bytes: 'temporary output'.length, reused: true })
  expect(await readdir(f.archive)).toHaveLength(1)
})

it('reclaims only untracked archive directories under the artifact root', async () => {
  const f = await fixture()
  const root = join(f.base, 'artifacts')
  const referenced = join(root, 'p1', 'w1', '2026-11-29T08-46-14-656Z-4e17e9ce')
  const orphan = join(root, 'p1', 'w1', '2026-11-28T08-46-14-656Z-deadbeef')
  const manual = join(root, 'p1', 'w1', 'keep-me')
  for (const path of [referenced, orphan, manual]) await mkdir(path, { recursive: true })
  await writeFile(join(orphan, 'scratch.txt'), 'orphaned copy')
  const removed = await pruneWorkspaceArchives(root, new Set([resolve(referenced)]))
  expect(removed).toEqual([resolve(orphan)])
  expect((await stat(referenced)).isDirectory()).toBe(true)
  expect((await stat(manual)).isDirectory()).toBe(true)
  await expect(stat(orphan)).rejects.toThrow()
})

it('rejects archive paths outside the artifact root', () => {
  const root = join(tmpdir(), 'loom-artifacts-root')
  expect(isWorkspaceArchivePath(root, join(root, 'p1', 'w1', '2026-11-29T08-46-14-656Z-4e17e9ce'))).toBe(true)
  expect(isWorkspaceArchivePath(root, join(root, '..', 'escape'))).toBe(false)
  expect(isWorkspaceArchivePath(root, root)).toBe(false)
  expect(isWorkspaceArchivePath(root, 'relative/path')).toBe(false)
})

it('restores an archived snapshot into a workspace scratch directory', async () => {
  const f = await fixture()
  await mkdir(join(f.root, '.loomtmp'), { recursive: true })
  await writeFile(join(f.root, '.loomtmp', 'result.txt'), 'restored output')
  const archived = await archiveWorkspaceTemp(f.root, f.archive)
  expect(archived).toBeDefined()
  const target = join(f.root, 'restored')
  await restoreWorkspaceArtifact(archived!.path, target)
  expect(await readFile(join(target, '.loomtmp', 'result.txt'), 'utf8')).toBe('restored output')
})
