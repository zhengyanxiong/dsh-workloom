/** @vitest-environment jsdom */
/**
 * The Ouroboros panel configures connection credentials only. Environments are
 * resolved per case project at run time, so neither an environment field nor an
 * environment list belongs here.
 */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, expect, it } from 'vitest'
import type { OuroborosConfigView } from 'dsh-workloom/types'
import { LoomOuroborosSection } from '../../../src/client/features/settings/LoomOuroborosSection.tsx'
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

const config: OuroborosConfigView = {
  baseUrl: 'http://127.0.0.1:8000/api/v1',
  envId: 'self_local',
  username: 'admin',
  passwordEnv: 'OURO_MASTER_PASSWORD',
  passwordSet: true,
  passwordSource: 'config',
  deadlineMs: 10000,
}

it('renders only the connection fields and no environment controls', async () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => {
    root?.render(createElement(LoomOuroborosSection, {
      t,
      load: async () => ({ ok: true, value: config }),
      save: async () => ({ ok: true, value: config }),
    }))
  })
  await act(async () => { await Promise.resolve() })
  const text = container.textContent ?? ''
  // Service URL, user, password and timeout only.
  expect(container.querySelectorAll('input')).toHaveLength(4)
  expect(text).toContain(en['settings.ouroborosBaseUrl'])
  expect(text).toContain(en['settings.ouroborosDeadline'])
  // No environment field, list or create button.
  expect(text).not.toContain(en['settings.ouroborosEnvId'])
  expect(text).not.toContain('Create environment')
  expect(text).not.toContain('创建环境')
})
