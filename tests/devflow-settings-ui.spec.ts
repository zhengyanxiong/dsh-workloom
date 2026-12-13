import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { DevFlowPersona, DevFlowVariant } from '../src/api/devflow-config.ts'
import { LoomDevFlowVariantList } from '../src/client/features/settings/LoomDevFlowVariantList.tsx'
import { LoomDevFlowVariantDetail } from '../src/client/features/settings/LoomDevFlowVariantDetail.tsx'
import { DEV_FLOW_STAGE_IDS } from '../src/client/features/devflow/index.ts'
import { en, type LoomKey } from '../src/client/shared/locales.ts'

const t = (key: LoomKey) => en[key]

const persona: DevFlowPersona = {
  prefix: 'You are a backend engineer.',
  suffix: 'Keep answers short.',
  complete: false,
  includeRuntimeContext: true,
}

const stages = DEV_FLOW_STAGE_IDS.map(extensionId => ({ extensionId, gate: 'human' as const }))

function variant(overrides: Partial<DevFlowVariant> = {}): DevFlowVariant {
  return {
    presetId: 'dev-flow-backend',
    rowId: 'preset-dev-flow-backend',
    name: 'Backend flow',
    description: 'Backend contract-first flow.',
    isDefault: true,
    persona,
    revision: 'rev-1',
    editable: true,
    revisions: [
      { revision: 'rev-1', savedAt: '2026-12-09T06:00:00.000Z', persona },
      { revision: 'rev-0', savedAt: '2026-12-08T06:00:00.000Z', persona: { ...persona, prefix: 'older' } },
    ],
    ...overrides,
  }
}

describe('dev-flow settings UI', () => {
  it('renders variant cards with defaults, open and make-default actions', () => {
    const html = renderToStaticMarkup(createElement(LoomDevFlowVariantList, {
      t,
      variants: [variant(), variant({ presetId: 'dev-flow-standard', rowId: 'row-2', name: 'Standard', isDefault: false })],
      defaultId: 'dev-flow-backend',
      blockedExtensions: { 'dev-flow-backend': ['requirement'] },
      onOpen: () => undefined,
      onMakeDefault: () => undefined,
    }))
    expect(html).toContain('Backend flow')
    expect(html).toContain('dev-flow-backend')
    expect(html).toContain(en['settings.devFlowRegistryDefault'])
    expect(html).toContain(en['settings.devFlowLocalDefault'])
    expect(html).toContain(en['settings.devFlowMakeDefault'])
    expect(html).toContain(en['settings.devFlowOpenHint'])
    expect(html).toContain(en['settings.devFlowExtensionBlockedCount'].replace('{count}', '1'))
  })

  it('renders the persona fields, switches and revision timeline', () => {
    const html = renderToStaticMarkup(createElement(LoomDevFlowVariantDetail, {
      t,
      variant: variant(),
      draft: persona,
      saving: false,
      isLocalDefault: true,
      stages,
      disabledExtensions: new Set<string>(),
      onStagesChange: () => undefined,
      onResetStages: () => undefined,
      onBack: () => undefined,
      onDraftChange: () => undefined,
      onSave: () => undefined,
      onReload: () => undefined,
      onRollback: () => undefined,
    }))
    expect(html).toContain(en['settings.devFlowBackToList'])
    expect(html).toContain(en['settings.devFlowVariantTabs'])
    expect(html).toContain(en['settings.devFlowOrchestration'])
    expect(html).toContain(en['settings.devFlowPersonaSection'])
    expect(html).toContain(en['settings.devFlowPromptPolicy'])
    expect(html).toContain(en['settings.devFlowPrefix'])
    expect(html).toContain('You are a backend engineer.')
    expect(html).toContain('Keep answers short.')
    expect(html).toContain(en['settings.devFlowComplete'])
    expect(html).toContain(en['settings.devFlowRuntimeContext'])
    expect(html).toContain('rev-1')
    expect(html).toContain(en['settings.devFlowCurrent'])
    expect(html).toContain(en['settings.devFlowRestore'])
  })

  it('disables editing when the Host cannot inspect the persona', () => {
    const html = renderToStaticMarkup(createElement(LoomDevFlowVariantDetail, {
      t,
      variant: variant({ editable: false, persona: undefined, revision: undefined }),
      draft: persona,
      saving: false,
      isLocalDefault: false,
      stages,
      disabledExtensions: new Set<string>(),
      onStagesChange: () => undefined,
      onResetStages: () => undefined,
      onBack: () => undefined,
      onDraftChange: () => undefined,
      onSave: () => undefined,
      onReload: () => undefined,
      onRollback: () => undefined,
    }))
    expect(html).toContain('disabled')
    expect(html).toContain(en['settings.devFlowPersonaUnavailable'])
  })

  it('explains an unavailable persona when the Host cannot inspect it', () => {
    const html = renderToStaticMarkup(createElement(LoomDevFlowVariantDetail, {
      t,
      variant: variant({ editable: false, persona: undefined, revision: undefined }),
      draft: undefined,
      saving: false,
      isLocalDefault: false,
      stages,
      disabledExtensions: new Set<string>(),
      onStagesChange: () => undefined,
      onResetStages: () => undefined,
      onBack: () => undefined,
      onDraftChange: () => undefined,
      onSave: () => undefined,
      onReload: () => undefined,
      onRollback: () => undefined,
    }))
    expect(html).toContain(en['settings.devFlowPersonaUnavailable'])
  })

  it('asks for a variant before showing persona fields', () => {
    const html = renderToStaticMarkup(createElement(LoomDevFlowVariantDetail, {
      t,
      variant: undefined,
      draft: undefined,
      saving: false,
      isLocalDefault: false,
      stages,
      disabledExtensions: new Set<string>(),
      onStagesChange: () => undefined,
      onResetStages: () => undefined,
      onBack: () => undefined,
      onDraftChange: () => undefined,
      onSave: () => undefined,
      onReload: () => undefined,
      onRollback: () => undefined,
    }))
    expect(html).toContain(en['settings.devFlowVariantPick'])
  })

})
