import { brandString } from '@deepseek-ai/dsh-brand'
import type {
  CreateOuroborosEnvironmentRequest, OuroborosCaseLint, OuroborosCaseRecord, OuroborosConfig, OuroborosEnvironment, OuroborosProject,
  OuroborosProvider, OuroborosRun, OuroborosRunId, OuroborosRunStatus,
} from '../../../api/ouroboros.ts'
import { OuroborosProviderError } from '../../../api/ouroboros.ts'
import { isRecord } from './parse.ts'
import { parseRunReport, parseRunSummaries } from './report.ts'

const RUN_STATUSES = new Set(['queued', 'running', 'passed', 'failed', 'cancelled', 'timed_out', 'exhausted', 'error'])
/**
 * Validate profile-owned Ouroboros connection settings.
 *
 * Validation happens once, when the profile configuration enters the provider;
 * every later layer trusts the typed result.
 *
 * @param value - the profile configuration taken from the bundle patch.
 * @returns the normalized configuration, with the trailing slash removed.
 * @throws OuroborosProviderError with `invalid_config` when a field is unusable.
 */
export function validateOuroborosConfig(value: unknown): OuroborosConfig {
  if (!isRecord(value) || Object.keys(value).some(key => !['baseUrl', 'envId', 'username', 'passwordEnv', 'password', 'deadlineMs'].includes(key))) {
    throw new OuroborosProviderError('invalid_config', 'Ouroboros config has unknown fields')
  }
  if (typeof value.baseUrl !== 'string' || !/^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?\//.test(value.baseUrl)) throw new OuroborosProviderError('invalid_config', 'baseUrl must be HTTPS or local HTTP')
  if (typeof value.envId !== 'string' || value.envId.length === 0 || value.envId.length > 64) throw new OuroborosProviderError('invalid_config', 'envId is invalid')
  if (typeof value.username !== 'string' || value.username.length === 0) throw new OuroborosProviderError('invalid_config', 'username is invalid')
  if (typeof value.passwordEnv !== 'string' || value.passwordEnv.length === 0 || !/^[A-Z_][A-Z0-9_]*$/.test(value.passwordEnv)) throw new OuroborosProviderError('invalid_config', 'passwordEnv is invalid')
  if (value.password !== undefined && (typeof value.password !== 'string' || value.password.length > 512 || /[\r\n]/u.test(value.password))) throw new OuroborosProviderError('invalid_config', 'password is invalid')
  if (typeof value.deadlineMs !== 'number' || !Number.isSafeInteger(value.deadlineMs) || value.deadlineMs < 100 || value.deadlineMs > 300_000) throw new OuroborosProviderError('invalid_config', 'deadlineMs is invalid')
  return {
    baseUrl: value.baseUrl.replace(/\/$/, ''),
    envId: value.envId,
    username: value.username,
    passwordEnv: value.passwordEnv,
    ...(value.password === undefined || value.password === '' ? {} : { password: value.password }),
    deadlineMs: value.deadlineMs,
  }
}

/**
 * Validate and map one Ouroboros report into the Workloom run contract.
 *
 * The report is external data: shape, status vocabulary and case scope are all
 * checked here, and nothing downstream re-validates them.
 *
 * @param value - the decoded `data` field of an Ouroboros run response.
 * @returns the run in Workloom terms.
 * @throws OuroborosProviderError with `remote_failed` when the report is malformed.
 */
export function parseOuroborosRun(value: unknown): OuroborosRun {
  if (!isRecord(value) || !isRecord(value.run)) throw new OuroborosProviderError('remote_failed', 'Ouroboros response is invalid')
  const run = value.run
  if (typeof run.id !== 'string' || typeof run.status !== 'string' || !RUN_STATUSES.has(run.status)) throw new OuroborosProviderError('remote_failed', 'Ouroboros run fields are invalid')
  const scope = isRecord(run.scope) ? run.scope : undefined
  const caseIds = scope?.case_ids
  if (!Array.isArray(caseIds) || caseIds.length !== 1 || typeof caseIds[0] !== 'string') throw new OuroborosProviderError('remote_failed', 'Ouroboros run scope is invalid')
  const status: OuroborosRunStatus = run.status === 'passed' ? 'passed' : run.status === 'queued' ? 'queued' : run.status === 'running' ? 'running' : 'failed'
  return { runId: brandString<OuroborosRunId>(run.id), caseName: caseIds[0], status, variables: {}, ...(status === 'failed' ? { error: `Ouroboros run status: ${run.status}` } : {}) }
}

/**
 * Create a cookie-session Ouroboros client with bounded requests.
 *
 * Credentials are resolved per call from the named environment variable, so
 * activation never needs the secret and a rotated value is picked up on the next
 * call.
 *
 * @param config - profile configuration, already validated at the profile boundary.
 * @param fetcher - HTTP implementation, injectable so tests never reach the network.
 * @returns the provider operations the extension binds to its controlled APIs.
 */
export function createOuroborosClient(config: OuroborosConfig, fetcher: typeof fetch = fetch): OuroborosProvider {
  let cookie: string | undefined
  const request = async (path: string, init: RequestInit): Promise<unknown> => {
    const headers = new Headers(init.headers)
    headers.set('accept', 'application/json')
    if (cookie !== undefined) headers.set('cookie', cookie)
    let response: Response
    try { response = await fetcher(`${config.baseUrl}${path}`, { ...init, headers, signal: AbortSignal.timeout(config.deadlineMs) }) } catch (error) {
      if (error instanceof DOMException && error.name === 'TimeoutError') throw new OuroborosProviderError('deadline_exceeded', 'Ouroboros request exceeded its deadline')
      throw new OuroborosProviderError('remote_failed', 'Ouroboros request failed')
    }
    const body: unknown = await response.json().catch(() => undefined)
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) throw new OuroborosProviderError('authentication_failed', 'Ouroboros authentication failed')
      if (response.status === 404) throw new OuroborosProviderError('run_not_found', 'Ouroboros run was not found')
      throw new OuroborosProviderError('remote_failed', `Ouroboros returned HTTP ${response.status}`)
    }
    const setCookie = response.headers.get('set-cookie')
    if (setCookie !== null) cookie = setCookie.split(';', 1)[0]
    return body
  }
  const login = async (): Promise<void> => {
    const password = config.password ?? process.env[config.passwordEnv]
    if (password === undefined || password.length === 0) {
      throw new OuroborosProviderError('invalid_config', `Ouroboros password is not configured and ${config.passwordEnv} is empty`)
    }
    await request('/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: config.username, password }) })
  }
  /**
   * Log in only when no session cookie is held.
   *
   * Logging in before every request costs a whole round trip, and the Tests tab
   * pays it again for each selection. Concurrent callers share one attempt; the
   * cookie is cleared only when the server rejects it.
   */
  let loginPending: Promise<void> | undefined
  const ensureLogin = async (): Promise<void> => {
    if (cookie !== undefined) return
    if (loginPending === undefined) {
      const pending = login()
      loginPending = pending
      void pending.then(
        () => { if (loginPending === pending) loginPending = undefined },
        () => { if (loginPending === pending) loginPending = undefined },
      )
    }
    await loginPending
  }
  /**
   * Run one authenticated call, retrying once with a fresh session.
   *
   * @param call - the request to send once the session exists.
   * @returns the decoded response body.
   */
  const withSession = async (call: () => Promise<unknown>): Promise<unknown> => {
    await ensureLogin()
    try {
      return await call()
    } catch (error) {
      if (!(error instanceof OuroborosProviderError) || error.code !== 'authentication_failed') throw error
      cookie = undefined
      await ensureLogin()
      return await call()
    }
  }
  /**
   * Resolve the environment a case must run in.
   *
   * A run's environment must belong to the case's own project. The case detail
   * names that project, and the Master's environments are project-scoped, so the
   * project decides the environment instead of a single configured env.
   */
  const environmentForCase = async (caseId: string, explicitEnvId: string | undefined): Promise<string> => {
    const caseBody = await withSession(() => request(`/cases/${encodeURIComponent(caseId)}`, { method: 'GET' }))
    const detail = isRecord(caseBody) && isRecord(caseBody.data) ? caseBody.data : caseBody
    const projectId = isRecord(detail) && typeof detail.project_id === 'string' ? detail.project_id : undefined
    if (projectId === undefined || projectId === '') {
      throw new OuroborosProviderError('run_not_found', `Ouroboros case ${caseId} was not found`)
    }
    const environments = parseEnvironments(await withSession(() => request(`/environments?project_id=${encodeURIComponent(projectId)}`, { method: 'GET' })))
    const usable = environments.map(environment => environment.envId)
    if (explicitEnvId !== undefined) {
      if (!usable.includes(explicitEnvId)) {
        throw new OuroborosProviderError('invalid_input', `environment ${explicitEnvId} does not belong to project ${projectId} (project environments: ${usable.join(', ') || 'none'})`)
      }
      return explicitEnvId
    }
    if (usable.includes(config.envId)) return config.envId
    if (usable.length === 1 && usable[0] !== undefined) return usable[0]
    if (usable.length === 0) {
      throw new OuroborosProviderError('invalid_input', `project ${projectId} has no environment; create one before running case ${caseId}`)
    }
    throw new OuroborosProviderError('invalid_input', `project ${projectId} has several environments (${usable.join(', ')}); pass envId`)
  }

  return {
    async createRun(input) {
      const envId = await environmentForCase(input.caseName, input.envId)
      const payload: Record<string, unknown> = { env_id: envId, scope_type: 'cases', case_ids: [input.caseName] }
      if (input.externalRef !== undefined) payload.external_ref = input.externalRef
      const body = await withSession(() => request('/runs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) }))
      if (!isRecord(body) || !('data' in body)) throw new OuroborosProviderError('remote_failed', 'Ouroboros create response is invalid')
      return parseOuroborosRun(body.data)
    },
    async getRun(runId) {
      const body = await withSession(() => request(`/runs/${encodeURIComponent(runId)}`, { method: 'GET' }))
      if (!isRecord(body) || !('data' in body)) throw new OuroborosProviderError('remote_failed', 'Ouroboros get response is invalid')
      return parseOuroborosRun(body.data)
    },
    async listRuns(limit, externalRef) {
      const path = externalRef === undefined ? '/runs' : `/runs?external_ref=${encodeURIComponent(externalRef)}`
      return parseRunSummaries(await withSession(() => request(path, { method: 'GET' }))).slice(0, limit)
    },
    async getRunReport(runId) {
      return parseRunReport(await withSession(() => request(`/runs/${encodeURIComponent(runId)}`, { method: 'GET' })))
    },
    async createEnvironment(input) {
      const body = await withSession(() => request('/environments', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          id: input.envId,
          project_id: input.projectId,
          name: input.name,
          base_url: input.baseUrl,
          stage: input.stage ?? 'custom',
          allow_private: input.allowPrivate ?? true,
          verify_ssl: input.verifySsl ?? true,
          variables: [],
        }),
      }))
      return parseCreatedEnvironment(body, input)
    },
    async listProjects() {
      return parseProjects(await withSession(() => request('/projects', { method: 'GET' })))
    },
    async listEnvironments(projectId) {
      const query = projectId === undefined ? '' : `?project_id=${encodeURIComponent(projectId)}`
      return parseEnvironments(await withSession(() => request(`/environments${query}`, { method: 'GET' })))
    },
    async listModules(projectId) {
      return parseModules(await withSession(() => request(`/cases/modules?project_id=${encodeURIComponent(projectId)}`, { method: 'GET' })))
    },
    async lintCase(caseId, content) {
      return parseLint(await withSession(() => request(`/cases/${encodeURIComponent(caseId)}/lint`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ content }),
      })))
    },
    async createCase(caseId, projectId, content) {
      const body = await withSession(() => request('/cases', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ content }),
      }))
      return parseCreatedCase(body, caseId, projectId)
    },
  }
}

/**
 * Read one created environment, falling back to the request identity.
 *
 * @param body - decoded Master response.
 * @param input - the request Loom sent.
 * @returns the created environment.
 * @throws OuroborosProviderError with `remote_failed` when Master answered no object.
 */
export function parseCreatedEnvironment(
  body: unknown,
  input: CreateOuroborosEnvironmentRequest,
): OuroborosEnvironment {
  const data = isRecord(body) && isRecord(body.data) ? body.data : body
  if (!isRecord(data)) throw new OuroborosProviderError('remote_failed', 'Ouroboros environment response is invalid')
  const envId = typeof data.id === 'string' && data.id !== '' ? data.id : input.envId
  const projectId = typeof data.project_id === 'string' && data.project_id !== '' ? data.project_id : input.projectId
  const name = typeof data.name === 'string' && data.name !== '' ? data.name : input.name
  const baseUrl = typeof data.base_url === 'string' && data.base_url !== '' ? data.base_url : input.baseUrl
  return { envId, projectId, name, baseUrl }
}

/**
 * Read one project list response.
 *
 * @param body - decoded Master response.
 * @returns the projects in Master order.
 * @throws OuroborosProviderError with `remote_failed` when the shape is unusable.
 */
export function parseProjects(body: unknown): readonly OuroborosProject[] {
  if (!isRecord(body)) throw new OuroborosProviderError('remote_failed', 'Ouroboros project response is invalid')
  const data = body.data
  const items = Array.isArray(data) ? data : isRecord(data) && Array.isArray(data.items) ? data.items : undefined
  if (items === undefined) throw new OuroborosProviderError('remote_failed', 'Ouroboros project response is invalid')
  return items.flatMap(item => {
    if (!isRecord(item) || typeof item.id !== 'string' || item.id === '') return []
    return [{
      projectId: item.id,
      name: typeof item.name === 'string' && item.name !== '' ? item.name : item.id,
      ...(typeof item.description === 'string' && item.description !== '' ? { description: item.description } : {}),
    }]
  })
}

/**
 * Read one environment list response.
 *
 * @param body - decoded Master response.
 * @returns the environments in Master order.
 * @throws OuroborosProviderError with `remote_failed` when the shape is unusable.
 */
export function parseEnvironments(body: unknown): readonly OuroborosEnvironment[] {
  if (!isRecord(body) || !Array.isArray(body.data) && !isRecord(body.data)) {
    throw new OuroborosProviderError('remote_failed', 'Ouroboros environment response is invalid')
  }
  const data = body.data
  const items = Array.isArray(data) ? data : isRecord(data) && Array.isArray(data.items) ? data.items : undefined
  if (items === undefined) throw new OuroborosProviderError('remote_failed', 'Ouroboros environment response is invalid')
  return items.flatMap(item => {
    if (!isRecord(item)) return []
    const envId = typeof item.id === 'string' ? item.id : undefined
    const projectId = typeof item.project_id === 'string' ? item.project_id : undefined
    if (envId === undefined || projectId === undefined) return []
    return [{
      envId,
      projectId,
      name: typeof item.name === 'string' && item.name !== '' ? item.name : envId,
      ...(typeof item.base_url === 'string' ? { baseUrl: item.base_url } : {}),
    }]
  })
}

/**
 * Read one module list response; Master may return plain names or records.
 *
 * @param body - decoded Master response.
 * @returns the module names in Master order.
 * @throws OuroborosProviderError with `remote_failed` when the shape is unusable.
 */
export function parseModules(body: unknown): readonly string[] {
  if (!isRecord(body)) throw new OuroborosProviderError('remote_failed', 'Ouroboros module response is invalid')
  const data = body.data
  const items = Array.isArray(data) ? data : isRecord(data) && Array.isArray(data.items) ? data.items : undefined
  if (items === undefined) throw new OuroborosProviderError('remote_failed', 'Ouroboros module response is invalid')
  return items.flatMap(item => {
    if (typeof item === 'string' && item !== '') return [item]
    if (isRecord(item) && typeof item.name === 'string' && item.name !== '') return [item.name]
    return []
  })
}

/** Flatten one lint diagnostic list into strings. */
function lintMessages(value: unknown): readonly string[] {
  if (!Array.isArray(value)) return []
  return value.flatMap(item => {
    if (typeof item === 'string' && item !== '') return [item]
    if (isRecord(item)) {
      for (const key of ['message', 'error', 'detail', 'msg'] as const) {
        const text = item[key]
        if (typeof text === 'string' && text !== '') return [text]
      }
    }
    return []
  })
}

/**
 * Read one lint response.
 *
 * @param body - decoded Master response.
 * @returns the validity plus flattened errors and warnings.
 * @throws OuroborosProviderError with `remote_failed` when `valid` is missing.
 */
export function parseLint(body: unknown): OuroborosCaseLint {
  const data = isRecord(body) && isRecord(body.data) ? body.data : body
  if (!isRecord(data) || typeof data.valid !== 'boolean') {
    throw new OuroborosProviderError('remote_failed', 'Ouroboros lint response is invalid')
  }
  return {
    valid: data.valid,
    errors: lintMessages(data.errors),
    warnings: lintMessages(data.warnings),
  }
}

/**
 * Read one created case.
 *
 * @param body - decoded Master response.
 * @param caseId - identity Loom requested; used when Master echoes none.
 * @param projectId - project Loom required the case to belong to.
 * @returns the created draft identity.
 * @throws OuroborosProviderError with `remote_failed` when Master did not answer a draft.
 */
export function parseCreatedCase(body: unknown, caseId: string, projectId: string): OuroborosCaseRecord {
  const data = isRecord(body) && isRecord(body.data) ? body.data : body
  if (!isRecord(data)) throw new OuroborosProviderError('remote_failed', 'Ouroboros case response is invalid')
  const status = typeof data.status === 'string' ? data.status : undefined
  if (status === undefined) throw new OuroborosProviderError('remote_failed', 'Ouroboros case status is missing')
  if (status !== 'draft') throw new OuroborosProviderError('remote_failed', `Ouroboros did not create a draft: ${status}`)
  return {
    caseId: typeof data.id === 'string' && data.id !== '' ? data.id : caseId,
    projectId: typeof data.project === 'string' && data.project !== '' ? data.project : projectId,
    status,
    ...(typeof data.version === 'number' && Number.isSafeInteger(data.version) ? { version: data.version } : {}),
  }
}
