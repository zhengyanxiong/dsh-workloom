/**
 * Structural declarations for the DSH client surfaces this view consumes.
 *
 * The provider is an independent bundle, so it names only the members it uses
 * instead of importing the whole browser package set of the host.
 */

/**
 * One failure reported by a Remote method.
 */
export interface RemoteFailure {
  readonly code: string
  readonly message: string
}

/**
 * The result envelope every Remote method returns.
 */
export type RemoteResult<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: RemoteFailure }

/**
 * One extension call as the Remote carrier accepts it.
 */
export interface ExtensionCallRequest {
  readonly sessionId: string
  readonly taskId: string
  readonly extensionId: string
  readonly method: string
  readonly input: string
}

/**
 * One attempt inside a Loom task, as far as Session resolution needs it.
 */
export interface SnapshotAttempt {
  readonly sessionIds?: readonly string[] | undefined
}

/**
 * Availability overrides one task carries, keyed by extension id.
 */
export type SnapshotExtensionMap = Readonly<Record<string, { readonly enabled?: boolean | undefined }>>

/**
 * One Loom task, as far as Session resolution needs it.
 */
export interface SnapshotTask {
  readonly id?: string | undefined
  readonly attempts?: readonly SnapshotAttempt[] | undefined
  readonly extensions?: SnapshotExtensionMap | undefined
}

/**
 * The catalog snapshot fields the view reads.
 */
export interface CatalogSnapshotLike {
  readonly tasks?: readonly SnapshotTask[] | undefined
  readonly extensions?: SnapshotExtensionMap | undefined
}

/**
 * Where an extension's availability came from, in resolution order.
 */
export interface ExtensionAvailability {
  readonly enabled: boolean
  readonly source: 'task' | 'global' | 'default'
}

/**
 * The Remote methods this view calls through the mounted Loom namespace.
 */
export interface LoomRemoteFace {
  snapshot(): Promise<RemoteResult<CatalogSnapshotLike>>
  callExtension(request: ExtensionCallRequest): Promise<RemoteResult<{ readonly value: string }>>
}
