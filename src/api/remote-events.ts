/**
 * Remote events a Loom client may subscribe to.
 *
 * The Cordis declaration lets the Host emit the event; the Typert selection
 * lets the generated client `$on` overload accept the same name and payload.
 */
import type {} from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-typert-protocol'

/** Extension calls that already passed Loom's availability policy. */
type LoomRemoteEvent = 'loom/extension-called' | 'loom/session-warning'

declare module '@deepseek-ai/cordis' {
  interface Events {
    /**
     * One extension call passed Loom's availability policy.
     * @mode emit
     * @param sessionId - the Session that called the extension.
     * @param extensionId - the extension that served the call.
     * @param method - the extension method that ran.
     */
    'loom/extension-called'(sessionId: string, extensionId: string, method: string): void
    /**
     * One Loom Session cannot continue its turn for an environmental reason.
     * @mode emit
     * @param sessionId - the Session whose turn ended early.
     * @param kind - the concrete reason; `context-window` means the model window filled up.
     */
    'loom/session-warning'(sessionId: string, kind: 'context-window'): void
  }
}

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface TypertRemoteEventSelection extends Record<LoomRemoteEvent, true> {}
}

export {}
