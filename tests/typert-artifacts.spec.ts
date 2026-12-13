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

it('keeps the workspace plan and partial acknowledgement in the generated RPC schemas', () => {
  for (const name of ['typert.host.js', 'typert.remote-client.js']) {
    const source = artifact(name)
    for (const schema of ['inspectWorkspacePlan_parameter_0$schema', 'inspectWorkspacePlan_parameter_0_strict$schema']) {
      const text = block(source, schema)
      expect(text, `${name}: ${schema}`).toContain("'versionId'")
      expect(text, `${name}: ${schema}`).toContain("'lockId'")
    }
    const planStart = source.indexOf('const dsh_workloom_loom_inspectWorkspacePlan_result$schema = ')
    expect(planStart, name).toBeGreaterThan(-1)
    const plan = source.slice(planStart, source.indexOf('let dsh_workloom_loom_inspectWorkspace_parameter_0$schema$value', planStart))
    for (const field of ['locks', 'coverage', 'missingInLock', 'extraInLock', 'existing', 'recommendation']) {
      expect(plan, `${name}: ${field}`).toContain(`'${field}'`)
    }
    for (const schema of ['prepareWorkspace_parameter_0$schema', 'prepareWorkspace_parameter_0_strict$schema']) {
      expect(block(source, schema), `${name}: allowIncomplete`).toContain("'allowIncomplete'")
    }
  }
  const select = remoteClient.methods['loom/inspectWorkspacePlan'].input({ strict: true }).create()
  expect(select.parse({ request: { versionId: 'v1', lockId: 'lock1' } })).toEqual({ request: { versionId: 'v1', lockId: 'lock1' } })
  const prepare = remoteClient.methods['loom/prepareWorkspace'].input({ strict: true }).create()
  const partial = { auto: { parentPath: '/work', name: 'demo' }, versionId: 'v1', lockId: 'lock1', allowIncomplete: true }
  expect(prepare.parse({ request: partial })).toEqual({ request: partial })
})

it('keeps the dev-flow task fields and stage action in generated schemas', () => {
  for (const name of ['typert.host.js', 'typert.remote-client.js']) {
    const source = artifact(name)
    for (const field of ['flow', 'flowState', 'artifacts', 'devPolicy', 'currentRunId', 'runs']) {
      expect(source, `${name}: ${field}`).toContain(`'${field}'`)
    }
    expect(source, name).toContain('stageAction')
    expect(source, name).toContain('loomDevProfiles')
  }
  const stageAction = remoteClient.methods['loom/stageAction']
  expect(stageAction).toBeDefined()
  const parse = stageAction.input({ strict: true }).create()
  expect(parse.parse({ request: { taskId: 't1', action: 'approve' } }))
    .toEqual({ request: { taskId: 't1', action: 'approve' } })
})
