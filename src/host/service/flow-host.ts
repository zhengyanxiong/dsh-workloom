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
import type { CreateOuroborosEnvironmentRequest, OuroborosConfigView, OuroborosEnvironment, OuroborosInventory, UpdateOuroborosConfigRequest } from '../../api/ouroboros.ts'
import type { ResolvedDevPolicy, StagePolicy } from '../../api/dev-profile.ts'
import { BUILTIN_DEV_PROFILE } from '../extensions/stage-policy-defaults.ts'
import type { LoomAgentRegistry } from '../events.ts'
import DevFlowConfigService from '../devflow-config-service.ts'
import DevProfileService from '../dev-profile-service.ts'
import { createLoomExtensionHost } from '../extension-host.ts'
import { registerBuiltinExtensions } from '../extensions/builtin.ts'
import { createOuroborosExtension } from '../extensions/ouroboros/index.ts'
import { createOuroborosClient } from '../extensions/ouroboros/provider.ts'
import { parseCreateEnvironmentInput } from '../extensions/ouroboros/index.ts'
import { loadOuroborosConfig, mergeOuroborosConfig, ouroborosConfigView, saveOuroborosConfig } from './ouroboros-config.ts'
import { DevProfileStore } from './dev-profile-store.ts'
import type { ShellExecutorPort } from './shell-port.ts'
import { StageRuntime } from './stage-runtime.ts'
import type { SessionPrompter } from './session-prompt.ts'

/**
 * The collaborators Loom needs from the flow host.
 */
export interface FlowHost {
  readonly extensionHost: LoomExtensionHost
  readonly stageRuntime: StageRuntime
  /** Resolve one project's effective dev policy for a new task snapshot. */
  resolveDevPolicy(projectId: string): ResolvedDevPolicy
  /** Redacted Ouroboros settings for the Settings page. */
  ouroborosConfig(): OuroborosConfigView
  /** Persist and activate new Ouroboros settings. */
  updateOuroborosConfig(request: UpdateOuroborosConfigRequest): OuroborosConfigView
  /**
   * Every Master project with the environments it owns.
   *
   * The Settings page uses this to tell a user which project still has no
   * environment, because a case in that project cannot run anywhere.
   */
  ouroborosInventory(): Promise<OuroborosInventory>
  /** Create one environment for a project through the configured Master. */
  ouroborosCreateEnvironment(request: CreateOuroborosEnvironmentRequest): Promise<OuroborosEnvironment>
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
      evidence: {
        access: request => {
          if (stageRuntime === undefined) throw new Error('flow host is not ready')
          return stageRuntime.evidenceAccess(request.caller)
        },
      },
      policies: {
        stagePolicy: request => {
          if (stageRuntime === undefined) throw new Error('flow host is not ready')
          return stageRuntime.stagePolicy(String(request.caller.taskId), String(request.extensionId))
        },
      },
    },
  })
  const playbookFile = join(dirname(input.catalogFile), 'stage-playbooks.json')
  const profileFile = join(dirname(input.catalogFile), 'dev-profiles.json')
  input.ctx.plugin(DevFlowConfigService, {
    historyFile: join(dirname(input.catalogFile), 'devflow-revisions.json'),
    playbookFile,
  })
  input.ctx.plugin(DevProfileService, { file: profileFile, legacyPlaybookFile: playbookFile })
  const profiles = new DevProfileStore(profileFile, playbookFile)
  try {
    if (profiles.migrateLegacy()) {
      input.ctx.logger.info('loom: imported legacy stage playbooks into the legacy-custom profile')
    }
  } catch (error) {
    input.ctx.logger.warn(`loom: legacy playbook import failed: ${String(error)}`)
  }
  const configFile = join(dirname(input.catalogFile), 'ouroboros.json')
  let config = loadOuroborosConfig(configFile)
  // The shell executor is a sibling composition row. An inject fiber resolves
  // it without making Loom depend on a shell being present; the structural port
  // keeps the DSH runtime package out of host modules.
  let shell: ShellExecutorPort | undefined
  input.ctx.inject(['shell'], shellCtx => {
    shell = (shellCtx as unknown as { shell: ShellExecutorPort }).shell
    input.ctx.logger.info('loom: shell executor resolved for stage evidence')
    return () => { shell = undefined }
  })
  let disposeOuroboros = registerBuiltinExtensions(extensionHost, config).disposeOuroboros
  stageRuntime = new StageRuntime({
    catalog: input.catalog,
    extensionHost,
    getAgent: sessionId => (input.ctx.get('agents') as LoomAgentRegistry | undefined)?.get(brandString<Branded<'SessionId'>>(sessionId)),
    refresh: input.refresh,
    artifactsDir: input.artifactsDir,
    promptSession: input.promptSession,
    stagePolicy: async (taskId, stageId) => stagePolicyFor(input, profiles, taskId, stageId),
    getShell: () => shell,
    ouroborosClient: () => createOuroborosClient(config),
    warn: message => input.ctx.logger.warn(message),
  })
  return {
    extensionHost,
    stageRuntime,
    resolveDevPolicy: projectId => profiles.resolve(projectId),
    ouroborosConfig: () => ouroborosConfigView(config),
    ouroborosCreateEnvironment: request => createOuroborosClient(config).createEnvironment(parseCreateEnvironmentInput(request)),
    async ouroborosInventory() {
      const client = createOuroborosClient(config)
      const [projects, environments] = await Promise.all([
        client.listProjects(),
        client.listEnvironments(),
      ])
      const names = new Map(projects.map(project => [project.projectId, project.name]))
      for (const environment of environments) {
        if (!names.has(environment.projectId)) names.set(environment.projectId, environment.projectId)
      }
      return {
        projects: [...names].map(([projectId, name]) => ({
          projectId,
          name,
          environments: environments.filter(environment => environment.projectId === projectId),
        })),
      }
    },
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

/**
 * Resolve the policy one stage should execute under.
 *
 * The task snapshot wins so later profile edits never rewrite an in-flight
 * task; a task created before profiles existed resolves its project binding on
 * demand and falls back to the shipped default.
 */
async function stagePolicyFor(
  input: FlowHostInput,
  profiles: DevProfileStore,
  taskId: string,
  stageId: string,
): Promise<StagePolicy | undefined> {
  const snapshot = (await input.catalog()).snapshot()
  const task = snapshot.tasks.find(candidate => candidate.id === taskId)
  const pinned = task?.devPolicy?.stages[stageId]
  if (pinned !== undefined) return pinned
  const projectId = task === undefined
    ? undefined
    : snapshot.versions.find(version => version.id === task.versionId)?.projectId
  if (projectId === undefined) return BUILTIN_DEV_PROFILE.stages[stageId]
  return profiles.resolve(projectId).stages[stageId]
}
