import { describe, expect, it } from 'vitest'
import type {
  ControlledApiDefinition,
  ExtensionCapability,
  LoomExtensionContext,
} from '../src/api/extensions.ts'
import { createRequirementExtension } from '../src/host/extensions/requirement.ts'
import { parseCheckInput, parseSubmitInput } from '../src/host/extensions/artifact-input.ts'
import { checkStagePolicy } from '../src/host/extensions/stage-extension.ts'
import { BUILTIN_DEV_PROFILE } from '../src/host/extensions/stage-policy-defaults.ts'
import { BACKEND_STANDARD_PROFILE } from '../src/host/extensions/backend-standard-profile.ts'

const builtinRequirement = BUILTIN_DEV_PROFILE.stages['requirement']
const backendRequirement = BACKEND_STANDARD_PROFILE.stages['requirement']
if (builtinRequirement === undefined || backendRequirement === undefined) throw new Error('requirement policy missing')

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
  it('registers the three controlled APIs', () => {
    const registered: string[] = []
    const definition = createRequirementExtension()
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

  it('checks the shipped requirement policy and reports every missing output', () => {
    expect(checkStagePolicy('requirement', completeSpec, builtinRequirement)).toEqual({ ok: true, failures: [] })
    expect(checkStagePolicy('requirement', '', builtinRequirement)).toMatchObject({ ok: false, failures: [{ id: 'empty' }] })
    const missing = checkStagePolicy('requirement', '## 目标\n让用户完成结算。', builtinRequirement)
    expect(missing.ok).toBe(false)
    expect(missing.failures.map(failure => failure.id)).toEqual(['scope', 'acceptance'])
  })

  it('requires a checkable acceptance list item', () => {
    const noList = checkStagePolicy('requirement', [
      '## 目标', '让用户完成结算。',
      '## 边界', '不做退款。',
      '## 验收标准', '用户可以提交订单',
    ].join('\n'), builtinRequirement)
    expect(noList.failures.map(failure => failure.id)).toEqual(['acceptance'])
  })

  it('follows a project policy with a different output contract', () => {
    const missing = checkStagePolicy('requirement', completeSpec, backendRequirement)
    expect(missing.ok).toBe(false)
    expect(missing.failures.map(failure => failure.id)).toEqual([
      'background', 'scenarios', 'scope', 'assumptions', 'questions', 'designReady',
    ])
  })
})
