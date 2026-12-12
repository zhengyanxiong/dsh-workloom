/**
 * Build the built-in extension host and stage runtime as one unit.
 *
 * The extension host owns the artifact port, while the stage runtime needs the
 * host; this factory owns that small circular wiring so the Loom service only
 * receives finished collaborators.
 */
import { brandString, type Branded } from '@deepseek-ai/dsh-brand'
import type { Context } from '@deepseek-ai/cordis'
import { dirname, join } from 'node:path'
import type { Catalog } from '../catalog.ts'
import type { LoomExtensionHost } from '../../api/extensions.ts'
import type { OuroborosConfigView, UpdateOuroborosConfigRequest } from '../../api/ouroboros.ts'
import type { LoomAgentRegistry } from '../events.ts'
import DevFlowConfigService from '../devflow-config-service.ts'
import { createLoomExtensionHost } from '../extension-host.ts'
import { registerBuiltinExtensions } from '../extensions/builtin.ts'
import { createOuroborosExtension } from '../extensions/ouroboros/index.ts'
import { loadOuroborosConfig, mergeOuroborosConfig, ouroborosConfigView, saveOuroborosConfig } from './ouroboros-config.ts'
import { StagePlaybookStore } from './stage-playbook-store.ts'
import { StageRuntime } from './stage-runtime.ts'
import type { SessionPrompter } from './session-prompt.ts'

/**
 * The collaborators Loom needs from the flow host.
 */
export interface FlowHost {
  readonly extensionHost: LoomExtensionHost
  readonly stageRuntime: StageRuntime
  /** Redacted Ouroboros settings for the Settings page. */
  ouroborosConfig(): OuroborosConfigView
  /** Persist and activate new Ouroboros settings. */
  updateOuroborosConfig(request: UpdateOuroborosConfigRequest): OuroborosConfigView
}

/**
 * Inputs the flow host needs from the Loom service.
 */
export interface FlowHostInput {
  readonly ctx: Context
  readonly catalog: () => Promise<Catalog>
  readonly refresh: (catalog: Catalog) => void
  /** Catalog path; Ouroboros settings live beside it. */
  readonly catalogFile: string
  /** Host-owned directory for stage artifact Markdown copies. */
  readonly artifactsDir: string
  /** Native Session prompt used to resume an idle Session after a gate. */
  readonly promptSession?: SessionPrompter | undefined
}

/**
 * Create the extension host, register built-ins and bind the stage runtime.
 *
 * @param input - context, catalog accessor, refresh callback and data paths.
 * @returns the extension host, stage runtime and Ouroboros settings control.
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
  const playbookFile = join(dirname(input.catalogFile), 'stage-playbooks.json')
  input.ctx.plugin(DevFlowConfigService, {
    historyFile: join(dirname(input.catalogFile), 'devflow-revisions.json'),
    playbookFile,
  })
  const playbooks = new StagePlaybookStore(playbookFile)
  const configFile = join(dirname(input.catalogFile), 'ouroboros.json')
  let config = loadOuroborosConfig(configFile)
  let disposeOuroboros = registerBuiltinExtensions(extensionHost, config).disposeOuroboros
  stageRuntime = new StageRuntime({
    catalog: input.catalog,
    extensionHost,
    getAgent: sessionId => (input.ctx.get('agents') as LoomAgentRegistry | undefined)?.get(brandString<Branded<'SessionId'>>(sessionId)),
    refresh: input.refresh,
    artifactsDir: input.artifactsDir,
    promptSession: input.promptSession,
    stagePlaybook: async extensionId => playbooks.read(extensionId),
    warn: message => input.ctx.logger.warn(message),
  })
  return {
    extensionHost,
    stageRuntime,
    ouroborosConfig: () => ouroborosConfigView(config),
    updateOuroborosConfig(request) {
      const next = mergeOuroborosConfig(config, request)
      saveOuroborosConfig(configFile, next)
      // Replace only the Ouroboros registration. The next controlled call
      // activates the new provider against the saved settings.
      disposeOuroboros()
      disposeOuroboros = extensionHost.register(createOuroborosExtension(next))
      config = next
      return ouroborosConfigView(next)
    },
  }
}
