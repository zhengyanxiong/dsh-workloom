/**
 * Persona parsing and preset-row helpers shared by the dev-flow config store.
 */
import type { DevFlowPersona } from '../../api/devflow-config.ts'
import { DevFlowPresetError } from './devflow-errors.ts'

/** Plugin name that declares an agent preset. */
export const PRESET_PLUGIN = '@deepseek-ai/dsh-agent-preset'

/** Persona row name inside a preset composition. */
export const PERSONA_PLUGIN = '@deepseek-ai/dsh-persona'

/** Preset ids this module accepts. */
export const DEV_FLOW_PRESET_ID = /^dev-flow-[a-z0-9][a-z0-9-]{0,63}$/u

/** Longest persona text accepted by the Settings form. */
export const PERSONA_TEXT_LIMIT = 20_000

const personaText = /^[a-z][a-z0-9_]*$/u

/** Read whether a value is a non-null, non-array object. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Locate the persona row and read its four declared fields. */
export function personaOf(config: Record<string, unknown>): DevFlowPersona | undefined {
  if (!Array.isArray(config.plugins)) return undefined
  const row = config.plugins.find(item => isRecord(item)
    && (item.id === 'persona' || item.name === PERSONA_PLUGIN))
  if (!isRecord(row) || !isRecord(row.config)) return undefined
  const { prefix, suffix, complete, includeRuntimeContext } = row.config
  if (typeof prefix !== 'string') return undefined
  return {
    prefix,
    suffix: typeof suffix === 'string' ? suffix : '',
    complete: complete === true,
    includeRuntimeContext: includeRuntimeContext !== false,
  }
}

/** Replace only the persona row, preserving every other declaration field. */
export function withPersona(config: Record<string, unknown>, persona: DevFlowPersona): Record<string, unknown> {
  if (!Array.isArray(config.plugins)) throw new DevFlowPresetError('devflow_preset_invalid', 'the preset has no plugin list')
  const index = config.plugins.findIndex(item => isRecord(item)
    && (item.id === 'persona' || item.name === PERSONA_PLUGIN))
  if (index < 0) throw new DevFlowPresetError('devflow_preset_invalid', 'the preset has no persona row')
  return {
    ...config,
    plugins: config.plugins.map((item, itemIndex) => itemIndex === index
      ? { ...(isRecord(item) ? item : {}), config: persona }
      : item),
  }
}

/**
 * Reject a persona that the persona plugin or its renderer cannot consume.
 *
 * Unknown template variables are left to render time because the registered
 * variable set belongs to the Agent scope; malformed groups are rejected here.
 *
 * @param persona - untrusted Settings input.
 * @returns the validated persona, preserving the authored text.
 */
export function parseDevFlowPersona(persona: DevFlowPersona): DevFlowPersona {
  if (typeof persona.prefix !== 'string' || persona.prefix.trim() === '') {
    throw new DevFlowPresetError('devflow_persona_invalid', 'prefix must not be empty')
  }
  if (typeof persona.suffix !== 'string') {
    throw new DevFlowPresetError('devflow_persona_invalid', 'suffix must be a string')
  }
  if (persona.prefix.length > PERSONA_TEXT_LIMIT || persona.suffix.length > PERSONA_TEXT_LIMIT) {
    throw new DevFlowPresetError('devflow_persona_invalid', `persona text exceeds ${String(PERSONA_TEXT_LIMIT)} characters`)
  }
  for (const [field, text] of [['prefix', persona.prefix], ['suffix', persona.suffix]] as const) {
    let last = 0
    for (let open = text.indexOf('{{'); open >= 0; open = text.indexOf('{{', last)) {
      const match = /^\{\{([^{}]*)\}\}/u.exec(text.slice(open))
      if (match === null) {
        if (text.indexOf('}}', open + 2) >= 0) {
          throw new DevFlowPresetError('devflow_persona_invalid', `${field} has a malformed {{variable}} group`)
        }
        last = open + 2
        continue
      }
      if (!personaText.test(match[1] ?? '')) {
        throw new DevFlowPresetError('devflow_persona_invalid', `${field} has an invalid variable name`)
      }
      last = open + match[0].length
    }
  }
  return {
    prefix: persona.prefix,
    suffix: persona.suffix,
    complete: persona.complete === true,
    includeRuntimeContext: persona.includeRuntimeContext !== false,
  }
}
