/**
 * Policy-checked dispatch for one Loom extension call.
 *
 * The Remote boundary and the Agent tool both reach an extension through this
 * module, so a caller cannot skip the Session→Task trust check or Loom's
 * availability policy by choosing a different entry point.
 */
import { brandString, type Branded } from '@deepseek-ai/dsh-brand'
import type { LoomExtensionHost, LoomExtensionId, LoomExtensionTaskConfig, LoomSessionId, LoomTaskId } from '../../api/extensions.ts'

/**
 * Session→Task facts the dispatcher reads from the catalog.
 *
 * Extension calls never touch the workspace files, so the lookup answers for a
 * Session attached to a Task even after that Task finished and its workspace was
 * cleaned: the Tests tab must still read the history of a completed Task.
 */
export interface ExtensionBindingLookup {
  findSessionTask(sessionId: Branded<'SessionId'>): { readonly taskId: string } | undefined
}

type ExtensionOverrides = Readonly<Record<string, LoomExtensionTaskConfig>>

/** Host-side dependencies one dispatcher instance uses. */
export interface ExtensionDispatchDependencies {
  readonly extensionHost: LoomExtensionHost
  /** Read current catalog overrides only after verifying the Session binding. */
  readonly policySnapshot: () => {
    readonly tasks: readonly { readonly id: string; readonly extensions?: ExtensionOverrides | undefined }[]
    readonly extensions?: ExtensionOverrides | undefined
  }
  readonly bindings: ExtensionBindingLookup
  /** Session ids that already hold a live host binding. */
  readonly liveBindings: ReadonlyMap<string, () => void>
}

/** One call that the caller's own boundary already authorized. */
export interface ExtensionDispatchRequest {
  readonly sessionId: string
  readonly taskId: string
  readonly extensionId: string
  readonly method: string
  readonly input: unknown
}

/** One call authorized only by the Session's own trusted binding. */
export interface ExtensionSessionDispatchRequest {
  readonly sessionId: string
  readonly extensionId: string
  readonly method: string
  readonly input: unknown
}

/** A catalog-trusted Session must still be bound; an unbound one is not authorized. */
export class ExtensionDispatchError extends Error {
  readonly code = 'extension_binding_required'

  constructor() {
    super('the Session is not bound to the requested Loom Task')
    this.name = 'ExtensionDispatchError'
  }
}

/**
 * Invoke one method with the transient host binding when the Session is not live.
 *
 * @param deps - host and its binding bookkeeping.
 * @param sessionId - the calling Session.
 * @param taskId - the Task the binding was trusted for.
 * @param request - extension, method and payload.
 * @returns the extension payload.
 */
async function dispatchBound(
  deps: ExtensionDispatchDependencies,
  sessionId: string,
  taskId: string,
  request: ExtensionSessionDispatchRequest,
): Promise<unknown> {
  const snapshot = deps.policySnapshot()
  const task = snapshot.tasks.find(entry => entry.id === taskId)
  if (task === undefined) throw new ExtensionDispatchError()
  const enabled = task.extensions?.[request.extensionId]?.enabled ?? snapshot.extensions?.[request.extensionId]?.enabled
  // A catalog-trusted Session that is not live yet has no host binding; bind it for this call only.
  const transientBinding = deps.liveBindings.has(sessionId)
    ? undefined
    : deps.extensionHost.bindSession({
      sessionId: brandString<LoomSessionId>(sessionId),
      taskId: brandString<LoomTaskId>(taskId),
    })
  try {
    return await deps.extensionHost.callExtension({
      sessionId: brandString<LoomSessionId>(sessionId),
      taskId: brandString<LoomTaskId>(taskId),
      extensionId: brandString<LoomExtensionId>(request.extensionId),
      method: request.method,
      input: request.input,
      enabled,
    })
  } finally {
    transientBinding?.()
  }
}

/**
 * Dispatch an explicit Session and Task pair.
 *
 * @param deps - host and catalog bindings.
 * @param request - the authorized call.
 * @returns the extension payload.
 * @throws ExtensionDispatchError when the pair is not the trusted binding.
 * @throws ExtensionHostError when policy or the extension rejects the call.
 */
export async function dispatchExtension(
  deps: ExtensionDispatchDependencies,
  request: ExtensionDispatchRequest,
): Promise<unknown> {
  const binding = deps.bindings.findSessionTask(brandString<Branded<'SessionId'>>(request.sessionId))
  if (binding === undefined || binding.taskId !== request.taskId) throw new ExtensionDispatchError()
  return await dispatchBound(deps, request.sessionId, request.taskId, request)
}

/**
 * Dispatch for the Task this Session is bound to.
 *
 * A caller that can only name its own Session cannot choose the Task, so the
 * resolved binding is the only authority for the pair.
 *
 * @param deps - host and catalog bindings.
 * @param request - the Session-scoped call.
 * @returns the extension payload.
 * @throws ExtensionDispatchError when the Session has no trusted binding.
 * @throws ExtensionHostError when policy or the extension rejects the call.
 */
export async function dispatchExtensionForSession(
  deps: ExtensionDispatchDependencies,
  request: ExtensionSessionDispatchRequest,
): Promise<unknown> {
  const binding = deps.bindings.findSessionTask(brandString<Branded<'SessionId'>>(request.sessionId))
  if (binding === undefined) throw new ExtensionDispatchError()
  return await dispatchBound(deps, request.sessionId, binding.taskId, request)
}
