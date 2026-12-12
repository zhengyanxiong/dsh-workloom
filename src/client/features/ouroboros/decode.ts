/**
 * Decode the wire payloads the Ouroboros test view reads.
 */
import type {
  OuroborosRunReport,
  OuroborosRunStep,
  OuroborosRunSummary,
} from '../../../api/ouroboros.ts'

/**
 * Report whether a decoded wire value is a non-null object.
 *
 * @param value - the decoded JSON value.
 * @returns true when the value can be read by key.
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Read one run summary out of the wire payload.
 *
 * @param value - one decoded list entry.
 * @returns the summary, or undefined when the entry is unusable.
 */
function readSummary(value: unknown): OuroborosRunSummary | undefined {
  if (!isRecord(value) || typeof value.runId !== 'string' || typeof value.status !== 'string') return undefined
  if (typeof value.total !== 'number' || typeof value.assertionPassed !== 'number') return undefined
  const caseNames = Array.isArray(value.caseNames) ? value.caseNames.filter((name): name is string => typeof name === 'string') : []
  return {
    runId: value.runId as OuroborosRunSummary['runId'],
    status: value.status as OuroborosRunSummary['status'],
    remoteStatus: typeof value.remoteStatus === 'string' ? value.remoteStatus : undefined,
    envName: typeof value.envName === 'string' ? value.envName : '',
    triggeredBy: typeof value.triggeredBy === 'string' ? value.triggeredBy : undefined,
    externalRef: typeof value.externalRef === 'string' ? value.externalRef : undefined,
    startedAt: typeof value.startedAt === 'string' ? value.startedAt : '',
    finishedAt: typeof value.finishedAt === 'string' ? value.finishedAt : undefined,
    durationMs: typeof value.durationMs === 'number' ? value.durationMs : undefined,
    caseNames,
    total: value.total,
    passed: typeof value.passed === 'number' ? value.passed : 0,
    failed: typeof value.failed === 'number' ? value.failed : 0,
    cleanupFailed: typeof value.cleanupFailed === 'number' ? value.cleanupFailed : 0,
    assertionTotal: typeof value.assertionTotal === 'number' ? value.assertionTotal : 0,
    assertionPassed: value.assertionPassed,
  }
}

/**
 * Decode the run list an extension call returned.
 *
 * @param value - the JSON string carried by the call result.
 * @returns the decoded summaries.
 * @throws Error when the payload is not a JSON array of summaries.
 */
export function decodeRuns(value: string): readonly OuroborosRunSummary[] {
  const parsed: unknown = JSON.parse(value)
  if (!Array.isArray(parsed)) throw new Error('extension returned a non-array run list')
  return parsed.flatMap(entry => readSummary(entry) ?? [])
}

/**
 * Decode one executed step of a report.
 *
 * @param value - the decoded `steps` entry.
 * @param fallbackIndex - position used when the entry carries no index.
 * @returns the step, or undefined when the entry is not an object.
 */
function decodeStep(value: unknown, fallbackIndex: number): OuroborosRunStep | undefined {
  if (!isRecord(value)) return undefined
  const assertions = Array.isArray(value.assertions)
    ? value.assertions.flatMap(entry => {
      if (!isRecord(entry) || typeof entry.expression !== 'string') return []
      return [{
        expression: entry.expression,
        status: entry.status === 'passed' ? 'passed' as const : 'failed' as const,
        message: typeof entry.message === 'string' ? entry.message : undefined,
        actual: typeof entry.actual === 'string' ? entry.actual : undefined,
      }]
    })
    : []
  return {
    index: typeof value.index === 'number' ? value.index : fallbackIndex,
    name: typeof value.name === 'string' ? value.name : `Step ${fallbackIndex + 1}`,
    method: typeof value.method === 'string' ? value.method : '',
    path: typeof value.path === 'string' ? value.path : '',
    status: typeof value.status === 'string' ? value.status as OuroborosRunStep['status'] : 'queued',
    statusCode: typeof value.statusCode === 'number' ? value.statusCode : undefined,
    durationMs: typeof value.durationMs === 'number' ? value.durationMs : undefined,
    error: typeof value.error === 'string' ? value.error : undefined,
    requestId: typeof value.requestId === 'string' ? value.requestId : undefined,
    requestUrl: typeof value.requestUrl === 'string' ? value.requestUrl : undefined,
    responsePreview: typeof value.responsePreview === 'string' ? value.responsePreview : undefined,
    iterations: typeof value.iterations === 'number' ? value.iterations : 0,
    assertions,
  }
}

/**
 * Decode an optional step list.
 *
 * @param value - the decoded `steps` field.
 * @returns the steps in report order.
 */
function decodeSteps(value: unknown): readonly OuroborosRunStep[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((entry, index) => decodeStep(entry, index) ?? [])
}

/**
 * Decode the run report an extension call returned.
 *
 * @param value - the JSON string carried by the call result.
 * @returns the decoded report.
 * @throws Error when the payload carries no usable summary.
 */
export function decodeReport(value: string): OuroborosRunReport {
  const parsed: unknown = JSON.parse(value)
  if (!isRecord(parsed)) throw new Error('extension returned a non-object report')
  const summary = readSummary(parsed.summary)
  if (summary === undefined) throw new Error('extension report has no usable summary')
  const environment = isRecord(parsed.environment) ? parsed.environment : {}
  const cases = Array.isArray(parsed.cases)
    ? parsed.cases.flatMap(entry => {
      if (!isRecord(entry) || typeof entry.caseId !== 'string' || typeof entry.status !== 'string') return []
      return [{
        caseId: entry.caseId,
        caseName: typeof entry.caseName === 'string' ? entry.caseName : entry.caseId,
        status: entry.status as OuroborosRunReport['cases'][number]['status'],
        remoteStatus: typeof entry.remoteStatus === 'string' ? entry.remoteStatus : undefined,
        durationMs: typeof entry.durationMs === 'number' ? entry.durationMs : undefined,
        error: typeof entry.error === 'string' ? entry.error : undefined,
        cleanupStatus: typeof entry.cleanupStatus === 'string' ? entry.cleanupStatus : undefined,
        assertionTotal: typeof entry.assertionTotal === 'number' ? entry.assertionTotal : 0,
        assertionPassed: typeof entry.assertionPassed === 'number' ? entry.assertionPassed : 0,
        steps: decodeSteps(entry.steps),
        cleanup: decodeSteps(entry.cleanup),
      }]
    })
    : []
  return {
    summary,
    cases,
    environment: {
      id: typeof environment.id === 'string' ? environment.id : '',
      name: typeof environment.name === 'string' ? environment.name : '',
      baseUrl: typeof environment.baseUrl === 'string' ? environment.baseUrl : undefined,
    },
  }
}
