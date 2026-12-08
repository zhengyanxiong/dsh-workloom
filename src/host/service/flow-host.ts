/**
 * Build the built-in extension host and stage runtime as one unit.
 *
 * The extension host owns the artifact port, while the stage runtime needs the
 * host; this factory owns that small circular wiring so the Loom service only
 * receives finished collaborators.
 */
import { brandString, type Branded } from '@deepseek-ai/dsh-brand'
import type { Context } from '@deepseek-ai/cordis'
import type { Catalog } from '../catalog.ts'
import type { LoomExtensionHost } from '../../api/extensions.ts'
import type { LoomAgentRegistry } from '../events.ts'
import { createLoomExtensionHost } from '../extension-host.ts'
import { registerBuiltinExtensions } from '../extensions/builtin.ts'
import { StageRuntime } from './stage-runtime.ts'

/**
 * The two collaborators Loom needs from the flow host.
 */
export interface FlowHost {
  readonly extensionHost: LoomExtensionHost
  readonly stageRuntime: StageRuntime
}

/**
 * Inputs the flow host needs from the Loom service.
 */
export interface FlowHostInput {
  readonly ctx: Context
  readonly catalog: () => Promise<Catalog>
  readonly refresh: (catalog: Catalog) => void
}

/**
 * Create the extension host, register built-ins and bind the stage runtime.
 *
 * @param input - context, catalog accessor and snapshot refresh callback.
 * @returns the extension host and stage runtime.
 */
export function createFlowHost(input: FlowHostInput): FlowHost {
  let stageRuntime: StageRuntime | undefined
  const extensionHost = createLoomExtensionHost({
    logger: {
      debug: event => input.ctx.logger.debug(`loom.extension ${JSON.stringify(event)}`),
      info: event => input.ctx.logger.info(`loom.extension ${JSON.stringify(event)}`),
      warn: event => input.ctx.logger.warn(`loom.extension ${JSON.stringify(event)}`),
      error: event => input.ctx.logger.error(`loom.extension ${JSON.stringify(event)}`),
    },
    ports: {
      artifacts: {
        access: request => {
          if (stageRuntime === undefined) throw new Error('flow host is not ready')
          return stageRuntime.artifactAccess(request)
        },
      },
    },
  })
  registerBuiltinExtensions(extensionHost)
  stageRuntime = new StageRuntime({
    catalog: input.catalog,
    extensionHost,
    getAgent: sessionId => (input.ctx.get('agents') as LoomAgentRegistry | undefined)?.get(brandString<Branded<'SessionId'>>(sessionId)),
    refresh: input.refresh,
  })
  return { extensionHost, stageRuntime }
}
