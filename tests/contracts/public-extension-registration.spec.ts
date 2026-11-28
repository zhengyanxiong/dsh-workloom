import { brandString } from '@deepseek-ai/dsh-brand'
import { describe, expect, expectTypeOf, it } from 'vitest'
import type {
  LoomExtensionDefinition,
  LoomExtensionId,
  LoomSessionId,
  LoomTaskId,
} from '../../src/api/extensions.ts'
import LoomService from '../../src/host/service.ts'

const extensionId = brandString<LoomExtensionId>('external.test')
const sessionId = brandString<LoomSessionId>('external-session')
const taskId = brandString<LoomTaskId>('external-task')

const definition: LoomExtensionDefinition<{ readonly endpoint: string }> = {
  id: extensionId,
  defaultEnabled: true,
  profileConfig: { endpoint: 'https://registered.test' },
  validateProfileConfig(value) {
    if (typeof value !== 'object' || value === null || !('endpoint' in value) || typeof value.endpoint !== 'string') {
      throw new Error('invalid endpoint')
    }
    return { endpoint: value.endpoint }
  },
  activate(context) {
    const disposeApi = context.registerControlledApi({
      method: 'external.test.ping',
      parse(input) {
        if (typeof input !== 'object' || input === null || !('value' in input) || typeof input.value !== 'string') {
          throw new Error('invalid value')
        }
        return { value: input.value }
      },
      handle: input => ({ value: input.value, endpoint: context.config.endpoint }),
    })
    return { dispose: disposeApi }
  },
}

describe('public LoomService extension registration', () => {
  it('exposes the host registration surface without depending on private fields', () => {
    expect('registerExtension' in LoomService.prototype).toBe(true)
    expect('extensions' in LoomService.prototype).toBe(true)
    expect(typeof definition.activate).toBe('function')
    expect(sessionId).toBeTypeOf('string')
    expect(taskId).toBeTypeOf('string')
  })
})
