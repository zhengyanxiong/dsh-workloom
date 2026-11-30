/**
 * Read-only workspace creation plan.
 *
 * The dialog that creates an isolated workspace needs to show which Lock it
 * will use, which version repositories that Lock misses and whether an existing
 * workspace already drifted from its Lock. Everything here is read-only; the
 * authoritative admission check stays in `workspace-prepare.ts`.
 */
import type { CatalogSnapshot, VersionRecord } from '../../api/records.ts'
import type {
  WorkspacePlan, WorkspacePlanExistingWorkspace, WorkspacePlanLock, WorkspacePlanLockRepository,
} from '../../api/workspace-requests.ts'
import { CatalogError } from './errors.ts'
import { versionIn } from './selectors.ts'
import { workspaceBindings } from './schema.ts'

/**
 * Catalog surface required to inspect a workspace creation plan.
 */
export interface WorkspacePlanRuntime {
  snapshot(): CatalogSnapshot
  pathExists(path: string): Promise<boolean>
}

/**
 * Coverage of one Lock against the version's repositories.
 * @param sourceIds - repository ids pinned by the Lock.
 * @param versionIds - repository ids the version lists.
 * @returns full, partial or extra coverage.
 */
function coverageOf(sourceIds: ReadonlySet<string>, versionIds: ReadonlySet<string>): WorkspacePlanLock['coverage'] {
  const missing = [...versionIds].some(sourceId => !sourceIds.has(sourceId))
  if (missing) return 'partial'
  return [...sourceIds].some(sourceId => !versionIds.has(sourceId)) ? 'extra' : 'full'
}

/**
 * Compare one existing workspace with its Lock and the directories on disk.
 * @param runtime - catalog snapshot plus filesystem probe.
 * @param snapshot - catalog snapshot being inspected.
 * @param workspace - existing workspace of the version.
 * @param lockIds - repository ids pinned by the workspace's Lock, when present.
 * @returns drift arrays for the workspace.
 */
async function existingWorkspace(
  runtime: WorkspacePlanRuntime,
  snapshot: CatalogSnapshot,
  workspace: CatalogSnapshot['workspaces'][number],
  lockIds: ReadonlySet<string> | undefined,
): Promise<WorkspacePlanExistingWorkspace> {
  let bindings: ReturnType<typeof workspaceBindings> = []
  try { bindings = workspaceBindings(snapshot, workspace) } catch { /* a legacy record without a project keeps no binding view */ }
  const recordIds = new Set(bindings.map(binding => String(binding.sourceId)))
  const missingInWorkspace = lockIds === undefined ? [] : [...lockIds].filter(sourceId => !recordIds.has(sourceId))
  const missingOnDisk: string[] = []
  for (const binding of bindings) {
    if (!(await runtime.pathExists(binding.targetPath))) missingOnDisk.push(String(binding.sourceId))
  }
  return {
    workspaceId: String(workspace.id),
    mode: workspace.mode === 'direct' ? 'direct' : 'managed',
    lockId: String(workspace.lockId),
    missingInWorkspace,
    missingOnDisk,
  }
}

/**
 * Inspect the Lock a new workspace of one version would use.
 * @param runtime - catalog snapshot plus filesystem probe.
 * @param versionId - version whose workspace is being created.
 * @param lockId - Lock chosen by the user; omitted uses the latest Lock.
 * @returns candidate Locks, missing repositories, existing drift and a recommendation.
 */
export async function inspectWorkspacePlan(
  runtime: WorkspacePlanRuntime,
  versionId: VersionRecord['id'],
  lockId?: string,
): Promise<WorkspacePlan> {
  const snapshot = runtime.snapshot()
  const version = versionIn(snapshot, versionId)
  const versionSources = version.sources.map(source => ({ sourceId: String(source.sourceId), ref: source.ref }))
  const versionIds = new Set(versionSources.map(source => source.sourceId))
  const versionLocks = snapshot.locks.filter(lock => lock.versionId === version.id)
  let selected = versionLocks.at(-1)
  if (lockId !== undefined) {
    selected = versionLocks.find(lock => String(lock.id) === lockId)
    if (selected === undefined) throw new CatalogError('workspace_lock_unknown', lockId)
  }
  const latest = versionLocks.at(-1)
  const repoIds = (lock: (typeof versionLocks)[number] | undefined): Set<string> =>
    new Set((lock?.repositories ?? []).map(repository => String(repository.sourceId)))
  const refOf = (sourceId: string): string => versionSources.find(source => source.sourceId === sourceId)?.ref ?? ''
  const locks: WorkspacePlanLock[] = versionLocks.map(lock => {
    const ids = repoIds(lock)
    const repositories: WorkspacePlanLockRepository[] = lock.repositories.map(repository => ({
      sourceId: String(repository.sourceId),
      commit: repository.commit,
      ref: refOf(String(repository.sourceId)),
    }))
    return {
      id: String(lock.id),
      ...(lock.createdAt === undefined ? {} : { createdAt: lock.createdAt }),
      isLatest: lock === latest,
      isSelected: lock === selected,
      repositories,
      coverage: coverageOf(ids, versionIds),
    }
  })
  const selectedIds = repoIds(selected)
  const missingInLock = versionSources.filter(source => !selectedIds.has(source.sourceId))
  const extraInLock = [...selectedIds].filter(sourceId => !versionIds.has(sourceId))
  const existing: WorkspacePlanExistingWorkspace[] = []
  for (const workspace of snapshot.workspaces) {
    if (workspace.cleaned === true || workspace.versionId !== version.id) continue
    const workspaceLock = snapshot.locks.find(lock => lock.id === workspace.lockId)
    existing.push(await existingWorkspace(runtime, snapshot, workspace, workspaceLock === undefined ? undefined : repoIds(workspaceLock)))
  }
  const anyFull = locks.some(lock => lock.coverage === 'full')
  const recommendation: WorkspacePlan['recommendation'] = selected === undefined
    ? 'generate-lock'
    : coverageOf(selectedIds, versionIds) !== 'partial'
      ? 'create'
      : anyFull ? 'choose-lock' : 'generate-lock'
  return {
    versionId: String(version.id),
    ...(selected === undefined ? {} : { selectedLockId: String(selected.id) }),
    locks,
    missingInLock,
    extraInLock,
    existing,
    recommendation,
  }
}
