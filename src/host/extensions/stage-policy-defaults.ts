/**
 * Shipped development profiles.
 *
 * `builtin-default` is generated from the stage playbook defaults so the
 * project policy and the legacy stage brief can never disagree. `backend-standard`
 * is a ready-to-use project profile that demonstrates the fuller stage
 * contracts from the design document; users copy it to customize.
 */
import type { DevProfile, StagePolicy } from '../../api/dev-profile.ts'
import { STAGE_PLAYBOOK_ORDER, BUILTIN_STAGE_PLAYBOOKS } from './stage-playbook-defaults.ts'
import { BACKEND_STANDARD_PROFILE, SHIPPED_PROFILE_TIME } from './backend-standard-profile.ts'
import { contentRevision } from '../../shared/stable-revision.ts'

/** Identity of the shipped fallback every project inherits. */
export const BUILTIN_DEV_PROFILE_ID = 'builtin-default'

/** Identity of the shipped example project profile. */
export const BACKEND_STANDARD_PROFILE_ID = 'backend-standard'

/** Stage ids in dev-flow order. */
export const DEV_FLOW_STAGE_ORDER = STAGE_PLAYBOOK_ORDER

const REQUIRED_INPUTS: Readonly<Record<string, readonly string[]>> = {
  requirement: [],
  design: ['需求简报'],
  code: ['设计文档', '需求验收标准'],
  test: ['需求验收标准', '设计测试策略', '代码改动说明'],
  accept: ['验收标准', '测试报告'],
  delivery: ['验收结论', 'CI / 构建结果'],
}

function builtinStages(): Record<string, StagePolicy> {
  const stages: Record<string, StagePolicy> = {}
  for (const stageId of STAGE_PLAYBOOK_ORDER) {
    const shipped = BUILTIN_STAGE_PLAYBOOKS[stageId]
    if (shipped === undefined) continue
    stages[stageId] = {
      playbook: shipped.playbook,
      checks: shipped.gateChecks,
      requiredInputs: REQUIRED_INPUTS[stageId] ?? [],
      references: [],
      examples: [],
      updatedAt: SHIPPED_PROFILE_TIME,
    }
  }
  return stages
}

/** The always-available baseline profile. */
export const BUILTIN_DEV_PROFILE: DevProfile = {
  id: BUILTIN_DEV_PROFILE_ID,
  name: '内置默认规范',
  description: '随包发布的基础阶段契约；复制后可自定义，原规范保持只读。',
  scope: 'builtin',
  revision: contentRevision(builtinStages()),
  stages: builtinStages(),
  createdAt: SHIPPED_PROFILE_TIME,
  updatedAt: SHIPPED_PROFILE_TIME,
}

/** Every shipped profile, baseline first. */
export const SHIPPED_DEV_PROFILES: readonly DevProfile[] = [BUILTIN_DEV_PROFILE, BACKEND_STANDARD_PROFILE]

/**
 * Look up one shipped profile.
 *
 * @param id - profile identity.
 * @returns the shipped profile, or undefined for a user-created id.
 */
export function shippedDevProfile(id: string): DevProfile | undefined {
  return SHIPPED_DEV_PROFILES.find(profile => profile.id === id)
}

/**
 * Read one shipped stage policy.
 *
 * @param stageId - dev-flow stage id.
 * @returns the baseline policy for that stage, if shipped.
 */
export function builtinStagePolicy(stageId: string): StagePolicy | undefined {
  return BUILTIN_DEV_PROFILE.stages[stageId]
}
