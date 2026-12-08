/**
 * Workloom-owned persistence for the Ouroboros connection settings.
 *
 * The file sits beside the Loom catalog and is readable only by the current
 * user. The Host never returns the stored password; the Settings page only
 * learns whether one is configured and where it comes from.
 */
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type {
  OuroborosConfig,
  OuroborosConfigView,
  UpdateOuroborosConfigRequest,
} from '../../api/ouroboros.ts'
import { validateOuroborosConfig } from '../extensions/ouroboros/provider.ts'

/** Settings used until the user saves their own Ouroboros connection. */
export const DEFAULT_OUROBOROS_CONFIG: OuroborosConfig = {
  baseUrl: 'http://127.0.0.1:8000/api/v1',
  envId: 'self_local',
  username: 'admin',
  passwordEnv: 'OURO_MASTER_PASSWORD',
  deadlineMs: 10_000,
}

const CONFIG_KEYS = [
  'baseUrl', 'envId', 'username', 'passwordEnv', 'password', 'deadlineMs',
] as const

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

function pickConfig(value: Record<string, unknown>): Partial<OuroborosConfig> {
  const picked: Record<string, unknown> = {}
  for (const key of CONFIG_KEYS) {
    if (value[key] !== undefined) picked[key] = value[key]
  }
  return picked as Partial<OuroborosConfig>
}

/**
 * Read the saved connection settings, falling back to the built-in defaults.
 *
 * A missing or unreadable file is not an error: a fresh Workloom profile simply
 * starts with the local Ouroboros defaults.
 *
 * @param file - absolute path of the settings JSON file.
 * @returns validated settings, never a partial object.
 */
export function loadOuroborosConfig(file: string): OuroborosConfig {
  try {
    const raw: unknown = JSON.parse(readFileSync(file, 'utf8'))
    if (!isRecord(raw)) return DEFAULT_OUROBOROS_CONFIG
    return validateOuroborosConfig({ ...DEFAULT_OUROBOROS_CONFIG, ...pickConfig(raw) })
  } catch {
    return DEFAULT_OUROBOROS_CONFIG
  }
}

/**
 * Persist connection settings with owner-only permissions.
 *
 * @param file - absolute path of the settings JSON file.
 * @param config - validated settings to write.
 */
export function saveOuroborosConfig(file: string, config: OuroborosConfig): void {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 })
  chmodSync(file, 0o600)
}

/**
 * Merge one Settings save over the stored settings.
 *
 * The password is write-only: absent keeps the stored secret, while an explicit
 * `clearPassword` removes it and falls back to the environment variable.
 *
 * @param current - settings currently in effect.
 * @param request - fields the Settings page submitted.
 * @returns validated next settings.
 */
export function mergeOuroborosConfig(
  current: OuroborosConfig,
  request: UpdateOuroborosConfigRequest,
): OuroborosConfig {
  const password = request.clearPassword === true
    ? undefined
    : request.password === undefined || request.password === ''
      ? current.password
      : request.password
  return validateOuroborosConfig({
    baseUrl: request.baseUrl,
    envId: request.envId,
    username: request.username,
    passwordEnv: current.passwordEnv,
    deadlineMs: request.deadlineMs,
    ...(password === undefined ? {} : { password }),
  })
}

/**
 * Redact one configuration for the Settings page.
 *
 * @param config - settings currently in effect.
 * @returns the renderable view, including the password source.
 */
export function ouroborosConfigView(config: OuroborosConfig): OuroborosConfigView {
  const passwordSet = config.password !== undefined && config.password.length > 0
  const envSet = (process.env[config.passwordEnv] ?? '').length > 0
  return {
    baseUrl: config.baseUrl,
    envId: config.envId,
    username: config.username,
    passwordEnv: config.passwordEnv,
    passwordSet,
    passwordSource: passwordSet ? 'config' : envSet ? 'env' : 'none',
    deadlineMs: config.deadlineMs,
  }
}
