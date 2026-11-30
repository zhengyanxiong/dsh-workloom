import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { brandString, type Branded } from '@deepseek-ai/dsh-brand'
import { createCatalog } from '../src/host/catalog.ts'
const dirs: string[] = []
afterEach(async () => {
  for (const dir of dirs.splice(0)) {
    if (!resolve(dir).startsWith(join(tmpdir(), 'loom-extension-'))) throw Error('unsafe cleanup')
    await rm(dir, { recursive: true, force: true })
  }
})
async function fixture() {
  const dir = await mkdtemp(join(tmpdir(), 'loom-extension-')); dirs.push(dir)
  const file = join(dir, 'state.json')
  return { file, catalog: await createCatalog(file, async () => 'a'.repeat(40)) }
}
it('persists catalog-wide availability across reopening', async () => {
  const { file, catalog } = await fixture()
  await catalog.setExtensionEnabled('ouroboros', false)
  expect(catalog.snapshot().extensions).toEqual({ ouroboros: { enabled: false } })
  const reopened = await createCatalog(file, async () => 'b'.repeat(40))
  expect(reopened.snapshot().extensions).toEqual({ ouroboros: { enabled: false } })
})
it('records a task override without changing the catalog entry', async () => {
  const { catalog } = await fixture()
  const project = await catalog.createProject({ name: 'Shop', sources: [{ id: 'web', repo: '/repos/web', path: 'web' }], modules: [] })
  const version = await catalog.createVersion(project.id, 'Release', [{ sourceId: project.config.sources[0]!.id, ref: 'main' }])
  const task = await catalog.createTask(version.id, 'Checkout')
  await catalog.setExtensionEnabled('ouroboros', false)
  await catalog.setExtensionEnabled('ouroboros', true, task.id)
  const snapshot = catalog.snapshot()
  expect(snapshot.extensions).toEqual({ ouroboros: { enabled: false } })
  expect(snapshot.tasks[0]?.extensions).toEqual({ ouroboros: { enabled: true } })
  expect(snapshot.audit.at(-1)?.event).toBe('extension.updated')
})
it('rejects a blank id and an unknown task', async () => {
  const { catalog } = await fixture()
  await expect(catalog.setExtensionEnabled('  ', true)).rejects.toThrow('invalid_extension')
  await expect(catalog.setExtensionEnabled('ouroboros', true, brandString<Branded<'loom.task'>>('task_missing'))).rejects.toThrow('missing_task')
})

it('removes a task override when cleared', async () => {
  const { catalog } = await fixture()
  const project = await catalog.createProject({ name: 'Shop', sources: [{ id: 'web', repo: '/repos/web', path: 'web' }], modules: [] })
  const version = await catalog.createVersion(project.id, 'Release', [{ sourceId: project.config.sources[0]!.id, ref: 'main' }])
  const task = await catalog.createTask(version.id, 'Checkout')
  await catalog.setExtensionEnabled('ouroboros', true, task.id)
  expect(catalog.snapshot().tasks[0]?.extensions).toEqual({ ouroboros: { enabled: true } })
  await catalog.setExtensionEnabled('ouroboros', null, task.id)
  expect(catalog.snapshot().tasks[0]?.extensions).toEqual({})
  expect(catalog.snapshot().audit.at(-1)?.detail).toBe('ouroboros: inherit')
})
