import { describe, expect, it } from 'vitest'
import type { PolicyConflictResolution, StagePolicy } from '../src/api/dev-profile.ts'
import type { StagePlaybookOutput } from '../src/api/stage-playbook.ts'
import { resolveDevPolicy, type DevPolicyLayer } from '../src/shared/dev-policy.ts'
import { stagePolicyFragment } from '../src/shared/dev-policy-fragments.ts'

const output = (id: string): StagePlaybookOutput => ({ id, label: id, required: true, description: '' })

function stage(overrides: Partial<StagePolicy> & { goal?: string } = {}): StagePolicy {
  return {
    playbook: {
      extensionId: 'requirement',
      goal: overrides.goal ?? '默认目标',
      instructions: '',
      doneCriteria: [],
      outputs: [output('goal')],
    },
    checks: [],
    requiredInputs: [],
    references: [],
    examples: [],
    updatedAt: overrides.updatedAt ?? '2026-01-01T00:00:00.000Z',
    ...(overrides.playbook === undefined ? {} : { playbook: overrides.playbook }),
    ...(overrides.checks === undefined ? {} : { checks: overrides.checks }),
    ...(overrides.commands === undefined ? {} : { commands: overrides.commands }),
  }
}

function layer(profileId: string, scope: number, order: number, policy: StagePolicy): DevPolicyLayer {
  return {
    profileId,
    revision: `${profileId}-r1`,
    scope,
    order,
    updatedAt: policy.updatedAt,
    stages: { requirement: stagePolicyFragment(policy) },
  }
}

const builtin = layer('builtin-default', 0, 0, stage({ goal: '内置目标' }))

describe('dev policy resolution', () => {
  it('prefers the more specific layer', () => {
    const shared = layer('team', 1, 1, stage({ goal: '团队目标', updatedAt: '2026-02-01T00:00:00.000Z' }))
    const policy = resolveDevPolicy({ projectId: 'p1', layers: [builtin, shared] })
    expect(policy.status).toBe('resolved')
    expect(policy.stages['requirement']?.playbook.goal).toBe('团队目标')
    expect(policy.sources.map(source => source.profileId)).toEqual(['team'])
  })

  it('lets a newer project override win', () => {
    const shared = layer('team', 1, 1, stage({ goal: '团队目标', updatedAt: '2026-02-01T00:00:00.000Z' }))
    const policy = resolveDevPolicy({
      projectId: 'p1',
      layers: [builtin, shared],
      overrides: { requirement: { goal: '项目目标', updatedAt: '2026-03-01T00:00:00.000Z' } },
    })
    expect(policy.status).toBe('resolved')
    expect(policy.stages['requirement']?.playbook.goal).toBe('项目目标')
  })

  it('stops at a broader layer edited later and reports a conflict', () => {
    const shared = layer('team', 1, 1, stage({ goal: '新团队目标', updatedAt: '2026-03-01T00:00:00.000Z' }))
    const policy = resolveDevPolicy({
      projectId: 'p1',
      layers: [builtin, shared],
      overrides: { requirement: { goal: '旧项目目标', updatedAt: '2026-02-01T00:00:00.000Z' } },
    })
    expect(policy.status).toBe('conflicted')
    expect(policy.conflicts).toHaveLength(1)
    expect(policy.conflicts[0]).toMatchObject({
      stageId: 'requirement',
      ruleKind: 'goal',
      specific: { profileId: 'project:p1' },
    })
    expect(policy.stages['requirement']?.playbook.goal).toBe('旧项目目标')
  })

  it('applies a user decision instead of reporting the conflict', () => {
    const shared = layer('team', 1, 1, stage({ goal: '新团队目标', updatedAt: '2026-03-01T00:00:00.000Z' }))
    const resolution: PolicyConflictResolution = {
      stageId: 'requirement',
      ruleKind: 'goal',
      choice: 'broader',
      broaderRevision: 'team-r1',
      resolvedAt: '2026-03-02T00:00:00.000Z',
    }
    const policy = resolveDevPolicy({
      projectId: 'p1',
      layers: [builtin, shared],
      overrides: { requirement: { goal: '旧项目目标', updatedAt: '2026-02-01T00:00:00.000Z' } },
      resolutions: [resolution],
    })
    expect(policy.status).toBe('resolved')
    expect(policy.stages['requirement']?.playbook.goal).toBe('新团队目标')
  })

  it('merges output sections by id and appends new ones', () => {
    const base = layer('builtin-default', 0, 0, stage())
    const extra = layer('team', 1, 1, {
      ...stage({ updatedAt: '2026-02-01T00:00:00.000Z' }),
      playbook: {
        extensionId: 'requirement',
        goal: '默认目标',
        instructions: '',
        doneCriteria: [],
        outputs: [output('goal'), output('scope')],
      },
    })
    const policy = resolveDevPolicy({ projectId: 'p1', layers: [base, extra] })
    expect(policy.stages['requirement']?.playbook.outputs.map(item => item.id)).toEqual(['goal', 'scope'])
  })

  it('merges commands by key so a partial override keeps the rest', () => {
    const base = layer('builtin-default', 0, 0, {
      ...stage(),
      commands: { lint: 'pnpm lint', test: 'pnpm test' },
    })
    const policy = resolveDevPolicy({
      projectId: 'p1',
      layers: [base],
      overrides: { requirement: { commands: { test: 'pnpm test:unit' }, updatedAt: '2026-02-01T00:00:00.000Z' } },
    })
    expect(policy.stages['requirement']?.commands).toEqual({ lint: 'pnpm lint', test: 'pnpm test:unit' })
  })

  it('uses the newest edit inside the same scope', () => {
    const older = layer('a', 1, 1, stage({ goal: '旧', updatedAt: '2026-01-01T00:00:00.000Z' }))
    const newer = layer('b', 1, 2, stage({ goal: '新', updatedAt: '2026-02-01T00:00:00.000Z' }))
    const policy = resolveDevPolicy({ projectId: 'p1', layers: [builtin, older, newer] })
    expect(policy.stages['requirement']?.playbook.goal).toBe('新')
  })

  it('does not report a conflict when both layers hold the same value', () => {
    const shared = layer('team', 1, 1, stage({ goal: '相同目标', updatedAt: '2026-03-01T00:00:00.000Z' }))
    const project = resolveDevPolicy({
      projectId: 'p1',
      layers: [builtin, shared],
      overrides: { requirement: { goal: '相同目标', updatedAt: '2026-02-01T00:00:00.000Z' } },
    })
    expect(project.status).toBe('resolved')
    expect(project.conflicts).toEqual([])
    expect(project.stages['requirement']?.playbook.goal).toBe('相同目标')
  })

  it('keeps the resolution revision matching the layer revisions', () => {
    const shared = layer('team', 1, 1, stage({ goal: '新团队目标', updatedAt: '2026-03-01T00:00:00.000Z' }))
    const resolution: PolicyConflictResolution = {
      stageId: 'requirement',
      ruleKind: 'goal',
      choice: 'broader',
      specificRevision: 'old-revision',
      resolvedAt: '2026-03-02T00:00:00.000Z',
    }
    const policy = resolveDevPolicy({
      projectId: 'p1',
      layers: [builtin, shared],
      overrides: { requirement: { goal: '旧项目目标', updatedAt: '2026-02-01T00:00:00.000Z' } },
      resolutions: [resolution],
    })
    expect(policy.status).toBe('conflicted')
  })
})
