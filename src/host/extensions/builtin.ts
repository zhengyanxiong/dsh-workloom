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

/** Disposer for the Ouroboros registration, replaced when Settings saves. */
export interface BuiltinRegistration {
  readonly disposeOuroboros: () => void
}

/**
 * Register the built-in extensions on the Host once.
 *
 * @param host - extension host created by the Loom service.
 * @param ouroborosConfig - connection settings currently in effect.
 * @returns the disposer that lets Settings re-register Ouroboros.
 */
export function registerBuiltinExtensions(
  host: LoomExtensionHost,
  ouroborosConfig: OuroborosConfig,
): BuiltinRegistration {
  host.register(createRequirementExtension())
  for (const definition of createAdditionalStageExtensions()) host.register(definition)
  const disposeOuroboros = host.register(createOuroborosExtension(ouroborosConfig))
  return { disposeOuroboros }
}
