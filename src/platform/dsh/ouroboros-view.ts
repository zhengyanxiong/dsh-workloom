/**
 * Register the built-in Ouroboros Tests tab from the DSH platform adapter.
 *
 * The feature owns the view and its locale keys; only this adapter touches the
 * Slot and Remote services, keeping `src/client/features` free of DSH runtime
 * surfaces.
 */
import { createElement } from 'react'
import type { ComponentType } from 'react'
import { NS, en, zh, type OuroborosLocaleDict } from '../../client/features/ouroboros/locales.ts'
import { OuroborosView } from '../../client/features/ouroboros/view.ts'
import type { LoomRemoteFace } from '../../client/features/ouroboros/dsh-types.ts'
import type { LoomUi } from './ui.ts'

/**
 * Slot props the Tests tab consumes.
 */
interface ConversationViewProps {
  readonly sessionId: string
}

/**
 * Slot registration options this adapter supplies.
 */
export interface SlotRegistrationOptions {
  readonly name: string
  readonly id: string
  readonly order?: number
  readonly label?: string | (() => string)
}

/**
 * Narrow surface the registration needs; `LoomUi` satisfies it structurally.
 */
export interface OuroborosRegistrationSurface {
  readonly slots: {
    inject(name: string, register: () => () => void): void
    register<Props>(options: SlotRegistrationOptions, component: ComponentType<Props>): () => void
  }
  readonly locale: {
    register(namespace: string, locale: string, dictionary: OuroborosLocaleDict): () => void
    bind(namespace: string): (key: string) => string
  }
  readonly remote: { readonly loom: LoomRemoteFace }
  effect(setup: () => () => void, label: string): void
}

/**
 * Register the Ouroboros dictionary and conversation tab.
 *
 * @param surface - Slot, locale and Remote members from the DSH platform.
 * @param subscribeCalled - Loom extension-call event subscription.
 */
export function registerOuroborosView(
  surface: OuroborosRegistrationSurface,
  subscribeCalled: (
    handler: (sessionId: string, extensionId: string, method: string) => void,
  ) => () => void,
): void {
  surface.effect(() => {
    const disposeEn = surface.locale.register(NS, 'en', en)
    const disposeZh = surface.locale.register(NS, 'zh', zh)
    return () => {
      disposeEn()
      disposeZh()
    }
  }, 'ouroboros: dictionary')
  const t = surface.locale.bind(NS)
  surface.slots.inject('conversation.view', () => surface.slots.register<ConversationViewProps>({
    name: 'conversation.view',
    id: 'ouroboros-test',
    order: 20,
    label: () => t('view.tab'),
  }, (props: ConversationViewProps) => createElement(OuroborosView, {
    sessionId: props.sessionId,
    remote: surface.remote.loom,
    subscribeCalled,
    t,
  })))
}

/**
 * Bind the real DSH client context to the typed registration surface.
 *
 * @param ui - DSH client context from the platform injection.
 * @param subscribeCalled - Loom extension-call event subscription.
 */
export function installOuroborosView(
  ui: LoomUi,
  subscribeCalled: (
    handler: (sessionId: string, extensionId: string, method: string) => void,
  ) => () => void,
): void {
  registerOuroborosView({
    slots: ui.slots,
    locale: {
      register: (namespace, locale, dictionary) => ui.locale.register(namespace, locale, dictionary),
      bind: namespace => ui.locale.bind(namespace),
    },
    remote: { loom: ui.remote.loom },
    effect: (setup, label) => { ui.effect(setup, label) },
  }, subscribeCalled)
}
