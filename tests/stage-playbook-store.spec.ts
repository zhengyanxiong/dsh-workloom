import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { BUILTIN_STAGE_PLAYBOOKS } from '../src/host/extensions/stage-playbook-defaults.ts'
import { StagePlaybookError, StagePlaybookStore } from '../src/host/service/stage-playbook-store.ts'

const roots: string[] = []

async function storeFile(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'loom-playbook-'))
  roots.push(root)
  return join(root, 'stage-playbooks.json')
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('stage playbook store', () => {
  it('lists the six shipped playbooks with gate checks', async () => {
    const store = new StagePlaybookStore(await storeFile())
    const views = store.list()
    expect(views.map(view => view.playbook.extensionId)).toEqual(['requirement', 'design', 'code', 'test', 'accept', 'delivery'])
    expect(views[0]?.isCustom).toBe(false)
    expect(views[0]?.gateChecks.length).toBeGreaterThan(0)
    expect(views[0]?.playbook.outputs.map(output => output.label)).toContain('验收标准')
  })

  it('saves a custom playbook and keeps revisions', async () => {
    const file = await storeFile()
    const store = new StagePlaybookStore(file)
    const before = store.view('requirement')
    const playbook = {
      ...before.playbook,
      goal: '自定义需求目标',
      doneCriteria: ['自定义完成标准'],
      outputs: before.playbook.outputs.map(output => output.id === 'acceptance' ? { ...output, description: '每条都要有证据' } : output),
    }
    const result = store.save('requirement', before.revision, playbook)
    expect(result.view.isCustom).toBe(true)
    expect(result.view.playbook.goal).toBe('自定义需求目标')
    expect(result.view.revision).not.toBe(before.revision)
    expect(result.view.revisions[0]?.revision).toBe(result.revision)
    expect((await stat(file)).mode & 0o777).toBe(0o600)
    const restored = store.restore('requirement', result.revision, result.revision)
    expect(restored.view.playbook.goal).toBe('自定义需求目标')
    const reset = store.reset('requirement', restored.revision)
    expect(reset.view.isCustom).toBe(false)
    expect(reset.view.playbook.goal).toBe(BUILTIN_STAGE_PLAYBOOKS.requirement?.playbook.goal)
  })

  it('rejects a stale revision and a removed built-in output', async () => {
    const store = new StagePlaybookStore(await storeFile())
    const current = store.view('requirement')
    expect(() => store.save('requirement', 'stale', current.playbook)).toThrow(StagePlaybookError)
    expect(() => store.save('requirement', current.revision, { ...current.playbook, outputs: [] })).toThrow(StagePlaybookError)
    expect(() => store.save('requirement', current.revision, { ...current.playbook, goal: '' })).toThrow(StagePlaybookError)
  })

  it('returns undefined for an unknown stage read', async () => {
    const store = new StagePlaybookStore(await storeFile())
    expect(store.read('unknown')).toBeUndefined()
  })
})
