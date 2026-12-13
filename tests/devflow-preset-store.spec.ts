import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { DevFlowPersona } from '../src/api/devflow-config.ts'
import {
  DevFlowPresetError,
  DevFlowPresetStore,
  parseDevFlowPersona,
  type ConfigEditorEntry,
  type ConfigEditorPort,
  type PresetRegistryPort,
} from '../src/host/service/devflow-preset-store.ts'

const PRESET_PLUGIN = '@deepseek-ai/dsh-agent-preset'
const PERSONA_PLUGIN = '@deepseek-ai/dsh-persona'

const persona: DevFlowPersona = {
  prefix: 'You are a backend engineer.\nFollow the stage skill.',
  suffix: '',
  complete: false,
  includeRuntimeContext: true,
}

function presetConfig(id: string, order: number, text: string): Record<string, unknown> {
  return {
    id,
    name: id,
    description: `${id} description`,
    order,
    plugins: [
      { id: 'persona', name: PERSONA_PLUGIN, config: { prefix: text, suffix: '', complete: false, includeRuntimeContext: true } },
      { id: 'tool-fs', name: '@deepseek-ai/dsh-tool-fs' },
    ],
  }
}

interface FakeEntry {
  options: { id: string; name: string; config: Record<string, unknown> }
}

function fakeEditor(): ConfigEditorPort & { entries: () => FakeEntry[]; writes: number } {
  const rows: FakeEntry[] = [
    { options: { id: 'preset-dev-flow-standard', name: PRESET_PLUGIN, config: presetConfig('dev-flow-standard', 10, 'standard') } },
    { options: { id: 'preset-dev-flow-backend', name: PRESET_PLUGIN, config: presetConfig('dev-flow-backend', 20, 'backend') } },
    { options: { id: 'unrelated', name: '@deepseek-ai/dsh-agent-preset', config: { id: 'standard', plugins: [] } } },
  ]
  const editor = {
    writes: 0,
    entries: () => rows,
    async edit(target: ConfigEditorEntry, change: (current: Record<string, unknown>, inherited: Record<string, unknown>) => Record<string, unknown>): Promise<void> {
      editor.writes += 1
      const row = rows.find(candidate => candidate.options.id === target.options.id)
      if (row === undefined) throw new Error('entry disappeared')
      row.options.config = change(structuredClone(row.options.config), {})
    },
  }
  return editor
}

function fakeRegistry(): PresetRegistryPort {
  return {
    defaultId: 'dev-flow-standard',
    async list() {
      return [
        { id: 'dev-flow-standard', name: 'Standard', description: 'standard description' },
        { id: 'dev-flow-backend', name: 'Backend' },
        { id: 'standard', name: 'Native standard' },
      ]
    },
  }
}

const roots: string[] = []

async function historyFile(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'loom-devflow-'))
  roots.push(root)
  return join(root, 'revisions.json')
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('dev-flow persona validation', () => {
  it('accepts template variables and preserves authored text', () => {
    const parsed = parseDevFlowPersona({ ...persona, prefix: 'You are {{model}}.\nFollow {{stage_rule}}.' })
    expect(parsed.prefix).toBe('You are {{model}}.\nFollow {{stage_rule}}.')
  })

  it('rejects empty, oversized and malformed templates', () => {
    expect(() => parseDevFlowPersona({ ...persona, prefix: '   ' })).toThrow(DevFlowPresetError)
    expect(() => parseDevFlowPersona({ ...persona, prefix: 'x'.repeat(20_001) })).toThrow(DevFlowPresetError)
    expect(() => parseDevFlowPersona({ ...persona, prefix: 'bad {{Model}}' })).toThrow(DevFlowPresetError)
    expect(() => parseDevFlowPersona({ ...persona, prefix: 'bad {{model}' })).not.toThrow()
    expect(() => parseDevFlowPersona({ ...persona, prefix: 'bad {{model} }}' })).toThrow(DevFlowPresetError)
    expect(() => parseDevFlowPersona({ ...persona, suffix: undefined as unknown as string })).toThrow(DevFlowPresetError)
  })
})

describe('dev-flow preset store', () => {
  it('lists only dev-flow variants, with metadata and revisions', async () => {
    const store = new DevFlowPresetStore(() => fakeEditor(), () => fakeRegistry(), await historyFile())
    const view = await store.view()
    expect(view.writable).toBe(true)
    expect(view.variants.map(variant => variant.presetId)).toEqual(['dev-flow-standard', 'dev-flow-backend'])
    expect(view.variants[0]).toMatchObject({
      presetId: 'dev-flow-standard',
      rowId: 'preset-dev-flow-standard',
      name: 'Standard',
      isDefault: true,
      editable: true,
      persona: { prefix: 'standard' },
    })
    expect(view.variants[1]?.name).toBe('Backend')
    expect(view.variants[1]?.isDefault).toBe(false)
  })

  it('stays read-only when the profile config editor is absent', async () => {
    const store = new DevFlowPresetStore(() => undefined, () => fakeRegistry(), await historyFile())
    const view = await store.view()
    expect(view.writable).toBe(false)
    expect(view.variants.map(variant => variant.presetId)).toEqual(['dev-flow-standard', 'dev-flow-backend'])
    expect(view.variants.every(variant => !variant.editable)).toBe(true)
    await expect(store.save({ presetId: 'dev-flow-standard', expectedRevision: 'x', persona })).rejects.toMatchObject({
      code: 'devflow_preset_readonly',
    })
  })

  it('saves a persona, preserves sibling plugins and records the revision', async () => {
    const editor = fakeEditor()
    const file = await historyFile()
    const store = new DevFlowPresetStore(() => editor, () => fakeRegistry(), file)
    const before = await store.view()
    const target = before.variants[0]
    if (target?.revision === undefined) throw new Error('missing revision')
    const result = await store.save({ presetId: 'dev-flow-standard', expectedRevision: target.revision, persona })
    expect(editor.writes).toBe(1)
    expect(result.variant.persona).toMatchObject({ prefix: persona.prefix })
    expect(result.variant.revision).not.toBe(target.revision)
    expect(result.variant.revisions[0]).toMatchObject({ revision: result.revision, persona })
    expect(result.variant.revisions[1]?.revision).toBe(target.revision)
    const saved = JSON.parse(await readFile(file, 'utf8')) as { presets: Record<string, unknown[]> }
    expect(saved.presets['dev-flow-standard']).toHaveLength(2)
    expect((await stat(file)).mode & 0o777).toBe(0o600)
    const plugins = (editor.entries()[0]?.options.config.plugins ?? []) as { id: string; config?: unknown }[]
    expect(plugins.map(plugin => plugin.id)).toEqual(['persona', 'tool-fs'])
    expect(plugins[0]?.config).toEqual(persona)
  })

  it('rejects a stale revision without writing', async () => {
    const editor = fakeEditor()
    const store = new DevFlowPresetStore(() => editor, () => fakeRegistry(), await historyFile())
    await expect(store.save({ presetId: 'dev-flow-standard', expectedRevision: 'stale', persona })).rejects.toMatchObject({
      code: 'devflow_revision_conflict',
    })
    expect(editor.writes).toBe(0)
  })

  it('rolls back to a recorded revision', async () => {
    const editor = fakeEditor()
    const store = new DevFlowPresetStore(() => editor, () => fakeRegistry(), await historyFile())
    const first = await store.view()
    const original = first.variants[0]
    if (original?.revision === undefined) throw new Error('missing revision')
    const saved = await store.save({ presetId: 'dev-flow-standard', expectedRevision: original.revision, persona })
    const changed = { ...persona, prefix: 'changed persona' }
    const second = await store.save({ presetId: 'dev-flow-standard', expectedRevision: saved.revision, persona: changed })
    const rolled = await store.rollback({
      presetId: 'dev-flow-standard',
      expectedRevision: second.revision,
      revision: saved.revision,
    })
    expect(rolled.variant.persona).toMatchObject({ prefix: persona.prefix })
    expect(rolled.previousRevision).toBe(second.revision)
  })

  it('rejects an unknown preset and an unknown rollback revision', async () => {
    const store = new DevFlowPresetStore(() => fakeEditor(), () => fakeRegistry(), await historyFile())
    await expect(store.save({ presetId: 'dev-flow-missing', expectedRevision: 'x', persona })).rejects.toMatchObject({
      code: 'devflow_preset_missing',
    })
    await expect(store.rollback({
      presetId: 'dev-flow-standard',
      expectedRevision: 'x',
      revision: 'missing',
    })).rejects.toMatchObject({ code: 'devflow_revision_conflict' })
  })
})
