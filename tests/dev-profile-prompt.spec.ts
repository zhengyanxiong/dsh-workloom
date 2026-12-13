import { describe, expect, it } from 'vitest'
import type { StagePolicy } from '../src/api/dev-profile.ts'
import { formatStagePolicyPrompt, STAGE_PROMPT_MAX_CHARS } from '../src/shared/dev-profile-prompt.ts'

function policy(overrides: Partial<StagePolicy> = {}): StagePolicy {
  return {
    playbook: {
      extensionId: 'code',
      goal: '完成可验证的改动',
      instructions: '先读代码，再改。',
      doneCriteria: ['有聚焦测试'],
      outputs: [{ id: 'change', label: '改动', required: true, description: '列出改动文件' }],
    },
    checks: [{ id: 'tests', label: '有测试' }],
    requiredInputs: ['设计文档'],
    commands: { test: 'pnpm test' },
    references: ['AGENTS.md'],
    examples: ['.loom/examples/pr.md'],
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

describe('stage policy prompt', () => {
  it('renders only the current stage brief', () => {
    const prompt = formatStagePolicyPrompt('code', policy())
    expect(prompt.text).toContain('当前阶段：code')
    expect(prompt.text).toContain('完成可验证的改动')
    expect(prompt.text).toContain('## 改动')
    expect(prompt.text).toContain('test: pnpm test')
    expect(prompt.text).toContain('AGENTS.md')
    expect(prompt.text).toContain('code.submit')
    expect(prompt.budget.trimmed).toBe(false)
    expect(prompt.text).not.toContain('当前阶段：design')
  })

  it('injects project commands only for the stage whose check runs them', () => {
    const design = formatStagePolicyPrompt('design', policy())
    expect(design.text).not.toContain('项目命令')
    expect(design.text).not.toContain('test: pnpm test')
    expect(formatStagePolicyPrompt('code', policy()).text).toContain('test: pnpm test')
  })

  it('trims references and instructions before exceeding the budget', () => {
    const prompt = formatStagePolicyPrompt('code', policy({
      playbook: {
        extensionId: 'code',
        goal: '完成可验证的改动',
        instructions: '细节'.repeat(4_000),
        doneCriteria: ['有聚焦测试'],
        outputs: [{ id: 'change', label: '改动', required: true, description: '列出改动文件' }],
      },
      references: ['a.md', 'b.md', 'c.md', 'd.md', 'e.md'],
    }), 1_000)
    expect(prompt.text.length).toBeLessThanOrEqual(1_000)
    expect(prompt.budget.trimmed).toBe(true)
    expect(prompt.budget.trimmedParts).toContain('references')
    expect(prompt.budget.trimmedParts).toContain('instructions')
  })

  it('stays under the default budget even when every field is at its limit', () => {
    const prompt = formatStagePolicyPrompt('test', policy({
      playbook: {
        extensionId: 'test',
        goal: '目标'.repeat(200),
        instructions: '做法'.repeat(2_000),
        doneCriteria: Array.from({ length: 10 }, () => '标准'.repeat(100)),
        outputs: Array.from({ length: 8 }, (_, index) => ({
          id: `o${String(index)}`,
          label: `章节${String(index)}`,
          required: true,
          description: '说明'.repeat(150),
        })),
      },
    }))
    expect(prompt.text.length).toBeLessThanOrEqual(STAGE_PROMPT_MAX_CHARS)
    expect(prompt.budget.estimatedTokens).toBeGreaterThan(0)
  })
})
