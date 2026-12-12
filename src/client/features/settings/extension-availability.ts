/**
 * Which stage extensions are currently unavailable.
 *
 * One derivation serves both dev-flow orchestration and development profiles:
 * an extension is unavailable when the catalog turns it off, when its shipped
 * default is off, or when a referenced stage id is no longer registered. A Host
 * without the extension list falls back to the catalog-only view.
 */
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import type { LoomExtensionInfo, LoomExtensionTaskConfig } from 'dsh-workloom/types'

/** Inputs for the availability derivation. */
export interface DisabledExtensionInput {
  readonly listExtensions: () => Promise<RemoteResult<readonly LoomExtensionInfo[]>>
  readonly catalog: Readonly<Record<string, LoomExtensionTaskConfig>> | undefined
  /** Stage extension ids the page currently references. */
  readonly referenced: Iterable<string>
}

/**
 * Resolve the set of unavailable extension ids.
 *
 * @param input - extension inventory, catalog overrides and referenced ids.
 * @returns ids whose stages cannot execute.
 */
export async function disabledExtensionIds(input: DisabledExtensionInput): Promise<ReadonlySet<string>> {
  const catalog = input.catalog ?? {}
  const disabled = new Set<string>()
  for (const [id, config] of Object.entries(catalog)) {
    if (config.enabled === false) disabled.add(id)
  }
  const registered = new Set<string>()
  try {
    const result = await input.listExtensions()
    if (result.ok) {
      for (const info of result.value) {
        const id = String(info.extensionId)
        registered.add(id)
        const override = catalog[id]?.enabled
        if ((override ?? info.defaultEnabled) === false) disabled.add(id)
      }
    }
  } catch {
    // A failed inventory still lets the catalog overrides speak.
  }
  for (const id of input.referenced) {
    if (!registered.has(id)) disabled.add(id)
  }
  return disabled
}
