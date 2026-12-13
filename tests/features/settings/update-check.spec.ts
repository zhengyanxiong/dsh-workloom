import { expect, it, vi } from 'vitest'
import { currentDshVersion, fetchLatestVersion, isMajorUpgrade, isNewerVersion, satisfiesDshRange } from '../../../src/client/features/settings/update-check.ts'

it('compares dotted release versions', () => {
  expect(isNewerVersion('0.3.2', '0.3.1')).toBe(true)
  expect(isNewerVersion('0.4.0', '0.3.9')).toBe(true)
  expect(isNewerVersion('1.0.0', '0.99.99')).toBe(true)
  expect(isNewerVersion('0.3.1', '0.3.1')).toBe(false)
  expect(isNewerVersion('0.3.0', '0.3.1')).toBe(false)
  expect(isNewerVersion('v0.3.2', '0.3.1')).toBe(true)
  expect(isNewerVersion('0.3.1-rc.1', '0.3.1')).toBe(false)
})

it('offers a stable release to a bundle built from the same-numbered prerelease', () => {
  expect(isNewerVersion('0.3.2', '0.3.2-rc.2')).toBe(true)
  expect(isNewerVersion('0.3.2-rc.2', '0.3.2')).toBe(false)
})

it('does not mistake hyphens in build metadata for a prerelease', () => {
  expect(isNewerVersion('0.3.2', '0.3.2+local.test')).toBe(false)
  expect(isNewerVersion('0.3.2', '0.3.2+local-test')).toBe(false)
  expect(isNewerVersion('0.3.2', '0.3.2+local.0.2.1-rc.2')).toBe(false)
  expect(isNewerVersion('0.3.2+build-meta', '0.3.2-rc.1')).toBe(true)
})

it('reads the latest version from the npm registry and flags an upgrade', async () => {
  const calls: string[] = []
  const fetchImpl = async (input: string | URL | Request): Promise<Response> => {
    calls.push(String(input))
    return new Response(JSON.stringify({ version: '0.4.0' }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  await expect(fetchLatestVersion('0.3.1', fetchImpl as typeof fetch)).resolves.toEqual({ latest: '0.4.0', outdated: true })
  expect(calls).toEqual(['https://registry.npmjs.org/dsh-workloom/latest'])
  const current = await fetchLatestVersion('0.4.0', fetchImpl as typeof fetch)
  expect(current).toEqual({ latest: '0.4.0', outdated: false })
})

it('surfaces registry failures instead of pretending the bundle is current', async () => {
  const failing = async (): Promise<Response> => new Response('nope', { status: 503 })
  await expect(fetchLatestVersion('0.3.1', failing as typeof fetch)).rejects.toThrow('503')
  const malformed = async (): Promise<Response> => new Response(JSON.stringify({}), { status: 200 })
  await expect(fetchLatestVersion('0.3.1', malformed as typeof fetch)).rejects.toThrow('no version')
})

it('reads the target DSH engine range from the latest manifest', async () => {
  const fetchImpl = async (): Promise<Response> => new Response(JSON.stringify({
    version: '1.0.0',
    engines: { dsh: '>=0.4.0 <0.5.0' },
  }), { status: 200, headers: { 'content-type': 'application/json' } })
  await expect(fetchLatestVersion('0.3.6', fetchImpl as typeof fetch)).resolves.toEqual({
    latest: '1.0.0', outdated: true, dshRange: '>=0.4.0 <0.5.0',
  })
})

it('detects a major-version upgrade', () => {
  expect(isMajorUpgrade('1.0.0', '0.3.6')).toBe(true)
  expect(isMajorUpgrade('0.4.0', '0.3.6')).toBe(false)
  expect(isMajorUpgrade('0.3.7', '0.3.6')).toBe(false)
})

it('checks a running DSH version against a plugin engine range', () => {
  expect(satisfiesDshRange('0.3.0-rc.1', '>=0.3.0-rc.1 <0.4.0')).toBe(true)
  expect(satisfiesDshRange('0.3.9', '>=0.3.0-rc.1 <0.4.0')).toBe(true)
  expect(satisfiesDshRange('0.2.1-rc.2', '>=0.3.0-rc.1 <0.4.0')).toBe(false)
  expect(satisfiesDshRange('1.2.3', '^1.2.0')).toBe(true)
  expect(satisfiesDshRange('2.0.0', '^1.2.0')).toBe(false)
  expect(satisfiesDshRange('1.2.9', '~1.2.3')).toBe(true)
  expect(satisfiesDshRange('1.3.0', '~1.2.3')).toBe(false)
  expect(satisfiesDshRange('0.5.1', '>=0.3.0 <0.4.0 || >=0.5.0')).toBe(true)
})

it('reads the running DSH version from the Web boot manifest', () => {
  vi.stubGlobal('__DSH_BOOT__', { release: { version: '0.3.0-rc.1' } })
  expect(currentDshVersion()).toBe('0.3.0-rc.1')
  vi.unstubAllGlobals()
  expect(currentDshVersion()).toBeUndefined()
})
