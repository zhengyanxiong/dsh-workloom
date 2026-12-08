import { describe, expect, it } from 'vitest'
import type {
  ControlledApiDefinition,
  ExtensionCapability,
  LoomExtensionContext,
} from '../src/api/extensions.ts'
import { ADDITIONAL_STAGE_SPECS, createAdditionalStageExtensions } from '../src/host/extensions/stages.ts'
import { checkStageSections } from '../src/host/extensions/stage-extension.ts'

describe('built-in additional stages', () => {
  it('registers design, code, test, accept and delivery with gate checks and APIs', () => {
    const definitions = createAdditionalStageExtensions()
    expect(definitions.map((definition) => String(definition.id))).toEqual([
      'design', 'code', 'test', 'accept', 'delivery',
    ])
    for (const [index, spec] of ADDITIONAL_STAGE_SPECS.entries()) {
      const definition = definitions[index]
      if (definition === undefined) throw new Error(`missing definition for ${spec.id}`)
      expect(definition.gateChecks?.length).toBeGreaterThan(0)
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
      expect(registered).toEqual([`${spec.id}.submit`, `${spec.id}.list`, `${spec.id}.check`])
    }
  })

  it('checks required sections and reports every missing one', () => {
    const design = ADDITIONAL_STAGE_SPECS.find((spec) => spec.id === 'design')
    if (design === undefined) throw new Error('design stage missing')
    expect(checkStageSections('', design.sections)).toMatchObject({ ok: false, failures: [{ id: 'empty' }] })
    const complete = [
      '## 决策', 'ADR',
      '## 备选方案', 'A/B',
      '## 接口与边界', '接口',
      '## 风险与回滚', '回滚',
    ].join('\n')
    expect(checkStageSections(complete, design.sections)).toEqual({ ok: true, failures: [] })
    const missing = checkStageSections('## 决策\n内容', design.sections)
    expect(missing.failures.map((failure) => failure.id)).toEqual(['alternatives', 'interfaces', 'risks'])
  })

  it('accepts a required heading with trailing text', () => {
    const design = ADDITIONAL_STAGE_SPECS.find((spec) => spec.id === 'design')
    if (design === undefined) throw new Error('design stage missing')
    const content = [
      '## 决策：补充说明', 'ADR',
      '## 备选方案：补充说明', 'A/B',
      '## 接口与边界：补充说明', '接口',
      '## 风险与回滚：补充说明', '回滚',
    ].join('\n')
    expect(checkStageSections(content, design.sections)).toEqual({ ok: true, failures: [] })
  })
})
