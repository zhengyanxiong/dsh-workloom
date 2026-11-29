/** Project-scoped archive for workspace scratch files. */
import { randomUUID } from 'node:crypto'
import { cp, mkdir, readdir, rm, stat } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve } from 'node:path'
import type { WorkspaceArchiveProgress } from '../../api/records.ts'
import {
  copyArchiveTree, inspectArchiveTree, type ArchiveCopyProgress, type ArchiveTree,
} from './archive-tree.ts'

/** The only directory name an archive ever gets: an ISO stamp plus eight UUID hex digits. */
const ARCHIVE_NAME = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-[0-9a-f]{8}$/u

/** One successfully retained scratch snapshot. */
export interface WorkspaceArchive {
  readonly path: string
  readonly fingerprint: string
  readonly files: number
  readonly bytes: number
  /** True when an identical existing archive was reused instead of copied again. */
  readonly reused: boolean
}

/** Options for one archive operation. */
export interface ArchiveWorkspaceOptions {
  /** Observe file progress; the caller throttles catalog writes. */
  readonly onProgress?: (progress: WorkspaceArchiveProgress) => void
  /**
   * Return an existing archive that already holds this exact snapshot, so an
   * unchanged `.loomtmp` is never copied a second time.
   */
  readonly findReusable?: (tree: ArchiveTree) => Promise<string | undefined> | string | undefined
}

/**
 * Copy one archived snapshot back into the workspace scratch directory.
 * @param archivePath - archived directory to restore.
 * @param workspaceRoot - workspace root receiving `.loomtmp`.
 */
export async function restoreWorkspaceArtifact(archivePath: string, workspaceRoot: string): Promise<void> {
  const destination = join(workspaceRoot, '.loomtmp')
  await mkdir(destination, { recursive: true })
  await cp(archivePath, destination, { recursive: true, force: true })
}

/**
 * Inspect and copy a workspace's `.loomtmp` into a project archive destination.
 *
 * The tree is fingerprinted before any byte is copied. When the caller finds an
 * artifact with that same fingerprint the copy is skipped entirely, which makes
 * repeated cleanups of unchanged scratch files free.
 * @param workspaceRoot - absolute workspace root containing `.loomtmp`.
 * @param destinationRoot - archive directory for one project/workspace.
 * @param options - reuse lookup and progress observer.
 * @returns the retained archive, or undefined when there is nothing to archive.
 */
export async function archiveWorkspaceTemp(
  workspaceRoot: string,
  destinationRoot: string,
  options: ArchiveWorkspaceOptions = {},
): Promise<WorkspaceArchive | undefined> {
  const source = join(workspaceRoot, '.loomtmp')
  let tree: ArchiveTree
  try {
    if (!(await stat(source)).isDirectory()) return undefined
    tree = await inspectArchiveTree(source)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
  if (tree.entries.length === 0) return undefined
  const reusable = await options.findReusable?.(tree)
  if (reusable !== undefined) {
    return {
      path: reusable,
      fingerprint: tree.fingerprint,
      files: tree.files,
      bytes: tree.bytes,
      reused: true,
    }
  }
  const stamp = new Date().toISOString().replace(/[:.]/gu, '-')
  const destination = join(destinationRoot, `${stamp}-${randomUUID().slice(0, 8)}`)
  await mkdir(destinationRoot, { recursive: true })
  try {
    // The caller only renders done/total; the internal byte counter stays here.
    const forward = options.onProgress === undefined
      ? undefined
      : (next: ArchiveCopyProgress): void => {
        options.onProgress!({ done: next.done, total: next.total })
      }
    await copyArchiveTree(
      tree, destination, forward === undefined ? {} : { onProgress: forward },
    )
  } catch (error) {
    // A failed copy must not leave a half archive that the catalog cannot describe.
    await rm(destination, { recursive: true, force: true })
    throw error
  }
  return {
    path: destination,
    fingerprint: tree.fingerprint,
    files: tree.files,
    bytes: tree.bytes,
    reused: false,
  }
}

/**
 * Remove archive directories the catalog does not reference.
 *
 * Archives written by an older release could fail to persist their catalog
 * record (or belong to a record that cleanup later removed), leaving hundreds
 * of megabytes the UI can neither see nor restore. Only directories shaped
 * exactly like one archive are considered, so unrelated files under the
 * artifact root are never touched.
 * @param artifactsRoot - root that contains `<project>/<workspace>/<stamp>` archives.
 * @param referenced - absolute archive paths currently recorded by the catalog.
 * @returns the absolute paths that were removed.
 */
export async function pruneWorkspaceArchives(
  artifactsRoot: string,
  referenced: ReadonlySet<string>,
): Promise<string[]> {
  const removed: string[] = []
  for (const projectRoot of await directories(artifactsRoot)) {
    for (const workspaceRoot of await directories(projectRoot)) {
      for (const archiveRoot of await directories(workspaceRoot)) {
        const name = archiveRoot.slice(workspaceRoot.length + 1)
        if (!ARCHIVE_NAME.test(name)) continue
        const path = resolve(archiveRoot)
        if (referenced.has(path)) continue
        await rm(path, { recursive: true, force: true })
        removed.push(path)
      }
    }
  }
  return removed
}

/** List child directories; a missing parent simply has none. */
async function directories(parent: string): Promise<string[]> {
  try {
    return (await readdir(parent, { withFileTypes: true }))
      .filter(entry => entry.isDirectory())
      .map(entry => join(parent, entry.name))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
}

/**
 * Reject a stored archive path that escaped the artifact root.
 * @param artifactsRoot - trusted root.
 * @param path - catalog-recorded archive path.
 * @returns true when the path is absolute and stays below the root.
 */
export function isWorkspaceArchivePath(artifactsRoot: string, path: string): boolean {
  if (!isAbsolute(path)) return false
  const inside = relative(resolve(artifactsRoot), resolve(path))
  return inside !== '' && !inside.startsWith('..') && !isAbsolute(inside)
}
