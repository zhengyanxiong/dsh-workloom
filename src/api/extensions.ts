import type {} from './remote-events.ts'
import type { Branded } from '@deepseek-ai/dsh-brand'
import type { ApiTestingRun } from '../extensions/api-testing/contract.ts'

/** Stable identity for an installed Loom extension. */
export type LoomExtensionId = Branded<'loom.extension.id'>

/** Stable identity for a Loom task. */
export type LoomTaskId = Branded<'loom.task.id'>

/** Stable identity for a DSH session bound to a Loom task. */
export type LoomSessionId = Branded<'loom.session.id'>

/** Input for the owner-only real-runtime extension smoke endpoint. */
export interface ExtensionSmokeRequest {
  readonly sessionId: string
  readonly taskId: string
  readonly caseName: string
  readonly profile: {
    readonly enabled: boolean
    readonly config: {
      readonly provider: 'fake'
      readonly autoComplete?: boolean | undefined
    }
  }
}

/** Result returned by the owner-only real-runtime extension smoke endpoint. */
export interface ExtensionSmokeResult {
  readonly create: ApiTestingRun
  readonly get: ApiTestingRun
  readonly bindingReleased: boolean
}

/** Profile-owned extension settings, including provider configuration. */
export interface LoomExtensionProfileConfig<ProviderConfig> {
  readonly enabled?: boolean | undefined
  /** Provider configuration forwarded by the caller; omitted when the extension owns it. */
  readonly config?: ProviderConfig | undefined
}

/** Task-owned extension settings; tasks may override only availability. */
export interface LoomExtensionTaskConfig {
  readonly enabled?: boolean | undefined
}

/** A disposable set of contributions created by one extension activation. */
export interface LoomExtensionActivation {
  /** Release every contribution created by the activation. */
  dispose(): void | Promise<void>
}

/**
 * The Session a Loom extension call was dispatched for.
 *
 * Loom derives this from the trusted Session→Task binding, so an extension can
 * key per-Session state without trusting anything the caller put in the payload.
 */
export interface LoomExtensionCaller {
  readonly sessionId: LoomSessionId
  readonly taskId: LoomTaskId
}

/** A validated, Loom-controlled API method exposed by an extension. */
export interface ControlledApiDefinition<Input, Output> {
  readonly method: string
  readonly parse: (input: unknown) => Input
  readonly handle: (input: Input, caller: LoomExtensionCaller) => Output | Promise<Output>
}

/** Registration surface provided to an activated extension. */
export interface LoomExtensionContext<ProviderConfig> {
  readonly extensionId: LoomExtensionId
  readonly config: ProviderConfig
  registerCapability(capability: ExtensionCapability): () => void
  registerControlledApi<Input, Output>(definition: ControlledApiDefinition<Input, Output>): () => void
}

/** Description of one declarative contribution owned by an extension. */
export type ExtensionCapability =
  | {
      readonly kind: 'service'
      readonly extensionId: LoomExtensionId
      readonly serviceId: string
    }
  | {
      readonly kind: 'tool'
      readonly extensionId: LoomExtensionId
      readonly toolName: string
    }
  | {
      readonly kind: 'projection'
      readonly extensionId: LoomExtensionId
      readonly projectionKey: string
    }
  | {
      readonly kind: 'event'
      readonly extensionId: LoomExtensionId
      readonly eventName: string
    }
  | {
      readonly kind: 'api'
      readonly extensionId: LoomExtensionId
      readonly method: string
    }
  | {
      readonly kind: 'ui'
      readonly extensionId: LoomExtensionId
      readonly slot: 'conversation.view' | 'tool.call.toolview' | 'panel'
      readonly viewId: string
    }

/**
 * Public registration boundary implemented by the Loom Service.
 *
 * A plugin receives this surface through `ctx.loom`; registering is the only
 * way an extension becomes reachable from `loom/extensions` and `loom/callExtension`.
 */
export interface LoomExtensionRegistrar {
  registerExtension<ProviderConfig>(definition: LoomExtensionDefinition<ProviderConfig>): () => void
}

/** Declares an extension and the profile configuration it accepts. */
export interface LoomExtensionDefinition<ProviderConfig> {
  readonly id: LoomExtensionId
  readonly defaultEnabled: boolean
  /** Provider-owned connection configuration, validated once at registration. */
  readonly profileConfig: ProviderConfig
  readonly validateProfileConfig: (value: unknown) => ProviderConfig
  readonly activate: (
    context: LoomExtensionContext<ProviderConfig>,
  ) => LoomExtensionActivation
}

/** Authorization decision for one extension in one trusted task binding. */
export interface TaskExtensionPolicy {
  readonly extensionId: LoomExtensionId
  readonly taskId: LoomTaskId
  readonly enabled: boolean
  isEnabled(): boolean
  assertEnabled(): void
}

/** Diagnostic event emitted by the Extension Host without business payloads. */
export interface LoomExtensionLogEvent {
  readonly event: string
  readonly extensionId?: LoomExtensionId | undefined
  readonly sessionId?: LoomSessionId | undefined
  readonly taskId?: LoomTaskId | undefined
  readonly method?: string | undefined
  readonly capabilityKind?: ExtensionCapability['kind'] | undefined
  readonly enabled?: boolean | undefined
  readonly count?: number | undefined
  readonly errorCode?: string | undefined
}

/** Optional diagnostic sink for Extension Host lifecycle and authorization events. */
export interface LoomExtensionLogger {
  debug(event: LoomExtensionLogEvent): void
  info(event: LoomExtensionLogEvent): void
  warn(event: LoomExtensionLogEvent): void
  error(event: LoomExtensionLogEvent): void
}

/**
 * Read-only view of one registered extension and the contributions it currently holds.
 *
 * The view is per process: the catalog snapshot never carries extensions, so it
 * disappears with the Host that registered it.
 */
export interface LoomExtensionInfo {
  readonly extensionId: LoomExtensionId
  readonly defaultEnabled: boolean
  readonly activated: boolean
  readonly methods: readonly string[]
  readonly capabilities: readonly ExtensionCapability[]
}

/**
 * Failure raised by an extension's controlled API with a provider-owned code.
 *
 * The marker field, not the class identity, is the wire-level signal: a plugin
 * resolves its own copy of this module, so the Host must recognize the failure
 * from its shape instead of `instanceof`.
 */
export class LoomExtensionError extends Error {
  readonly code: string
  readonly loomExtensionError = true

  /**
   * @param code - provider-owned identifier that survives the Loom boundary.
   * @param message - caller-facing detail; never include credentials.
   */
  constructor(code: string, message: string) {
    super(message)
    this.name = 'LoomExtensionError'
    this.code = code
  }
}

/**
 * Recognize an extension failure even when another copy of this module built it.
 *
 * @param value - the failure a controlled API method threw.
 * @returns whether Loom should forward the provider code instead of collapsing it.
 */
export const isLoomExtensionError = (value: unknown): value is LoomExtensionError => {
  if (!(value instanceof Error)) return false
  if (!('code' in value) || typeof value.code !== 'string') return false
  return 'loomExtensionError' in value && value.loomExtensionError === true
}

/**
 * Owner request to invoke one registered extension method.
 *
 * Availability is Loom state resolved from the catalog, so the caller cannot
 * claim it here.
 */
export interface CallExtensionRequest {
  readonly sessionId: string
  readonly taskId: string
  readonly extensionId: string
  readonly method: string
  /** JSON-encoded extension input; the extension's own parser validates it. */
  readonly input: string
}

/**
 * Availability change for one registered extension.
 */
export interface SetExtensionEnabledRequest {
  readonly extensionId: string
  /** `null` removes a task override so the catalog default applies again. */
  readonly enabled: boolean | null
  /** When present the entry applies to that task only; absent changes the catalog default. */
  readonly taskId?: string | undefined
}

/**
 * Result of one extension method invocation, with the extension payload JSON-encoded.
 */
export interface CallExtensionResult {
  readonly value: string
}

/** Options for creating an in-memory Extension Host. */
export interface LoomExtensionHostOptions {
  readonly logger?: LoomExtensionLogger | undefined
}
/** Public API for registering and resolving Loom extension contracts. */
export interface LoomExtensionHost {
  register<ProviderConfig>(definition: LoomExtensionDefinition<ProviderConfig>): () => void
  bindSession(input: {
    readonly sessionId: LoomSessionId
    readonly taskId: LoomTaskId
  }): () => void
  resolvePolicy(input: {
    readonly sessionId: LoomSessionId
    readonly taskId?: LoomTaskId | undefined
    readonly extensionId: LoomExtensionId
    readonly profile: LoomExtensionProfileConfig<unknown>
    readonly task?: LoomExtensionTaskConfig | undefined
  }): TaskExtensionPolicy
  visible(extensionId: LoomExtensionId, sessionId: LoomSessionId): boolean
  listExtensions(): readonly LoomExtensionInfo[]
  callExtension(input: {
    readonly sessionId: LoomSessionId
    readonly taskId?: LoomTaskId | undefined
    readonly extensionId: LoomExtensionId
    readonly method: string
    readonly input: unknown
    readonly enabled?: boolean | undefined
  }): Promise<unknown>
  filterCapabilities(sessionId: LoomSessionId, policy?: TaskExtensionPolicy): readonly ExtensionCapability[]
  callControlledApi(input: {
    readonly sessionId: LoomSessionId
    readonly taskId?: LoomTaskId | undefined
    readonly extensionId: LoomExtensionId
    readonly method: string
    readonly input: unknown
  }): Promise<unknown>
  dispose(): Promise<void>
}
