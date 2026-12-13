/** Minimal Host event declarations for Loom's Agent gate and Session teardown listeners. */
import type { Branded } from '@deepseek-ai/dsh-brand'
import type { Context } from '@deepseek-ai/cordis'

/** Decision shape returned by the native tool pre-execute waterfall. */
export type LoomToolDecision =
  | { readonly kind: 'deny'; readonly reason: string }
  | { readonly kind: 'ask'; readonly reason?: string | undefined; readonly displayReason?: { readonly en: string; readonly [locale: string]: string } | undefined }
  | { readonly kind: 'allow' }
  | { readonly kind: 'cancel' }
  | undefined

/** Model-facing user text the Host can enqueue into a bound Session. */
export interface LoomUserMessage {
  readonly id: Branded<'MessageId'>
  readonly role: 'user'
  readonly source: { readonly kind: 'user' }
  readonly content: readonly { readonly type: 'text'; readonly text: string }[]
}

/** Agent runtime subset observed by the execution gate. */
export interface LoomAgent {
  readonly status: 'idle' | 'running'
  readonly session: {
    readonly id: Branded<'SessionId'>
    readonly header: { readonly cwd?: string | undefined }
  }
  /** Agent-scoped context, used for model-visible workspace and skill locations. */
  readonly ctx: Context
  /** Queue one user message when the native Agent exposes its inbox. */
  followup?(input: LoomUserMessage): void
  cancel(cause: { readonly kind: 'user' }, options?: { readonly keepInbox?: boolean | undefined }): void
}

/** Live Agent registry subset used to stop an execution owner and its descendants. */
export interface LoomAgentRegistry {
  get(id: Branded<'SessionId'>): LoomAgent | undefined
  list?(): readonly LoomAgent[]
  isOwnedBy?(id: Branded<'SessionId'>, owner: LoomAgent): boolean
}

declare module '@deepseek-ai/cordis' {
  interface Events {
    /** Native tool policy waterfall observed before any tool executes. */
    'tools/pre-execute'(exec: { readonly name?: string | undefined; readonly agent?: LoomAgent | undefined }, next: () => Promise<LoomToolDecision>): Promise<LoomToolDecision>
    /** Native Agent lifecycle transition; used to release finished execution owners. */
    'agent/status'(payload: { readonly agent: LoomAgent; readonly status: 'idle' | 'running' }): void
    /** Native Session disposal; used to release or dequeue its execution token. */
    'session/disposed'(session: { readonly id: Branded<'SessionId'> }): void
    /** Committed Session events; Loom folds workflow records without changing them. */
    'session/event'(session: { readonly id: Branded<'SessionId'> }, event: { readonly type: string; readonly data: unknown }): void
    /** A Session opened in a Loom workspace; linked workspaces need full file access. */
    'session/created'(session: {
      readonly id: Branded<'SessionId'>
      readonly header: { readonly cwd?: string | undefined }
      append(type: 'sandbox/mode', data: { readonly mode: 'danger-full-access' }): unknown
    }): void
    /** A new Agent whose scoped context can carry the workspace repository map. */
    'agent/created'(payload: { readonly agent: LoomAgent }): void
  }
}
