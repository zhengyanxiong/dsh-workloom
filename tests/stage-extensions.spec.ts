import { describe, expect, it } from 'vitest'
import type {
  ControlledApiDefinition,
  ExtensionCapability,
  LoomExtensionContext,
} from '../src/api/extensions.ts'
import { ADDITIONAL_STAGE_IDS, createAdditionalStageExtensions } from '../src/host/extensions/stages.ts'
import { checkStagePolicy } from '../src/host/extensions/stage-extension.ts'
import { BACKEND_STANDARD_PROFILE } from '../src/host/extensions/backend-standard-profile.ts'
import { BUILTIN_DEV_PROFILE, SHIPPED_DEV_PROFILES } from '../src/host/extensions/stage-policy-defaults.ts'
import { SECTION_EVIDENCE } from '../src/host/extensions/section-evidence.ts'

const designPolicy = BACKEND_STANDARD_PROFILE.stages['design']
if (designPolicy === undefined) throw new Error('design policy missing')

describe('built-in additional stages', () => {
  it('registers design, code, test, accept and delivery with their APIs', () => {
    const definitions = createAdditionalStageExtensions()
    expect(definitions.map(definition => String(definition.id))).toEqual([...ADDITIONAL_STAGE_IDS])
    for (const [index, stageId] of ADDITIONAL_STAGE_IDS.entries()) {
      const definition = definitions[index]
      if (definition === undefined) throw new Error(`missing definition for ${stageId}`)
      const registered: string[] = []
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
      expect(registered).toEqual([`${stageId}.submit`, `${stageId}.list`, `${stageId}.check`])
    }
  })

  it('checks the resolved policy output contract', () => {
    expect(checkStagePolicy('design', '', designPolicy)).toMatchObject({ ok: false, failures: [{ id: 'empty' }] })
    const complete = [
      '## 影响点', '- 模块 A',
      '## 方案与备选', '方案 A / 方案 B',
      '## 决策', '选择方案 A',
      '## 接口与数据流', '接口 X',
      '## 风险与回滚', '回滚步骤',
      '## 测试策略', '覆盖主路径',
    ].join('\n')
    expect(checkStagePolicy('design', complete, designPolicy)).toEqual({ ok: true, failures: [] })
    const missing = checkStagePolicy('design', '## 影响点\n- 模块 A', designPolicy)
    expect(missing.failures.map(failure => failure.id)).toEqual([
      'alternatives', 'decisions', 'interfaces', 'risks', 'testStrategy',
    ])
  })

  it('accepts a required heading with trailing text', () => {
    const content = [
      '## 影响点：补充说明', '- 模块 A',
      '## 方案与备选：补充说明', '方案 A / 方案 B',
      '## 决策：补充说明', '选择方案 A',
      '## 接口与数据流：补充说明', '接口 X',
      '## 风险与回滚：补充说明', '回滚步骤',
      '## 测试策略：补充说明', '覆盖主路径',
    ].join('\n')
    expect(checkStagePolicy('design', content, designPolicy)).toEqual({ ok: true, failures: [] })
  })

  it('keeps every evidence rule aligned with a shipped output id', () => {
    for (const [stageId, rules] of Object.entries(SECTION_EVIDENCE)) {
      const ids = SHIPPED_DEV_PROFILES.flatMap(profile =>
        (profile.stages[stageId]?.playbook.outputs ?? []).map(output => output.id))
      for (const outputId of Object.keys(rules)) {
        expect(ids, `${stageId}.${outputId}`).toContain(outputId)
      }
    }
  })

  it('ships every dev-flow stage in the baseline profile', () => {
    for (const stageId of ['requirement', 'design', 'code', 'test', 'accept', 'delivery']) {
      expect(BUILTIN_DEV_PROFILE.stages[stageId], stageId).toBeDefined()
    }
  })
})
