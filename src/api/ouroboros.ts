import type { Branded } from '@deepseek-ai/dsh-brand'

/**
 * Public Loom extension id this package registers.
 */
export const OUROBOROS_EXTENSION_ID = 'ouroboros'
import { LoomExtensionError } from './extensions.ts'

/**
 * Opaque Ouroboros run identity.
 *
 * Branded so a run id cannot be confused with a case name or a task id at a call site.
 */
export type OuroborosRunId = Branded<'ouroboros.run.id'>

/**
 * Provider configuration owned by the profile, never by a task request.
 *
 * A task may only decide whether the extension is enabled; connection and
 * credentials stay out of reach of the caller.
 */
export interface OuroborosConfig {
  readonly baseUrl: string
  readonly envId: string
  readonly username: string
  /**
   * Environment variable used when no password is stored in the Workloom
   * settings file. Kept as a fallback so an operator can rotate a secret
   * without editing the settings file.
   */
  readonly passwordEnv: string
  /** Password stored by Workloom Settings; never returned to the client. */
  readonly password?: string | undefined
  readonly deadlineMs: number
}

/**
 * Redacted Ouroboros settings the Settings page may render.
 *
 * The password itself never crosses the Remote boundary; only whether one is
 * configured and where it comes from.
 */
export interface OuroborosConfigView {
  readonly baseUrl: string
  readonly envId: string
  readonly username: string
  readonly passwordEnv: string
  readonly passwordSet: boolean
  readonly passwordSource: 'config' | 'env' | 'none'
  readonly deadlineMs: number
}

/**
 * One Settings save. An absent password keeps the stored secret; an empty
 * string with `clearPassword` removes it.
 */
export interface UpdateOuroborosConfigRequest {
  readonly baseUrl: string
  readonly envId: string
  readonly username: string
  readonly deadlineMs: number
  readonly password?: string | undefined
  readonly clearPassword?: boolean | undefined
}

/**
 * Input accepted by the Workloom create-run API.
 *
 * `variables` is declared but always refused: the verified Ouroboros `/runs`
 * request has no variables field, so the provider rejects rather than ignores it.
 */
export interface CreateOuroborosRunInput {
  readonly caseName: string
  /**
   * Environment to execute in; omitted reuses the configured `env_id`.
   *
   * A run must use an environment of the case's own project, so a case from a
   * business project needs that project's environment instead of the default.
   */
  readonly envId?: string | undefined
  readonly variables?: Readonly<Record<string, string>> | undefined
  /**
   * Opaque owning reference stored on the run.
   *
   * Loom passes `loom:<taskId>`, so a run started here is attributed to the
   * Task without a process-local ledger.
   */
  readonly externalRef?: string | undefined
}

/**
 * The owning reference this Session's Task maps to.
 */
export interface OuroborosTaskRef {
  readonly ref: string
}

/**
 * Workloom-compatible run status.
 *
 * `unknown` covers a terminal Ouroboros state that is not a definitive answer
 * (`cancelled`, `timed_out`, `exhausted`, `error`), and `not_run` a step or case
 * that never executed. Neither may be read as a pass.
 */
export type OuroborosRunStatus = 'queued' | 'running' | 'passed' | 'failed' | 'unknown' | 'not_run'

/**
 * Workloom-compatible run result.
 *
 * Read-only so a caller cannot mutate a report another part of the task holds.
 */
export interface OuroborosRun {
  readonly runId: OuroborosRunId
  readonly caseName: string
  readonly status: OuroborosRunStatus
  readonly variables: Readonly<Record<string, string>>
  readonly error?: string | undefined
}

/**
 * One Ouroboros run as the execution history lists it.
 *
 * The counts come from the report itself, so the view never recomputes a
 * summary the provider already published.
 */
export interface OuroborosRunSummary {
  readonly runId: OuroborosRunId
  readonly status: OuroborosRunStatus
  /**
   * The status Ouroboros itself reported, kept for the unknown-state panel.
   */
  readonly remoteStatus?: string | undefined
  readonly envName: string
  /**
   * Ouroboros user that started the run, whoever started it.
   */
  readonly triggeredBy?: string | undefined
  /**
   * Owning reference stamped at creation; absent when nobody claimed the run.
   */
  readonly externalRef?: string | undefined
  readonly startedAt: string
  readonly finishedAt?: string | undefined
  readonly durationMs?: number | undefined
  readonly caseNames: readonly string[]
  readonly total: number
  readonly passed: number
  readonly failed: number
  readonly cleanupFailed: number
  readonly assertionTotal: number
  readonly assertionPassed: number
}

/**
 * One assertion evaluated inside an executed step.
 */
export interface OuroborosRunAssertion {
  readonly expression: string
  readonly status: 'passed' | 'failed'
  readonly message?: string | undefined
  readonly actual?: string | undefined
}

/**
 * One executed step of a case, as the report renders it.
 */
export interface OuroborosRunStep {
  readonly index: number
  readonly name: string
  readonly method: string
  readonly path: string
  readonly status: OuroborosRunStatus
  readonly statusCode?: number | undefined
  readonly durationMs?: number | undefined
  readonly error?: string | undefined
  readonly requestId?: string | undefined
  readonly requestUrl?: string | undefined
  readonly responsePreview?: string | undefined
  readonly iterations: number
  readonly assertions: readonly OuroborosRunAssertion[]
}

/**
 * One executed case inside a run report.
 */
export interface OuroborosRunCase {
  readonly caseId: string
  readonly caseName: string
  readonly status: OuroborosRunStatus
  readonly remoteStatus?: string | undefined
  readonly durationMs?: number | undefined
  readonly error?: string | undefined
  readonly cleanupStatus?: string | undefined
  readonly assertionTotal: number
  readonly assertionPassed: number
  readonly steps: readonly OuroborosRunStep[]
  readonly cleanup: readonly OuroborosRunStep[]
}

/**
 * Everything the test view renders for one run.
 */
export interface OuroborosRunReport {
  readonly summary: OuroborosRunSummary
  readonly cases: readonly OuroborosRunCase[]
  readonly environment: {
    readonly id: string
    readonly name: string
    readonly baseUrl?: string | undefined
  }
}

/**
 * Input accepted by the Workloom list-runs API.
 */
export interface ListOuroborosRunsInput {
  readonly limit?: number | undefined
  /**
   * Keep only runs stamped with this Task's reference.
   *
   * Defaults to false, so a caller that cannot stamp runs still sees the
   * unclaimed history of its own Ouroboros user.
   */
  readonly onlyTask?: boolean | undefined
}

/**
 * Provider failure category retained before Loom maps unknown errors.
 *
 * The code travels to the caller unchanged; Loom only collapses failures that
 * carry no declared code.
 */
export type OuroborosProviderErrorCode =
  | 'invalid_config'
  | 'invalid_input'
  | 'authentication_failed'
  | 'run_not_found'
  | 'remote_failed'
  | 'deadline_exceeded'

/**
 * Typed failure raised by the Ouroboros adapter; its code survives the Loom boundary.
 *
 * Extending the Loom error keeps the code on every failure path without a
 * wrapper each call site could forget.
 */
export class OuroborosProviderError extends LoomExtensionError {
  /**
   * @param code - provider-owned failure category.
   * @param message - caller-facing detail; never include credentials.
   */
  constructor(code: OuroborosProviderErrorCode, message: string) {
    super(code, message)
    this.name = 'OuroborosProviderError'
  }
}

/**
 * Business operations implemented by the real Ouroboros adapter.
 *
 * The extension binds these operations to its controlled APIs; the adapter stays
 * unaware of Session, Task and Loom policy.
 */
/** One Ouroboros project as the Master lists it. */
export interface OuroborosProject {
  readonly projectId: string
  readonly name: string
  readonly description?: string | undefined
}

/** One project with the environments it owns, as Settings renders it. */
export interface OuroborosProjectEnvironments {
  readonly projectId: string
  readonly name: string
  readonly environments: readonly OuroborosEnvironment[]
}

/** Projects and environments of the configured Master. */
export interface OuroborosInventory {
  readonly projects: readonly OuroborosProjectEnvironments[]
}

/** Settings request that creates one Master environment for a project. */
export interface CreateOuroborosEnvironmentRequest {
  readonly projectId: string
  readonly envId: string
  readonly name: string
  /** Base URL of the service under test, not of the Master. */
  readonly baseUrl: string
  /** Environment stage label; defaults to `custom` like the Master CLI. */
  readonly stage?: string | undefined
  readonly allowPrivate?: boolean | undefined
  readonly verifySsl?: boolean | undefined
}

/** One Ouroboros environment: a project-scoped variable set plus its base URL. */
export interface OuroborosEnvironment {
  readonly envId: string
  readonly name: string
  readonly projectId: string
  readonly baseUrl?: string | undefined
}

/** One Master lint result for unsaved case content. */
export interface OuroborosCaseLint {
  readonly valid: boolean
  readonly errors: readonly string[]
  readonly warnings: readonly string[]
}

/** One case created as a draft. */
export interface OuroborosCaseRecord {
  readonly caseId: string
  readonly projectId: string
  readonly status: string
  readonly version?: number | undefined
}

export interface OuroborosProvider {
  createRun(input: CreateOuroborosRunInput): Promise<OuroborosRun>
  getRun(runId: OuroborosRunId): Promise<OuroborosRun>
  listRuns(limit: number, externalRef?: string): Promise<readonly OuroborosRunSummary[]>
  getRunReport(runId: OuroborosRunId): Promise<OuroborosRunReport>
  /** Create one environment for a project; a project needs one to run cases. */
  createEnvironment(input: CreateOuroborosEnvironmentRequest): Promise<OuroborosEnvironment>
  /** Every project the configured Master knows. */
  listProjects(): Promise<readonly OuroborosProject[]>
  /** Environments of one project, or every environment when the project is omitted. */
  listEnvironments(projectId?: string): Promise<readonly OuroborosEnvironment[]>
  /** Existing business modules of one project, so a new case reuses one. */
  listModules(projectId: string): Promise<readonly string[]>
  /** Lint unsaved case content without writing it. */
  lintCase(caseId: string, content: string): Promise<OuroborosCaseLint>
  /** Create one draft case from already-linted content. */
  createCase(caseId: string, projectId: string, content: string): Promise<OuroborosCaseRecord>
}
