import { describe, expect, it } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { LoomExtensionInfo } from '../../../src/api/extensions.ts'
import { disabledExtensionIds } from '../../../src/client/features/settings/extension-availability.ts'

function info(extensionId: string, defaultEnabled: boolean): LoomExtensionInfo {
  return {
    extensionId: brandString<'loom.extension.id'>(extensionId),
    defaultEnabled,
    activated: false,
    methods: [],
    capabilities: [],
  }
}

describe('disabled extension derivation', () => {
  it('follows catalog overrides and registered defaults', async () => {
    const disabled = await disabledExtensionIds({
      listExtensions: async () => ({ ok: true, value: [info('requirement', true), info('design', false)] }),
      catalog: { code: { enabled: false } },
      referenced: ['requirement', 'design', 'code'],
    })
    expect([...disabled].sort()).toEqual(['code', 'design'])
  })

  it('treats an unregistered referenced stage as unavailable', async () => {
    const disabled = await disabledExtensionIds({
      listExtensions: async () => ({ ok: true, value: [info('requirement', true)] }),
      catalog: {},
      referenced: ['requirement', 'custom-stage'],
    })
    expect([...disabled]).toEqual(['custom-stage'])
  })

  it('falls back to catalog overrides when the inventory fails', async () => {
    const disabled = await disabledExtensionIds({
      listExtensions: async () => ({ ok: false, error: { code: 'host', message: 'offline' } }),
      catalog: { design: { enabled: false } },
      referenced: ['requirement'],
    })
    expect([...disabled].sort()).toEqual(['design', 'requirement'])
  })
})
