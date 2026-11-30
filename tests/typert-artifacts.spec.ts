import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import remoteClient from '../lib/typert.remote-client.js'

const artifact = (name: string): string => readFileSync(new URL(`../lib/${name}`, import.meta.url), 'utf8')

const block = (source: string, name: string): string => {
  const start = source.indexOf(`const dsh_workloom_loom_${name} = `)
  expect(start).toBeGreaterThan(-1)
  return source.slice(start, source.indexOf('}))', start))
}

it('publishes generic extension dispatch without fixture-specific APIs', () => {
  for (const name of ['typert.host.js', 'typert.remote-client.js', 'typert.remote-client.d.ts']) {
    const source = artifact(name)
    expect(source).toContain('callExtension')
    expect(source).not.toMatch(/extensionSmoke|ExtensionSmoke|ApiTestingRun/u)
  }
})

it('keeps per-task Agent preset fields in the generated Typert schemas', () => {
  for (const name of ['typert.host.js', 'typert.remote-client.js']) {
    const source = artifact(name)
    for (const schema of [
      'createTask_parameter_0$schema',
      'createTask_parameter_0_strict$schema',
      'updateTask_parameter_0$schema',
      'updateTask_parameter_0_strict$schema',
    ]) {
      expect(block(source, schema), `${name}: ${schema}`).toContain("'agentPreset'")
    }
    // TaskRecord members are emitted in many result and snapshot schemas; each
    // must keep the field or the RPC boundary silently strips it.
    expect(source).toContain("typeSymbol: 'dsh-workloom/types#TaskRecord'")
    expect(source).toContain('"agentPreset":{"type":"string"')
    expect(source).toContain("'committedAt'")
  }
})

it('keeps the Host-owned auto workspace request in the generated RPC schemas', () => {
  for (const name of ['typert.host.js', 'typert.remote-client.js']) {
    const source = artifact(name)
    for (const schema of [
      'prepareWorkspace_parameter_0$schema',
      'prepareWorkspace_parameter_0_strict$schema',
    ]) {
      const text = block(source, schema)
      expect(text, `${name}: ${schema}`).toContain("'auto'")
      expect(text, `${name}: ${schema}`).toContain("'parentPath'")
      expect(text, `${name}: ${schema}`).toContain("'name'")
    }
  }
  // The generated codec is the RPC boundary; a stale schema silently drops the
  // field and the Host would then prepare its default workspace directory.
  const parse = remoteClient.methods['loom/prepareWorkspace'].input({ strict: true }).create()
  const request = { auto: { parentPath: 'E:\\work', name: 'demo' }, versionId: 'v1', lockId: 'lock1' }
  expect(parse.parse({ request })).toEqual({ request })
})
