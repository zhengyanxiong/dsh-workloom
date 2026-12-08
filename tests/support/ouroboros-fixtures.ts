import { brandString } from '@deepseek-ai/dsh-brand'
import type {
  ControlledApiDefinition,
  ExtensionCapability,
  LoomExtensionCallServices,
  LoomExtensionCaller,
  LoomExtensionContext,
  LoomSessionId,
  LoomTaskId,
} from '../../src/api/extensions.ts'
import { createOuroborosExtension } from '../../src/host/extensions/ouroboros/index.ts'
import type { OuroborosProfileConfig } from '../../src/host/extensions/ouroboros/index.ts'
import type { OuroborosProvider } from '../../src/api/ouroboros.ts'

// The fake fetcher never sends the password; the client still requires a non-empty value.
process.env.OURO_TEST_PASSWORD = 'test-only'

export const config = {
  baseUrl: 'http://127.0.0.1:8000/api/v1',
  envId: 'self_local',
  username: 'admin',
  passwordEnv: 'OURO_TEST_PASSWORD',
  deadlineMs: 5000,
}

export const absentPasswordConfig: OuroborosProfileConfig = { ...config, passwordEnv: 'OURO_ABSENT_PASSWORD' }

export const CALLER: LoomExtensionCaller = {
  sessionId: brandString<LoomSessionId>('session_a'),
  taskId: brandString<LoomTaskId>('task_1'),
}

export const UNUSED_SERVICES: LoomExtensionCallServices = {
  artifacts: {
    write: async () => { throw new Error('artifact store is unused in these tests') },
    list: async () => [],
    read: async () => undefined,
  },
}

/**
 * Activate the extension against a fake Loom host that records its methods.
 *
 * @param providerConfig - the profile configuration Loom would validate.
 * @param caller - the Session the recorded methods are invoked for.
 * @param createProvider - the adapter factory; defaults to the real HTTP client.
 * @returns the definition, its activation and the callable methods.
 */
export function activateWith(
  providerConfig: OuroborosProfileConfig,
  caller: LoomExtensionCaller = CALLER,
  createProvider?: (config: OuroborosProfileConfig) => OuroborosProvider,
  services: LoomExtensionCallServices = UNUSED_SERVICES,
) {
  const definition = createOuroborosExtension(providerConfig, createProvider)
  const apis = new Map<string, (input: unknown) => Promise<unknown>>()
  const context: LoomExtensionContext<OuroborosProfileConfig> = {
    extensionId: definition.id,
    config: providerConfig,
    registerCapability: (_capability: ExtensionCapability) => () => {},
    registerControlledApi<Input, Output>(api: ControlledApiDefinition<Input, Output>) {
      apis.set(api.method, async (input: unknown) => api.handle(api.parse(input), caller, services))
      return () => { apis.delete(api.method) }
    },
  }
  return { definition, activation: definition.activate(context), apis }
}
