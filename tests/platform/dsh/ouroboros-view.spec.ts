import type { ComponentType } from 'react'
import { expect, it } from 'vitest'
import {
  registerOuroborosView,
  type OuroborosRegistrationSurface,
} from '../../../src/platform/dsh/ouroboros-view.ts'
import type { SlotRegistrationOptions } from '../../../src/platform/dsh/ouroboros-view.ts'

it('registers the Tests tab in the conversation view list', () => {
  let registered: SlotRegistrationOptions | undefined
  let localeRegistered = false
  let injected: string | undefined
  const surface: OuroborosRegistrationSurface = {
    slots: {
      inject(name, setup) { injected = name; setup() },
      register<Props>(options: SlotRegistrationOptions, _component: ComponentType<Props>) {
        registered = options
        return () => {}
      },
    },
    locale: {
      register: () => { localeRegistered = true; return () => {} },
      bind: () => (key: string) => key,
    },
    remote: {
      loom: {
        snapshot: async () => ({ ok: true, value: { tasks: [] } }),
        callExtension: async () => ({ ok: false, error: { code: 'unused', message: 'unused' } }),
      },
    },
    effect(setup) { setup() },
  }
  registerOuroborosView(surface, () => () => {})
  expect(localeRegistered).toBe(true)
  expect(injected).toBe('conversation.view')
  expect(registered).toMatchObject({ name: 'conversation.view', id: 'ouroboros-test', order: 20 })
})
