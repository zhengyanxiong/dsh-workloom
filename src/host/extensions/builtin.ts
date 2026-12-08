/**
 * Register the built-in extensions Workloom ships.
 *
 * Dev-flow is part of Workloom rather than an optional profile bundle. All six
 * stage extensions and the Ouroboros test capability are registered here.
 */
import type { OuroborosConfig } from '../../api/ouroboros.ts'
import type { LoomExtensionHost } from '../../api/extensions.ts'
import { createOuroborosExtension } from './ouroboros/index.ts'
import { createAdditionalStageExtensions } from './stages.ts'
import { createRequirementExtension } from './requirement.ts'

/** Default Ouroboros connection settings; the profile may still override config. */
const DEFAULT_OUROBOROS_CONFIG: OuroborosConfig = {
  baseUrl: 'http://127.0.0.1:8000/api/v1',
  envId: 'self_local',
  username: 'admin',
  passwordEnv: 'OURO_MASTER_PASSWORD',
  deadlineMs: 10_000,
}

/**
 * Register the built-in extensions on the Host once.
 *
 * @param host - extension host created by the Loom service.
 */
export function registerBuiltinExtensions(host: LoomExtensionHost): void {
  host.register(createRequirementExtension())
  for (const definition of createAdditionalStageExtensions()) host.register(definition)
  host.register(createOuroborosExtension(DEFAULT_OUROBOROS_CONFIG))
}
