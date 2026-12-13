/**
 * Remote owner for dev-flow preset variants and persona edits.
 *
 * It is mounted beside the Loom catalog service so persona writes keep their
 * own namespace and the catalog Remote surface does not grow.
 */
import { Context } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type {
  DevFlowPersonaResult,
  DevFlowVariantsView,
  ResetStagePlaybookRequest,
  RestoreStagePlaybookRequest,
  RollbackDevFlowPersonaRequest,
  SaveDevFlowPersonaRequest,
  SaveStagePlaybookRequest,
  StagePlaybookResult,
  StagePlaybookView,
} from '../types.ts'
import {
  DevFlowPresetError,
  DevFlowPresetStore,
  type ConfigEditorPort,
  type PresetRegistryPort,
} from './service/devflow-preset-store.ts'
import { serviceError } from './service/errors.ts'
import { StagePlaybookError, StagePlaybookStore } from './service/stage-playbook-store.ts'

/** Dev-flow configuration service configuration. */
export interface Config {
  /** Owner-only JSON file holding persona revision snapshots. */
  readonly historyFile: string
  /** Owner-only JSON file holding stage-playbook overrides and revisions. */
  readonly playbookFile: string
}

/** Runtime schema for the service configuration. */
export const configSchema: Schema<Config> = Schema.object({
  historyFile: Schema.string().required(),
  playbookFile: Schema.string().required(),
})

/** Read one optional Cordis service without adding a required injection. */
function optionalService<T>(ctx: Context, name: string): T | undefined {
  const get = (ctx as Context & { get(service: string): unknown }).get
  return get.call(ctx, name) as T | undefined
}

/**
 * Map a store failure to a stable Remote error while preserving its code.
 *
 * @param error - store failure or an unexpected edit error.
 * @returns the error the Remote carrier reports.
 */
function remoteError(error: unknown): Error {
  if (error instanceof DevFlowPresetError) return serviceError(error.code, error.message)
  if (error instanceof StagePlaybookError) return serviceError(error.code, error.message)
  return serviceError('devflow_preset_failed', error instanceof Error ? error.message : String(error))
}

/** Preset variant catalog and persona writer. */
export default class DevFlowConfigService extends TypertRemoteService {
  static Config = configSchema
  private readonly store: DevFlowPresetStore
  private readonly playbooks: StagePlaybookStore

  /**
   * @param ctx - Host context where the config editor and preset registry may be mounted.
   * @param config - owner-only history and playbook files.
   */
  constructor(ctx: Context, config: Config) {
    super(ctx, 'loomDevFlow')
    this.store = new DevFlowPresetStore(
      () => optionalService<ConfigEditorPort>(ctx, 'configEditor'),
      () => optionalService<PresetRegistryPort>(ctx, 'agentPresets'),
      config.historyFile,
    )
    this.playbooks = new StagePlaybookStore(config.playbookFile)
  }

  /**
   * Read every dev-flow preset with its persona and revision timeline.
   *
   * @returns the variant catalog, or a read-only catalog when the config editor is absent.
   */
  @Remote
  async variants(): Promise<DevFlowVariantsView> {
    if (this.ctx.invocation?.peer.principal.kind !== 'owner') throw serviceError('owner_required')
    return this.store.view()
  }

  /**
   * Save one preset persona to the active profile patch.
   *
   * @param request - preset, expected revision and persona.
   * @returns the refreshed variant and written revision.
   */
  @Remote
  async savePersona(request: SaveDevFlowPersonaRequest): Promise<DevFlowPersonaResult> {
    if (this.ctx.invocation?.peer.principal.kind !== 'owner') throw serviceError('owner_required')
    try {
      return await this.store.save(request)
    } catch (error) {
      throw remoteError(error)
    }
  }

  /**
   * Restore one persona revision from the local timeline.
   *
   * @param request - preset, expected revision and target snapshot.
   * @returns the refreshed variant and written revision.
   */
  @Remote
  async rollbackPersona(request: RollbackDevFlowPersonaRequest): Promise<DevFlowPersonaResult> {
    if (this.ctx.invocation?.peer.principal.kind !== 'owner') throw serviceError('owner_required')
    try {
      return await this.store.rollback(request)
    } catch (error) {
      throw remoteError(error)
    }
  }

  /**
   * Read every stage playbook in flow order.
   *
   * @returns the shipped defaults merged with current overrides.
   */
  @Remote
  async stagePlaybooks(): Promise<readonly StagePlaybookView[]> {
    if (this.ctx.invocation?.peer.principal.kind !== 'owner') throw serviceError('owner_required')
    return this.playbooks.list()
  }

  /**
   * Save one editable stage playbook.
   *
   * @param request - stage, expected revision and playbook draft.
   * @returns the refreshed view and written revision.
   */
  @Remote
  async saveStagePlaybook(request: SaveStagePlaybookRequest): Promise<StagePlaybookResult> {
    if (this.ctx.invocation?.peer.principal.kind !== 'owner') throw serviceError('owner_required')
    try {
      return this.playbooks.save(request.extensionId, request.expectedRevision, request.playbook)
    } catch (error) {
      throw remoteError(error)
    }
  }

  /**
   * Reset one stage playbook to the shipped default.
   *
   * @param request - stage and expected revision.
   * @returns the refreshed view and written revision.
   */
  @Remote
  async resetStagePlaybook(request: ResetStagePlaybookRequest): Promise<StagePlaybookResult> {
    if (this.ctx.invocation?.peer.principal.kind !== 'owner') throw serviceError('owner_required')
    try {
      return this.playbooks.reset(request.extensionId, request.expectedRevision)
    } catch (error) {
      throw remoteError(error)
    }
  }

  /**
   * Restore one saved stage-playbook revision.
   *
   * @param request - stage, expected revision and target history revision.
   * @returns the refreshed view and written revision.
   */
  @Remote
  async restoreStagePlaybook(request: RestoreStagePlaybookRequest): Promise<StagePlaybookResult> {
    if (this.ctx.invocation?.peer.principal.kind !== 'owner') throw serviceError('owner_required')
    try {
      return this.playbooks.restore(request.extensionId, request.expectedRevision, request.revision)
    } catch (error) {
      throw remoteError(error)
    }
  }
}
