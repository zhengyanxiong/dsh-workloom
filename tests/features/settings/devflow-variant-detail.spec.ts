/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, expect, it } from 'vitest'
import type { DevFlowPersona, DevFlowVariant } from '../../../src/api/devflow-config.ts'
import { LoomDevFlowVariantDetail } from '../../../src/client/features/settings/LoomDevFlowVariantDetail.tsx'
import { DEV_FLOW_STAGE_IDS } from '../../../src/client/features/devflow/index.ts'
import { en, type LoomKey } from '../../../src/client/shared/locales.ts'

const t = (key: LoomKey) => en[key]
let root: Root | undefined
let container: HTMLDivElement | undefined

afterEach(async () => {
  await act(async () => { root?.unmount() })
  container?.remove()
  root = undefined
  container = undefined
})

const persona: DevFlowPersona = { prefix: 'You are a backend engineer.', suffix: '', complete: false, includeRuntimeContext: true }
const variant: DevFlowVariant = {
  presetId: 'dev-flow-backend',
  rowId: 'preset-dev-flow-backend',
  name: 'Backend flow',
  isDefault: false,
  persona,
  revision: 'rev-1',
  editable: true,
  revisions: [],
}

it('switches between the persona and orchestration tabs of one variant', async () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  let resets = 0
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => {
    root?.render(createElement(LoomDevFlowVariantDetail, {
      t,
      variant,
      draft: persona,
      saving: false,
      isLocalDefault: false,
      stages: DEV_FLOW_STAGE_IDS.map(extensionId => ({ extensionId, gate: 'human' as const })),
      disabledExtensions: new Set(['design']),
      onBack: () => undefined,
      onDraftChange: () => undefined,
      onSave: () => undefined,
      onReload: () => undefined,
      onRollback: () => undefined,
      onStagesChange: () => undefined,
      onResetStages: () => { resets += 1 },
    }))
  })
  expect(container.textContent).toContain('You are a backend engineer.')
  const flowTab = [...container.querySelectorAll('button')].find(button => button.textContent === en['settings.devFlowOrchestration'])
  expect(flowTab).toBeDefined()
  await act(async () => { flowTab?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
  expect(container.textContent).toContain(en['stage.product.requirement'])
  expect(container.textContent).toContain(en['task.flowCount'].replace('{count}', '6'))
  expect(container.textContent).toContain(en['settings.devFlowExtensionBlockedHint'].replace('{names}', 'design'))
  expect(container.textContent).not.toContain('You are a backend engineer.')
  const reset = [...container.querySelectorAll('button')].find(button => button.textContent === en['settings.devFlowFlowReset'])
  await act(async () => { reset?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
  expect(resets).toBe(1)
  const roleTab = [...container.querySelectorAll('button')].find(button => button.textContent === en['settings.devFlowPersonaSection'])
  await act(async () => { roleTab?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
  expect(container.textContent).toContain('You are a backend engineer.')
})
