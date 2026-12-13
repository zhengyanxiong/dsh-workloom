import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { DevProfileStore } from '../src/host/service/dev-profile-store.ts'
import { DevProfileError } from '../src/host/service/dev-profile-errors.ts'
import { BUILTIN_DEV_PROFILE } from '../src/host/extensions/stage-policy-defaults.ts'

const roots: string[] = []

async function storeFile(): Promise<{ file: string; legacy: string }> {
  const root = await mkdtemp(join(tmpdir(), 'loom-profiles-'))
  roots.push(root)
  return { file: join(root, 'dev-profiles.json'), legacy: join(root, 'stage-playbooks.json') }
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

function draft(): { name: string; description: string; scope: 'shared'; stages: typeof BUILTIN_DEV_PROFILE.stages; expectedRevision: string } {
  return {
    name: 'team standard',
    description: 'shared profile',
    scope: 'shared',
    stages: BUILTIN_DEV_PROFILE.stages,
    expectedRevision: '',
  }
}

describe('dev profile store', () => {
  it('creates a profile, keeps a revision history and counts project usage', async () => {
    const { file } = await storeFile()
    const store = new DevProfileStore(file)
    const created = store.save(draft())
    expect(created.revision).not.toBe('')
    expect(created.view.profile.id).toBe('team-standard')
    expect(created.view.revisions).toHaveLength(1)

    const binding = store.saveBinding({
      projectId: 'p1',
      profileRefs: [{ profileId: created.view.profile.id }],
      expectedRevision: store.binding('p1').binding.revision,
    })
    expect(binding.profiles).toHaveLength(1)
    expect(binding.isDefault).toBe(false)
    expect(store.list().find(row => row.id === 'team-standard')?.usedByProjects).toBe(1)
  })

  it('rejects a write based on a stale revision', async () => {
    const { file } = await storeFile()
    const store = new DevProfileStore(file)
    const created = store.save(draft())
    store.save({ ...draft(), id: created.view.profile.id, expectedRevision: created.revision, name: 'renamed' })
    expect(() => store.save({
      ...draft(), id: created.view.profile.id, expectedRevision: created.revision, name: 'again',
    })).toThrow(DevProfileError)
  })

  it('restores a saved revision', async () => {
    const { file } = await storeFile()
    const store = new DevProfileStore(file)
    const created = store.save(draft())
    const renamed = store.save({
      ...draft(), id: created.view.profile.id, expectedRevision: created.revision, name: 'renamed',
    })
    const restored = store.restore({
      id: created.view.profile.id,
      expectedRevision: renamed.revision,
      revision: created.revision,
    })
    expect(restored.view.profile.name).toBe('team standard')
  })

  it('refuses to delete a referenced profile', async () => {
    const { file } = await storeFile()
    const store = new DevProfileStore(file)
    const created = store.save(draft())
    store.saveBinding({
      projectId: 'p1',
      profileRefs: [{ profileId: created.view.profile.id }],
      expectedRevision: store.binding('p1').binding.revision,
    })
    expect(() => store.remove({ id: created.view.profile.id, expectedRevision: created.revision }))
      .toThrow(/引用|绑定/u)
  })

  it('summarizes which projects are bound and unbinds one explicitly', async () => {
    const { file } = await storeFile()
    const store = new DevProfileStore(file)
    const created = store.save(draft())
    store.saveBinding({
      projectId: 'p1',
      profileRefs: [{ profileId: created.view.profile.id }],
      overrides: { requirement: { goal: '项目目标', updatedAt: '2099-01-01T00:00:00.000Z' } },
      expectedRevision: store.binding('p1').binding.revision,
    })
    const rows = store.bindings(['p1', 'p2'])
    expect(rows[0]).toMatchObject({
      projectId: 'p1',
      isDefault: false,
      conflictCount: 0,
      overriddenStages: ['requirement'],
    })
    expect(rows[0]?.profileRefs.map(ref => ref.name)).toEqual(['team standard'])
    expect(rows[1]).toMatchObject({ projectId: 'p2', isDefault: true, profileRefs: [] })

    const revision = store.binding('p1').binding.revision
    expect(() => store.removeBinding({ projectId: 'p1', expectedRevision: 'stale' })).toThrow(DevProfileError)
    store.removeBinding({ projectId: 'p1', expectedRevision: revision })
    expect(store.binding('p1').isDefault).toBe(true)
    expect(store.resolve('p1').status).toBe('resolved')
  })

  it('resolves a bound profile and a newer project override', async () => {
    const { file } = await storeFile()
    const store = new DevProfileStore(file)
    const created = store.save(draft())
    store.saveBinding({
      projectId: 'p1',
      profileRefs: [{ profileId: created.view.profile.id }],
      overrides: { requirement: { goal: '项目目标', updatedAt: '2099-01-01T00:00:00.000Z' } },
      expectedRevision: store.binding('p1').binding.revision,
    })
    const resolved = store.resolve('p1')
    expect(resolved.status).toBe('resolved')
    expect(resolved.stages['requirement']?.playbook.goal).toBe('项目目标')
  })

  it('keeps the builtin default for an unbound project', async () => {
    const { file } = await storeFile()
    const store = new DevProfileStore(file)
    const resolved = store.resolve('p1')
    expect(resolved.status).toBe('resolved')
    expect(resolved.stages['requirement']?.playbook.goal).toBe(BUILTIN_DEV_PROFILE.stages['requirement']?.playbook.goal)
  })

  it('imports legacy stage playbooks once into a shared profile', async () => {
    const { file, legacy } = await storeFile()
    const builtin = BUILTIN_DEV_PROFILE.stages['requirement']
    if (builtin === undefined) throw new Error('requirement policy missing')
    await writeFile(legacy, JSON.stringify({
      version: 1,
      playbooks: { requirement: { ...builtin.playbook, goal: '旧的手册目标' } },
      revisions: {},
    }), 'utf8')
    const store = new DevProfileStore(file, legacy)
    expect(store.migrateLegacy()).toBe(true)
    expect(store.migrateLegacy()).toBe(false)
    const imported = store.view('legacy-custom')
    expect(imported.profile.stages['requirement']?.playbook.goal).toBe('旧的手册目标')
    expect(store.resolve('p1').stages['requirement']?.playbook.goal).toBe('旧的手册目标')
    const row = store.bindings(['p1'])[0]
    expect(row?.isDefault).toBe(true)
    expect(row?.profileRefs.map(ref => ref.profileId)).toEqual(['legacy-custom'])
  })

  it('pins an older profile revision when the binding asks for it', async () => {
    const { file } = await storeFile()
    const store = new DevProfileStore(file)
    const created = store.save(draft())
    store.save({ ...draft(), id: created.view.profile.id, expectedRevision: created.revision, name: 'renamed' })
    store.saveBinding({
      projectId: 'p1',
      profileRefs: [{ profileId: created.view.profile.id, revision: created.revision }],
      expectedRevision: store.binding('p1').binding.revision,
    })
    const resolved = store.resolve('p1')
    expect(resolved.sources).toEqual([{ profileId: created.view.profile.id, revision: created.revision }])
  })
})
