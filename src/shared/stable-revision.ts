/**
 * Deterministic content revisions.
 *
 * Settings pages use a revision as an optimistic lock, not as a security
 * primitive: it must change whenever the content changes and stay equal for
 * equal content across Hosts. A pure JavaScript hash keeps this module usable
 * from both the Host and the client bundle.
 */

/** One 32-bit FNV-1a pass over the text. */
function fnv1a(text: string, seed: number): number {
  let hash = seed
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

/**
 * Serialize a value with sorted object keys so equal content is byte-equal.
 *
 * @param value - JSON-compatible value.
 * @returns canonical JSON text.
 */
export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`).join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

/**
 * Revision of one value: stable across Hosts and change-detecting per content.
 *
 * @param value - JSON-compatible value.
 * @returns 16 lowercase hex characters.
 */
export function contentRevision(value: unknown): string {
  const text = stableStringify(value)
  const high = fnv1a(text, 0x811c9dc5)
  const low = fnv1a(text, 0x9e3779b9)
  return `${high.toString(16).padStart(8, '0')}${low.toString(16).padStart(8, '0')}`
}
