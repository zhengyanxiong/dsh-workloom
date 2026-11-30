/**
 * Durable extension availability.
 *
 * The catalog owns availability so a toggle survives a Host restart and needs no
 * extension reload: the Extension Host reads the stored value each time it
 * resolves a call.
 */
import type { AuditEntry, AuditEvent } from '../../domain/audit.ts'
import type { CatalogSnapshot, TaskRecord } from '../../api/records.ts'
import { CatalogError } from './errors.ts'
import { nowIso } from './schema.ts'

/**
 * Catalog transaction and audit surface required by extension settings.
 */
export interface ExtensionSettingsRuntime {
  transaction<T>(operation: (draft: CatalogSnapshot) => Promise<T> | T): Promise<T>
  recordAudit(
    draft: CatalogSnapshot,
    event: AuditEvent,
    actor: AuditEntry['actor'],
    fields?: Omit<AuditEntry, 'id' | 'at' | 'event' | 'actor'>,
  ): void
}

/**
 * Record extension availability for the catalog, or for one task.
 *
 * @param runtime - catalog transaction and audit surface.
 * @param extensionId - id of the registered extension, used as the map key.
 * @param enabled - whether the extension may serve this catalog or task; `null`
 *   removes a task override so the catalog value applies again.
 * @param taskId - when given, the entry applies to that task only.
 * @returns nothing; the committed catalog is the result.
 * @throws CatalogError with `invalid_extension` for a blank id or `missing_task`
 *   when the task does not exist.
 */
export async function setExtensionEnabled(
  runtime: ExtensionSettingsRuntime,
  extensionId: string,
  enabled: boolean | null,
  taskId?: TaskRecord['id'],
): Promise<void> {
  const id = extensionId.trim()
  if (id.length === 0 || id.length > 120) throw new CatalogError('invalid_extension', 'extension id is blank or too long')
  await runtime.transaction(draft => {
    if (taskId === undefined) {
      draft.extensions = { ...(draft.extensions ?? {}), [id]: { enabled: enabled ?? true } }
    } else {
      const task = draft.tasks.find(entry => entry.id === taskId)
      if (task === undefined) throw new CatalogError('missing_task', taskId)
      const next = { ...(task.extensions ?? {}) }
      if (enabled === null) delete next[id]
      else next[id] = { enabled }
      task.extensions = next
      task.updatedAt = nowIso()
    }
    runtime.recordAudit(draft, 'extension.updated', 'human', {
      ...(taskId === undefined ? {} : { taskId }),
      detail: `${id}: ${enabled === null ? 'inherit' : enabled ? 'enabled' : 'disabled'}`,
    })
  })
}
