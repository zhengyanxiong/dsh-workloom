/**
 * Shipped defaults for the six dev-flow stage playbooks.
 *
 * The stage extensions still own execution and deterministic checks; this file
 * owns the human-maintained brief shown in Settings and injected into the
 * Agent's stage instruction.
 */
import type { StagePlaybook } from '../../api/stage-playbook.ts'

/** Playbook order follows the dev-flow stage order. */
export const STAGE_PLAYBOOK_ORDER = ['requirement', 'design', 'code', 'test', 'accept', 'delivery'] as const

/** One stage's shipped playbook plus its code-owned gate checks. */
export interface BuiltinStagePlaybook {
  readonly playbook: StagePlaybook
  readonly gateChecks: readonly { readonly id: string; readonly label: string }[]
}

function output(id: string, label: string, description: string): StagePlaybook['outputs'][number] {
  return { id, label, required: true, description }
}

/** Shipped defaults keyed by stage extension id. */
export const BUILTIN_STAGE_PLAYBOOKS: Readonly<Record<string, BuiltinStagePlaybook>> = {
  requirement: {
    gateChecks: [
      { id: 'verifiable', label: '需求可验证：目标与验收标准清晰' },
      { id: 'scope', label: '边界明确：说明不做什么' },
      { id: 'acceptance', label: '验收标准逐条可核对' },
    ],
    playbook: {
      extensionId: 'requirement',
      goal: '把任务描述收敛成可验证、可交接的需求边界',
      instructions: [
        '1. 先复述背景与要解决的问题。',
        '2. 写清目标，只写本任务要达成的结果。',
        '3. 明确边界：列出不做什么、不修改哪些范围。',
        '4. 给出可逐条核对的验收标准，每条都能被测试或人工检查。',
        '5. 不确定的地方写成显式假设，不要隐藏。',
      ].join('\n'),
      doneCriteria: ['每条验收标准都能对应到测试或人工检查', '边界覆盖不修改的范围'],
      outputs: [
        output('goal', '目标', '本任务要达成的结果，避免混入实现细节。'),
        output('scope', '边界', '明确不做什么、不修改哪些范围。'),
        output('acceptance', '验收标准', '每条标准都能被逐条核对；至少一条列表项。'),
      ],
    },
  },
  design: {
    gateChecks: [
      { id: 'adr', label: 'ADR 记录决策背景与目标' },
      { id: 'alternatives', label: '备选方案 ≥ 2，给出取舍理由' },
      { id: 'interfaces', label: '明确接口 / 边界 / 数据流' },
      { id: 'risks', label: '风险与回滚策略' },
    ],
    playbook: {
      extensionId: 'design',
      goal: '把需求转成可执行的技术方案与决策记录',
      instructions: [
        '1. 记录决策背景、目标和不做范围。',
        '2. 给出至少两个备选方案，说明取舍理由。',
        '3. 明确接口、边界与数据流。',
        '4. 列出主要风险和对应回滚策略。',
      ].join('\n'),
      doneCriteria: ['决策理由能独立读懂', '备选方案至少两个', '风险有对应回滚动作'],
      outputs: [
        output('adr', '决策', '背景、选择以及为什么这样选。'),
        output('alternatives', '备选方案', '至少两个选项，给出取舍理由。'),
        output('interfaces', '接口与边界', '接口、边界、数据流和关键约束。'),
        output('risks', '风险与回滚', '主要风险、触发条件和回滚策略。'),
      ],
    },
  },
  code: {
    gateChecks: [
      { id: 'change', label: '代码改动与任务范围一致' },
      { id: 'tests', label: '新增或更新聚焦测试' },
      { id: 'checks', label: 'lint / typecheck / test 结果' },
      { id: 'scope', label: '无无关改动' },
    ],
    playbook: {
      extensionId: 'code',
      goal: '在任务范围内完成代码改动并留下可核对证据',
      instructions: [
        '1. 先读现有代码、测试和约束，不凭空改。',
        '2. 只改任务范围；需要扩大范围时先说明原因。',
        '3. 补聚焦测试，覆盖新增或修改的行为。',
        '4. 运行 lint / typecheck / test，记录命令和结果。',
        '5. 在产物里列出改动文件、测试和验证结果。',
      ].join('\n'),
      doneCriteria: ['改动文件与任务范围一致', '有聚焦测试', '验证命令和结果已记录'],
      outputs: [
        output('change', '改动', '列出文件或变更点，说明为什么改。'),
        output('tests', '测试', '新增或更新的测试及覆盖行为。'),
        output('checks', '验证', 'lint / typecheck / test 的命令和结果。'),
        output('scope', '影响', '影响范围、兼容性和无关改动说明。'),
      ],
    },
  },
  test: {
    gateChecks: [
      { id: 'run', label: '已执行绑定用例' },
      { id: 'report', label: '执行报告 / 运行 ID 已附' },
      { id: 'evidence', label: '通过或失败证据可核对' },
      { id: 'failures', label: '失败项已解释或修复' },
    ],
    playbook: {
      extensionId: 'test',
      goal: '用真实执行证明改动满足验收标准',
      instructions: [
        '1. 先用 ouroboros.list-runs（onlyTask: true）看本任务已有的执行，再决定复用还是新建。',
        '2. 用例不存在时先用 ouroboros.create-case 创建（YAML 的 project 必须是目标项目），再用 ouroboros.create-run 执行，并指定该项目对应的 envId。',
        '3. 用 ouroboros.get-run 轮询到终态。',
        '4. 用 ouroboros.get-report 读取步骤、断言与失败项；把真实 run_ id 写进 ## 报告，且它必须是 passed。',
        '5. 失败项逐条给结论；没有执行就明确写未执行，不要编造 run id。',
      ].join('\n'),
      doneCriteria: ['执行了绑定用例', '报告或 run id 可打开', '失败项有结论'],
      outputs: [
        output('run', '执行结果', '用例、环境、通过/失败数量。'),
        output('report', '报告', 'run id 或报告链接，必须可核对。'),
        output('evidence', '证据', '关键通过项或失败项的截图/日志/断言。'),
        output('failures', '失败项', '无失败时写“无”，有失败时逐项解释。'),
      ],
    },
  },
  accept: {
    gateChecks: [
      { id: 'criteria', label: '验收标准逐条覆盖' },
      { id: 'evidence', label: '每条标准有证据' },
      { id: 'blockers', label: '无未解决阻塞' },
    ],
    playbook: {
      extensionId: 'accept',
      goal: '逐条确认验收标准是否满足，并给出验收结论',
      instructions: [
        '1. 把任务里的验收标准逐条转成验收矩阵。',
        '2. 每条标准给出证据，不只写“通过”。',
        '3. 列出阻塞项；没有阻塞就明确写“无”。',
        '4. 给出可以交付/不可交付的结论。',
      ].join('\n'),
      doneCriteria: ['每条验收标准都有证据', '阻塞项明确', '结论与证据一致'],
      outputs: [
        output('criteria', '验收矩阵', '每条标准、结果和对应证据。'),
        output('evidence', '证据', '逐条标准的测试、日志或人工检查证据。'),
        output('blockers', '阻塞', '无阻塞时写“无”，有阻塞时列出影响和负责人。'),
        output('conclusion', '结论', '可交付或不可交付的明确结论。'),
      ],
    },
  },
  delivery: {
    gateChecks: [
      { id: 'release', label: '发布说明完整' },
      { id: 'ci', label: 'CI / 构建结果' },
      { id: 'deploy', label: '部署与回滚信息' },
      { id: 'notes', label: '交付物与后续事项' },
    ],
    playbook: {
      extensionId: 'delivery',
      goal: '形成可发布、可回滚的交付说明',
      instructions: [
        '1. 列出交付物和对应路径/版本。',
        '2. 写发布说明与 CI/构建结果。',
        '3. 写部署步骤和回滚步骤。',
        '4. 列出后续事项和未完成项。',
      ].join('\n'),
      doneCriteria: ['CI 结果可核对', '部署和回滚步骤明确', '交付物清单完整'],
      outputs: [
        output('deliverables', '交付物', '文件、构建产物、版本或 commit。'),
        output('release', '发布', '发布说明和变更摘要。'),
        output('ci', 'CI', 'CI/构建结果或链接。'),
        output('deploy', '部署', '部署步骤、环境和验证方式。'),
        output('rollback', '回滚', '回滚步骤和触发条件。'),
        output('notes', '后续', '后续事项、未完成项和负责人。'),
      ],
    },
  },
}
