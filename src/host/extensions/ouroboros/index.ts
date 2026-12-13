import { brandString } from '@deepseek-ai/dsh-brand'
import type {
  ControlledApiDefinition,
  ExtensionCapability,
  LoomExtensionContext,
  LoomExtensionDefinition,
  LoomExtensionId,
} from '../../../api/extensions.ts'
import { createOuroborosClient, validateOuroborosConfig } from './provider.ts'
import { OUROBOROS_EXTENSION_ID } from '../../../api/ouroboros.ts'
import type {
  CreateOuroborosEnvironmentRequest,
  CreateOuroborosRunInput,
  ListOuroborosRunsInput,
  OuroborosCaseLint,
  OuroborosCaseRecord,
  OuroborosConfig,
  OuroborosEnvironment,
  OuroborosProject,
  OuroborosProvider,
  OuroborosRun,
  OuroborosRunId,
  OuroborosRunReport,
  OuroborosRunSummary,
  OuroborosTaskRef,
} from '../../../api/ouroboros.ts'
import { OuroborosProviderError } from '../../../api/ouroboros.ts'
import { isRecord } from './parse.ts'

/**
 * Provider configuration accepted by the Workloom profile.
 *
 * The alias exists so the bundle patch and the Loom definition share one name.
 */
export type OuroborosProfileConfig = OuroborosConfig

const extensionId = brandString<LoomExtensionId>(OUROBOROS_EXTENSION_ID)

const invalidInput = (message: string): OuroborosProviderError => new OuroborosProviderError('invalid_input', message)
/** Ouroboros ids (`environment`, `project`, `case`) share one naming rule. */
const IDENT_PATTERN = /^[a-z][a-z0-9_]{2,63}$/
/** YAML working copies are bounded the same way the Master CLI bounds them. */
const MAX_CASE_CONTENT = 262_144

/**
 * Read one scalar top-level YAML field without a YAML parser.
 *
 * Case ids and project ids are plain scalars, and the Master lints the whole
 * document anyway, so this only needs to recognize the field it validates.
 *
 * @param content - case YAML.
 * @param key - top-level field name.
 * @returns the scalar value, or undefined when the field is absent.
 */
function yamlScalar(content: string, key: 'id' | 'project'): string | undefined {
  const match = new RegExp(`^${key}:[ \\t]*['"]?([^'"\\s#]+)`, 'm').exec(content)
  return match?.[1]
}

/** Validate one project id used by environment and module lookups. */
function requireIdent(value: unknown, label: string): string {
  if (typeof value !== 'string' || !IDENT_PATTERN.test(value)) throw invalidInput(`${label} is invalid`)
  return value
}

/**
 * Validate one environment-list request.
 *
 * @param input - decoded payload.
 * @returns the optional project filter.
 */
export const parseListEnvironmentsInput = (input: unknown): { readonly projectId?: string } => {
  if (!isRecord(input)) throw invalidInput('list-environments input is invalid')
  if (Object.keys(input).some(key => key !== 'projectId')) throw invalidInput('list-environments input has unknown fields')
  return input.projectId === undefined ? {} : { projectId: requireIdent(input.projectId, 'projectId') }
}

/**
 * Validate one module-list request.
 *
 * @param input - decoded payload.
 * @returns the required project id.
 */
export const parseListModulesInput = (input: unknown): { readonly projectId: string } => {
  if (!isRecord(input)) throw invalidInput('list-modules input is invalid')
  if (Object.keys(input).some(key => key !== 'projectId')) throw invalidInput('list-modules input has unknown fields')
  return { projectId: requireIdent(input.projectId, 'projectId') }
}

/**
 * Validate one lint request.
 *
 * @param input - decoded payload.
 * @returns the case id and unsaved content.
 */
export const parseLintCaseInput = (input: unknown): { readonly caseId: string; readonly content: string } => {
  if (!isRecord(input)) throw invalidInput('lint-case input is invalid')
  if (Object.keys(input).some(key => key !== 'caseId' && key !== 'content')) throw invalidInput('lint-case input has unknown fields')
  if (typeof input.content !== 'string' || input.content.trim() === '') throw invalidInput('content is required')
  if (input.content.length > MAX_CASE_CONTENT) throw invalidInput('content exceeds the 256 KiB limit')
  return { caseId: requireIdent(input.caseId, 'caseId'), content: input.content }
}

/**
 * Validate one create-case request and refuse a YAML whose project differs.
 *
 * The Master derives a case's project from the YAML `project:` field, so a
 * mismatch is how a case silently lands in the default project.
 *
 * @param input - decoded payload.
 * @returns the intended project, case id and content.
 */
export const parseCreateCaseInput = (input: unknown): {
  readonly projectId: string
  readonly caseId: string
  readonly content: string
} => {
  if (!isRecord(input)) throw invalidInput('create-case input is invalid')
  if (Object.keys(input).some(key => key !== 'project' && key !== 'content')) throw invalidInput('create-case input has unknown fields')
  const projectId = requireIdent(input.project, 'project')
  if (typeof input.content !== 'string' || input.content.trim() === '') throw invalidInput('content is required')
  if (input.content.length > MAX_CASE_CONTENT) throw invalidInput('content exceeds the 256 KiB limit')
  const declared = yamlScalar(input.content, 'project')
  if (declared === undefined) throw invalidInput('case YAML must declare a top-level project field')
  if (declared !== projectId) {
    throw invalidInput(`case YAML declares project ${declared}, but this call targets ${projectId}; fix the YAML project or target that project`)
  }
  const caseId = yamlScalar(input.content, 'id')
  if (caseId === undefined || !IDENT_PATTERN.test(caseId)) throw invalidInput('case YAML must declare a valid top-level id')
  return { projectId, caseId, content: input.content }
}

/**
 * Validate one create-run request; every rejection carries the invalid_input code.
 *
 * This is the single input boundary: the client trusts the typed result instead
 * of validating a second time, so a caller sees one consistent failure shape.
 *
 * @param input - the decoded JSON payload sent through `loom/callExtension`.
 * @returns the validated request.
 * @throws OuroborosProviderError with `invalid_input` for any rejected field.
 */
export const parseOuroborosCreateInput = (input: unknown): CreateOuroborosRunInput => {
  if (!isRecord(input)) throw invalidInput('create input is invalid')
  if (Object.keys(input).some(key => key !== 'caseName' && key !== 'envId' && key !== 'variables')) throw invalidInput('create input has unknown fields')
  if (typeof input.caseName !== 'string' || input.caseName.length === 0 || input.caseName.length > 200) throw invalidInput('caseName is invalid')
  if (input.envId !== undefined) {
    if (typeof input.envId !== 'string' || !IDENT_PATTERN.test(input.envId)) throw invalidInput('envId is invalid')
  }
  if (input.variables !== undefined) throw invalidInput('variables are not supported by Ouroboros runs')
  return { caseName: input.caseName, ...(input.envId === undefined ? {} : { envId: input.envId }) }
}

const parseGetInput = (input: unknown): { readonly runId: OuroborosRunId } => {
  if (!isRecord(input) || typeof input.runId !== 'string' || input.runId.length === 0) throw invalidInput('get input is invalid')
  return { runId: brandString<OuroborosRunId>(input.runId) }
}

/**
 * Validate one history request; the limit bounds the rendered list, not the fetch.
 *
 * @param input - the decoded JSON payload sent through `loom/callExtension`.
 * @returns the validated request, defaulting to the twenty most recent runs.
 * @throws OuroborosProviderError with `invalid_input` for an unusable limit.
 */
const parseListInput = (input: unknown): ListOuroborosRunsInput => {
  if (!isRecord(input)) throw invalidInput('list input is invalid')
  if (Object.keys(input).some(key => key !== 'limit' && key !== 'onlyTask')) throw invalidInput('list input has unknown fields')
  if (input.onlyTask !== undefined && typeof input.onlyTask !== 'boolean') throw invalidInput('onlyTask is invalid')
  const onlyTask = input.onlyTask === true ? { onlyTask: true } : {}
  if (input.limit === undefined) return { limit: 20, ...onlyTask }
  if (typeof input.limit !== 'number' || !Number.isSafeInteger(input.limit) || input.limit < 1 || input.limit > 50) {
    throw invalidInput('limit is invalid')
  }
  return { limit: input.limit, ...onlyTask }
}

/**
 * Run ids each Session launched, so history stays scoped to its own Session.
 *
 * The tracking lives beside one activation: it is the extension's own record of
 * what it started, never a value the caller can supply.
 */
interface SessionRuns {
  remember(sessionId: string, runId: string): void
  owns(sessionId: string, runId: string): boolean
}

/**
 * Create an empty Session→run ledger.
 *
 * @returns the ledger one activation keeps for its lifetime.
 */
const createSessionRuns = (): SessionRuns => {
  const runs = new Map<string, Set<string>>()
  return {
    remember(sessionId, runId) {
      const owned = runs.get(sessionId) ?? new Set<string>()
      owned.add(runId)
      runs.set(sessionId, owned)
    },
    owns(sessionId, runId) {
      return runs.get(sessionId)?.has(runId) ?? false
    },
  }
}

const createApi = (provider: OuroborosProvider, runs: SessionRuns): ControlledApiDefinition<CreateOuroborosRunInput, OuroborosRun> => ({
  method: 'ouroboros.create-run',
  summary: '创建并执行一条用例；不传 envId 时按用例所属项目自动选环境',
  parse: parseOuroborosCreateInput,
  async handle(input, caller) {
    const run = await provider.createRun({ ...input, externalRef: scopeOf(caller.taskId) })
    runs.remember(caller.sessionId, run.runId)
    return run
  },
})

const getApi = (provider: OuroborosProvider): ControlledApiDefinition<{ readonly runId: OuroborosRunId }, OuroborosRun> => ({
  method: 'ouroboros.get-run',
  summary: '按 run id 查询执行状态与断言结果',
  parse: parseGetInput,
  handle: input => provider.getRun(input.runId),
})

/**
 * The owning reference every run of one Loom Task is stamped with.
 */
const scopeOf = (taskId: string): string => `loom:${taskId}`

/**
 * Whether the Session may see one run.
 *
 * A run stamped with this Task's reference belongs to the Task wherever it was
 * started. A run the extension started stays visible while its ledger entry
 * lives. An unclaimed run is visible when the same Ouroboros user started it,
 * because the CLI and REST paths cannot stamp a reference.
 *
 * @param runs - the ledger of extension-started runs.
 * @param identity - the configured Ouroboros user.
 * @param caller - the calling Session and the Task it is bound to.
 * @param summary - the candidate run.
 * @returns true when the tab may show the run.
 */
const visibleTo = (
  runs: SessionRuns,
  identity: string,
  caller: { readonly sessionId: string; readonly taskId: string },
  summary: OuroborosRunSummary,
): boolean =>
  summary.externalRef === scopeOf(caller.taskId)
  || runs.owns(caller.sessionId, summary.runId)
  || (summary.externalRef === undefined && summary.triggeredBy === identity)

const listApi = (
  provider: OuroborosProvider,
  runs: SessionRuns,
  identity: string,
): ControlledApiDefinition<ListOuroborosRunsInput, readonly OuroborosRunSummary[]> => ({
  method: 'ouroboros.list-runs',
  summary: '列出当前任务可见的执行记录（可只看本任务）',
  parse: parseListInput,
  async handle(input, caller) {
    const limit = input.limit ?? 20
    const [attributed, recent] = await Promise.all([
      provider.listRuns(limit, scopeOf(caller.taskId)),
      provider.listRuns(limit),
    ])
    const visible = new Map<string, OuroborosRunSummary>()
    for (const run of [...attributed, ...recent]) {
      if (visible.size >= limit) break
      const own = runs.owns(caller.sessionId, run.runId) || run.externalRef === scopeOf(caller.taskId)
      if (input.onlyTask === true ? own : visibleTo(runs, identity, caller, run)) visible.set(run.runId, run)
    }
    return [...visible.values()]
  },
})

const reportApi = (
  provider: OuroborosProvider,
  runs: SessionRuns,
  identity: string,
): ControlledApiDefinition<{ readonly runId: OuroborosRunId }, OuroborosRunReport> => ({
  method: 'ouroboros.get-report',
  summary: '读取一次执行的详细报告：步骤、断言与失败项',
  parse: parseGetInput,
  async handle(input, caller) {
    if (!runs.owns(caller.sessionId, input.runId)) {
      // Both lists answer in one round trip each, so asking them together keeps the
      // panel from paying their latency one after another; the checks stay ordered.
      const [attributed, recent] = await Promise.all([
        provider.listRuns(50, scopeOf(caller.taskId)),
        provider.listRuns(50),
      ])
      const visible = attributed.some(run => run.runId === input.runId)
        || recent.some(run => run.runId === input.runId && visibleTo(runs, identity, caller, run))
      if (!visible) throw new OuroborosProviderError('run_not_found', 'Ouroboros run is not part of this session')
    }
    return provider.getRunReport(input.runId)
  },
})

const taskRefApi = (): ControlledApiDefinition<Record<string, never>, OuroborosTaskRef> => ({
  method: 'ouroboros.task-ref',
  summary: '返回当前任务的 Ouroboros 归属引用',
  parse: (): Record<string, never> => ({}),
  handle: (_input, caller) => ({ ref: scopeOf(caller.taskId) }),
})

const createEnvironmentApi = (provider: OuroborosProvider): ControlledApiDefinition<CreateOuroborosEnvironmentRequest, OuroborosEnvironment> => ({
  method: 'ouroboros.create-environment',
  summary: '为项目创建环境（用例运行必需）；需要 Ouroboros 管理权限',
  parse: parseCreateEnvironmentInput,
  handle: input => provider.createEnvironment(input),
})

const listProjectsApi = (provider: OuroborosProvider): ControlledApiDefinition<Record<string, never>, readonly OuroborosProject[]> => ({
  method: 'ouroboros.list-projects',
  summary: '列出 Ouroboros 项目；创建用例前确认目标项目存在',
  parse: (): Record<string, never> => ({}),
  handle: () => provider.listProjects(),
})

const listEnvironmentsApi = (provider: OuroborosProvider): ControlledApiDefinition<{ readonly projectId?: string }, readonly OuroborosEnvironment[]> => ({
  method: 'ouroboros.list-environments',
  summary: '按项目列出环境；run 必须使用与用例同项目的环境',
  parse: parseListEnvironmentsInput,
  handle: input => provider.listEnvironments(input.projectId),
})

const listModulesApi = (provider: OuroborosProvider): ControlledApiDefinition<{ readonly projectId: string }, readonly string[]> => ({
  method: 'ouroboros.list-modules',
  summary: '列出某项目已有的业务模块，创建用例前先复用',
  parse: parseListModulesInput,
  handle: input => provider.listModules(input.projectId),
})

const lintCaseApi = (provider: OuroborosProvider): ControlledApiDefinition<{ readonly caseId: string; readonly content: string }, OuroborosCaseLint> => ({
  method: 'ouroboros.lint-case',
  summary: '只校验用例 YAML，不写入；返回 valid / errors / warnings',
  parse: parseLintCaseInput,
  handle: input => provider.lintCase(input.caseId, input.content),
})

const createCaseApi = (provider: OuroborosProvider): ControlledApiDefinition<
  { readonly projectId: string; readonly caseId: string; readonly content: string },
  { readonly case: OuroborosCaseRecord; readonly lint: OuroborosCaseLint }
> => ({
  method: 'ouroboros.create-case',
  summary: '校验并创建 draft 用例；YAML 的 project 必须等于本次指定的项目',
  parse: parseCreateCaseInput,
  async handle(input) {
    const lint = await provider.lintCase(input.caseId, input.content)
    if (!lint.valid) {
      const detail = [...lint.errors, ...lint.warnings].slice(0, 5).join('; ')
      throw invalidInput(`case lint failed${detail === '' ? '' : `: ${detail}`}`)
    }
    return { case: await provider.createCase(input.caseId, input.projectId, input.content), lint }
  },
})

/**
 * Validate one create-environment request.
 *
 * Creating an environment writes to the Master, so every field the API needs is
 * checked here instead of at the UI: ids follow the Ouroboros naming rule, and
 * the base URL is the service under test.
 *
 * @param input - decoded payload.
 * @returns the validated request.
 */
export const parseCreateEnvironmentInput = (input: unknown): CreateOuroborosEnvironmentRequest => {
  if (!isRecord(input)) throw invalidInput('create-environment input is invalid')
  const allowed = ['projectId', 'envId', 'name', 'baseUrl', 'stage', 'allowPrivate', 'verifySsl']
  if (Object.keys(input).some(key => !allowed.includes(key))) throw invalidInput('create-environment input has unknown fields')
  const projectId = requireIdent(input.projectId, 'projectId')
  const envId = requireIdent(input.envId, 'envId')
  if (typeof input.name !== 'string' || input.name.trim() === '' || input.name.length > 200) throw invalidInput('name is invalid')
  if (typeof input.baseUrl !== 'string' || !/^https?:\/\/\S+$/u.test(input.baseUrl) || input.baseUrl.length > 500) {
    throw invalidInput('baseUrl is invalid')
  }
  if (input.stage !== undefined && (typeof input.stage !== 'string' || input.stage.trim() === '' || input.stage.length > 50)) {
    throw invalidInput('stage is invalid')
  }
  const allowPrivate = input.allowPrivate
  const verifySsl = input.verifySsl
  if (allowPrivate !== undefined && typeof allowPrivate !== 'boolean') throw invalidInput('allowPrivate is invalid')
  if (verifySsl !== undefined && typeof verifySsl !== 'boolean') throw invalidInput('verifySsl is invalid')
  return {
    projectId,
    envId,
    name: input.name.trim(),
    baseUrl: input.baseUrl.trim(),
    ...(input.stage === undefined ? {} : { stage: input.stage.trim() }),
    ...(allowPrivate === undefined ? {} : { allowPrivate }),
    ...(verifySsl === undefined ? {} : { verifySsl }),
  }
}

/**
 * Build the public Loom extension definition for one validated profile configuration.
 *
 * Registration is where Loom validates and stores the profile configuration; the
 * activation below therefore receives a config no caller can override per call.
 *
 * @param profileConfig - the profile-owned connection configuration.
 * @param createProvider - builds the adapter; tests substitute a fake provider.
 * @returns the definition Loom registers and later activates.
 */
export const createOuroborosExtension = (
  profileConfig: OuroborosProfileConfig,
  createProvider: (config: OuroborosProfileConfig) => OuroborosProvider = createOuroborosClient,
): LoomExtensionDefinition<OuroborosProfileConfig> => ({
  id: extensionId,
  defaultEnabled: true,
  profileConfig: validateOuroborosConfig(profileConfig),
  validateProfileConfig: validateOuroborosConfig,
  activate(context: LoomExtensionContext<OuroborosProfileConfig>) {
    const provider = createProvider(context.config)
    const runs = createSessionRuns()
    const createDefinition = createApi(provider, runs)
    const getDefinition = getApi(provider)
    const listDefinition = listApi(provider, runs, context.config.username)
    const reportDefinition = reportApi(provider, runs, context.config.username)
    const refDefinition = taskRefApi()
    const createEnvironmentDefinition = createEnvironmentApi(provider)
    const projectsDefinition = listProjectsApi(provider)
    const environmentsDefinition = listEnvironmentsApi(provider)
    const modulesDefinition = listModulesApi(provider)
    const lintDefinition = lintCaseApi(provider)
    const caseDefinition = createCaseApi(provider)
    const createDisposer = context.registerControlledApi(createDefinition)
    const getDisposer = context.registerControlledApi(getDefinition)
    const listDisposer = context.registerControlledApi(listDefinition)
    const reportDisposer = context.registerControlledApi(reportDefinition)
    const refDisposer = context.registerControlledApi(refDefinition)
    const createEnvironmentDisposer = context.registerControlledApi(createEnvironmentDefinition)
    const projectsDisposer = context.registerControlledApi(projectsDefinition)
    const environmentsDisposer = context.registerControlledApi(environmentsDefinition)
    const modulesDisposer = context.registerControlledApi(modulesDefinition)
    const lintDisposer = context.registerControlledApi(lintDefinition)
    const caseDisposer = context.registerControlledApi(caseDefinition)
    const capabilities: readonly ExtensionCapability[] = [
      { kind: 'api', extensionId, method: createDefinition.method },
      { kind: 'api', extensionId, method: getDefinition.method },
      { kind: 'api', extensionId, method: listDefinition.method },
      { kind: 'api', extensionId, method: reportDefinition.method },
      { kind: 'api', extensionId, method: refDefinition.method },
      { kind: 'api', extensionId, method: createEnvironmentDefinition.method },
      { kind: 'api', extensionId, method: projectsDefinition.method },
      { kind: 'api', extensionId, method: environmentsDefinition.method },
      { kind: 'api', extensionId, method: modulesDefinition.method },
      { kind: 'api', extensionId, method: lintDefinition.method },
      { kind: 'api', extensionId, method: caseDefinition.method },
    ]
    const capabilityDisposers = capabilities.map(entry => context.registerCapability(entry))
    return {
      dispose: () => {
        caseDisposer()
        lintDisposer()
        modulesDisposer()
        environmentsDisposer()
        projectsDisposer()
        createEnvironmentDisposer()
        refDisposer()
        reportDisposer()
        listDisposer()
        getDisposer()
        createDisposer()
        for (const dispose of capabilityDisposers.reverse()) dispose()
      },
    }
  },
})
