/**
 * Classification of durable Session events Loom wants to surface.
 *
 * Kept away from the service so the shape check can be tested without booting
 * a Host: the event payload is untrusted input from the persistence log.
 */

/**
 * Whether an event reports that a turn died on the model context window.
 *
 * @param event - durable Session event shape; unknown payloads are rejected.
 * @returns true for a `turn/end` reason of kind `error` with the overflow code.
 */
export function isContextWindowOverflow(event: { readonly type: string; readonly data?: unknown }): boolean {
  if (event.type !== 'turn/end') return false
  const data = event.data
  if (typeof data !== 'object' || data === null) return false
  const reason = Reflect.get(data, 'reason')
  if (typeof reason !== 'object' || reason === null) return false
  if (Reflect.get(reason, 'kind') !== 'error') return false
  const error = Reflect.get(reason, 'error')
  if (typeof error !== 'object' || error === null) return false
  return Reflect.get(error, 'code') === 'CONTEXT_WINDOW_EXCEEDED'
}
