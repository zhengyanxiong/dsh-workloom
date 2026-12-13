/**
 * Generic stage extension factory.
 *
 * Every built-in dev-flow stage exposes the same controlled API surface:
 * `<stage>.submit`, `<stage>.list` and `<stage>.check`. What the stage requires
 * is not hardcoded here; the check reads the resolved project policy for the
 * caller's task, so a project profile can change the output contract without a
 * code change.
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
import type { StagePolicy } from '../../api/dev-profile.ts'
import { parseCheckInput, parseSubmitInput, validateEmptyProfileConfig, type CheckInput, type SubmitInput } from './artifact-input.ts'
import { builtinStagePolicy } from './stage-policy-defaults.ts'
import { sectionEvidence } from './section-evidence.ts'
import { checkCodeEvidence, checkTestEvidence } from './stage-evidence-check.ts'

/** Escape a Markdown heading for a section-presence check. */
function headingPattern(heading: string): RegExp {
  const escaped = heading.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
  return new RegExp(`^##\\s*${escaped}(?:\\s|[:：]|$)`, 'mu')
}

/**
 * Check one artifact against the required outputs of its stage policy.
 *
 * @param stageId - stage that owns the policy.
 * @param content - submitted Markdown.
 * @param policy - resolved project policy for this stage.
 * @returns the structured check result.
 */
export function checkStagePolicy(stageId: string, content: string, policy: StagePolicy): CheckResult {
  const text = content.trim()
  if (text === '') {
    return { ok: false, failures: [{ id: 'empty', severity: 'error', message: '阶段产物为空' }] }
  }
  const failures: StageFailure[] = []
  for (const output of policy.playbook.outputs) {
    if (!output.required) continue
    if (!headingPattern(output.label).test(text)) {
      failures.push({ id: output.id, severity: 'error', message: `缺少「${output.label}」章节` })
      continue
    }
    const evidence = sectionEvidence(stageId, output.id)
    if (evidence !== undefined && !evidence.pattern.test(text)) {
      failures.push({ id: output.id, severity: 'error', message: evidence.message })
    }
  }
  return { ok: failures.length === 0, failures }
}

const submitApi = (stageId: string): ControlledApiDefinition<SubmitInput, LoomArtifactWriteOutput> => ({
  method: `${stageId}.submit`,
  summary: '提交本阶段产物（Markdown）；相同内容会去重',
  parse: parseSubmitInput,
  handle: async (input, _caller, services) => services.artifacts.write(input),
})

const listApi = (stageId: string): ControlledApiDefinition<Record<string, never>, { readonly items: readonly StageArtifact[] }> => ({
  method: `${stageId}.list`,
  summary: '读取本阶段已提交产物的完整正文',
  parse: () => ({}),
  handle: async (_input, _caller, services) => ({ items: await services.artifacts.list() }),
})

const checkApi = (stageId: string): ControlledApiDefinition<CheckInput, CheckResult> => ({
  method: `${stageId}.check`,
  summary: '按规范校验产物章节，并执行命令或 Ouroboros 取证',
  parse: parseCheckInput,
  handle: async (input, _caller, services) => {
    const items = await services.artifacts.list()
    const content = input.content ?? items.at(-1)?.content ?? ''
    const policy = await services.stagePolicy?.() ?? builtinStagePolicy(stageId)
    if (policy === undefined) {
      return { ok: false, failures: [{ id: 'policy_missing', severity: 'error', message: '缺少阶段规范，无法校验产物' }] }
    }
    const sections = checkStagePolicy(stageId, content, policy)
    // Spend command/Ouroboros time only once the artifact contract is met.
    if (!sections.ok) return sections
    if (stageId === 'code') return checkCodeEvidence(policy, services.evidence)
    if (stageId === 'test') return checkTestEvidence(content, policy, services.evidence)
    return sections
  },
})

/**
 * Build one stage extension with the shared artifact contract.
 *
 * @param id - stage identity, also the controlled API prefix.
 * @returns the extension definition registered at startup.
 */
export function createStageExtension(id: string): LoomExtensionDefinition<Record<string, never>> {
  return {
    id: brandString<LoomExtensionId>(id),
    defaultEnabled: true,
    profileConfig: {},
    validateProfileConfig: validateEmptyProfileConfig,
    activate: (context) => {
      const disposers = [
        context.registerControlledApi(submitApi(id)),
        context.registerControlledApi(listApi(id)),
        context.registerControlledApi(checkApi(id)),
      ]
      return { dispose: () => { for (const dispose of disposers) dispose() } }
    },
  }
}
