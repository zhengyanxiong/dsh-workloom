/**
 * Tree inspection and bounded-concurrency copying for workspace scratch archives.
 *
 * Node's `fs.cp` walks one directory tree with a single sequential loop, which
 * makes a scratch archive of tens of thousands of small files take minutes on
 * Windows. The archive copy knows every file up front (it has to fingerprint
 * them anyway), so it can copy independent files in parallel while preserving
 * the observed layout.
 */
import { createHash } from 'node:crypto'
import { copyFile, mkdir, readdir, readlink, stat, symlink, utimes } from 'node:fs/promises'
import { join } from 'node:path'

/** Parallel file copies; small scratch files dominated by per-file latency. */
export const ARCHIVE_COPY_CONCURRENCY = 16

/**
 * One recreated tree entry. Directories and symlinks are created before files
 * so parallel workers never race on a missing parent.
 */
export type ArchiveEntry =
  | { readonly kind: 'directory'; readonly path: string }
  | {
    readonly kind: 'file'
    readonly path: string
    readonly size: number
    readonly modified: number
  }
  | { readonly kind: 'symlink'; readonly path: string; readonly target: string }

/** A stable description of one scratch tree, used to detect an identical archive. */
export interface ArchiveTree {
  readonly root: string
  /** SHA-256 over relative paths, entry kinds, file sizes and modification times. */
  readonly fingerprint: string
  readonly files: number
  readonly bytes: number
  readonly entries: readonly ArchiveEntry[]
}

/** One copy-progress observation; `done` counts files, `bytes` counts copied file bytes. */
export interface ArchiveCopyProgress {
  readonly done: number
  readonly total: number
  readonly bytes: number
}

/** Optional copy knobs; tests pin concurrency while callers throttle progress. */
export interface ArchiveCopyOptions {
  readonly concurrency?: number
  readonly onProgress?: (progress: ArchiveCopyProgress) => void
}

function compareNames(left: { readonly name: string }, right: { readonly name: string }): number {
  return left.name < right.name ? -1 : left.name > right.name ? 1 : 0
}

/**
 * Walk one tree and describe it without copying anything.
 *
 * Top-level entries are reported by the caller, which distinguishes a missing
 * or empty `.loomtmp` from a real snapshot. Sockets, FIFOs and devices cannot be
 * recreated by a byte copy and are skipped rather than failing a cleanup.
 * @param root - absolute directory to inspect.
 * @returns the tree layout, file count, byte count and content identity.
 */
export async function inspectArchiveTree(root: string): Promise<ArchiveTree> {
  const entries: ArchiveEntry[] = []
  const hash = createHash('sha256')
  let files = 0
  let bytes = 0
  const visit = async (directory: string, prefix: string): Promise<void> => {
    const children = (await readdir(directory, { withFileTypes: true })).sort(compareNames)
    for (const child of children) {
      const path = prefix === '' ? child.name : `${prefix}/${child.name}`
      const full = join(directory, child.name)
      if (child.isSymbolicLink()) {
        const target = await readlink(full)
        hash.update(`link\0${path}\0${target}\n`)
        entries.push({ kind: 'symlink', path, target })
      } else if (child.isDirectory()) {
        hash.update(`dir\0${path}\n`)
        entries.push({ kind: 'directory', path })
        await visit(full, path)
      } else if (child.isFile()) {
        const info = await stat(full)
        hash.update(`file\0${path}\0${String(info.size)}\0${String(info.mtimeMs)}\n`)
        entries.push({ kind: 'file', path, size: info.size, modified: info.mtimeMs })
        files += 1
        bytes += info.size
      }
    }
  }
  await visit(root, '')
  return { root, fingerprint: hash.digest('hex'), files, bytes, entries }
}

/**
 * Recreate one inspected tree below `destination`.
 *
 * Parent directories and symlinks are created first, then regular files are
 * copied by a fixed worker pool. Timestamps are restored per file so an archive
 * still records when its scratch output was produced.
 * @param tree - inspected source tree.
 * @param destination - absent directory that receives the recreated tree.
 * @param options - concurrency and progress observer.
 */
export async function copyArchiveTree(
  tree: ArchiveTree,
  destination: string,
  options: ArchiveCopyOptions = {},
): Promise<void> {
  await mkdir(destination, { recursive: true })
  for (const entry of tree.entries) {
    if (entry.kind === 'directory') await mkdir(join(destination, entry.path), { recursive: true })
    else if (entry.kind === 'symlink') await symlink(entry.target, join(destination, entry.path))
  }
  const files = tree.entries.filter(entry => entry.kind === 'file')
  const total = files.length
  const workerCount = Math.max(1, Math.min(options.concurrency ?? ARCHIVE_COPY_CONCURRENCY, total))
  let cursor = 0
  let done = 0
  let bytes = 0
  const worker = async (): Promise<void> => {
    for (;;) {
      const entry = files[cursor]
      cursor += 1
      if (entry === undefined) return
      const target = join(destination, entry.path)
      await copyFile(join(tree.root, entry.path), target)
      await utimes(target, entry.modified / 1000, entry.modified / 1000)
      done += 1
      bytes += entry.size
      options.onProgress?.({ done, total, bytes })
    }
  }
  await Promise.all(Array.from({ length: workerCount }, worker))
}
