/**
 * Host-owned artifact access handed to a stage extension's controlled APIs.
 *
 * Extensions never read the catalog directly. They receive a narrow access
 * object scoped to the extension and caller; the Host owns identity, external
 * references, length bounds and the optimistic lock.
 */
import {
  LoomExtensionError,
  type LoomArtifactAccess,
  type LoomArtifactWriteOutput,
} from '../../api/extensions.ts'
import { STAGE_ARTIFACT_MAX_CHARS, type FlowExtensionId, type StageArtifact } from '../../domain/flow.ts'

/** Narrow persistence port; the catalog adapter lives in the Host service. */
export interface StageArtifactStore {
  list(): Promise<readonly StageArtifact[]>
  add(input: Omit<StageArtifact, 'id'>): Promise<StageArtifact>
}

/** One extension call's artifact scope. */
export interface StageArtifactRuntime {
  readonly store: StageArtifactStore
  readonly stageId: FlowExtensionId
  readonly externalRef: string
}

/** Current wall clock; the Host owns timestamps, not the extension. */
function nowIso(): string {
  return new Date().toISOString()
}

/**
 * Create the artifact access one controlled API call sees.
 *
 * @param runtime - store, stage identity and the external reference to stamp.
 * @returns the bounded, idempotent, optimistic-lock-aware access object.
 */
export function createStageArtifactAccess(runtime: StageArtifactRuntime): LoomArtifactAccess {
  const write = async (input: {
    readonly content: string
    readonly expectedUpdatedAt?: string | undefined
  }): Promise<LoomArtifactWriteOutput> => {
    const content = input.content.slice(0, STAGE_ARTIFACT_MAX_CHARS)
    if (content.trim() === '') {
      throw new LoomExtensionError('invalid-input', 'artifact content is empty')
    }
    const items = await runtime.store.list()
    const current = items
      .filter((artifact) => artifact.stageId === runtime.stageId)
      .at(-1)
    if (current !== undefined && current.content === content) {
      return { id: current.id, externalRef: current.externalRef, updatedAt: current.updatedAt }
    }
    if (input.expectedUpdatedAt !== undefined && input.expectedUpdatedAt !== current?.updatedAt) {
      throw new LoomExtensionError('revision-conflict', 'the artifact changed since the expected revision')
    }
    const at = nowIso()
    const artifact = await runtime.store.add({
      stageId: runtime.stageId,
      content,
      at,
      updatedAt: at,
      by: 'agent',
      externalRef: runtime.externalRef,
    })
    return {
      id: artifact.id,
      externalRef: artifact.externalRef,
      updatedAt: artifact.updatedAt,
    }
  }

  const list = async (input?: { readonly stageId?: string | undefined }): Promise<readonly StageArtifact[]> => {
    const items = await runtime.store.list()
    return input?.stageId === undefined
      ? items
      : items.filter((artifact) => artifact.stageId === input.stageId)
  }

  const read = async (input: { readonly id: string }): Promise<StageArtifact | undefined> => {
    const items = await runtime.store.list()
    return items.find((artifact) => artifact.id === input.id)
  }

  return { write, list, read }
}
