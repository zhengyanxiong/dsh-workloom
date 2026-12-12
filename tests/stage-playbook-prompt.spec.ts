import { expect, it } from 'vitest'
import { BUILTIN_STAGE_PLAYBOOKS } from '../src/host/extensions/stage-playbook-defaults.ts'
import { formatStagePlaybookPrompt } from '../src/shared/stage-playbook.ts'

it('renders goal, how-to, checks, outputs and submission steps', () => {
  const builtin = BUILTIN_STAGE_PLAYBOOKS.requirement
  if (builtin === undefined) throw new Error('requirement default missing')
  const prompt = formatStagePlaybookPrompt(builtin.playbook, builtin.gateChecks)
  expect(prompt).toContain('当前阶段：requirement')
  expect(prompt).toContain(builtin.playbook.goal)
  expect(prompt).toContain(builtin.playbook.instructions)
  expect(prompt).toContain('[内置] 需求可验证')
  expect(prompt).toContain('## 验收标准')
  expect(prompt).toContain('requirement.submit')
  expect(prompt).toContain('loom_request_review')
})
