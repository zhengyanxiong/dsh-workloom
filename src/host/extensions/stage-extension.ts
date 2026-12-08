/**
 * Generic stage extension factory for the built-in dev-flow stages that share
 * the submit/list/check artifact contract.
 */
import { brandString } from '@deepseek-ai/dsh-brand'
import type {
  CheckResult,
  ControlledApiDefinition,
  LoomArtifactWriteOutput,
  LoomExtensionDefinition,
  LoomExtensionId,
  StageArtifact,
  StageFailure,
} from '../../api/extensions.ts'
import { parseCheckInput, parseSubmitInput, validateEmptyProfileConfig, type CheckInput, type SubmitInput } from './artifact-input.ts'

/** One required Markdown section for a stage artifact. */
export interface StageSection {
  readonly id: string
  readonly heading: string
  readonly message: string
  /** Optional content evidence required after the heading is present. */
  readonly evidence?: {
    readonly pattern: RegExp
    readonly message: string
  } | undefined
}

/** Static declaration of one built-in stage extension. */
export interface StageExtensionSpec {
  readonly id: string
  readonly gateChecks: readonly { readonly id: string; readonly label: string }[]
  readonly sections: readonly StageSection[]
}

/** Escape a Markdown heading for a section-presence check. */
function headingPattern(heading: string): RegExp {
  const escaped = heading.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
  return new RegExp(`^##\\s*${escaped}(?:\\s|[:：]|$)`, 'mu')
}

/**
 * Check a stage artifact against its required sections.
 *
 * @param content - submitted Markdown.
 * @param sections - sections the stage requires.
 * @returns the structured check result.
 */
export function checkStageSections(content: string, sections: readonly StageSection[]): CheckResult {
  const text = content.trim()
  if (text === '') {
    return { ok: false, failures: [{ id: 'empty', severity: 'error', message: '阶段产物为空' }] }
  }
  const failures: StageFailure[] = []
  for (const section of sections) {
    if (!headingPattern(section.heading).test(text)) {
      failures.push({ id: section.id, severity: 'error', message: section.message })
      continue
    }
    if (section.evidence !== undefined && !section.evidence.pattern.test(text)) {
      failures.push({ id: section.id, severity: 'error', message: section.evidence.message })
    }
  }
  return { ok: failures.length === 0, failures }
}

const submitApi = (spec: StageExtensionSpec): ControlledApiDefinition<SubmitInput, LoomArtifactWriteOutput> => ({
  method: `${spec.id}.submit`,
  parse: parseSubmitInput,
  handle: async (input, _caller, services) => services.artifacts.write(input),
})

const listApi = (spec: StageExtensionSpec): ControlledApiDefinition<Record<string, never>, { readonly items: readonly StageArtifact[] }> => ({
  method: `${spec.id}.list`,
  parse: () => ({}),
  handle: async (_input, _caller, services) => ({ items: await services.artifacts.list() }),
})

const checkApi = (spec: StageExtensionSpec): ControlledApiDefinition<CheckInput, CheckResult> => ({
  method: `${spec.id}.check`,
  parse: parseCheckInput,
  handle: async (input, _caller, services) => {
    const items = await services.artifacts.list()
    return checkStageSections(input.content ?? items.at(-1)?.content ?? '', spec.sections)
  },
})

/**
 * Build one stage extension with the shared artifact contract.
 *
 * @param spec - stage identity, gate checks and required sections.
 * @returns the extension definition registered at startup.
 */
export function createStageExtension(spec: StageExtensionSpec): LoomExtensionDefinition<Record<string, never>> {
  const extensionId = brandString<LoomExtensionId>(spec.id)
  return {
    id: extensionId,
    defaultEnabled: true,
    gateChecks: spec.gateChecks,
    profileConfig: {},
    validateProfileConfig: validateEmptyProfileConfig,
    activate: (context) => {
      const disposers = [
        context.registerControlledApi(submitApi(spec)),
        context.registerControlledApi(listApi(spec)),
        context.registerControlledApi(checkApi(spec)),
      ]
      return { dispose: () => { for (const dispose of disposers) dispose() } }
    },
  }
}
