import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  DEFAULT_OUROBOROS_CONFIG,
  loadOuroborosConfig,
  mergeOuroborosConfig,
  ouroborosConfigView,
  saveOuroborosConfig,
} from '../src/host/service/ouroboros-config.ts'

const roots: string[] = []

async function tempFile(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'loom-ouro-'))
  roots.push(root)
  return join(root, 'ouroboros.json')
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('Ouroboros settings store', () => {
  it('falls back to the local defaults when the file is missing', () => {
    expect(loadOuroborosConfig('/definitely/missing/ouroboros.json')).toEqual(DEFAULT_OUROBOROS_CONFIG)
  })

  it('persists the password with owner-only permissions and reads it back', async () => {
    const file = await tempFile()
    saveOuroborosConfig(file, {
      baseUrl: 'http://127.0.0.1:9000/api/v1',
      envId: 'dev',
      username: 'tester',
      passwordEnv: 'OURO_MASTER_PASSWORD',
      password: 'secret',
      deadlineMs: 5_000,
    })
    expect((await stat(file)).mode & 0o777).toBe(0o600)
    expect(JSON.parse(await readFile(file, 'utf8'))).toMatchObject({ username: 'tester', password: 'secret' })
    expect(loadOuroborosConfig(file)).toMatchObject({ baseUrl: 'http://127.0.0.1:9000/api/v1', password: 'secret' })
  })

  it('keeps the stored password when a save omits it, and clears it on request', () => {
    const current = { ...DEFAULT_OUROBOROS_CONFIG, password: 'secret' }
    const kept = mergeOuroborosConfig(current, {
      baseUrl: current.baseUrl, envId: current.envId, username: current.username, deadlineMs: current.deadlineMs,
    })
    expect(kept.password).toBe('secret')
    const cleared = mergeOuroborosConfig(current, {
      baseUrl: current.baseUrl, envId: current.envId, username: current.username, deadlineMs: current.deadlineMs,
      clearPassword: true,
    })
    expect(cleared.password).toBeUndefined()
  })

  it('never exposes the password in the Settings view', () => {
    const view = ouroborosConfigView({ ...DEFAULT_OUROBOROS_CONFIG, password: 'secret' })
    expect(JSON.stringify(view)).not.toContain('secret')
    expect(view.passwordSet).toBe(true)
    expect(view.passwordSource).toBe('config')
  })
})
