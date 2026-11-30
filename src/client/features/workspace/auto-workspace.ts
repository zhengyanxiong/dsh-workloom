/**
 * Build the Host-owned request for an auto-created managed workspace.
 *
 * The browser supplies the parent directory and name only; the Host joins them
 * with its native separator, so a Windows parent can never produce a mixed
 * `/` and `\` path that its path-identity check rejects.
 */
import type { Lock, PrepareWorkspaceRequest } from 'dsh-workloom/types'
import { workspaceBranch } from './workspace-refs.ts'

/**
 * User-supplied fields for an auto-created workspace.
 */
export interface AutoWorkspaceInput {
  readonly parentPath: string
  readonly name: string
  readonly branchPrefix?: string | undefined
  readonly branchName?: string | undefined
}

/**
 * Build a managed workspace request for one version Lock.
 * @param versionId - version that owns the workspace.
 * @param lock - baseline whose repositories the workspace covers.
 * @param workspace - parent directory and branch naming supplied by the user.
 * @returns a request the Host uses to join the root path itself.
 */
export function autoWorkspaceRequest(
  versionId: string,
  lock: Lock,
  workspace: AutoWorkspaceInput,
): PrepareWorkspaceRequest {
  const branch = workspaceBranch(workspace.branchPrefix, workspace.name, workspace.branchName)
  const branches = Object.fromEntries(lock.repositories.map(repository => [String(repository.sourceId), branch]))
  return {
    auto: { parentPath: workspace.parentPath, name: workspace.name },
    versionId,
    lockId: lock.id,
    mode: 'managed',
    branches,
    requireBranches: true,
  }
}
