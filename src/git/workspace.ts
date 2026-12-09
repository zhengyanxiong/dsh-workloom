import { execFile as execFileCallback } from 'node:child_process'
import { appendFile, lstat, mkdir, readFile, readdir, realpath, rm, rmdir, stat, symlink, unlink } from 'node:fs/promises'
import { promisify } from 'node:util'
import { basename, dirname, isAbsolute, join, normalize, relative, resolve, sep } from 'node:path'

/** Quote one repository path for Git's `safe.directory`; Git paths use forward slashes on Windows. */
function safeDirectory(path: string): string {
  return process.platform === 'win32' ? path.replaceAll('\\', '/') : path
}

/** Trust only the repository this invocation explicitly targets, then keep user config disabled. */
function trustTarget(args: readonly string[]): string[] {
  const index = args.indexOf('-C')
  const directory = args[index + 1]
  return directory === undefined ? [] : ['-c', `safe.directory=${safeDirectory(directory)}`]
}

async function execFile(command: string, args: string[], options: { windowsHide: boolean; timeout?: number }) {
  // Git diff output can legitimately exceed Node's 1 MB default; a direct
  // workspace may show a large branch diff without being an error.
  const maxBuffer = 64 * 1024 * 1024
  const env: NodeJS.ProcessEnv = {}
  for (const key of ['PATH', 'SystemRoot', 'WINDIR', 'HOME', 'TMPDIR', 'TMP', 'TEMP']) {
    if (process.env[key] !== undefined) env[key] = process.env[key]
  }
  env.GIT_CONFIG_NOSYSTEM = '1'
  env.GIT_CONFIG_GLOBAL = process.platform === 'win32' ? 'NUL' : '/dev/null'
  env.GIT_TERMINAL_PROMPT = '0'
  return promisify(execFileCallback)(command, ['-c', `core.hooksPath=${process.platform === 'win32' ? 'NUL' : '/dev/null'}`, ...trustTarget(args), ...args], { ...options, env, maxBuffer })
}
const COMMIT = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/u

/** One local repository worktree requested for a prepared workspace. */
export interface WorkspaceRepository {
  readonly repo: string
  readonly path: string
  readonly commit: string
  readonly branch?: string
}
/** Result of a successful multi-repository preparation. */
export interface PreparedWorkspace {
  readonly root: string
  readonly worktrees: readonly string[]
}
/** Human-readable explanation for each workspace preparation failure code. */
const PREPARATION_ERROR_DESCRIPTION: Readonly<Record<string, string>> = {
  invalid_path: 'the repository path is not a safe relative workspace path',
  invalid_root: 'the workspace root must be an absolute path',
  empty_workspace: 'the workspace needs at least one repository',
  invalid_target: 'the repository target must be an absolute path',
  overlapping_paths: 'repository paths overlap inside the workspace',
  existing_target: 'a repository target already exists',
  existing_root: 'the workspace root already exists',
  invalid_commit: 'the requested commit is not a valid full Git commit hash',
  invalid_branch: 'the requested branch name is invalid',
  branch_mismatch: 'the branch tip differs from the Lock commit',
  branch_checked_out: 'the branch is already checked out in another worktree',
  branch_exists: 'the branch already exists',
  branch_create_failed: 'the branch could not be created',
  branches_failed: 'one or more workspace branches could not be reconciled',
  commit_failed: 'the workspace commit failed',
  diff_failed: 'the workspace diff could not be read',
  status_failed: 'the workspace status could not be read',
  worktree_add_failed: 'the Git worktree could not be created',
  invalid_worktree: 'the Git worktree is invalid',
  link_failed: 'the workspace link could not be created',
  dubious_ownership: 'Git refuses this repository because its directory owner differs',
  local_repository_required: 'the source must be a local Git repository',
  invalid_repository: 'the repository could not be read',
  git_not_found: 'the Git executable was not found',
  invalid_ref: 'the repository ref is invalid',
}
/** Preparation failure with independent rollback diagnostics. */
export class WorkspacePreparationError extends Error {
  constructor(readonly code: string, readonly rollbackErrors: readonly string[] = [], cause?: unknown, readonly detail?: string) {
    const description = PREPARATION_ERROR_DESCRIPTION[code] ?? 'workspace preparation failed'
    super(`${code}: ${description}${detail === undefined || detail === '' ? '' : ` (${detail})`}${rollbackErrors.length === 0 ? '' : `; rollback: ${rollbackErrors.join('; ')}`}`, { cause })
    this.name = 'WorkspacePreparationError'
  }
}

/** Keep Git's own diagnostic short enough to travel through a Remote failure. */
function gitDetail(error: unknown): string | undefined {
  const stderr = (error as { stderr?: unknown } | null)?.stderr
  const message = error instanceof Error ? error.message : undefined
  const text = typeof stderr === 'string' && stderr.trim() !== '' ? stderr : message
  if (typeof text !== 'string') return undefined
  const line = text.split(/\r?\n/u).map(part => part.trim()).find(part => part !== '')
  return line === undefined ? undefined : line.slice(0, 300)
}

/**
 * Whether a diff failed because the Lock commit is not present in this
 * repository. Direct workspaces may point at a source checkout that never
 * received the pinned commit; comparing against the working tree keeps the
 * change view usable instead of failing the whole panel.
 *
 * @param error - Git invocation failure.
 * @returns true when Git could not resolve the baseline object.
 */
function missingBaseline(error: unknown): boolean {
  const detail = gitDetail(error) ?? ''
  return /bad object|unknown revision|invalid object name|ambiguous argument|not a valid object name/iu.test(detail)
}

// Editor scratch files are not task changes; showing a binary `.swp` entry
// hides the files the reader actually wants to compare.
const WORKSPACE_NOISE = /\.sw[op]$|(?:^|\/)\.DS_Store$/u

const EMPTY_TREE_SHA1 = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'
const EMPTY_TREE_SHA256 = '6ef19b41225c5369f1c104d45d8d85efa9b057b53b14b4b9b939dd74decc5321'

/**
 * Resolve the empty-tree object id for a repository's hash format.
 *
 * A direct workspace whose Lock commit was never fetched still needs a
 * baseline. Comparing against the empty tree shows every file the task
 * produced, including work the Agent already committed, instead of only the
 * untracked leftovers.
 *
 * @param directory - repository worktree.
 * @returns the empty tree object id.
 */
async function emptyTree(directory: string): Promise<string> {
  try {
    const format = (await execFile('git', ['-C', directory, 'rev-parse', '--show-object-format'], { windowsHide: true })).stdout.trim()
    return format === 'sha256' ? EMPTY_TREE_SHA256 : EMPTY_TREE_SHA1
  } catch {
    return EMPTY_TREE_SHA1
  }
}

function safeRelativePath(path: string): string {
  if (path === '.') return '.'
  if (path.length === 0 || isAbsolute(path) || path.includes('\\') || path.includes(':') || /[\x00-\x1f]/u.test(path)
    || path.split('/').some(part => part === '' || part === '.' || part === '..' || part.trim() !== part)) throw new WorkspacePreparationError('invalid_path')
  const normalized = normalize(path)
  if (normalized === '.' || normalized.startsWith(`..${sep}`) || normalized === '..' || normalized.includes(`${sep}.git${sep}`) || normalized.endsWith(`${sep}.git`)) {
    throw new WorkspacePreparationError('invalid_path')
  }
  const parts = normalized.split(sep)
  if (parts.some(part => part === '' || part === '.' || part === '..' || part.toLowerCase() === '.git')) throw new WorkspacePreparationError('invalid_path')
  return normalized
}

function inside(root: string, target: string): boolean {
  const rel = relative(root, target)
  return rel !== '' && !rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel)
}

async function exists(path: string): Promise<boolean> {
  try { await lstat(path); return true } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false
    throw error
  }
}

async function localRepository(repo: string): Promise<string> {
  if (!isAbsolute(repo) || !(await stat(repo).then(value => value.isDirectory()).catch(() => false))) {
    throw new WorkspacePreparationError('local_repository_required', [], undefined, repo)
  }
  try {
    const result = await execFile('git', ['-C', repo, 'rev-parse', '--show-toplevel'], { windowsHide: true })
    const top = resolve(result.stdout.trim())
    if (!(await stat(top)).isDirectory()) throw new Error('not directory')
    return top
  } catch (error) {
    if (error instanceof WorkspacePreparationError) throw error
    const detail = gitDetail(error)
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new WorkspacePreparationError('git_not_found', [], error, repo)
    if (detail !== undefined && /dubious ownership/iu.test(detail)) throw new WorkspacePreparationError('dubious_ownership', [], error, `${repo} (${detail})`)
    throw new WorkspacePreparationError('invalid_repository', [], error, `${repo}${detail === undefined ? '' : ` (${detail})`}`)
  }
}

/** Resolve one local repository ref to an exact commit using argument-safe Git invocation.
 * @param repo - Absolute local Git repository path.
 * @param ref - Ref expression accepted by Git's commit verifier.
 * @returns the full SHA-1 or SHA-256 commit id.
 */
export async function resolveCommit(repo: string, ref: string): Promise<string> {
  const top = await localRepository(repo)
  if (ref.startsWith('-')) throw new WorkspacePreparationError('invalid_ref', [], undefined, ref)
  // A plain branch, tag or other simple ref is resolved against the default
  // remote first: a local branch may lag the commit the user means by it.
  const remoteFirst = /^[A-Za-z0-9._/-]+$/u.test(ref) && ref !== 'HEAD' && !/^[0-9a-f]{7,64}$/iu.test(ref)
  if (remoteFirst) {
    const fetched = await fetchCommit(top, ref)
    if (fetched !== undefined) return fetched
  }
  try {
    return await verifyCommit(top, ref)
  } catch (error) {
    if (error instanceof WorkspacePreparationError && error.code !== 'invalid_commit') throw error
    if (!remoteFirst) {
      const fetched = await fetchCommit(top, ref)
      if (fetched !== undefined) return fetched
    }
    if (error instanceof WorkspacePreparationError) throw error
    const detail = gitDetail(error)
    throw new WorkspacePreparationError('invalid_commit', [], error, `${repo} @ ${ref}${detail === undefined ? '' : ` (${detail})`}`)
  }
}

/** Resolve the authored time of an already-resolved commit. */
export async function resolveCommitTime(repo: string, commit: string): Promise<string | undefined> {
  try {
    const top = await localRepository(repo)
    const result = await execFile('git', ['-C', top, 'show', '-s', '--format=%cI', commit], { windowsHide: true })
    const value = result.stdout.trim()
    if (value === '') return undefined
    const parsed = new Date(value)
    return Number.isNaN(parsed.getTime()) ? undefined : parsed.toISOString()
  } catch { return undefined }
}

/** Verify an already-fetched ref expression without network access. */
async function verifyCommit(repo: string, ref: string): Promise<string> {
  try {
    const result = await execFile('git', ['-C', repo, 'rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`], { windowsHide: true })
    const commit = result.stdout.trim()
    if (!COMMIT.test(commit)) throw new WorkspacePreparationError('invalid_commit', [], undefined, `${repo} @ ${ref}`)
    return commit
  } catch (error) {
    if (error instanceof WorkspacePreparationError) throw error
    throw new WorkspacePreparationError('invalid_commit', [], error, `${repo} @ ${ref}`)
  }
}

/** Fetch one ref from the repository's default remote and resolve FETCH_HEAD. */
async function fetchCommit(repo: string, ref: string): Promise<string | undefined> {
  if (ref === '' || ref.includes(':') || ref.startsWith('refs/')) return undefined
  let remotes: string
  try { remotes = (await execFile('git', ['-C', repo, 'remote'], { windowsHide: true })).stdout } catch { return undefined }
  const names = remotes.split(/\r?\n/u).map(name => name.trim()).filter(name => name !== '')
  if (names.length === 0) return undefined
  // A remote-tracking expression names the branch it tracks, so its freshness
  // comes from fetching that underlying branch from the same remote.
  const tracking = names.find(name => ref.startsWith(`${name}/`))
  const source = tracking === undefined ? (names.includes('origin') ? 'origin' : names[0]!) : tracking
  const target = tracking === undefined ? ref : ref.slice(tracking.length + 1)
  if (target === '' || target === 'HEAD') return undefined
  // A concurrent background refresh can hold a ref lock for a moment, so one
  // failed fetch is retried before the caller falls back to the local ref.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      await execFile('git', ['-C', repo, 'fetch', '--no-tags', '--quiet', source, target], { windowsHide: true })
      return await verifyCommit(repo, 'FETCH_HEAD')
    } catch {
      if (attempt === 1) return undefined
      await new Promise(resolve => setTimeout(resolve, 150))
    }
  }
  return undefined
}

/**
 * Commit selected or every uncommitted change in one worktree without pushing it.
 * Branch identity comes from the user's normal Git configuration; hooks and
 * interactive prompts stay disabled so a checkpoint cannot run repository code.
 * @param worktree - absolute local worktree path.
 * @param message - non-empty commit subject.
 * @param paths - relative paths to stage; omitted stages the whole worktree.
 * @returns the new commit id, or undefined when nothing was staged.
 */
export async function commitWorkingTree(worktree: string, message: string, paths?: readonly string[]): Promise<string | undefined> {
  const top = await localRepository(worktree)
  const selected = paths === undefined ? undefined : [...new Set(paths.map(path => safeRelativePath(path)))]
  if (selected !== undefined && selected.length === 0) return undefined
  const status = await workingTreeStatus(top)
  if (status.trim() === '') return undefined
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1' }
  for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES']) delete env[key]
  const run = async (args: string[]): Promise<string> => {
    const result = await promisify(execFileCallback)('git', [
      '-c', `core.hooksPath=${process.platform === 'win32' ? 'NUL' : '/dev/null'}`,
      ...trustTarget(args), ...args,
    ], { windowsHide: true, env })
    return result.stdout
  }
  try {
    await run(selected === undefined ? ['-C', top, 'add', '-A'] : ['-C', top, 'add', '-A', '--', ...selected])
    if (selected !== undefined) {
      try {
        await run(['-C', top, 'diff', '--cached', '--quiet'])
        return undefined
      } catch (error) {
        if ((error as { code?: unknown }).code !== 1) throw error
      }
    }
    await run(['-C', top, '-c', 'commit.gpgsign=false', 'commit', '--no-verify', '-m', message])
    const commit = (await run(['-C', top, 'rev-parse', 'HEAD'])).trim()
    if (!COMMIT.test(commit)) throw new WorkspacePreparationError('commit_failed')
    return commit
  } catch (error) {
    if (error instanceof WorkspacePreparationError) throw error
    throw new WorkspacePreparationError('commit_failed', [], error, gitDetail(error))
  }
}

/** Workspace-local directory for agent-generated scratch files. */
export const LOOM_TEMP_DIR = '.loomtmp'

/**
 * Create one workspace-level temporary directory and exclude it from every
 * repository whose working tree contains it. Local Git excludes stay out of
 * tracked `.gitignore` files, so reuse never turns scratch state into a commit.
 * @param root - absolute workspace root.
 * @param repositoryDirectories - working trees bound below the root.
 * @returns the absolute `.loomtmp` path.
 */
export async function ensureWorkspaceTempDirectory(root: string, repositoryDirectories: readonly string[]): Promise<string> {
  const tempPath = join(root, LOOM_TEMP_DIR)
  await mkdir(tempPath, { recursive: true })
  const canonicalTempPath = await realpath(tempPath)
  const seen = new Set<string>()
  for (const directory of repositoryDirectories) {
    const top = await realpath(await localRepository(directory))
    if (!inside(top, canonicalTempPath) || seen.has(top)) continue
    seen.add(top)
    const relativeTemp = relative(top, canonicalTempPath).split(sep).join('/')
    const rule = `/${relativeTemp}/`
    const excludePath = resolve(top, (await execFile('git', ['-C', top, 'rev-parse', '--git-path', 'info/exclude'], { windowsHide: true })).stdout.trim())
    let content = ''
    try { content = await readFile(excludePath, 'utf8') } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    }
    if (content.split(/\r?\n/u).includes(rule)) continue
    await mkdir(dirname(excludePath), { recursive: true })
    const prefix = content === '' || content.endsWith('\n') ? '' : '\n'
    await appendFile(excludePath, `${prefix}# Loom ephemeral workspace files\n${rule}\n`, 'utf8')
  }
  return tempPath
}

/** One repository whose checkout must follow the user's selected branch. */
export interface WorkspaceBranchSelection {
  readonly sourceId: string
  readonly directory: string
  readonly branch: string
}

const BRANCH_NAME = /^(?![-.])[A-Za-z0-9._/-]+$/u

/**
 * Check out each repository's selected branch and record the resulting HEAD.
 * A fetch refreshes the remote-tracking ref, but an existing local branch is
 * never reset: the returned HEAD is the real checkout baseline, including any
 * divergence from the version Lock.
 * @param selections - source identity, worktree directory and selected branch.
 * @returns source id to actual HEAD commit.
 */
export async function reconcileWorkspaceBranches(selections: readonly WorkspaceBranchSelection[]): Promise<Record<string, string>> {
  const heads: Record<string, string> = {}
  for (const selection of selections) {
    const top = await localRepository(selection.directory)
    if (!BRANCH_NAME.test(selection.branch) || selection.branch === 'HEAD') throw new WorkspacePreparationError('invalid_branch', [], undefined, selection.branch)
    let remotes: string[] = []
    try {
      remotes = (await execFile('git', ['-C', top, 'remote'], { windowsHide: true })).stdout.split(/\r?\n/u).map(name => name.trim()).filter(name => name !== '')
    } catch { remotes = [] }
    const remote = remotes.find(name => selection.branch.startsWith(`${name}/`))
    const branch = remote === undefined ? selection.branch : selection.branch.slice(remote.length + 1)
    if (remote !== undefined) {
      try {
        await execFile('git', ['-C', top, 'fetch', '--no-tags', '--quiet', remote, `+refs/heads/${branch}:refs/remotes/${remote}/${branch}`], { windowsHide: true })
      } catch { /* Local branches remain usable when the remote is offline or lacks the branch. */ }
    }
    const local = await branchTip(top, branch)
    const tracked = remote === undefined ? undefined : await refTip(top, `refs/remotes/${remote}/${branch}`)
    try {
      if (local !== undefined) await execFile('git', ['-C', top, 'switch', '--quiet', branch], { windowsHide: true })
      else if (remote !== undefined && tracked !== undefined) await execFile('git', ['-C', top, 'switch', '--quiet', '--track', '-c', branch, `${remote}/${branch}`], { windowsHide: true })
      else if (await refTip(top, `${branch}^{commit}`) !== undefined) await execFile('git', ['-C', top, 'switch', '--quiet', '--detach', branch], { windowsHide: true })
      else throw new WorkspacePreparationError('invalid_branch', [], undefined, selection.branch)
    } catch (error) {
      if (error instanceof WorkspacePreparationError) throw error
      const detail = gitDetail(error)
      throw new WorkspacePreparationError(/checked out/iu.test(detail ?? '') ? 'branch_checked_out' : 'branch_create_failed', [], error, detail ?? selection.branch)
    }
    heads[selection.sourceId] = await resolveHead(top)
  }
  return heads
}

/** Return porcelain status for one existing worktree without modifying it.
 * @param worktree - Absolute local worktree path.
 * @returns Git porcelain v1 status, empty when clean.
 */
export async function workingTreeStatus(worktree: string): Promise<string> {
  const top = await localRepository(worktree)
  try {
    const result = await execFile('git', ['-C', top, 'status', '--porcelain=v1', '--untracked-files=all'], { windowsHide: true })
    return result.stdout
  } catch (error) { throw new WorkspacePreparationError('status_failed', [], error) }
}


/** Resolve a worktree's current HEAD without changing it.
 * @param directory - Existing repository directory or worktree.
 * @returns the full current commit id.
 */
export async function resolveHead(directory: string): Promise<string> {
  const top = await localRepository(directory)
  try {
    const commit = (await execFile('git', ['-C', top, 'rev-parse', '--verify', 'HEAD'], { windowsHide: true })).stdout.trim()
    if (!COMMIT.test(commit)) throw new WorkspacePreparationError('invalid_commit', [], undefined, directory)
    return commit
  } catch (error) {
    if (error instanceof WorkspacePreparationError) throw error
    throw new WorkspacePreparationError('invalid_commit', [], error, directory)
  }
}

/** One repository exposed through a link below a Loom-created workspace root. */
export interface LinkedRepository {
  readonly path: string
  readonly target: string
}
/** One admitted linked repository, resolved but not yet linked. */
export interface LinkedRepositoryPlan {
  readonly request: LinkedRepository
  readonly path: string
  readonly target: string
  readonly link: string
}

/** Validate every linked repository and the root before any filesystem effect.
 * @param root - Absolute workspace root to create or continue.
 * @param repositories - Relative link path and existing repository target.
 * @param options - `existingRoot` continues a partially prepared workspace.
 * @returns the resolved root and one plan per repository.
 */
export async function planLinkedWorkspace(
  root: string,
  repositories: readonly LinkedRepository[],
  options: PreparePlanOptions = {},
): Promise<{ readonly root: string; readonly plans: readonly LinkedRepositoryPlan[] }> {
  const rootPath = resolve(root)
  if (!isAbsolute(root)) throw new WorkspacePreparationError('invalid_root')
  if (repositories.length === 0) throw new WorkspacePreparationError('empty_workspace')
  const plans: LinkedRepositoryPlan[] = []
  const seen = new Set<string>()
  for (const request of repositories.map(repository => ({ ...repository }))) {
    if (!isAbsolute(request.target)) throw new WorkspacePreparationError('invalid_target')
    const target = await localRepository(request.target)
    const path = safeRelativePath(request.path)
    if (path === '.') throw new WorkspacePreparationError('invalid_path')
    const link = resolve(rootPath, path)
    if (!inside(rootPath, link)) throw new WorkspacePreparationError('overlapping_paths')
    if ([...seen].some(other => other.toLowerCase() === link.toLowerCase() || inside(other.toLowerCase(), link.toLowerCase()) || inside(link.toLowerCase(), other.toLowerCase()))) throw new WorkspacePreparationError('overlapping_paths')
    seen.add(link)
    if (await exists(link)) throw new WorkspacePreparationError('existing_target')
    plans.push({ request, path, target, link })
  }
  if (options.existingRoot !== true && await exists(rootPath)) throw new WorkspacePreparationError('existing_root')
  return { root: rootPath, plans }
}

/**
 * Create one link below an existing Loom-owned root.
 * @param root - Existing workspace root.
 * @param plan - One admitted linked repository plan.
 * @returns parent directories this step created.
 */
export async function addLinkedWorkspaceLink(root: string, plan: LinkedRepositoryPlan): Promise<readonly string[]> {
  const createdDirs: string[] = []
  try {
    const parent = resolve(plan.link, '..')
    if (!(await exists(parent))) {
      let cursor = parent
      const missing: string[] = []
      while (cursor !== root && !(await exists(cursor))) {
        missing.push(cursor)
        cursor = resolve(cursor, '..')
      }
      for (const directory of missing.reverse()) {
        await mkdir(directory)
        createdDirs.push(directory)
      }
    }
    await symlink(plan.target, plan.link, process.platform === 'win32' ? 'junction' : 'dir')
    return createdDirs
  } catch (error) {
    for (const directory of [...createdDirs].reverse()) {
      try { await rmdir(directory) } catch { /* a non-empty or already-gone directory is reported through the link failure */ }
    }
    if (error instanceof WorkspacePreparationError) throw error
    throw new WorkspacePreparationError('link_failed', [], error, plan.link)
  }
}

/**
 * Remove one link; an already-missing link counts as removed so a retry succeeds.
 * @param link - Absolute link path.
 * @returns paths that could not be removed; empty on success.
 */
export async function removeLinkedWorkspaceLink(link: string): Promise<string[]> {
  try {
    await unlink(link)
    return []
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? [] : [link]
  }
}

/**
 * Remove a Loom-owned linked root after its links are gone.
 * @param root - Loom-owned workspace root.
 * @returns paths that could not be removed; empty on success.
 */
export async function removeLinkedWorkspaceRoot(root: string): Promise<string[]> {
  const errors: string[] = []
  try { await rm(join(root, '.dsh'), { recursive: true, force: true }) } catch { errors.push(join(root, '.dsh')) }
  try { await rmdir(root) } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') errors.push(root)
  }
  return errors
}

/** Create a Loom-owned root and link existing repositories into it.
 * @param root - New absolute workspace root; it must not already exist.
 * @param repositories - Relative link path and existing repository target.
 * @returns created root and link paths; removal only ever deletes the links.
 */
export async function createLinkedWorkspace(root: string, repositories: readonly LinkedRepository[]): Promise<PreparedWorkspace> {
  const { root: rootPath, plans } = await planLinkedWorkspace(root, repositories)
  const created: string[] = []
  try {
    await mkdir(rootPath, { recursive: true, mode: 0o700 })
    for (const plan of plans) {
      await addLinkedWorkspaceLink(rootPath, plan)
      created.push(plan.link)
    }
    return { root: rootPath, worktrees: plans.map(item => item.link) }
  } catch (error) {
    const rollbackErrors: string[] = []
    for (const link of [...created].reverse()) {
      rollbackErrors.push(...await removeLinkedWorkspaceLink(link).then(errors => errors.map(failed => `remove link ${failed}: failed`)))
    }
    try { await rm(rootPath, { recursive: true, force: true }) } catch (rollback) { rollbackErrors.push(`remove root ${rootPath}: ${String(rollback)}`) }
    if (error instanceof WorkspacePreparationError) throw new WorkspacePreparationError(error.code, rollbackErrors, error, error.detail)
    throw new WorkspacePreparationError('link_failed', rollbackErrors, error)
  }
}

/** Remove only links created by {@link createLinkedWorkspace}, then the Loom-owned root.
 * @param root - Loom-owned workspace root.
 * @param links - Link paths recorded in the workspace bindings.
 * @returns paths that could not be removed; empty when cleanup completed.
 */
export async function removeLinkedWorkspace(root: string, links: readonly string[]): Promise<string[]> {
  const errors: string[] = []
  for (const link of links) errors.push(...await removeLinkedWorkspaceLink(link))
  errors.push(...await removeLinkedWorkspaceRoot(root))
  return errors
}

async function branchTip(repo: string, branch: string): Promise<string | undefined> {
  return refTip(repo, `refs/heads/${branch}`)
}

async function refTip(repo: string, ref: string): Promise<string | undefined> {
  try {
    return (await execFile('git', ['-C', repo, 'rev-parse', '--verify', ref], { windowsHide: true })).stdout.trim()
  } catch { return undefined }
}

async function branchCheckedOut(repo: string, branch: string): Promise<boolean> {
  const listing = (await execFile('git', ['-C', repo, 'worktree', 'list', '--porcelain'], { windowsHide: true })).stdout
  return listing.split(/\r?\n/u).some(line => line.trim() === `branch refs/heads/${branch}`)
}

/** One admitted repository, resolved against the filesystem but not yet materialized. */
export interface WorkspaceRepositoryPlan {
  readonly request: WorkspaceRepository
  readonly repo: string
  readonly target: string
  readonly branch: string | undefined
}
/** One materialized worktree plus the state needed to undo exactly this step. */
export interface AddedWorkspaceWorktree {
  readonly plan: WorkspaceRepositoryPlan
  readonly createdBranch: boolean
  readonly createdDirs: readonly string[]
}
/** Admission options for a preparation step sequence. */
export interface PreparePlanOptions {
  /** A retry continues on the root a previous attempt created. */
  readonly existingRoot?: boolean | undefined
}

/**
 * Validate every repository and the root before any filesystem effect.
 * @param root - Absolute workspace root to create or continue.
 * @param repositories - Local repositories, relative paths and exact commits.
 * @param options - `existingRoot` continues a partially prepared workspace.
 * @returns the resolved root and one plan per repository.
 */
export async function planWorkspace(
  root: string,
  repositories: readonly WorkspaceRepository[],
  options: PreparePlanOptions = {},
): Promise<{ readonly root: string; readonly plans: readonly WorkspaceRepositoryPlan[] }> {
  const requests = repositories.map(request => ({ ...request }))
  const rootPath = resolve(root)
  if (!isAbsolute(root)) throw new WorkspacePreparationError('invalid_root')
  if (repositories.length === 0) throw new WorkspacePreparationError('empty_workspace')
  const plans: WorkspaceRepositoryPlan[] = []
  const seen = new Set<string>()
  for (const request of requests) {
    const repo = await localRepository(request.repo)
    if (!COMMIT.test(request.commit)) throw new WorkspacePreparationError('invalid_commit')
    const path = safeRelativePath(request.path)
    const target = resolve(rootPath, path)
    if ((!inside(rootPath, target) && target !== rootPath) || [...seen].some(other => other.toLowerCase() === target.toLowerCase() || inside(other.toLowerCase(), target.toLowerCase()) || inside(target.toLowerCase(), other.toLowerCase()))) throw new WorkspacePreparationError('overlapping_paths')
    seen.add(target)
    if (await exists(target)) throw new WorkspacePreparationError('existing_target')
    if (request.branch !== undefined && !/^(?![-.])[A-Za-z0-9._/-]+$/u.test(request.branch)) throw new WorkspacePreparationError('invalid_branch')
    plans.push({ request, repo, target, branch: request.branch })
  }
  if (options.existingRoot !== true && await exists(rootPath)) throw new WorkspacePreparationError('existing_root')
  return { root: rootPath, plans }
}

/**
 * Create the Loom-owned workspace root after {@link planWorkspace} admitted it.
 * @param root - Absolute root that must not exist yet.
 */
export async function createWorkspaceRoot(root: string): Promise<void> {
  await mkdir(root, { mode: 0o700 })
}

/**
 * Materialize one planned worktree, creating missing parents; a failure removes
 * only this step's residue so already materialized siblings survive.
 * @param root - Existing prepared workspace root.
 * @param plan - One admitted repository plan.
 * @returns the added worktree and the directories this step created.
 */
export async function addWorkspaceWorktree(root: string, plan: WorkspaceRepositoryPlan): Promise<AddedWorkspaceWorktree> {
  const createdDirs: string[] = []
  let createdBranch = false
  try {
    const parent = resolve(plan.target, '..')
    if (!(await exists(parent))) {
      let cursor = parent
      const missing: string[] = []
      while (cursor !== root && !(await exists(cursor))) {
        missing.push(cursor)
        cursor = resolve(cursor, '..')
      }
      for (const directory of missing.reverse()) {
        await mkdir(directory)
        createdDirs.push(directory)
      }
    }
    let args: string[]
    if (plan.branch === undefined) {
      args = ['-C', plan.repo, 'worktree', 'add', '--detach', '--', plan.target, plan.request.commit]
    } else {
      const tip = await branchTip(plan.repo, plan.branch)
      if (tip === undefined) {
        args = ['-C', plan.repo, 'worktree', 'add', '-b', plan.branch, '--', plan.target, plan.request.commit]
        createdBranch = true
      } else {
        if (tip !== plan.request.commit) throw new WorkspacePreparationError('branch_mismatch', [], undefined, plan.repo)
        if (await branchCheckedOut(plan.repo, plan.branch)) throw new WorkspacePreparationError('branch_checked_out', [], undefined, plan.repo)
        args = ['-C', plan.repo, 'worktree', 'add', '--', plan.target, plan.branch]
      }
    }
    await execFile('git', args, { windowsHide: true })
    return { plan, createdBranch, createdDirs }
  } catch (error) {
    const rollbackErrors = await undoWorkspaceWorktree(plan, createdDirs, createdBranch)
    if (error instanceof WorkspacePreparationError) throw new WorkspacePreparationError(error.code, rollbackErrors, error, error.detail)
    throw new WorkspacePreparationError('worktree_add_failed', rollbackErrors, error, gitDetail(error))
  }
}

/** Undo one in-flight worktree step without touching sibling worktrees. */
async function undoWorkspaceWorktree(plan: WorkspaceRepositoryPlan, createdDirs: readonly string[], createdBranch: boolean): Promise<string[]> {
  const rollbackErrors: string[] = []
  if (await exists(plan.target)) {
    try { await execFile('git', ['-C', plan.repo, 'worktree', 'remove', '--force', '--', plan.target], { windowsHide: true }) }
    catch (rollback) { rollbackErrors.push(`remove ${plan.target}: ${String(rollback)}`) }
  }
  if (createdBranch && plan.branch !== undefined) {
    try { await execFile('git', ['-C', plan.repo, 'branch', '-D', '--', plan.branch], { windowsHide: true }) }
    catch (rollback) { rollbackErrors.push(`remove branch ${plan.branch}: ${String(rollback)}`) }
  }
  for (const directory of [...createdDirs].reverse()) {
    try { await rmdir(directory) }
    catch (rollback) {
      if ((rollback as NodeJS.ErrnoException).code !== 'ENOENT') rollbackErrors.push(`remove directory ${directory}: ${String(rollback)}`)
    }
  }
  return rollbackErrors
}

/**
 * Remove one materialized worktree and the branch the preparation created.
 * @param repo - Local repository that owns the worktree.
 * @param directory - Absolute worktree directory.
 * @param branch - Branch recorded on the workspace binding.
 * @returns paths that could not be removed; empty on success.
 */
export async function removeWorkspaceWorktree(repo: string, directory: string, branch?: string): Promise<string[]> {
  const errors: string[] = []
  try {
    await execFile('git', ['-C', repo, 'worktree', 'remove', '--force', '--', directory], { windowsHide: true })
    if (branch !== undefined) await execFile('git', ['-C', repo, 'branch', '-D', '--', branch], { windowsHide: true })
  } catch { errors.push(directory) }
  return errors
}

/**
 * Create one task-owned root and detached worktrees; rollback only this call's creations on failure.
 * @param root - New absolute workspace root; it must not already exist.
 * @param repositories - Local repositories and exact commits to materialize.
 * @returns created root and worktree paths.
 */
export async function prepareWorkspace(root: string, repositories: readonly WorkspaceRepository[]): Promise<PreparedWorkspace> {
  const { root: rootPath, plans } = await planWorkspace(root, repositories)
  const added: AddedWorkspaceWorktree[] = []
  const createdDirs: string[] = []
  try {
    await createWorkspaceRoot(rootPath)
    createdDirs.push(rootPath)
    for (const plan of plans) {
      const step = await addWorkspaceWorktree(rootPath, plan)
      added.push(step)
      createdDirs.push(...step.createdDirs)
    }
    return { root: rootPath, worktrees: added.map(item => item.plan.target) }
  } catch (error) {
    const rollbackErrors: string[] = []
    for (const step of [...added].reverse()) {
      rollbackErrors.push(...await undoWorkspaceWorktree(step.plan, step.createdDirs, step.createdBranch))
    }
    for (const directory of [...createdDirs].reverse()) {
      try { await rmdir(directory) }
      catch (rollback) {
        if ((rollback as NodeJS.ErrnoException).code !== 'ENOENT') rollbackErrors.push(`remove directory ${directory}: ${String(rollback)}`)
      }
    }
    if (error instanceof WorkspacePreparationError) throw new WorkspacePreparationError(error.code, rollbackErrors, error, error.detail)
    throw new WorkspacePreparationError('worktree_add_failed', rollbackErrors, error)
  }
}

/** One changed file between a Lock commit and the worktree's current state. */
export interface WorkspaceFileChange {
  readonly path: string
  readonly added: number
  readonly deleted: number
  readonly binary: boolean
  readonly before: boolean
  readonly after: boolean
  readonly hunks: readonly WorkspaceFileHunk[]
}
/** One unified hunk with absolute line numbers, matching the native diff view's input. */
export interface WorkspaceFileHunk {
  readonly oldStart: number
  readonly oldLines: number
  readonly newStart: number
  readonly newLines: number
  readonly lines: readonly string[]
}
/** One repository's working-tree changes since its Lock commit. */
export interface WorkspaceRepositoryChanges {
  readonly repo: string
  readonly directory: string
  readonly files: readonly WorkspaceFileChange[]
}
const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/u

/** Decode one Git C-style quoted path into the UTF-8 path Git displays. */
function unquoteGitPath(value: string): string {
  if (!value.startsWith('"') || !value.endsWith('"')) return value
  const bytes: number[] = []
  const text = value.slice(1, -1)
  const escapes: Readonly<Record<string, number>> = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13, '"': 34, '\\': 92 }
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]!
    if (character !== '\\') { bytes.push(...Buffer.from(character, 'utf8')); continue }
    const next = text[index + 1]
    if (next === undefined) break
    if (next >= '0' && next <= '7') {
      let octal = next
      while (octal.length < 3 && text[index + 2] !== undefined && text[index + 2]! >= '0' && text[index + 2]! <= '7') {
        octal += text[index + 2]
        index += 1
      }
      bytes.push(Number.parseInt(octal, 8))
      index += 1
      continue
    }
    const escaped = escapes[next]
    if (escaped === undefined) bytes.push(...Buffer.from(next, 'utf8'))
    else bytes.push(escaped)
    index += 1
  }
  return Buffer.from(bytes).toString('utf8')
}

/** Split a quoted or plain `diff --git` header into its old and new paths. */
function diffHeaderPaths(line: string): { oldPath: string; newPath: string } | undefined {
  const rest = line.slice('diff --git '.length)
  const quoted = /^("(?:\\.|[^"\\])*") ("(?:\\.|[^"\\])*")$/u.exec(rest)
  if (quoted !== null) return {
    oldPath: unquoteGitPath(quoted[1]!).replace(/^a\//u, ''),
    newPath: unquoteGitPath(quoted[2]!).replace(/^b\//u, ''),
  }
  const plain = /^a\/(.*?) b\/(.*)$/u.exec(rest)
  if (plain === null) return undefined
  return { oldPath: plain[1]!, newPath: plain[2]! }
}

function parseDiff(text: string): WorkspaceFileChange[] {
  const files: WorkspaceFileChange[] = []
  let path: string | undefined
  let added = 0
  let deleted = 0
  let binary = false
  let before = true
  let after = true
  let hunks: WorkspaceFileHunk[] = []
  let current: { oldStart: number; oldLines: number; newStart: number; newLines: number; lines: string[] } | undefined
  const flushFile = (): void => {
    if (path !== undefined) files.push({ path, added, deleted, binary, before, after, hunks })
    path = undefined; added = 0; deleted = 0; binary = false; before = true; after = true; hunks = []; current = undefined
  }
  for (const line of text.split('\n')) {
    if (line.startsWith('diff --git ')) {
      flushFile()
      path = diffHeaderPaths(line)?.newPath
      continue
    }
    if (path === undefined) continue
    if (line.startsWith('Binary files ')) { binary = true; continue }
    if (line.startsWith('new file mode ')) { before = false; continue }
    if (line.startsWith('deleted file mode ')) { after = false; continue }
    const hunk = HUNK.exec(line)
    if (hunk !== null) {
      current = { oldStart: Number(hunk[1]), oldLines: Number(hunk[2] ?? '1'), newStart: Number(hunk[3]), newLines: Number(hunk[4] ?? '1'), lines: [] }
      hunks.push(current)
      continue
    }
    if (current === undefined || line === '') continue
    if (line.startsWith('+')) { if (!line.startsWith('+++')) added += 1 }
    else if (line.startsWith('-')) { if (!line.startsWith('---')) deleted += 1 }
    else if (line === '\\ No newline at end of file') continue
    current.lines.push(line)
  }
  flushFile()
  return files
}

/**
 * Local and remote-tracking branches plus checked-out branch of one Git repository.
 */
export interface RepositoryBranches {
  /** Absolute repository root Git resolved for the requested path. */
  readonly topLevel: string
  /** Checked-out branch, absent for a detached HEAD. */
  readonly current?: string
  /**
   * Local branch names first, then remote-tracking refs such as `origin/main`,
   * each group sorted; a remote ref is a usable baseline expression.
   */
  readonly branches: readonly string[]
}

/** Wall-clock budget for one background remote refresh of the branch list. */
const BRANCH_REFRESH_TIMEOUT_MS = 20_000
/** Minimum gap between two background refreshes of the same repository. */
const BRANCH_REFRESH_INTERVAL_MS = 5 * 60_000
/** Repository roots with a background refresh in flight or recently finished. */
const branchRefreshes = new Map<string, { readonly at: number; readonly promise?: Promise<void> }>()

/**
 * Refresh one repository's remote-tracking refs without touching its worktree.
 *
 * A stale clone lists stale branches, so the branch picker refreshes the
 * default remote. Failures stay silent: offline or unauthenticated
 * repositories keep showing the refs they already have.
 * @param repo - absolute repository root.
 */
async function refreshRemoteRefs(repo: string): Promise<void> {
  let remotes: string
  try { remotes = (await execFile('git', ['-C', repo, 'remote'], { windowsHide: true })).stdout } catch { return }
  const names = remotes.split(/\r?\n/u).map(name => name.trim()).filter(name => name !== '')
  const remote = names.includes('origin') ? 'origin' : names[0]
  if (remote === undefined) return
  try {
    await execFile('git', ['-C', repo, 'fetch', '--prune', '--no-tags', '--quiet', remote], { windowsHide: true, timeout: BRANCH_REFRESH_TIMEOUT_MS })
  } catch { /* offline, unauthenticated or slow remotes still list local branches. */ }
}

/**
 * Start one background refresh unless this repository was refreshed recently.
 *
 * Branch listing must answer immediately, so the fetch never blocks the reply:
 * the picker shows the refs it already has and a follow-up read sees the
 * refreshed remote-tracking refs. Lock generation does not depend on this
 * refresh because ref resolution fetches the chosen ref itself.
 * @param repo - absolute repository root.
 */
function scheduleRemoteRefresh(repo: string): void {
  const now = Date.now()
  const previous = branchRefreshes.get(repo)
  if (previous !== undefined && (previous.promise !== undefined || now - previous.at < BRANCH_REFRESH_INTERVAL_MS)) return
  const promise = refreshRemoteRefs(repo).catch(() => undefined).then(() => { branchRefreshes.set(repo, { at: Date.now() }) })
  branchRefreshes.set(repo, { at: now, promise })
}

/**
 * List one repository's local and remote-tracking branches immediately.
 *
 * The reply never waits for the network: a stale remote is refreshed in the
 * background so a later read shows it. Whether a chosen ref is fresh is settled
 * when a Lock resolves it, because that resolution fetches the ref itself.
 * @param repo - Absolute local Git repository path or a directory inside it.
 * @returns resolved root, current branch and sorted branch names.
 */
export async function repositoryBranches(repo: string): Promise<RepositoryBranches> {
  const topLevel = await localRepository(repo)
  scheduleRemoteRefresh(topLevel)
  const refs = async (prefix: string): Promise<string[]> => {
    try {
      const result = await execFile('git', ['-C', topLevel, 'for-each-ref', '--format=%(refname:short)', prefix], { windowsHide: true })
      return result.stdout.split(/\r?\n/u).map(name => name.trim()).filter(name => name !== '')
    } catch (error) { throw new WorkspacePreparationError('branches_failed', [], error) }
  }
  const local = await refs('refs/heads')
  const remote = (await refs('refs/remotes')).filter(name => !name.endsWith('/HEAD'))
  let current: string | undefined
  try {
    const value = (await execFile('git', ['-C', topLevel, 'symbolic-ref', '--quiet', '--short', 'HEAD'], { windowsHide: true })).stdout.trim()
    if (value !== '') current = value
  } catch { /* A detached HEAD is a valid workspace state and has no branch name. */ }
  const sorted = (names: readonly string[]): string[] => [...new Set(names)].sort((a, b) => a.localeCompare(b))
  const branches = [...sorted(local), ...sorted(remote)]
  return { topLevel, ...(current === undefined ? {} : { current }), branches }
}

/**
 * Keep a worktree attached to a real branch, creating one at its current HEAD when detached.
 * @param directory - existing repository worktree.
 * @param branch - branch to create when the worktree is detached.
 * @returns the checked-out branch, which may already differ from the requested one.
 */
export async function ensureWorktreeBranch(directory: string, branch: string): Promise<string> {
  if (!/^(?![-.])[A-Za-z0-9._/-]+$/u.test(branch)) throw new WorkspacePreparationError('invalid_branch')
  let current: string
  try {
    current = (await execFile('git', ['-C', directory, 'symbolic-ref', '--quiet', '--short', 'HEAD'], { windowsHide: true })).stdout.trim()
  } catch (error) {
    if (/not a git repository/iu.test(String((error as { stderr?: string }).stderr))) throw new WorkspacePreparationError('invalid_worktree', [], error)
    current = ''
  }
  if (current !== '') return current
  try {
    await execFile('git', ['-C', directory, 'switch', '-c', branch], { windowsHide: true })
    return branch
  } catch (error) {
    if (/already exists/iu.test(String((error as { stderr?: string }).stderr))) throw new WorkspacePreparationError('branch_exists', [], error)
    throw new WorkspacePreparationError('branch_create_failed', [], error)
  }
}

/** Report whether any worktree has uncommitted or untracked files.
 * @param directories - prepared repository directories.
 * @returns true when Git status reports at least one entry.
 */
export async function workingTreeDirty(directories: readonly string[]): Promise<boolean> {
  for (const directory of directories) {
    try {
      const status = (await execFile('git', ['-C', directory, 'status', '--porcelain=v1', '-z', '--untracked-files=all'], { windowsHide: true })).stdout
      if (status !== '') return true
    } catch (error) { throw new WorkspacePreparationError('diff_failed', [], error) }
  }
  return false
}

/**
 * Read every repository's changes against the Lock baseline.
 * @param worktrees - prepared repository directories and their pinned commits.
 * @returns tracked changes plus untracked files as additions.
 */
export async function workingTreeChanges(worktrees: readonly { repo: string; directory: string; commit: string }[]): Promise<WorkspaceRepositoryChanges[]> {
  const results: WorkspaceRepositoryChanges[] = []
  for (const { repo, directory, commit } of worktrees) {
    if (!COMMIT.test(commit)) throw new WorkspacePreparationError('invalid_commit')
    let tracked: string
    let status: string
    try {
      tracked = (await execFile('git', ['-C', directory, 'diff', '--no-color', '--unified=3', commit], { windowsHide: true })).stdout
    } catch (error) {
      if (!missingBaseline(error)) throw new WorkspacePreparationError('diff_failed', [], error)
      try {
        const baseline = await emptyTree(directory)
        tracked = (await execFile('git', ['-C', directory, 'diff', '--no-color', '--unified=3', baseline], { windowsHide: true })).stdout
      } catch (fallback) {
        throw new WorkspacePreparationError('diff_failed', [], fallback)
      }
    }
    try {
      status = (await execFile('git', ['-C', directory, 'status', '--porcelain=v1', '-z', '--untracked-files=all'], { windowsHide: true })).stdout
    } catch (error) { throw new WorkspacePreparationError('diff_failed', [], error) }
    const files = parseDiff(tracked)
    for (const entry of status.split('\u0000')) {
      if (!entry.startsWith('?? ')) continue
      const relative = entry.slice(3)
      if (WORKSPACE_NOISE.test(relative)) continue
      let diff = ''
      try {
        diff = (await execFile('git', ['-C', directory, 'diff', '--no-index', '--no-color', '--unified=3', '/dev/null', relative], { windowsHide: true })).stdout
      } catch (error) {
        const output = (error as { stdout?: string }).stdout
        if (typeof output !== 'string') throw new WorkspacePreparationError('diff_failed', [], error)
        diff = output
      }
      files.push(...parseDiff(diff).map(file => ({ ...file, path: relative })))
    }
    results.push({ repo, directory, files })
  }
  return results
}

/**
 * Count changed files in worktrees without producing their diffs.
 *
 * This is the cheap path for a collapsed Diff badge: it asks Git for changed
 * names and untracked entries only, so it never parses hunks or reads file
 * contents.
 * @param worktrees - owning repository, worktree directory and comparison commit.
 * @returns changed-file count across every repository, including untracked files.
 */
export async function workingTreeChangeCount(worktrees: readonly { repo: string; directory: string; commit: string }[]): Promise<number> {
  let total = 0
  for (const { directory, commit } of worktrees) {
    if (!COMMIT.test(commit)) throw new WorkspacePreparationError('invalid_commit')
    try {
      let tracked: string
      try {
        tracked = (await execFile('git', ['-C', directory, 'diff', '--name-only', '-z', commit], { windowsHide: true })).stdout
      } catch (error) {
        if (!missingBaseline(error)) throw error
        const baseline = await emptyTree(directory)
        tracked = (await execFile('git', ['-C', directory, 'diff', '--name-only', '-z', baseline], { windowsHide: true })).stdout
      }
      total += tracked.split('\u0000').filter(Boolean).length
      const status = (await execFile('git', ['-C', directory, 'status', '--porcelain=v1', '-z', '--untracked-files=all'], { windowsHide: true })).stdout
      for (const entry of status.split('\u0000')) {
        if (entry.startsWith('?? ') && !WORKSPACE_NOISE.test(entry.slice(3))) total += 1
      }
    } catch (error) { throw new WorkspacePreparationError('diff_failed', [], error) }
  }
  return total
}

/**
 * Remove a prepared workspace's worktrees and then its root directory.
 * @param root - Workspace root created by {@link prepareWorkspace}.
 * @param repositories - owning repository and each worktree directory.
 * @returns directories this call failed to remove; empty when cleanup completed.
 */
export async function removeWorkspace(root: string, repositories: readonly { repo: string; directory: string; branch?: string }[]): Promise<string[]> {
  const errors: string[] = []
  for (const { repo, directory, branch } of repositories) errors.push(...await removeWorkspaceWorktree(repo, directory, branch))
  errors.push(...await removeWorkspaceRoot(root))
  return errors
}

/**
 * Remove a Loom-owned managed root and report leftovers instead of throwing.
 * @param root - Absolute workspace root.
 * @returns the root path when anything survived, otherwise an empty array.
 */
export async function removeWorkspaceRoot(root: string): Promise<string[]> {
  try {
    await rm(root, { recursive: true, force: true })
    return await exists(root) ? [`${root}: survived removal`] : []
  } catch (error) {
    return [`${root}: ${String(error)}`]
  }
}

/**
 * Count commits made in a worktree since its Lock baseline.
 * @param directory - prepared worktree.
 * @param baseline - the Lock commit the workspace was created at.
 * @returns the number of commits not present in the Lock.
 */
export async function commitsSince(directory: string, baseline: string): Promise<number> {
  try {
    const result = await execFile('git', ['-C', directory, 'rev-list', '--count', `${baseline}..HEAD`], { windowsHide: true })
    return Number.parseInt(result.stdout.trim(), 10) || 0
  } catch (error) { throw new WorkspacePreparationError('diff_failed', [], error) }
}

/** Latest committer timestamp (seconds) in `baseline..HEAD`; undefined on failure. */
export async function latestCommitTimestamp(directory: string, baseline: string): Promise<number | undefined> {
  try {
    const result = await execFile('git', ['-C', directory, 'log', '-1', '--format=%ct', `${baseline}..HEAD`], { windowsHide: true })
    const seconds = Number.parseInt(result.stdout.trim(), 10)
    return Number.isFinite(seconds) ? seconds : undefined
  } catch { return undefined }
}

/**
 * Count commits HEAD has that its configured upstream does not.
 * @param directory - prepared worktree or repository directory.
 * @returns the ahead count, or `undefined` when the branch has no upstream; never throws.
 */
export async function unpushedCommits(directory: string): Promise<number | undefined> {
  try {
    const result = await execFile('git', ['-C', directory, 'rev-list', '--count', '@{u}..HEAD'], { windowsHide: true })
    const count = Number.parseInt(result.stdout.trim(), 10)
    return Number.isFinite(count) ? count : undefined
  } catch { return undefined }
}


/**
 * Aggregate project skill bundles from repositories into a container root.
 * DSH discovers project skills only at the workspace root, so a multi-repository
 * container links each repository's `.dsh/skills` and `.agents/skills` entries
 * under `<root>/.dsh/skills`. Best-effort: one unreadable repository does not
 * fail workspace creation.
 * @param root - Workspace root DSH reads its project skills from.
 * @param repositories - real repository directories behind the workspace.
 * @returns link paths this call created, so direct workspaces can remove only their own links.
 */
export async function linkWorkspaceSkills(root: string, repositories: readonly string[]): Promise<string[]> {
  const destination = join(root, '.dsh', 'skills')
  const links: string[] = []
  let created = false
  for (const repository of repositories) {
    const prefix = basename(repository).replace(/[^A-Za-z0-9._-]/gu, '-')
    for (const relativeRoot of ['.dsh/skills', '.agents/skills'] as const) {
      let entries
      try { entries = await readdir(join(repository, relativeRoot), { withFileTypes: true }) } catch { continue }
      for (const entry of entries) {
        if (entry.name.startsWith('.')) continue
        try {
          if (!created) { await mkdir(destination, { recursive: true, mode: 0o700 }); created = true }
          const target = join(repository, relativeRoot, entry.name)
          const link = join(destination, `${prefix}--${entry.name}`)
          await symlink(target, link, process.platform === 'win32' ? (entry.isDirectory() ? 'junction' : 'file') : 'dir')
          links.push(link)
        } catch { /* A skill link is an optional discovery aid; never block the workspace. */ }
      }
    }
  }
  return links
}

/**
 * Remove only the skill links a direct workspace created, then the empty
 * `<root>/.dsh` directories that held them. A user-owned `.dsh` tree with other
 * entries survives untouched.
 * @param links - absolute link paths recorded on the workspace.
 * @returns paths that could not be removed; empty when cleanup completed.
 */
export async function removeWorkspaceSkills(links: readonly string[]): Promise<string[]> {
  const errors: string[] = []
  const directories = new Set<string>()
  for (const link of links) {
    try { await unlink(link) } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') errors.push(link)
    }
    directories.add(dirname(dirname(link)))
  }
  for (const dshDirectory of directories) {
    const skillsDirectory = join(dshDirectory, 'skills')
    try { await rmdir(skillsDirectory) } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT' && (error as NodeJS.ErrnoException).code !== 'ENOTEMPTY') errors.push(skillsDirectory)
    }
    try { await rmdir(dshDirectory) } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT' && (error as NodeJS.ErrnoException).code !== 'ENOTEMPTY') errors.push(dshDirectory)
    }
  }
  return errors
}
