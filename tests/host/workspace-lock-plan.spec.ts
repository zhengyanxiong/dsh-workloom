import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createCatalog } from '../../src/host/catalog.ts'

const exec = promisify(execFile)
const dirs: string[] = []
afterEach(async () => {
  for (const dir of dirs.splice(0)) {
    if (!resolve(dir).startsWith(join(tmpdir(), 'loom-plan-'))) throw Error('unsafe cleanup')
    await rm(dir, { recursive: true, force: true })
  }
})

/** Create a temporary workspace directory tracked for cleanup. */
async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'loom-plan-'))
  dirs.push(dir)
  return dir
}

/** Create one initialized Git repository with a single commit. */
async function gitRepo(parent: string, name: string): Promise<{ path: string; commit: string }> {
  const path = join(parent, name)
  await mkdir(path)
  await exec('git', ['init', '--quiet', path])
  await exec('git', ['-C', path, 'config', 'user.name', 'Loom Test'])
  await exec('git', ['-C', path, 'config', 'user.email', 'loom@example.invalid'])
  await writeFile(join(path, 'file.txt'), `${name}\n`)
  await exec('git', ['-C', path, 'add', 'file.txt'])
  await exec('git', ['-C', path, 'commit', '--quiet', '-m', 'initial'])
  const commit = (await exec('git', ['-C', path, 'rev-parse', 'HEAD'])).stdout.trim()
  return { path, commit }
}

it('reports an incomplete Lock and the Locks of the version', async () => {
  const dir = await tempDir()
  const catalog = await createCatalog(join(dir, 'state.json'), async () => 'a'.repeat(40))
  const project = await catalog.createProject({
    name: 'Shop',
    sources: [{ id: 'web', repo: '/repos/web', path: 'web' }, { id: 'api', repo: '/repos/api', path: 'api' }],
    modules: [],
  })
  const initial = await catalog.createVersion(project.id, 'v', [{ sourceId: 'web', ref: 'main' }])
  const oldLock = await catalog.generateLock(initial.id)
  const version = await catalog.updateVersion(initial.id, 'v', [{ sourceId: 'web', ref: 'main' }, { sourceId: 'api', ref: 'main' }])
  const plan = await catalog.inspectWorkspacePlan(version.id)
  expect(plan.selectedLockId).toBe(oldLock.id)
  expect(plan.missingInLock).toEqual([{ sourceId: 'api', ref: 'main' }])
  expect(plan.extraInLock).toEqual([])
  expect(plan.recommendation).toBe('generate-lock')
  expect(plan.locks).toMatchObject([{
    id: oldLock.id, isLatest: true, isSelected: true, coverage: 'partial',
    repositories: [{ sourceId: 'web', ref: 'main', commit: 'a'.repeat(40) }],
  }])
  const fullLock = await catalog.generateLock(version.id)
  const complete = await catalog.inspectWorkspacePlan(version.id)
  expect(complete.selectedLockId).toBe(fullLock.id)
  expect(complete.missingInLock).toEqual([])
  expect(complete.recommendation).toBe('create')
  expect(complete.locks.map(lock => lock.isSelected)).toEqual([false, true])
  expect(complete.locks.map(lock => lock.coverage)).toEqual(['partial', 'full'])
  // Choosing the historical partial Lock is allowed but asks for another Lock.
  const historical = await catalog.inspectWorkspacePlan(version.id, oldLock.id)
  expect(historical.selectedLockId).toBe(oldLock.id)
  expect(historical.recommendation).toBe('choose-lock')
  await expect(catalog.inspectWorkspacePlan(version.id, 'missing')).rejects.toThrow('workspace_lock_unknown')
})

it('reports a version with no Lock as needing generation', async () => {
  const dir = await tempDir()
  const catalog = await createCatalog(join(dir, 'state.json'), async () => 'a'.repeat(40))
  const project = await catalog.createProject({ name: 'Shop', sources: [{ id: 'web', repo: '/repos/web', path: 'web' }], modules: [] })
  const version = await catalog.createVersion(project.id, 'v', [{ sourceId: 'web', ref: 'main' }])
  const plan = await catalog.inspectWorkspacePlan(version.id)
  expect(plan).toMatchObject({ versionId: version.id, locks: [], missingInLock: [{ sourceId: 'web', ref: 'main' }], existing: [], recommendation: 'generate-lock' })
  expect(plan).not.toHaveProperty('selectedLockId')
})

it('reports existing workspaces that miss a Lock repository or its directory', async () => {
  const dir = await tempDir()
  const webPath = join(dir, 'web'); await mkdir(webPath)
  const catalog = await createCatalog(join(dir, 'state.json'), async () => 'a'.repeat(40))
  const project = await catalog.createProject({
    name: 'Shop',
    sources: [{ id: 'web', repo: '/repos/web', path: 'web' }, { id: 'api', repo: '/repos/api', path: 'api' }],
    modules: [],
  })
  const version = await catalog.createVersion(project.id, 'v', [{ sourceId: 'web', ref: 'main' }, { sourceId: 'api', ref: 'main' }])
  const lock = await catalog.generateLock(version.id)
  await catalog.registerPreparedWorkspace({
    path: dir, versionId: version.id, lockId: lock.id, mode: 'direct', rootOwner: 'user',
    repositories: [
      { sourceId: 'web', path: 'web', targetPath: webPath },
      { sourceId: 'api', path: 'api', targetPath: join(dir, 'gone') },
    ],
  })
  const plan = await catalog.inspectWorkspacePlan(version.id)
  expect(plan.existing).toMatchObject([{ mode: 'direct', lockId: lock.id, missingInWorkspace: [], missingOnDisk: ['api'] }])
  expect(plan.existing[0]?.workspaceId).toBe(catalog.snapshot().workspaces[0]!.id)
})

it('refuses an incomplete Lock before creating any directory', async () => {
  const dir = await tempDir()
  const catalog = await createCatalog(join(dir, 'state.json'), async () => 'a'.repeat(40))
  const project = await catalog.createProject({
    name: 'Shop',
    sources: [{ id: 'web', repo: '/repos/web', path: 'web' }, { id: 'api', repo: '/repos/api', path: 'api' }],
    modules: [],
  })
  const initial = await catalog.createVersion(project.id, 'v', [{ sourceId: 'web', ref: 'main' }])
  const oldLock = await catalog.generateLock(initial.id)
  const version = await catalog.updateVersion(initial.id, 'v', [{ sourceId: 'web', ref: 'main' }, { sourceId: 'api', ref: 'main' }])
  await expect(catalog.prepareWorkspace({
    auto: { parentPath: dir, name: 'blocked' }, versionId: version.id, lockId: oldLock.id,
    mode: 'managed', branches: { web: 'loom/blocked' }, requireBranches: true,
  })).rejects.toThrow('workspace_lock_incomplete')
  await expect(exec('git', ['-C', dir, 'rev-parse', 'HEAD'])).rejects.toThrow()
  expect(catalog.snapshot().workspaces).toEqual([])
  await expect(catalog.prepareWorkspace({
    auto: { parentPath: dir, name: 'unknown' }, versionId: version.id, lockId: brandString<'loom.lock'>('nope'),
    mode: 'managed', requireBranches: true,
  })).rejects.toThrow('workspace_lock_unknown')
})

it('creates a partial workspace only after the explicit acknowledgement', async () => {
  const dir = await tempDir()
  const web = await gitRepo(dir, 'web')
  const api = await gitRepo(dir, 'api')
  const catalog = await createCatalog(join(dir, 'state.json'), async repository => (await exec('git', ['-C', repository, 'rev-parse', 'HEAD'])).stdout.trim())
  const project = await catalog.createProject({
    name: 'Shop',
    sources: [{ id: 'web', repo: web.path, path: 'web' }, { id: 'api', repo: api.path, path: 'api' }],
    modules: [],
  })
  const initial = await catalog.createVersion(project.id, 'v', [{ sourceId: 'web', ref: 'HEAD' }])
  const oldLock = await catalog.generateLock(initial.id)
  const version = await catalog.updateVersion(initial.id, 'v', [{ sourceId: 'web', ref: 'HEAD' }, { sourceId: 'api', ref: 'HEAD' }])
  const workspace = await catalog.prepareWorkspace({
    auto: { parentPath: dir, name: 'partial' }, versionId: version.id, lockId: oldLock.id,
    mode: 'managed', branches: { web: 'loom/partial' }, requireBranches: true, allowIncomplete: true,
  })
  expect(workspace.lockId).toBe(oldLock.id)
  expect(workspace.repositories?.map(repository => repository.sourceId)).toEqual([project.config.sources[0]!.id])
  const worktree = join(workspace.path, 'web')
  expect((await exec('git', ['-C', worktree, 'symbolic-ref', '--short', 'HEAD'])).stdout.trim()).toBe('loom/partial')
  await expect(exec('git', ['-C', join(workspace.path, 'api'), 'status'])).rejects.toThrow()
  await catalog.cleanupWorkspace(workspace.id, true)
})
