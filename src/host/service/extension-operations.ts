import { brandString, type Branded } from '@deepseek-ai/dsh-brand'
import type { ExtensionSmokeRequest, ExtensionSmokeResult, LoomExtensionHost, LoomSessionId, LoomTaskId } from '../../api/extensions.ts'
import type { ApiTestingRun } from '../../extensions/api-testing/contract.ts'
import { apiTestingExtension } from '../../extensions/api-testing/definition.ts'
import { serviceError } from './errors.ts'
import type { VersionContextRegistry } from './version-context.ts'

function parseApiTestingRun(value: unknown): ApiTestingRun {
  if (typeof value !== 'object' || value === null) throw serviceError('extension_smoke_failed', 'api-testing returned an invalid run')
  const run = value as Record<string, unknown>
  if (typeof run.runId !== 'string' || typeof run.caseName !== 'string' || typeof run.status !== 'string' || !['queued', 'running', 'passed', 'failed'].includes(run.status) || typeof run.variables !== 'object' || run.variables === null || Array.isArray(run.variables)) {
    throw serviceError('extension_smoke_failed', 'api-testing returned an invalid run')
  }
  const variables: Record<string, string> = {}
  for (const [key, entry] of Object.entries(run.variables)) {
    if (typeof entry !== 'string') throw serviceError('extension_smoke_failed', 'api-testing returned invalid variables')
    variables[key] = entry
  }
  return {
    runId: brandString<ApiTestingRun['runId']>(run.runId),
    caseName: run.caseName,
    status: run.status as ApiTestingRun['status'],
    variables,
    error: typeof run.error === 'string' ? run.error : undefined,
  }
}

/** Implements diagnostic Extension operations behind the Loom Remote facade. */
export class ExtensionOperations {
  private disposeApiTestingExtension: () => void = () => {}

  constructor(
    private readonly extensionHost: LoomExtensionHost,
    private readonly versionContext: VersionContextRegistry,
  ) {}

  /** Exercise the api-testing controlled APIs for one catalog-trusted Session. */
  async extensionSmoke(request: ExtensionSmokeRequest): Promise<ExtensionSmokeResult> {
    const sessionBinding = this.versionContext.findSessionBinding(brandString<Branded<'SessionId'>>(request.sessionId))
    if (sessionBinding === undefined || sessionBinding.taskId !== request.taskId) {
      throw serviceError('extension_binding_required')
    }
    const sessionId = brandString<LoomSessionId>(request.sessionId)
    const taskId = brandString<LoomTaskId>(request.taskId)
    const extensionId = brandString<import('../../api/extensions.ts').LoomExtensionId>('api-testing')
    this.disposeApiTestingExtension()
    this.disposeApiTestingExtension = this.extensionHost.register(apiTestingExtension)
    const disposeBinding = this.extensionHost.bindSession({ sessionId, taskId })
    let bindingReleased = false
    let result: { readonly create: ApiTestingRun; readonly get: ApiTestingRun } | undefined
    try {
      this.extensionHost.resolvePolicy({
        sessionId,
        taskId,
        extensionId,
        profile: { enabled: request.profile.enabled, config: request.profile.config },
      })
      const create = parseApiTestingRun(await this.extensionHost.callControlledApi({
        sessionId,
        taskId,
        extensionId,
        method: 'api-testing.create-run',
        input: { caseName: request.caseName },
      }))
      const get = parseApiTestingRun(await this.extensionHost.callControlledApi({
        sessionId,
        taskId,
        extensionId,
        method: 'api-testing.get-run',
        input: { runId: create.runId },
      }))
      result = { create, get }
    } finally {
      disposeBinding()
      bindingReleased = true
      this.disposeApiTestingExtension()
      this.disposeApiTestingExtension = () => {}
    }
    if (result === undefined) throw serviceError('extension_smoke_failed')
    return { ...result, bindingReleased }
  }
}
