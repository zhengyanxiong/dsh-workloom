/**
 * Latest-published-version lookup for the Settings page.
 *
 * The plugin runs inside DSH and cannot replace its own package, so the page
 * only compares the built-in version with the npm registry and shows the
 * command that upgrades the profile in place.
 */

/** One registry answer compared with the running bundle. */
export interface LatestVersionResult {
  readonly latest: string
  readonly outdated: boolean
  /** The target release's `engines.dsh` range, when it declares one. */
  readonly dshRange?: string
}

const REGISTRY_LATEST = 'https://registry.npmjs.org/dsh-workloom/latest'

/** One parsed release version with a numeric core and optional prerelease identifiers. */
interface ParsedVersion {
  readonly core: readonly number[]
  readonly prerelease: readonly string[]
}

/**
 * Parse a release or prerelease version.
 * @param value - version string, optionally prefixed with `v` or suffixed with build metadata.
 * @returns numeric core components and prerelease identifiers.
 */
function parseVersion(value: string): ParsedVersion {
  const clean = value.trim().replace(/^v/u, '').split('+', 1)[0]!
  const dash = clean.indexOf('-')
  const release = dash === -1 ? clean : clean.slice(0, dash)
  const prerelease = dash === -1 ? '' : clean.slice(dash + 1)
  return {
    core: release.split('.').map(part => {
      const parsed = Number.parseInt(part, 10)
      return Number.isFinite(parsed) ? parsed : 0
    }),
    prerelease: prerelease === '' ? [] : prerelease.split('.'),
  }
}

/**
 * Compare two versions by semantic precedence; a prerelease sorts before its release.
 * @param left - first version.
 * @param right - second version.
 * @returns negative, zero or positive when `left` sorts before, with or after `right`.
 */
export function compareVersions(left: string, right: string): number {
  const first = parseVersion(left)
  const second = parseVersion(right)
  const length = Math.max(first.core.length, second.core.length)
  for (let index = 0; index < length; index += 1) {
    const difference = (first.core[index] ?? 0) - (second.core[index] ?? 0)
    if (difference !== 0) return difference
  }
  if (first.prerelease.length === 0 && second.prerelease.length === 0) return 0
  if (first.prerelease.length === 0) return 1
  if (second.prerelease.length === 0) return -1
  const prereleaseLength = Math.max(first.prerelease.length, second.prerelease.length)
  for (let index = 0; index < prereleaseLength; index += 1) {
    const leftPart = first.prerelease[index]
    const rightPart = second.prerelease[index]
    if (leftPart === undefined) return -1
    if (rightPart === undefined) return 1
    const leftNumber = /^\d+$/u.test(leftPart) ? Number.parseInt(leftPart, 10) : undefined
    const rightNumber = /^\d+$/u.test(rightPart) ? Number.parseInt(rightPart, 10) : undefined
    if (leftNumber !== undefined && rightNumber !== undefined) {
      if (leftNumber !== rightNumber) return leftNumber - rightNumber
      continue
    }
    if (leftNumber !== undefined) return -1
    if (rightNumber !== undefined) return 1
    if (leftPart !== rightPart) return leftPart < rightPart ? -1 : 1
  }
  return 0
}

/**
 * Whether a newer release changes the major version.
 * @param candidate - version reported by the registry.
 * @param current - version this bundle was built from.
 * @returns true when the candidate's major version is greater.
 */
export function isMajorUpgrade(candidate: string, current: string): boolean {
  return (parseVersion(candidate).core[0] ?? 0) > (parseVersion(current).core[0] ?? 0)
}

/** One comparator of a DSH engine range. */
interface Comparator {
  readonly operator: '>=' | '>' | '<=' | '<' | '=' | '^' | '~'
  readonly version: string
}

/**
 * Parse one whitespace-separated comparator set.
 * @param text - one `||` alternative of an engine range.
 * @returns comparators that must all hold.
 */
function parseComparators(text: string): readonly Comparator[] {
  const comparators: Comparator[] = []
  for (const token of text.trim().replace(/(>=|<=|>|<|=|\^|~)\s+/gu, '$1').split(/\s+/u)) {
    if (token === '' || token === '*' || token === 'x' || token === 'X') continue
    const match = /^(>=|<=|>|<|=|\^|~)?(.*)$/u.exec(token)
    if (match === null) continue
    const version = (match[2] ?? '').trim().replace(/^v/u, '')
    if (version === '') continue
    comparators.push({ operator: (match[1] as Comparator['operator'] | undefined) ?? '=', version })
  }
  return comparators
}

/**
 * Test one comparator.
 * @param comparator - operator and bound version.
 * @param version - running version.
 * @returns whether the version satisfies the comparator.
 */
function satisfiesComparator(comparator: Comparator, version: string): boolean {
  if (comparator.operator === '^' || comparator.operator === '~') {
    if (compareVersions(version, comparator.version) < 0) return false
    const parsed = parseVersion(comparator.version)
    const major = parsed.core[0] ?? 0
    const minor = parsed.core[1] ?? 0
    const patch = parsed.core[2] ?? 0
    const upper = comparator.operator === '~'
      ? `${String(major)}.${String(minor + 1)}.0`
      : major > 0
        ? `${String(major + 1)}.0.0`
        : minor > 0
          ? `0.${String(minor + 1)}.0`
          : `0.0.${String(patch + 1)}`
    return compareVersions(version, upper) < 0
  }
  const comparison = compareVersions(version, comparator.version)
  switch (comparator.operator) {
    case '>=': return comparison >= 0
    case '>': return comparison > 0
    case '<=': return comparison <= 0
    case '<': return comparison < 0
    case '=': return comparison === 0
  }
  return false
}

/**
 * Test a running DSH version against a plugin's `engines.dsh` range.
 * @param version - running DSH version.
 * @param range - engine range such as `>=0.3.0-rc.1 <0.4.0`.
 * @returns true when the version satisfies any `||` alternative.
 */
export function satisfiesDshRange(version: string, range: string): boolean {
  return range.split('||').some(alternative => {
    const comparators = parseComparators(alternative)
    return comparators.length > 0 && comparators.every(comparator => satisfiesComparator(comparator, version))
  })
}

/**
 * Read the running DSH version the host baked into the Web boot manifest.
 * @returns the release version, or undefined when the host publishes none.
 */
export function currentDshVersion(): string | undefined {
  const boot = (globalThis as {
    readonly __DSH_BOOT__?: { readonly release?: { readonly version?: unknown } }
  }).__DSH_BOOT__
  const version = boot?.release?.version
  return typeof version === 'string' && version.trim() !== '' ? version.trim() : undefined
}

/**
 * Compare dotted release versions, including a stable release superseding its prerelease.
 * @param candidate - version reported by the registry.
 * @param current - version this bundle was built from.
 * @returns whether the candidate is a newer release than the current one.
 */
export function isNewerVersion(candidate: string, current: string): boolean {
  const parse = (value: string): number[] => value.split('-')[0]!.split('.').map(part => {
    const parsed = Number.parseInt(part, 10)
    return Number.isFinite(parsed) ? parsed : 0
  })
  const candidateRelease = candidate.replace(/^v/u, '').split('+', 1)[0]!
  const currentRelease = current.replace(/^v/u, '').split('+', 1)[0]!
  const next = parse(candidateRelease)
  const currentParts = parse(currentRelease)
  for (let index = 0; index < Math.max(next.length, currentParts.length); index += 1) {
    const left = next[index] ?? 0
    const right = currentParts[index] ?? 0
    if (left !== right) return left > right
  }
  return !candidateRelease.includes('-') && currentRelease.includes('-')
}

/**
 * Read the latest published version and compare it with this bundle.
 * @param current - version this bundle was built from.
 * @param fetchImpl - fetch implementation, replaceable in tests.
 * @returns the latest release and whether it is newer.
 */
export async function fetchLatestVersion(current: string, fetchImpl: typeof fetch = fetch): Promise<LatestVersionResult> {
  const response = await fetchImpl(REGISTRY_LATEST, { headers: { accept: 'application/json' } })
  if (!response.ok) throw new Error(`npm registry responded ${String(response.status)}`)
  const body: unknown = await response.json()
  const version = typeof body === 'object' && body !== null && 'version' in body ? (body as { version?: unknown }).version : undefined
  if (typeof version !== 'string' || version.trim() === '') throw new Error('npm registry returned no version')
  const engines = typeof body === 'object' && body !== null && 'engines' in body ? (body as { engines?: unknown }).engines : undefined
  const declared = typeof engines === 'object' && engines !== null && 'dsh' in engines ? (engines as { dsh?: unknown }).dsh : undefined
  const dshRange = typeof declared === 'string' && declared.trim() !== '' ? declared.trim() : undefined
  return { latest: version, outdated: isNewerVersion(version, current), ...dshRange === undefined ? {} : { dshRange } }
}
