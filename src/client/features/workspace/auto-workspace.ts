/**
 * Build the Host-owned request for an auto-created managed workspace.
 *
 * The browser supplies the parent directory and name only; the Host joins them
 * with its native separator, so a Windows parent can never produce a mixed
 * `/` and `\` path that its path-identity check rejects. The baseline Lock is
 * explicit: the creation form shows it before submitting instead of letting the
 * client silently pick the latest one.
 */
import type { PrepareWorkspaceRequest } from 'dsh-workloom/types'
import { workspaceBranch } from './workspace-refs.ts'

/**
 * User-supplied fields for an auto-created workspace.
 */
export interface AutoWorkspaceInput {
  readonly parentPath: string
  readonly name: string
  readonly branchPrefix?: string | undefined
  readonly branchName?: string | undefined
  /** Baseline Lock selected in the creation form. */
  readonly lockId: string
  /** Repository ids the selected Lock pins; one branch is created per entry. */
  readonly sourceIds: readonly string[]
  /**
   * User confirmed a partial workspace whose Lock misses version repositories.
   */
  readonly allowIncomplete?: boolean | undefined
}

/**
 * Build a managed workspace request for one explicitly selected Lock.
 * @param versionId - version that owns the workspace.
 * @param input - parent directory, branch naming and the selected Lock.
 * @returns a request the Host uses to join the root path itself.
 */
export function autoWorkspaceRequest(versionId: string, input: AutoWorkspaceInput): PrepareWorkspaceRequest {
  const branch = workspaceBranch(input.branchPrefix, input.name, input.branchName)
  const branches = Object.fromEntries(input.sourceIds.map(sourceId => [sourceId, branch]))
  return {
    auto: { parentPath: input.parentPath, name: input.name },
    versionId,
    lockId: input.lockId,
    mode: 'managed',
    branches,
    requireBranches: true,
    ...(input.allowIncomplete === true ? { allowIncomplete: true } : {}),
  }
}
