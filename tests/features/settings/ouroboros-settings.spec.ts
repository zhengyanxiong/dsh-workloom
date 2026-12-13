/** @vitest-environment jsdom */
/**
 * The connection form configures credentials only; runs resolve their
 * environment from the case project, so the panel offers creating one on demand
 * instead of listing or configuring environments.
 */
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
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

async function render(createEnvironment?: (request: unknown) => Promise<unknown>): Promise<void> {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () => {
    root?.render(createElement(LoomOuroborosSection, {
      t,
      load: async () => ({ ok: true, value: config }),
      save: async () => ({ ok: true, value: config }),
      ...(createEnvironment === undefined ? {} : { createEnvironment }),
    }))
  })
  await act(async () => { await Promise.resolve() })
}

function setInput(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  setter?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

it('configures the connection without an environment field', async () => {
  await render(async () => ({ ok: true as const, value: { envId: 'x', name: 'x', projectId: 'x', baseUrl: 'x' } }))
  const text = container?.textContent ?? ''
  // Credentials only; the environment is resolved per case project at run time.
  expect(text).not.toContain(en['settings.ouroborosEnvId'])
  expect(container?.querySelectorAll('input')).toHaveLength(4)
  expect(text).toContain(en['settings.ouroborosBaseUrl'])
  expect(text).toContain(en['settings.ouroborosCreateEnvironment'])
})

it('creates an environment on demand', async () => {
  const create = vi.fn(async (request: unknown) => ({
    ok: true as const,
    value: { envId: 'auth_service_local', name: '认证服务本地', projectId: 'auth_service', baseUrl: 'http://127.0.0.1:19000' },
  }))
  await render(create)
  const open = [...(container?.querySelectorAll('button') ?? [])].find(candidate => candidate.textContent === en['settings.ouroborosCreateEnvironment'])
  expect(open).toBeDefined()
  await act(async () => { open?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })

  const inputs = [...(container?.querySelectorAll('input') ?? [])].filter(input => input.type !== 'number' && input.type !== 'password')
  // Project ID, environment ID, name and the service URL, in form order.
  const [projectId, envId, name, baseUrl] = inputs.slice(-4) as HTMLInputElement[]
  await act(async () => {
    setInput(projectId!, 'auth_service')
    setInput(envId!, 'auth_service_local')
    setInput(name!, '认证服务本地')
    setInput(baseUrl!, 'http://127.0.0.1:19000')
  })
  const submit = [...(container?.querySelectorAll('button') ?? [])].find(candidate => candidate.textContent === en['settings.ouroborosCreateEnvironmentSave'])
  await act(async () => { submit?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
  await act(async () => { await Promise.resolve() })
  expect(create).toHaveBeenCalledWith({
    projectId: 'auth_service',
    envId: 'auth_service_local',
    name: '认证服务本地',
    baseUrl: 'http://127.0.0.1:19000',
    stage: 'local',
  })
  expect(container?.textContent).toContain(en['settings.ouroborosEnvCreated'].replace('{envId}', 'auth_service_local'))
})

it('refuses to create an environment with an empty field', async () => {
  const create = vi.fn(async () => ({ ok: true as const, value: { envId: 'x', name: 'x', projectId: 'x', baseUrl: 'x' } }))
  await render(create)
  const open = [...(container?.querySelectorAll('button') ?? [])].find(candidate => candidate.textContent === en['settings.ouroborosCreateEnvironment'])
  await act(async () => { open?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
  const submit = [...(container?.querySelectorAll('button') ?? [])].find(candidate => candidate.textContent === en['settings.ouroborosCreateEnvironmentSave'])
  await act(async () => { submit?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })) })
  expect(create).not.toHaveBeenCalled()
  expect(container?.textContent).toContain(en['settings.ouroborosEnvFieldsRequired'])
})
