/** @vitest-environment jsdom */
/**
 * A project without an environment blocks every run of its cases, so the
 * Settings panel must say so instead of letting the failure surface only from a
 * failed run.
 */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import type { OuroborosConfigView, OuroborosInventory } from 'dsh-workloom/types'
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
  envId: 'oauth_auth_local',
  username: 'admin',
  passwordEnv: 'OURO_MASTER_PASSWORD',
  passwordSet: true,
  passwordSource: 'config',
  deadlineMs: 10000,
}

const inventory: OuroborosInventory = {
  projects: [
    { projectId: 'auth_service', name: '认证服务', environments: [] },
    { projectId: 'default', name: '默认项目', environments: [{ envId: 'oauth_auth_local', name: 'OAuth 认证服务本地', projectId: 'default', baseUrl: 'http://127.0.0.1:18090' }] },
  ],
}

it('warns about a project with no environment and lists the ones that have one', async () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => {
    root?.render(createElement(LoomOuroborosSection, {
      t,
      load: async () => ({ ok: true, value: config }),
      save: async () => ({ ok: true, value: config }),
      loadInventory: async () => ({ ok: true, value: inventory }),
    }))
  })
  await act(async () => { await Promise.resolve() })
  await act(async () => { await Promise.resolve() })
  const text = container.textContent ?? ''
  expect(text).toContain(en['settings.ouroborosEnvironments'])
  expect(text).toContain('auth_service')
  expect(text).toContain(en['settings.ouroborosNoEnvironment'])
  expect(text).toContain(en['settings.ouroborosEnvCount'].replace('{count}', '1'))
  expect(text).toContain('oauth_auth_local')
})

it('creates an environment for a project that has none', async () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  const create = vi.fn(async () => ({ ok: true, value: { envId: 'auth_service_local', name: '认证服务本地', projectId: 'auth_service', baseUrl: 'http://127.0.0.1:19000' } }))
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => {
    root?.render(createElement(LoomOuroborosSection, {
      t,
      load: async () => ({ ok: true, value: config }),
      save: async () => ({ ok: true, value: config }),
      loadInventory: async () => ({ ok: true, value: inventory }),
      createEnvironment: create,
    }))
  })
  await act(async () => { await Promise.resolve() })
  await act(async () => { await Promise.resolve() })
  const button = [...(container.querySelectorAll('button'))].find(candidate => candidate.textContent === en['settings.ouroborosCreateEnvironment'])
  expect(button).toBeDefined()
  await act(async () => { button?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
  const baseUrl = container.querySelector<HTMLInputElement>('input[placeholder="http://127.0.0.1:18090"]')
  expect(baseUrl).not.toBeNull()
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  await act(async () => {
    setValue?.call(baseUrl, 'http://127.0.0.1:19000')
    baseUrl?.dispatchEvent(new Event('input', { bubbles: true }))
  })
  const submit = [...(container.querySelectorAll('button'))].find(candidate => candidate.textContent === en['settings.ouroborosCreateEnvironmentSave'])
  await act(async () => { submit?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
  await act(async () => { await Promise.resolve() })
  expect(create).toHaveBeenCalledWith({
    projectId: 'auth_service',
    envId: 'auth_service_local',
    name: '认证服务本地',
    baseUrl: 'http://127.0.0.1:19000',
    stage: 'local',
  })
})
