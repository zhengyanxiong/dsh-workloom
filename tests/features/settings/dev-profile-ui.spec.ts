import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { ProjectRecord, StagePolicy } from '../../../src/api/index.ts'
import type { LoomDevFlowPort } from '../../../src/ports/loom-host.ts'
import { LoomDevProfileStageForm } from '../../../src/client/features/settings/LoomDevProfileStageForm.tsx'
import { LoomDevProfileBinding } from '../../../src/client/features/settings/LoomDevProfileBinding.tsx'
import { LoomDevProfilesSection } from '../../../src/client/features/settings/LoomDevProfilesSection.tsx'
import { LoomDevProfileBindingEditor } from '../../../src/client/features/settings/LoomDevProfileBindingEditor.tsx'
import { en, type LoomKey } from '../../../src/client/shared/locales.ts'

const t = (key: LoomKey) => en[key]

const port = {
  profiles: async () => ({ ok: true, value: [] }),
  profile: async () => ({ ok: true, value: undefined }),
  saveProfile: async () => ({ ok: true, value: undefined }),
  deleteProfile: async () => ({ ok: true, value: undefined }),
  restoreProfile: async () => ({ ok: true, value: undefined }),
  devBinding: async () => ({ ok: true, value: undefined }),
  saveDevBinding: async () => ({ ok: true, value: undefined }),
} as unknown as LoomDevFlowPort

const policy: StagePolicy = {
  playbook: {
    extensionId: 'code',
    goal: '完成可验证的改动',
    instructions: '先读代码。',
    doneCriteria: ['有聚焦测试'],
    outputs: [{ id: 'change', label: '改动', required: true, description: '列出改动文件' }],
  },
  checks: [{ id: 'tests', label: '有测试' }],
  requiredInputs: ['设计文档'],
  commands: { test: 'pnpm test' },
  ouroboros: { envId: 'env', casePrefix: 'case_', requireRealRun: true },
  references: ['AGENTS.md'],
  examples: [],
  updatedAt: '2026-01-01T00:00:00.000Z',
}

const project = { id: 'p1', config: { name: 'Shop' } } as unknown as ProjectRecord

describe('dev profile settings UI', () => {
  it('renders one stage policy form with its output, check and command fields', () => {
    const html = renderToStaticMarkup(createElement(LoomDevProfileStageForm, {
      t,
      policy,
      onChange: () => undefined,
    }))
    expect(html).toContain('完成可验证的改动')
    expect(html).toContain('改动')
    expect(html).toContain('有测试')
    expect(html).toContain('设计文档')
    expect(html).toContain('pnpm test')
    expect(html).toContain(en['settings.profileCommandsHint'])
    // Commands belong to the code stage; the Ouroboros opt-in does not.
    expect(html).not.toContain(en['settings.profileRequireRun'])
  })

  it('shows project commands only on the code stage and Ouroboros only on the test stage', () => {
    const stages: readonly [string, boolean, boolean][] = [
      ['requirement', false, false],
      ['code', true, false],
      ['test', false, true],
    ]
    for (const [stageId, commands, ouroboros] of stages) {
      const html = renderToStaticMarkup(createElement(LoomDevProfileStageForm, {
        t,
        policy: { ...policy, playbook: { ...policy.playbook, extensionId: stageId } },
        onChange: () => undefined,
      }))
      expect(html.includes(en['settings.profileCommands']), `${stageId} commands`).toBe(commands)
      expect(html.includes(en['settings.profileRequireRun']), `${stageId} ouroboros`).toBe(ouroboros)
    }
  })

  it('labels the section title, brief and required flag of an output', () => {
    const html = renderToStaticMarkup(createElement(LoomDevProfileStageForm, {
      t,
      policy,
      onChange: () => undefined,
    }))
    expect(html).toContain(en['settings.profileOutputTitle'])
    expect(html).toContain(en['settings.profileOutputDescription'])
    expect(html).toContain(en['settings.profileRequiredSection'])
    // The hint quotes field names, which React escapes in markup.
    expect(html).toContain('One section per row.')
    expect(html).toContain('列出改动文件')
  })

  it('renders the project picker and binding actions', () => {
    const html = renderToStaticMarkup(createElement(LoomDevProfileBinding, {
      t,
      devFlow: port,
      projects: [project],
      profiles: [],
      disabledExtensions: new Set(['test']),
    }))
    expect(html).toContain('Shop')
    expect(html).toContain(en['settings.profileBindingOverviewHint'])
    expect(html).toContain(en['settings.profileEditBinding'])
  })

  it('warns inside the binding editor when a stage extension is off', () => {
    const html = renderToStaticMarkup(createElement(LoomDevProfileBindingEditor, {
      t,
      devFlow: port,
      projectId: 'p1',
      projectName: 'Shop',
      profiles: [],
      disabledExtensions: new Set(['test']),
      onBack: () => undefined,
      onChanged: () => undefined,
    }))
    expect(html).toContain('Shop')
    expect(html).toContain(en['settings.profileBackToBindings'])
    expect(html).toContain(en['settings.profileExtensionBlockedHint'].replace('{names}', 'Test'))
  })

  it('renders the profile library shell', () => {
    const html = renderToStaticMarkup(createElement(LoomDevProfilesSection, {
      t,
      devFlow: port,
      projects: [project],
      extensionCatalog: {},
      listExtensions: async () => ({ ok: true, value: [] }),
    }))
    expect(html).not.toContain(en['settings.devProfiles'])
    expect(html).toContain(en['settings.profileLibrary'])
    expect(html).toContain(en['settings.profileBindings'])
    expect(html).toContain(en['settings.profileNew'])
  })
})
