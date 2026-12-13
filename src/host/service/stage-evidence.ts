/**
 * Host-owned evidence for stage checks: project commands and Ouroboros runs.
 *
 * The check handler only sees outcomes. This module resolves the task's
 * workspace, runs commands through the sandboxed shell executor with bounded
 * timeouts, and asks Ouroboros whether a claimed run really passed. Anything it
 * cannot establish is reported as `evidence_unavailable` so the stage machine
 * degrades to human review instead of passing on a guess.
 */
import { brandString } from '@deepseek-ai/dsh-brand'
import type {
  LoomExtensionCaller, OuroborosRunVerification, StageCommandOutcome, StageCommandSpec,
  StageEvidenceAccess,
} from '../../api/extensions.ts'
import { LoomExtensionError } from '../../api/extensions.ts'
import type { OuroborosProvider, OuroborosRunId } from '../../api/ouroboros.ts'
import { OuroborosProviderError } from '../../api/ouroboros.ts'
import type { Catalog } from '../catalog.ts'
import type { ShellExecutorPort } from './shell-port.ts'

/** Per-command deadline; the executor may cap it lower. */
export const COMMAND_TIMEOUT_MS = 120_000

/** Total budget across every command in one check. */
export const COMMAND_TOTAL_TIMEOUT_MS = 300_000

/** Bounded diagnostic tail kept per command. */
export const COMMAND_OUTPUT_TAIL = 4_000

function evidenceUnavailable(message: string): LoomExtensionError {
  return new LoomExtensionError('evidence_unavailable', message)
}

function tail(text: string): string {
  const trimmed = text.trim()
  return trimmed.length <= COMMAND_OUTPUT_TAIL ? trimmed : trimmed.slice(-COMMAND_OUTPUT_TAIL)
}

/** Inputs one evidence scope needs. */
export interface StageEvidenceInput {
  readonly catalog: () => Promise<Catalog>
  readonly caller: LoomExtensionCaller
  readonly shell?: ShellExecutorPort | undefined
  /** Resolved lazily so Settings changes apply to the next check. */
  readonly ouroboros?: (() => OuroborosProvider) | undefined
}

async function workspacePathOf(catalog: () => Promise<Catalog>, taskId: string): Promise<string | undefined> {
  const snapshot = (await catalog()).snapshot()
  const task = snapshot.tasks.find(candidate => candidate.id === taskId)
  const attempt = task?.attempts.at(-1)
  if (attempt === undefined) return undefined
  const workspace = snapshot.workspaces.find(candidate => candidate.id === attempt.workspaceId)
  if (workspace === undefined || workspace.cleaned === true) return undefined
  return workspace.rootPath ?? workspace.path
}

async function runCommands(
  input: StageEvidenceInput,
  commands: readonly StageCommandSpec[],
): Promise<readonly StageCommandOutcome[]> {
  if (commands.length === 0) return []
  const shell = input.shell
  if (shell === undefined) throw evidenceUnavailable('Host shell service is unavailable; cannot run project commands')
  const workdir = await workspacePathOf(input.catalog, String(input.caller.taskId))
  if (workdir === undefined) throw evidenceUnavailable('task has no prepared workspace; cannot run project commands')
  const deadline = Date.now() + COMMAND_TOTAL_TIMEOUT_MS
  const outcomes: StageCommandOutcome[] = []
  for (const item of commands) {
    const remaining = deadline - Date.now()
    if (remaining <= 0) throw evidenceUnavailable(`project commands exceeded ${String(COMMAND_TOTAL_TIMEOUT_MS)} ms`)
    const spec = shell.resolve({
      command: item.command,
      workdir,
      timeoutMs: Math.min(COMMAND_TIMEOUT_MS, remaining),
      onExpiry: 'kill',
    })
    const execution = await shell.execute(spec)
    const result = await execution.result()
    if (result.timedOut) {
      throw evidenceUnavailable(`command "${item.name}" timed out after ${String(result.timeoutMs ?? COMMAND_TIMEOUT_MS)} ms`)
    }
    if (result.aborted) throw evidenceUnavailable(`command "${item.name}" was aborted`)
    outcomes.push({
      name: item.name,
      command: item.command,
      exitCode: result.exitCode,
      timedOut: false,
      output: tail([result.stdout.text, result.stderr.text].filter(text => text !== '').join('\n')),
      ...(result.sandbox === undefined ? {} : { sandboxMode: result.sandbox.mode }),
      ...(result.sandbox?.denied === true ? { sandboxDenied: true } : {}),
    })
  }
  return outcomes
}

function runStatus(status: string): OuroborosRunVerification['status'] {
  if (status === 'passed') return 'passed'
  if (status === 'failed' || status === 'not_run') return 'failed'
  if (status === 'queued' || status === 'running') return 'running'
  return 'unknown'
}

async function verifyOuroborosRun(input: StageEvidenceInput, runId: string): Promise<OuroborosRunVerification> {
  const client = input.ouroboros?.()
  if (client === undefined) throw evidenceUnavailable('Ouroboros is not configured; cannot verify the claimed run')
  try {
    const run = await client.getRun(brandString<OuroborosRunId>(runId))
    return {
      runId,
      status: runStatus(run.status),
      ...(run.error === undefined ? {} : { detail: run.error }),
    }
  } catch (error) {
    if (error instanceof OuroborosProviderError && error.code === 'run_not_found') {
      return { runId, status: 'not_found' }
    }
    if (error instanceof OuroborosProviderError) {
      throw evidenceUnavailable(`Ouroboros ${error.code}: ${error.message}`)
    }
    throw evidenceUnavailable(error instanceof Error ? error.message : String(error))
  }
}

/**
 * Build the evidence scope one extension call sees.
 *
 * @param input - catalog accessor, caller binding, shell and Ouroboros provider.
 * @returns bounded command execution and Ouroboros verification.
 */
export function createStageEvidence(input: StageEvidenceInput): StageEvidenceAccess {
  return {
    runCommands: commands => runCommands(input, commands),
    verifyOuroborosRun: runId => verifyOuroborosRun(input, runId),
  }
}
