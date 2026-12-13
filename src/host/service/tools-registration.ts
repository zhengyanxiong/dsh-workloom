/**
 * Wires Loom's Agent-facing tools to the catalog, execution takeover and the
 * dev-flow stage runtime. The service facade only supplies dependencies.
 */
import type { Context } from '@deepseek-ai/cordis'
import type { Catalog } from '../catalog.ts'
import { dispatchExtensionForSession, type ExtensionDispatchDependencies } from './extension-dispatch.ts'
import { registerAgentTools } from './agent-tools.ts'
import type { LoomExtensionCall } from '../tools.ts'
import type { LoomExtensionHost } from '../../api/extensions.ts'
import type { StageRuntime } from './stage-runtime.ts'

/** Host dependencies for the Agent tool registration. */
export interface ToolRegistrationDeps {
  readonly ctx: Context
  readonly catalog: Catalog
  readonly refresh: () => void
  readonly takeover: (sessionId: string) => Promise<Record<string, unknown>>
  readonly extensionDispatch: (catalog: Catalog) => ExtensionDispatchDependencies
  readonly findSessionBinding: (sessionId: string) => { readonly taskId: string } | undefined
  readonly stage: StageRuntime
  readonly extensionHost: LoomExtensionHost
  readonly warn: (message: string) => void
}

/**
 * Register the Loom tools and bridge extension calls into the stage machine.
 *
 * @param deps - host context, catalog and the stage runtime.
 */
export function registerLoomTools(deps: ToolRegistrationDeps): void {
  const callExtension: LoomExtensionCall = async request => {
    const value = await dispatchExtensionForSession(deps.extensionDispatch(deps.catalog), request)
    deps.ctx.emit('loom/extension-called', request.sessionId, request.extensionId, request.method)
    const binding = deps.findSessionBinding(request.sessionId)
    if (binding !== undefined) {
      try {
        await deps.stage.afterExtensionCall(String(binding.taskId), request.extensionId, request.method, value)
      } catch (error) {
        deps.warn(`loom: stage observation failed: ${String(error)}`)
      }
    }
    deps.refresh()
    return value
  }
  registerAgentTools(deps.ctx, deps.catalog, deps.refresh, deps.takeover, callExtension, input => {
    void deps.stage.onReviewRequested(input).catch(error => {
      deps.warn(`loom: stage review request failed: ${String(error)}`)
    })
  }, () => deps.extensionHost.listExtensions())
}
