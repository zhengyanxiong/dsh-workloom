/**
 * Startup helpers the Loom service runs once per process.
 *
 * Keeping the workspace prompt and reconciliation here lets `LoomService.init`
 * read as event wiring instead of growing another hundred lines.
 */
import { join } from 'node:path'
import type { Catalog } from '../catalog.ts'
import type { CatalogSnapshot } from '../../api/records.ts'
import { workspaceBindings } from '../catalog.ts'
import { fallbackBindings } from './inspection.ts'
import { ensureWorkspaceTempDirectory } from '../../git/workspace.ts'

/** Native runtime-context registration subset the Host calls. */
export interface PromptContextRegistrar {
  context(entry: {
    readonly name: string
    readonly order: number
    readonly required?: boolean | undefined
    readonly interpolate?: boolean | undefined
    readonly text: string | (() => string)
  }): () => void
}

/** Minimal Agent shape the startup context needs. */
export interface ContextAgent {
  readonly session: {
    readonly id: string
    readonly header: { readonly cwd?: string | undefined }
  }
  readonly ctx: { get(name: string): unknown }
}

/** Inputs for one Agent's workspace context registration. */
export interface AgentContextInput {
  readonly agent: ContextAgent
  readonly snapshot: CatalogSnapshot | undefined
  readonly warn: (message: string) => void
}

/**
 * Register the workspace/repository prompt for one live Agent.
 *
 * @param input - Agent, current catalog snapshot and a warning sink.
 */
export function appendWorkspaceContext(input: AgentContextInput): void {
  const cwd = input.agent.session.header.cwd
  if (cwd === undefined) return
  const workspace = input.snapshot?.workspaces.find(candidate =>
    candidate.cleaned !== true && (candidate.rootPath ?? candidate.path) === cwd)
  if (workspace === undefined) return
  const bindings = workspace.repositories ?? fallbackBindings(input.snapshot, workspace)
  const prompt = input.agent.ctx.get('systemPrompt') as PromptContextRegistrar | undefined
  const repositoryContext = bindings.some(binding => binding.path !== '.')
    ? [
        'It contains these repositories; use the mapped path below for each one:',
        ...bindings.map(binding =>
          `- ${binding.path === '.' ? '(workspace root)' : binding.path} -> ${binding.targetPath}${binding.branch === undefined ? '' : ` (branch ${binding.branch})`}`),
      ]
    : []
  try {
    prompt?.context({
      name: 'loom:workspace-repositories',
      order: 20,
      required: true,
      text: [
        `This Session runs in a Loom workspace whose only working directory is ${cwd}.`,
        ...repositoryContext,
        `Keep temporary or generated scratch files inside ${join(cwd, '.loomtmp')}; Loom excludes that directory from Git commits.`,
        'Skills from these repositories are aggregated into this workspace root, so the native session skill catalog discovers them automatically. When the catalog lists a matching skill, load it with the skill tool before acting instead of reading SKILL.md manually.',
      ].join('\n'),
    })
  } catch (error) {
    input.warn(`loom: workspace context registration failed for ${cwd}: ${String(error)}`)
  }
}

/**
 * Ensure every live workspace has its branches and scratch directory.
 *
 * @param catalog - opened catalog.
 * @param warn - warning sink for one workspace failure.
 */
export async function reconcileWorkspaces(catalog: Catalog, warn: (message: string) => void): Promise<void> {
  for (const workspace of catalog.snapshot().workspaces) {
    if (workspace.cleaned === true) continue
    try {
      const bound = await catalog.ensureWorkspaceBranches(workspace.id)
      const bindings = workspaceBindings(catalog.snapshot(), bound)
      await ensureWorkspaceTempDirectory(
        bound.rootPath ?? bound.path,
        bindings.map(binding => binding.targetPath),
      )
    } catch (error) {
      warn(`loom: workspace reconciliation failed for ${workspace.path}: ${String(error)}`)
    }
  }
}
