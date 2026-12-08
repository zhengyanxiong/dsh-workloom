/**
 * Built-in requirement stage: submit a spec, list artifacts and run the
 * deterministic quality check. The human gate reviews the submitted text.
 */
import { brandString } from '@deepseek-ai/dsh-brand'
import type {
  CheckResult,
  ControlledApiDefinition,
  LoomArtifactWriteOutput,
  LoomExtensionDefinition,
  LoomExtensionId,
  StageArtifact,
} from '../../api/extensions.ts'
import { checkRequirement, parseCheckInput, parseSubmitInput, type CheckInput, type SubmitInput } from './requirement-parse.ts'

/** Stable extension identity used by task flows and the preset skill. */
export const REQUIREMENT_EXTENSION_ID = 'requirement'

/** Static human-review checklist; it is code-owned, never model-generated. */
export const REQUIREMENT_GATE_CHECKS = [
  { id: 'verifiable', label: '需求可验证：目标与验收标准清晰' },
  { id: 'scope', label: '边界明确：说明不做什么' },
  { id: 'acceptance', label: '验收标准逐条可核对' },
] as const

const extensionId = brandString<LoomExtensionId>(REQUIREMENT_EXTENSION_ID)

const submitApi = (): ControlledApiDefinition<SubmitInput, LoomArtifactWriteOutput> => ({
  method: 'requirement.submit',
  parse: parseSubmitInput,
  handle: async (input, _caller, services) => services.artifacts.write(input),
})

const listApi = (): ControlledApiDefinition<Record<string, never>, { readonly items: readonly StageArtifact[] }> => ({
  method: 'requirement.list',
  parse: () => ({}),
  handle: async (_input, _caller, services) => ({ items: await services.artifacts.list() }),
})

const checkApi = (): ControlledApiDefinition<CheckInput, CheckResult> => ({
  method: 'requirement.check',
  parse: parseCheckInput,
  handle: async (input, _caller, services) => {
    const items = await services.artifacts.list()
    return checkRequirement(input.content ?? items.at(-1)?.content ?? '')
  },
})

/**
 * Build the built-in requirement extension definition.
 *
 * @returns the definition registered with the Loom extension host at startup.
 */
export function createRequirementExtension(): LoomExtensionDefinition<Record<string, never>> {
  return {
    id: extensionId,
    defaultEnabled: true,
    gateChecks: REQUIREMENT_GATE_CHECKS,
    profileConfig: {},
    validateProfileConfig: (value) => {
      if (typeof value !== 'object' || value === null || Object.keys(value).length > 0) {
        throw new Error('requirement profile config must be empty')
      }
      return {}
    },
    activate: (context) => {
      const disposers = [
        context.registerControlledApi(submitApi()),
        context.registerControlledApi(listApi()),
        context.registerControlledApi(checkApi()),
      ]
      return { dispose: () => { for (const dispose of disposers) dispose() } }
    },
  }
}
