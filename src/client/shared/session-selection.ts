/** Cross-slot request to show one Session in the Loom workbench. */
import type { SessionId } from '@deepseek-ai/dsh-session/types'

type SessionSelectionListener = (id: SessionId) => void
const listeners = new Set<SessionSelectionListener>()

/**
 * Ask the mounted Loom page to select a Session.
 * @param sessionId - the Session the requesting surface resolved.
 */
export function requestSessionSelection(sessionId: SessionId): void {
  for (const listener of listeners) listener(sessionId)
}

/**
 * Follow selection requests while the Loom page is mounted.
 * @param handler - receives each requested Session identity.
 * @returns unsubscribe.
 */
export function onSessionSelection(handler: SessionSelectionListener): () => void {
  listeners.add(handler)
  return () => { listeners.delete(handler) }
}
