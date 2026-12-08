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
  })

  it('ships the requirement-author skill with a discoverable name', () => {
    const skill = read('../skills/requirement-author/SKILL.md')
    expect(skill).toMatch(/^---\nname: requirement-author\ndescription: .+\n---/u)
    expect(skill).toContain('requirement.submit')
    expect(skill).toContain('loom_request_review')
  })
})
