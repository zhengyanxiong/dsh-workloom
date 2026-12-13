import { isLoomExtensionError } from '../api/extensions.ts'
import type {
  ControlledApiDefinition,
  ExtensionCapability,
  LoomExtensionActivation,
  LoomExtensionCaller,
  LoomExtensionContext,
  LoomExtensionDefinition,
  LoomExtensionHost,
  LoomExtensionHostOptions,
  LoomExtensionId,
  LoomExtensionLogEvent,
  LoomExtensionLogger,
  LoomExtensionProfileConfig,
  LoomExtensionCallServices,
  LoomExtensionPorts,
  LoomExtensionTaskConfig,
  LoomArtifactAccess,
  LoomSessionId,
  LoomTaskId,
  TaskExtensionPolicy,
} from '../api/extensions.ts'

/** Structured failure raised by the Loom extension host. */
export class ExtensionHostError extends Error {
  readonly code: ExtensionHostErrorCode

  constructor(code: ExtensionHostErrorCode, message: string) {
    super(message)
    this.name = 'ExtensionHostError'
    this.code = code
  }
}

/** Machine-readable extension-host failure codes. */
export type ExtensionHostErrorCode =
  | 'extension_unavailable'
  | 'session_unbound'
  | 'extension_disabled'
  | 'invalid_config'
  | 'identity_mismatch'
  | 'invalid_input'
  | 'extension_failed'
  | 'duplicate_contribution'
  | 'host_disposed'

interface Binding {
  readonly taskId: LoomTaskId
  readonly token: symbol
}

interface ApiEntry {
  readonly extensionId: LoomExtensionId
  readonly method: string
  readonly summary: string | undefined
  readonly invoke: (input: unknown, caller: LoomExtensionCaller) => Promise<unknown>
}

interface ActivationRecord {
  readonly definition: LoomExtensionDefinition<unknown>
  readonly config: unknown
  readonly activation: LoomExtensionActivation
  readonly capabilityDisposers: Array<() => void>
  readonly capabilities: ExtensionCapability[]
  readonly apis: Map<string, ApiEntry>
}

const NOOP_LOGGER: LoomExtensionLogger = { debug() {}, info() {}, warn() {}, error() {} }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

const logErrorCode = (error: unknown): string | undefined => error instanceof ExtensionHostError ? error.code : undefined

const safeLog = (logger: LoomExtensionLogger, level: keyof LoomExtensionLogger, event: LoomExtensionLogEvent): void => {
  try { logger[level](event) } catch { /* diagnostics must never change Host behavior */ }
}

const hasOnlyEnabled = (value: LoomExtensionTaskConfig): boolean => {
  if (!isRecord(value)) return false
  return Object.keys(value).every(key => key === 'enabled')
}

const validateBoolean = (value: boolean | undefined, label: string): boolean | undefined => {
  if (value !== undefined && typeof value !== 'boolean') {
    throw new ExtensionHostError('invalid_config', `${label} must be a boolean`)
  }
  return value
}

const NULL_ARTIFACTS: LoomArtifactAccess = {
  async write() {
    throw new ExtensionHostError('extension_unavailable', 'the Host did not provide an artifact store')
  },
  async list() { return [] },
  async read() { return undefined },
}

const toApiEntry = <Input, Output>(
  extensionId: LoomExtensionId,
  definition: ControlledApiDefinition<Input, Output>,
  ports: LoomExtensionPorts | undefined,
): ApiEntry => ({
  extensionId,
  method: definition.method,
  summary: definition.summary,
  invoke: async (input, caller) => {
    const policies = ports?.policies
    const evidence = ports?.evidence
    const services: LoomExtensionCallServices = {
      artifacts: ports === undefined ? NULL_ARTIFACTS : ports.artifacts.access({ extensionId, caller }),
      ...(policies === undefined
        ? {}
        : { stagePolicy: () => policies.stagePolicy({ extensionId, caller }) }),
      ...(evidence === undefined ? {} : { evidence: evidence.access({ extensionId, caller }) }),
    }
    return definition.handle(definition.parse(input), caller, services)
  },
})

/** Create an in-memory, DSH-independent Loom extension host. */
export function createLoomExtensionHost(options: LoomExtensionHostOptions = {}): LoomExtensionHost {
  const logger = options.logger ?? NOOP_LOGGER
  const ports = options.ports
  const definitions = new Map<LoomExtensionId, LoomExtensionDefinition<unknown>>()
  const configs = new Map<LoomExtensionId, unknown>()
  const activations = new Map<LoomExtensionId, ActivationRecord>()
  const bindings = new Map<LoomSessionId, Binding>()
  const policies = new Map<string, TaskExtensionPolicy>()
  let disposed = false

  const ensureOpen = (): void => {
    if (disposed) throw new ExtensionHostError('host_disposed', 'extension host is disposed')
  }

  const getDefinition = (extensionId: LoomExtensionId): LoomExtensionDefinition<unknown> => {
    const definition = definitions.get(extensionId)
    if (definition === undefined) {
      throw new ExtensionHostError('extension_unavailable', `extension is unavailable: ${extensionId}`)
    }
    return definition
  }

  const getBinding = (sessionId: LoomSessionId, taskId?: LoomTaskId): Binding => {
    const binding = bindings.get(sessionId)
    if (binding === undefined) {
      safeLog(logger, 'warn', { event: 'session_binding_missing', sessionId })
      throw new ExtensionHostError('session_unbound', `session is unbound: ${sessionId}`)
    }
    if (taskId !== undefined && taskId !== binding.taskId) {
      safeLog(logger, 'warn', { event: 'session_task_mismatch', sessionId, taskId, errorCode: 'identity_mismatch' })
      throw new ExtensionHostError('identity_mismatch', `task does not own session: ${sessionId}`)
    }
    return binding
  }

  const activate = (extensionId: LoomExtensionId, config: unknown): ActivationRecord => {
    const existing = activations.get(extensionId)
    if (existing !== undefined) {
      safeLog(logger, 'debug', { event: 'extension_activation_reused', extensionId })
      return existing
    }
    const definition = getDefinition(extensionId)
    safeLog(logger, 'info', { event: 'extension_activation_started', extensionId })
    const capabilities: ExtensionCapability[] = []
    const capabilityDisposers: Array<() => void> = []
    const apis = new Map<string, ApiEntry>()
    const context: LoomExtensionContext<unknown> = {
      extensionId,
      config,
      registerCapability(capability) {
        if (capability.extensionId !== extensionId) {
          throw new ExtensionHostError('invalid_config', 'capability extension id does not match activation')
        }
        const key = JSON.stringify(capability)
        if (capabilities.some(item => JSON.stringify(item) === key)) {
          throw new ExtensionHostError('duplicate_contribution', `duplicate capability: ${key}`)
        }
        capabilities.push(capability)
        const disposer = (): void => {
          const index = capabilities.indexOf(capability)
          if (index >= 0) capabilities.splice(index, 1)
        }
        capabilityDisposers.push(disposer)
        return disposer
      },
      registerControlledApi(definition) {
        if (apis.has(definition.method)) {
          throw new ExtensionHostError('duplicate_contribution', `duplicate API method: ${definition.method}`)
        }
        const entry = toApiEntry(extensionId, definition, ports)
        apis.set(definition.method, entry)
        const disposer = (): void => { if (apis.get(definition.method) === entry) apis.delete(definition.method) }
        capabilityDisposers.push(disposer)
        return disposer
      },
    }
    try {
      const activation = definition.activate(context)
      const record: ActivationRecord = { definition, config, activation, capabilityDisposers, capabilities, apis }
      activations.set(extensionId, record)
      safeLog(logger, 'info', { event: 'extension_activation_completed', extensionId, count: capabilities.length })
      return record
    } catch (error) {
      safeLog(logger, 'error', { event: 'extension_activation_failed', extensionId, errorCode: logErrorCode(error) })
      for (const disposer of capabilityDisposers.reverse()) disposer()
      throw error
    }
  }

  const resolvePolicy = (input: {
    readonly sessionId: LoomSessionId
    readonly taskId?: LoomTaskId | undefined
    readonly extensionId: LoomExtensionId
    readonly profile: LoomExtensionProfileConfig<unknown>
    readonly task?: LoomExtensionTaskConfig | undefined
  }): TaskExtensionPolicy => {
    ensureOpen()
    const binding = getBinding(input.sessionId, input.taskId)
    const definition = getDefinition(input.extensionId)
    const profileEnabled = validateBoolean(input.profile.enabled, 'profile.enabled')
    if (!isRecord(input.profile)) throw new ExtensionHostError('invalid_config', 'profile is required')
    if (input.task !== undefined && !hasOnlyEnabled(input.task)) {
      throw new ExtensionHostError('invalid_config', 'task extension config may only contain enabled')
    }
    const taskEnabled = input.task?.enabled
    validateBoolean(taskEnabled, 'task.enabled')
    const enabled = taskEnabled ?? profileEnabled ?? definition.defaultEnabled
    safeLog(logger, enabled ? 'info' : 'warn', {
      event: 'extension_policy_resolved', extensionId: input.extensionId, sessionId: input.sessionId,
      taskId: binding.taskId, enabled,
    })
    const forwardedConfig = Object.prototype.hasOwnProperty.call(input.profile, 'config') ? input.profile.config : undefined
    const rawConfig = forwardedConfig ?? configs.get(input.extensionId)
    if (rawConfig === undefined) throw new ExtensionHostError('invalid_config', 'profile config is required')
    const validatedConfig = (() => {
      try {
        return definition.validateProfileConfig(rawConfig)
      } catch (error) {
        if (error instanceof ExtensionHostError) throw error
        throw new ExtensionHostError('invalid_config', 'invalid profile config')
      }
    })()
    if (enabled) activate(input.extensionId, validatedConfig)
    const policy: TaskExtensionPolicy = {
      extensionId: input.extensionId,
      taskId: binding.taskId,
      enabled,
      isEnabled: () => enabled,
      assertEnabled: () => {
        if (!enabled) throw new ExtensionHostError('extension_disabled', `extension is disabled: ${input.extensionId}`)
      },
    }
    policies.set(`${input.sessionId}:${input.extensionId}`, policy)
    return policy
  }

  return {
    register(definition) {
      ensureOpen()
      if (definitions.has(definition.id)) throw new ExtensionHostError('duplicate_contribution', `extension is already registered: ${definition.id}`)
      const validatedConfig = (() => {
        try {
          return definition.validateProfileConfig(definition.profileConfig)
        } catch (error) {
          throw new ExtensionHostError('invalid_config', `invalid profile config for ${definition.id}`)
        }
      })()
      definitions.set(definition.id, definition as LoomExtensionDefinition<unknown>)
      configs.set(definition.id, validatedConfig)
      safeLog(logger, 'info', { event: 'extension_registered', extensionId: definition.id })
      // Inventory, not usage, describes an installed extension: activate at
      // registration so `listExtensions` reports its methods and capabilities
      // before any Session resolves a policy. A failure leaves the definition
      // registered and lets a later policy resolution retry activation.
      try {
        activate(definition.id, validatedConfig)
      } catch {
        // `activate` already logged `extension_activation_failed`; keep the
        // registration so the extension can still be enabled and retried.
      }
      return () => {
        const record = activations.get(definition.id)
        if (record !== undefined) {
          for (const disposer of record.capabilityDisposers.reverse()) disposer()
          void record.activation.dispose()
          activations.delete(definition.id)
        }
        definitions.delete(definition.id)
        configs.delete(definition.id)
        safeLog(logger, 'info', { event: 'extension_unregistered', extensionId: definition.id })
      }
    },
    bindSession(input) {
      ensureOpen()
      if (bindings.has(input.sessionId)) {
        const existing = bindings.get(input.sessionId)
        if (existing?.taskId !== input.taskId) throw new ExtensionHostError('identity_mismatch', `session is already bound: ${input.sessionId}`)
      }
      bindings.set(input.sessionId, { taskId: input.taskId, token: Symbol(input.sessionId) })
      safeLog(logger, 'info', { event: 'session_bound', sessionId: input.sessionId, taskId: input.taskId })
      const token = bindings.get(input.sessionId)!.token
      return () => {
        if (bindings.get(input.sessionId)?.token === token) {
          bindings.delete(input.sessionId)
          for (const key of policies.keys()) {
            if (key.startsWith(`${input.sessionId}:`)) policies.delete(key)
          }
          safeLog(logger, 'info', { event: 'session_unbound', sessionId: input.sessionId, taskId: input.taskId })
        }
      }
    },
    resolvePolicy,
    visible(extensionId, sessionId) {
      ensureOpen()
      if (bindings.get(sessionId) === undefined) return false
      return policies.get(`${sessionId}:${extensionId}`)?.enabled === true
    },
    listExtensions() {
      ensureOpen()
      return [...definitions.values()].map(definition => {
        const record = activations.get(definition.id)
        return {
          extensionId: definition.id,
          defaultEnabled: definition.defaultEnabled,
          activated: record !== undefined,
          methods: [...(record?.apis.values() ?? [])].map(entry => ({
            method: entry.method,
            ...(entry.summary === undefined ? {} : { summary: entry.summary }),
          })),
          capabilities: [...(record?.capabilities ?? [])],
        }
      })
    },
    filterCapabilities(sessionId, policy) {
      ensureOpen()
      if (bindings.get(sessionId) === undefined) {
        safeLog(logger, 'debug', { event: 'capabilities_filtered', sessionId, count: 0, errorCode: 'session_unbound' })
        return []
      }
      const sessionPolicies = [...policies.entries()].filter(([key]) => key.startsWith(`${sessionId}:`))
      const storedPolicy = sessionPolicies.length === 1 ? sessionPolicies[0]?.[1] : undefined
      const effective = policy === undefined
        ? storedPolicy
        : sessionPolicies.find(([, stored]) => stored === policy)?.[1]
      if (policy !== undefined && effective === undefined) {
        throw new ExtensionHostError('identity_mismatch', `policy does not belong to session: ${sessionId}`)
      }
      if (effective === undefined || !effective.enabled) {
        safeLog(logger, 'debug', { event: 'capabilities_filtered', sessionId, count: 0 })
        return []
      }
      const capabilities = [...(activations.get(effective.extensionId)?.capabilities ?? [])]
      safeLog(logger, 'debug', { event: 'capabilities_visible', sessionId, extensionId: effective.extensionId, count: capabilities.length })
      return capabilities
    },
    async callControlledApi(input) {
      ensureOpen()
      const binding = getBinding(input.sessionId, input.taskId)
      const policy = policies.get(`${input.sessionId}:${input.extensionId}`)
      if (policy === undefined) {
        safeLog(logger, 'warn', { event: 'controlled_api_denied', sessionId: input.sessionId, extensionId: input.extensionId, method: input.method, errorCode: 'extension_disabled' })
        throw new ExtensionHostError('extension_disabled', `extension is not available: ${input.extensionId}`)
      }
      if (policy.taskId !== binding.taskId) {
        safeLog(logger, 'warn', { event: 'controlled_api_denied', sessionId: input.sessionId, taskId: input.taskId, extensionId: input.extensionId, method: input.method, errorCode: 'identity_mismatch' })
        throw new ExtensionHostError('identity_mismatch', `task does not own session: ${input.sessionId}`)
      }
      try {
        policy.assertEnabled()
      } catch (error) {
        safeLog(logger, 'warn', { event: 'controlled_api_denied', sessionId: input.sessionId, taskId: binding.taskId, extensionId: input.extensionId, method: input.method, errorCode: logErrorCode(error) ?? 'extension_disabled' })
        throw error
      }
      const entry = activations.get(input.extensionId)?.apis.get(input.method)
       if (entry === undefined) {
         safeLog(logger, 'warn', { event: 'controlled_api_unavailable', sessionId: input.sessionId, extensionId: input.extensionId, method: input.method, errorCode: 'extension_unavailable' })
         throw new ExtensionHostError('extension_unavailable', `API method is unavailable: ${input.method}`)
       }
      try {
        const result = await entry.invoke(input.input, { sessionId: input.sessionId, taskId: binding.taskId })
        safeLog(logger, 'debug', { event: 'controlled_api_completed', sessionId: input.sessionId, taskId: binding.taskId, extensionId: input.extensionId, method: input.method })
        return result
      } catch (error) {
        if (error instanceof ExtensionHostError) throw error
        if (isLoomExtensionError(error)) {
          safeLog(logger, 'warn', { event: 'controlled_api_failed', sessionId: input.sessionId, taskId: binding.taskId, extensionId: input.extensionId, method: input.method, errorCode: error.code })
          throw new ExtensionHostError('extension_failed', `${error.code}: ${error.message}`)
        }
        safeLog(logger, 'warn', { event: 'controlled_api_failed', sessionId: input.sessionId, taskId: binding.taskId, extensionId: input.extensionId, method: input.method, errorCode: 'invalid_input' })
        throw new ExtensionHostError('invalid_input', 'invalid controlled API input')
      }
    },
    async callExtension(input) {
      ensureOpen()
      getBinding(input.sessionId, input.taskId)
      resolvePolicy({
        sessionId: input.sessionId,
        taskId: input.taskId,
        extensionId: input.extensionId,
        profile: { enabled: input.enabled },
      })
      const host: LoomExtensionHost = this
      return await host.callControlledApi({
        sessionId: input.sessionId,
        taskId: input.taskId,
        extensionId: input.extensionId,
        method: input.method,
        input: input.input,
      })
    },
    async dispose() {
      if (disposed) return
      disposed = true
      const records = [...activations.values()].reverse()
      safeLog(logger, 'info', { event: 'extension_host_dispose_started', count: records.length })
      activations.clear()
      policies.clear()
      bindings.clear()
      for (const record of records) {
        for (const disposer of record.capabilityDisposers.reverse()) disposer()
        await record.activation.dispose()
      }
      definitions.clear()
      safeLog(logger, 'info', { event: 'extension_host_dispose_completed', count: records.length })
    },
  }
}
