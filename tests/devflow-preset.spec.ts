import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8')

describe('built-in dev-flow preset', () => {
  it('declares the standard preset with the stage skill and tools', () => {
    const preset = read('../presets/dev-flow-standard.patch.yml')
    expect(preset).toContain('id: dev-flow-standard')
    expect(preset).toContain('id: skill-filesystem')
    expect(preset).toContain('id: tool-skill')
    expect(preset).toContain("resolve('dsh-workloom/package.json')")
    // Built-in stages register from Host code, not from a preset plugin row.
    expect(preset).not.toContain('@loom/ext-requirement')
    // Required composition choices in the current DSH tool schemas.
    expect(preset).toContain('sampleOverCapGlobResults: false')
    expect(preset).toContain('allowParallelInProgress: true')
  })

  it('mounts the context-compaction group in every dev-flow preset', () => {
    // dsh-web-app disables the host-plane compaction rows and makes each preset
    // own its backend, so a preset without this group has no automatic
    // condensation, no overflow recovery and no /compact.
    for (const name of ['standard', 'backend', 'frontend'] as const) {
      const preset = read(`../presets/dev-flow-${name}.patch.yml`)
      expect(preset).toContain('id: compaction-basic')
      expect(preset).toContain('id: command-compact')
      expect(preset).toContain('id: tool-result-pruner')
      expect(preset).toContain('isolate:\n              compaction: true')
    }
  })

  it('ships backend and frontend variants with distinct personas', () => {
    for (const [id, marker] of [['backend', 'backend engineer'], ['frontend', 'frontend engineer']] as const) {
      const preset = read(`../presets/dev-flow-${id}.patch.yml`)
      expect(preset).toContain(`id: dev-flow-${id}`)
      expect(preset).toContain(marker)
      expect(preset).toContain('id: persona')
      expect(preset).toContain('id: skill-filesystem')
    }
  })

  it('registers every variant in the bundle patch list', () => {
    const manifest = JSON.parse(read('../package.json')) as { dsh: { bundle: { patch: string[] } } }
    expect(manifest.dsh.bundle.patch).toEqual([
      './cordis.patch.yml',
      './presets/dev-flow-standard.patch.yml',
      './presets/dev-flow-backend.patch.yml',
      './presets/dev-flow-frontend.patch.yml',
    ])
  })

  it('ships the requirement-author skill with a discoverable name', () => {
    const skill = read('../skills/requirement-author/SKILL.md')
    expect(skill).toMatch(/^---\nname: requirement-author\ndescription: .+\n---/u)
    expect(skill).toContain('requirement.submit')
    expect(skill).toContain('loom_request_review')
  })
})

describe('built-in stage author skill', () => {
  it('documents all five stage APIs and required sections', () => {
    const skill = read('../skills/dev-flow-stage-author/SKILL.md')
    expect(skill).toMatch(/^---\nname: dev-flow-stage-author\ndescription: .+\n---/u)
    for (const stage of ['design', 'code', 'test', 'accept', 'delivery']) {
      expect(skill).toContain(`${stage}.submit`)
    }
    expect(skill).toContain('ouroboros.create-run')
    expect(skill).toContain('loom_request_review')
    // The Agent must be able to call Ouroboros without reading the Workloom
    // source: exact payloads plus a runtime inventory tool.
    expect(skill).toContain('"caseName"')
    expect(skill).toContain('"runId"')
    expect(skill).toContain('loom_list_extensions')
    expect(skill).toContain('test.check')
    // The closed loop through Loom, including the project rule that caused a
    // case for auth_service to land under `default`.
    for (const method of ['ouroboros.list-environments', 'ouroboros.list-modules', 'ouroboros.lint-case', 'ouroboros.create-case']) {
      expect(skill).toContain(method)
    }
    expect(skill).toContain('"envId"')
    expect(skill).toContain('cannot silently land in `default`')
  })
})
