import type { Context } from '@deepseek-ai/cordis'
import type { LoomExtensionRegistrar } from 'dsh-workloom/extensions'
import { apiTestingExtension } from './definition.ts'

export const inject = ['loom']

/** Register the fixture only for the lifetime of its own Cordis plugin. */
export function apply(ctx: Context & { readonly loom: LoomExtensionRegistrar }): void {
  ctx.effect(() => ctx.loom.registerExtension(apiTestingExtension), 'smoke fixture registration')
}
