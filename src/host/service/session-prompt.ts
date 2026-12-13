/**
 * Wake an idle or persisted Session through the native Session controller.
 *
 * `agents.get()` only sees live agents. A stage gate may be approved long after
 * its Session turned idle, so the follow-up must go through the controller,
 * which resumes the persisted Session before admitting the prompt.
 */
import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'

/** Structural subset of the native Session prompt request. */
interface SessionPromptRequestLike {
  readonly requestId: string
  readonly sessionId: string
  readonly mode: 'queue' | 'steer'
  readonly content: readonly { readonly type: 'text'; readonly text: string }[]
}

/** Structural subset of the native Session controller service. */
interface SessionControllerLike {
  prompt(request: SessionPromptRequestLike, signal: AbortSignal): Promise<unknown>
}

/** Delivers one user prompt to a Session, resuming it when necessary. */
export type SessionPrompter = (sessionId: string, text: string) => Promise<void>

/**
 * Build the Session prompter from the live Host context.
 *
 * @param ctx - Loom Host context.
 * @returns a function that admits one queued user prompt.
 */
export function createSessionPrompter(ctx: Context): SessionPrompter {
  return async (sessionId, text) => {
    const controller = ctx.get('sessionController') as SessionControllerLike | undefined
    if (controller === undefined) throw new Error('the native Session controller is unavailable')
    await controller.prompt({
      requestId: randomUUID(),
      sessionId,
      mode: 'queue',
      content: [{ type: 'text', text }],
    }, AbortSignal.timeout(30_000))
  }
}
