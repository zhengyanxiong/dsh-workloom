/**
 * Admission for user-authored development profiles.
 *
 * Profiles are project-wide contracts, so the store accepts only bounded,
 * structurally valid input: an invalid stage policy must never reach a prompt
 * or a gate check. Validation is deliberately narrower than the internal type:
 * unknown stage ids are rejected until generic stages exist.
 */
import type {
  DevProfileScope, PolicyConflictResolution, ProjectDevBinding, StagePolicy,
  StagePolicyCommands, StagePolicyOuroboros, StagePolicyOverride, StagePolicyRuleKind,
} from '../../api/dev-profile.ts'
import type { StagePlaybookOutput } from '../../api/stage-playbook.ts'
import type { GateCheck } from '../../domain/flow.ts'
import { DEV_FLOW_STAGE_ORDER } from '../extensions/stage-policy-defaults.ts'
import { DevProfileError } from './dev-profile-errors.ts'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function fail(message: string): never {
  throw new DevProfileError('dev_profile_invalid', message)
}

function text(value: unknown, max: number, field: string, allowEmpty = false): string {
  if (typeof value !== 'string') fail(`${field}必须是文本`)
  const trimmed = value.trim()
  if (!allowEmpty && trimmed === '') fail(`${field}不能为空`)
  if (value.length > max) fail(`${field}不能超过 ${String(max)} 字`)
  return trimmed
}

function textList(value: unknown, max: number, field: string, itemMax = 200): string[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > max) fail(`${field}数量无效`)
  return value.flatMap((item): string[] => {
    if (typeof item !== 'string') fail(`${field}必须是文本列表`)
    const trimmed = item.trim()
    if (trimmed === '') return []
    if (trimmed.length > itemMax) fail(`${field}单条不能超过 ${String(itemMax)} 字`)
    return [trimmed]
  })
}

function outputs(value: unknown): StagePlaybookOutput[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > 12) fail('输出章节数量无效')
  const seen = new Set<string>()
  return value.map(item => {
    if (!isRecord(item)) fail('输出章节格式无效')
    const id = text(item.id, 80, '输出 id')
    if (seen.has(id)) fail(`输出章节重复：${id}`)
    seen.add(id)
    if (typeof item.required !== 'boolean') fail('输出章节必须声明是否必需')
    return {
      id,
      label: text(item.label, 80, '输出标题'),
      required: item.required,
      description: typeof item.description === 'string' ? item.description.slice(0, 500) : '',
    }
  })
}

function checks(value: unknown): GateCheck[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > 20) fail('检查项数量无效')
  const seen = new Set<string>()
  return value.map(item => {
    if (!isRecord(item)) fail('检查项格式无效')
    const id = text(item.id, 80, '检查项 id')
    if (seen.has(id)) fail(`检查项重复：${id}`)
    seen.add(id)
    return { id, label: text(item.label, 200, '检查项说明') }
  })
}

function commands(value: unknown): StagePolicyCommands | undefined {
  if (value === undefined) return undefined
  if (!isRecord(value)) fail('命令格式无效')
  const result: Record<string, string> = {}
  for (const key of ['lint', 'typecheck', 'test', 'smoke'] as const) {
    const command = value[key]
    if (command === undefined) continue
    result[key] = text(command, 200, `命令 ${key}`)
  }
  return Object.keys(result).length === 0 ? undefined : result
}

function ouroboros(value: unknown): StagePolicyOuroboros | undefined {
  if (value === undefined) return undefined
  if (!isRecord(value)) fail('Ouroboros 配置格式无效')
  return {
    ...(typeof value.envId === 'string' && value.envId.trim() !== ''
      ? { envId: text(value.envId, 100, 'Ouroboros 环境') }
      : {}),
    ...(typeof value.casePrefix === 'string' && value.casePrefix.trim() !== ''
      ? { casePrefix: text(value.casePrefix, 40, '用例前缀', true) }
      : {}),
    requireRealRun: value.requireRealRun !== false,
  }
}

/**
 * Validate one complete stage policy.
 *
 * @param value - untrusted profile stage entry.
 * @param stageId - stage key the entry belongs to.
 * @returns the normalized policy.
 */
export function validateStagePolicy(value: unknown, stageId: string): StagePolicy {
  if (!isRecord(value)) fail(`阶段 ${stageId} 格式无效`)
  const playbook = value.playbook
  if (!isRecord(playbook)) fail(`阶段 ${stageId} 缺少阶段手册`)
  if (playbook.extensionId !== stageId) fail(`阶段 ${stageId} 的 id 不匹配`)
  const updatedAt = typeof value.updatedAt === 'string' && value.updatedAt !== ''
    ? text(value.updatedAt, 40, '更新时间')
    : new Date().toISOString()
  const stageCommands = commands(value.commands)
  const stageOuroboros = ouroboros(value.ouroboros)
  return {
    playbook: {
      extensionId: stageId,
      goal: text(playbook.goal, 500, '阶段目标'),
      instructions: typeof playbook.instructions === 'string' ? playbook.instructions.slice(0, 4_000) : '',
      doneCriteria: textList(playbook.doneCriteria, 20, '完成标准', 300),
      outputs: outputs(playbook.outputs),
    },
    checks: checks(value.checks),
    requiredInputs: textList(value.requiredInputs, 20, '必需输入'),
    ...(stageCommands === undefined ? {} : { commands: stageCommands }),
    ...(stageOuroboros === undefined ? {} : { ouroboros: stageOuroboros }),
    references: textList(value.references, 8, '引用文件', 4096),
    examples: textList(value.examples, 8, '示例文件', 4096),
    updatedAt,
    ...(isRecord(value.ruleUpdatedAt) ? { ruleUpdatedAt: value.ruleUpdatedAt } : {}),
  }
}

/**
 * Validate one project override; every field is optional.
 *
 * @param value - untrusted override entry.
 * @param stageId - stage key the override belongs to.
 * @returns the normalized override.
 */
export function validateStageOverride(value: unknown, stageId: string): StagePolicyOverride {
  if (!isRecord(value)) fail(`阶段 ${stageId} 的覆盖格式无效`)
  const overrideCommands = commands(value.commands)
  const overrideOuroboros = ouroboros(value.ouroboros)
  return {
    ...(value.goal === undefined ? {} : { goal: text(value.goal, 500, '阶段目标') }),
    ...(value.instructions === undefined
      ? {}
      : { instructions: typeof value.instructions === 'string' ? value.instructions.slice(0, 4_000) : '' }),
    ...(value.outputs === undefined ? {} : { outputs: outputs(value.outputs) }),
    ...(value.doneCriteria === undefined ? {} : { doneCriteria: textList(value.doneCriteria, 20, '完成标准', 300) }),
    ...(value.checks === undefined ? {} : { checks: checks(value.checks) }),
    ...(value.requiredInputs === undefined ? {} : { requiredInputs: textList(value.requiredInputs, 20, '必需输入') }),
    ...(overrideCommands === undefined ? {} : { commands: overrideCommands }),
    ...(overrideOuroboros === undefined ? {} : { ouroboros: overrideOuroboros }),
    ...(value.references === undefined ? {} : { references: textList(value.references, 8, '引用文件', 4096) }),
    ...(value.examples === undefined ? {} : { examples: textList(value.examples, 8, '示例文件', 4096) }),
    ...(typeof value.updatedAt === 'string' && value.updatedAt !== ''
      ? { updatedAt: text(value.updatedAt, 40, '更新时间') }
      : {}),
  }
}

/** Admission result for one profile write. */
export interface AdmittedProfile {
  readonly name: string
  readonly description: string
  readonly scope: DevProfileScope
  readonly ownerProjectId?: string | undefined
  readonly stages: Record<string, StagePolicy>
}

/**
 * Validate one profile draft.
 *
 * @param value - untrusted save request fields.
 * @returns the normalized fields the store persists.
 */
export function validateProfileInput(value: {
  readonly name: unknown
  readonly description: unknown
  readonly scope: unknown
  readonly ownerProjectId?: unknown
  readonly stages: unknown
}): AdmittedProfile {
  const scope = value.scope
  if (scope !== 'builtin' && scope !== 'shared' && scope !== 'project') fail('规范范围无效')
  if (!isRecord(value.stages)) fail('规范缺少阶段定义')
  const stages: Record<string, StagePolicy> = {}
  for (const [stageId, stage] of Object.entries(value.stages)) {
    if (!(DEV_FLOW_STAGE_ORDER as readonly string[]).includes(stageId)) fail(`未知阶段：${stageId}`)
    stages[stageId] = validateStagePolicy(stage, stageId)
  }
  if (Object.keys(stages).length === 0) fail('规范至少需要一个阶段')
  const ownerProjectId = value.ownerProjectId === undefined
    ? undefined
    : text(value.ownerProjectId, 80, '所属项目')
  return {
    name: text(value.name, 80, '规范名称'),
    description: typeof value.description === 'string' ? value.description.slice(0, 400) : '',
    scope,
    ...(ownerProjectId === undefined ? {} : { ownerProjectId }),
    stages,
  }
}

const RULE_KINDS: readonly StagePolicyRuleKind[] = [
  'goal', 'instructions', 'output', 'doneCriterion', 'check',
  'command', 'ouroboros', 'input', 'reference', 'example',
]

function conflictResolutions(value: unknown): PolicyConflictResolution[] {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > 100) fail('冲突决策数量无效')
  return value.map(item => {
    if (!isRecord(item)) fail('冲突决策格式无效')
    const ruleKind = RULE_KINDS.find(kind => kind === item.ruleKind)
    if (ruleKind === undefined) fail('冲突决策类型无效')
    const choice = item.choice
    if (choice !== 'specific' && choice !== 'broader' && choice !== 'manual') fail('冲突决策选项无效')
    return {
      stageId: text(item.stageId, 80, '阶段'),
      ruleKind,
      ...(typeof item.ruleId === 'string' ? { ruleId: item.ruleId.slice(0, 200) } : {}),
      choice,
      ...(typeof item.specificRevision === 'string' ? { specificRevision: item.specificRevision } : {}),
      ...(typeof item.broaderRevision === 'string' ? { broaderRevision: item.broaderRevision } : {}),
      ...(typeof item.manualValue === 'string' || typeof item.manualValue === 'boolean'
        ? { manualValue: item.manualValue }
        : {}),
      resolvedAt: new Date().toISOString(),
    }
  })
}

/**
 * Validate one binding draft.
 *
 * @param value - untrusted binding fields.
 * @returns the normalized binding without its revision.
 */
export function validateBindingInput(value: {
  readonly profileRefs: unknown
  readonly overrides?: unknown
  readonly conflictResolutions?: unknown
}): Pick<ProjectDevBinding, 'profileRefs' | 'overrides' | 'conflictResolutions'> {
  if (!Array.isArray(value.profileRefs) || value.profileRefs.length > 8) fail('规范引用数量无效')
  const seen = new Set<string>()
  const profileRefs = value.profileRefs.map(ref => {
    if (!isRecord(ref)) fail('规范引用格式无效')
    const profileId = text(ref.profileId, 80, '规范 id')
    if (seen.has(profileId)) fail(`规范引用重复：${profileId}`)
    seen.add(profileId)
    return {
      profileId,
      ...(ref.revision === undefined ? {} : { revision: text(ref.revision, 40, '规范版本') }),
    }
  })
  const overrides: Record<string, StagePolicyOverride> = {}
  if (value.overrides !== undefined) {
    if (!isRecord(value.overrides)) fail('阶段覆盖格式无效')
    for (const [stageId, override] of Object.entries(value.overrides)) {
      if (!(DEV_FLOW_STAGE_ORDER as readonly string[]).includes(stageId)) fail(`未知阶段：${stageId}`)
      overrides[stageId] = validateStageOverride(override, stageId)
    }
  }
  const resolutions = conflictResolutions(value.conflictResolutions)
  return {
    profileRefs,
    ...(Object.keys(overrides).length === 0 ? {} : { overrides }),
    ...(resolutions.length === 0 ? {} : { conflictResolutions: resolutions }),
  }
}

/**
 * Build a stable profile id from a display name.
 *
 * @param name - admitted profile name.
 * @param taken - ids already used.
 * @returns a lowercase slug unique among `taken`.
 */
export function profileIdFrom(name: string, taken: ReadonlySet<string>): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/gu, '-').replace(/^-+|-+$/gu, '').slice(0, 40) || 'profile'
  if (!taken.has(base)) return base
  for (let suffix = 2; suffix < 1_000; suffix += 1) {
    const candidate = `${base}-${String(suffix)}`
    if (!taken.has(candidate)) return candidate
  }
  fail('无法生成规范 id')
}

