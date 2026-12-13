/**
 * Bind the Ouroboros controlled APIs to one Session's Task.
 */
import type { OuroborosRunReport, OuroborosRunSummary } from '../../../api/ouroboros.ts'
import { OUROBOROS_EXTENSION_ID } from '../../../api/ouroboros.ts'
import type { ExtensionAvailability, LoomRemoteFace } from './dsh-types.ts'
import { decodeReport, decodeRuns } from './decode.ts'

/**
 * Resolve the Loom task one Session is working on.
 *
 * @param remote - the mounted Loom Remote namespace.
 * @param sessionId - the Session the view is rendered for.
 * @returns the Task id owning that Session.
 * @throws Error when the snapshot fails or no Task claims the Session.
 */
export async function resolveTaskId(remote: LoomRemoteFace, sessionId: string): Promise<string> {
  return (await resolveBinding(remote, sessionId, OUROBOROS_EXTENSION_ID)).taskId
}

/**
 * Resolve both the Task and that Task's extension availability in one snapshot.
 *
 * The order mirrors Loom's own policy: a task entry wins over the catalog entry,
 * and both win over the registered default.
 *
 * @param remote - the mounted Loom Remote namespace.
 * @param sessionId - the Session the view is rendered for.
 * @param extensionId - the extension whose availability is resolved.
 * @returns the Task id and where its availability came from.
 * @throws Error when the snapshot fails or no Task claims the Session.
 */
export async function resolveBinding(
  remote: LoomRemoteFace,
  sessionId: string,
  extensionId: string,
): Promise<{ readonly taskId: string; readonly availability: ExtensionAvailability }> {
  const snapshot = await remote.snapshot()
  if (!snapshot.ok) throw new Error(`${snapshot.error.code}: ${snapshot.error.message}`)
  const task = (snapshot.value.tasks ?? []).find(entry =>
    (entry.attempts ?? []).some(attempt => attempt.sessionIds?.some(id => String(id) === sessionId) === true))
  if (task?.id === undefined || task.id.length === 0) throw new Error('this session is not bound to a Loom task')
  const override = task.extensions?.[extensionId]?.enabled
  if (override !== undefined) return { taskId: task.id, availability: { enabled: override, source: 'task' } }
  const catalog = snapshot.value.extensions?.[extensionId]?.enabled
  if (catalog !== undefined) return { taskId: task.id, availability: { enabled: catalog, source: 'global' } }
  return { taskId: task.id, availability: { enabled: true, source: 'default' } }
}

/**
 * The data operations the view renders, bound to one Session.
 */
export interface OuroborosBridge {
  /**
   * Loom's availability decision for this Task, read before any extension call.
   */
  availability(): Promise<ExtensionAvailability>
  listRuns(limit: number, onlyTask: boolean): Promise<readonly OuroborosRunSummary[]>
  getReport(runId: string): Promise<OuroborosRunReport>
}

/**
 * Bind the Ouroboros methods to one Session's Task.
 *
 * The Task resolution is memoized: the view calls this bridge on every render
 * pass, and re-reading the whole catalog snapshot for each call would turn one
 * panel interaction into a request storm.
 *
 * @param remote - the mounted Loom Remote namespace.
 * @param sessionId - the Session the view is rendered for.
 * @returns the bridge the view calls.
 */
export function createBridge(remote: LoomRemoteFace, sessionId: string): OuroborosBridge {
  let bound: Promise<{ readonly taskId: string; readonly availability: ExtensionAvailability }> | undefined
  /**
   * Reports of runs that already finished, which cannot change any more.
   */
  const reports = new Map<string, OuroborosRunReport>()
  /**
   * Report reads in flight, shared by a prefetch and a selection of the same run.
   */
  const pending = new Map<string, Promise<OuroborosRunReport>>()

  /**
   * Resolve the Task once, and allow a retry after a failed resolution.
   */
  const binding = (): Promise<{ readonly taskId: string; readonly availability: ExtensionAvailability }> => {
    if (bound === undefined) {
      const pending = resolveBinding(remote, sessionId, OUROBOROS_EXTENSION_ID)
      bound = pending
      pending.catch(() => { if (bound === pending) bound = undefined })
    }
    return bound
  }

  const call = async (method: string, input: unknown): Promise<string> => {
    const task = (await binding()).taskId
    const result = await remote.callExtension({
      sessionId,
      taskId: task,
      extensionId: OUROBOROS_EXTENSION_ID,
      method,
      input: JSON.stringify(input),
    })
    if (!result.ok) {
      // A rebound Session makes the cached Task wrong; the next call resolves it again.
      bound = undefined
      throw new Error(`${result.error.code}: ${result.error.message}`)
    }
    return result.value.value
  }

  return {
    async availability() {
      return (await binding()).availability
    },
    async listRuns(limit, onlyTask) {
      return decodeRuns(await call('ouroboros.list-runs', { limit, onlyTask }))
    },
    async getReport(runId) {
      // A finished run never changes; re-reading one on every selection costs a
      // round trip the tab cannot hide. A live run is always re-read, and a read
      // already in flight is shared so prefetch and selection cannot duplicate it.
      const cached = reports.get(runId)
      if (cached !== undefined) return cached
      const inflight = pending.get(runId)
      if (inflight !== undefined) return inflight
      const request = call('ouroboros.get-report', { runId })
        .then(value => {
          const report = decodeReport(value)
          if (report.summary.status !== 'queued' && report.summary.status !== 'running') reports.set(runId, report)
          return report
        })
        .finally(() => { pending.delete(runId) })
      pending.set(runId, request)
      return request
    },
  }
}
