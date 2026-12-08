import { describe, expect, it } from 'vitest'
import type {
  ControlledApiDefinition,
  ExtensionCapability,
  LoomExtensionContext,
} from '../src/api/extensions.ts'
import { createRequirementExtension, REQUIREMENT_GATE_CHECKS } from '../src/host/extensions/requirement.ts'
import { checkRequirement, parseCheckInput, parseSubmitInput } from '../src/host/extensions/requirement-parse.ts'

const completeSpec = [
  '## 目标',
  '让用户完成结算。',
  '',
  '## 边界',
  '不做什么：不做退款。',
  '',
  '## 验收标准',
  '- 用户可以提交订单',
  '- 订单状态可查询',
].join('\n')

describe('built-in requirement stage', () => {
  it('declares the static gate checks and three controlled APIs', () => {
    const registered: string[] = []
    const definition = createRequirementExtension()
    expect(definition.gateChecks?.map((check) => check.id)).toEqual(['verifiable', 'scope', 'acceptance'])
    expect(definition.gateChecks).toEqual(REQUIREMENT_GATE_CHECKS)
    const context: LoomExtensionContext<Record<string, never>> = {
      extensionId: definition.id,
      config: {},
      registerCapability: (_capability: ExtensionCapability) => () => {},
      registerControlledApi<Input, Output>(api: ControlledApiDefinition<Input, Output>) {
        registered.push(api.method)
        return () => {}
      },
    }
    definition.activate(context)
    expect(registered).toEqual(['requirement.submit', 'requirement.list', 'requirement.check'])
  })

  it('rejects unknown fields, empty content and oversized content at the boundary', () => {
    expect(() => parseSubmitInput({ content: 'x', extra: true })).toThrow(/unknown/u)
    expect(() => parseSubmitInput({ content: '   ' })).toThrow(/required/u)
    expect(() => parseSubmitInput({ content: 'x'.repeat(70_000) })).toThrow(/too long/u)
    expect(() => parseCheckInput({ content: 1 })).toThrow(/invalid/u)
    expect(parseCheckInput({})).toEqual({})
    expect(parseCheckInput(undefined)).toEqual({})
  })

  it('passes a complete spec and reports each missing element', () => {
    expect(checkRequirement(completeSpec)).toEqual({ ok: true, failures: [] })
    expect(checkRequirement('')).toMatchObject({ ok: false, failures: [{ id: 'empty' }] })
    const missing = checkRequirement('## 目标\n让用户完成结算。')
    expect(missing.ok).toBe(false)
    expect(missing.failures.map((failure) => failure.id)).toEqual(['verifiable', 'scope', 'acceptance'])
  })
})
