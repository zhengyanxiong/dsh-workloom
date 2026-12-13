/**
 * The shipped `backend-standard` profile.
 *
 * It applies the fuller stage contracts from the project-profile design: a
 * normalized requirement brief that can feed design, a design record with
 * impact and decisions, a code contract with project commands, a test contract
 * that requires a real Ouroboros run, and explicit acceptance/delivery outputs.
 */
import type { DevProfile, StagePolicy } from '../../api/dev-profile.ts'
import type { StagePlaybook, StagePlaybookOutput } from '../../api/stage-playbook.ts'
import { contentRevision } from '../../shared/stable-revision.ts'

/** Fixed time for shipped profiles; they never win a "newer rule" check. */
export const SHIPPED_PROFILE_TIME = '1970-01-01T00:00:00.000Z'

function output(id: string, label: string, description: string): StagePlaybookOutput {
  return { id, label, required: true, description }
}

function playbook(
  extensionId: string,
  goal: string,
  instructions: readonly string[],
  doneCriteria: readonly string[],
  outputs: readonly StagePlaybookOutput[],
): StagePlaybook {
  return { extensionId, goal, instructions: instructions.join('\n'), doneCriteria, outputs }
}

function policy(input: {
  readonly playbook: StagePlaybook
  readonly checks: readonly { readonly id: string; readonly label: string }[]
  readonly requiredInputs?: readonly string[]
  readonly commands?: StagePolicy['commands']
  readonly ouroboros?: StagePolicy['ouroboros']
  readonly references?: readonly string[]
  readonly examples?: readonly string[]
}): StagePolicy {
  return {
    playbook: input.playbook,
    checks: input.checks,
    requiredInputs: input.requiredInputs ?? [],
    ...(input.commands === undefined ? {} : { commands: input.commands }),
    ...(input.ouroboros === undefined ? {} : { ouroboros: input.ouroboros }),
    references: input.references ?? [],
    examples: input.examples ?? [],
    updatedAt: SHIPPED_PROFILE_TIME,
  }
}

const stages: Record<string, StagePolicy> = {
  requirement: policy({
    playbook: playbook('requirement', '把任意格式的需求归一化成可验证、可设计的需求边界', [
      '1. 先复述背景和要解决的问题。',
      '2. 把用户描述改写成目标，不要混入实现方案。',
      '3. 列出用户场景和明确不做什么。',
      '4. 给出可逐条核对的验收标准。',
      '5. 不确定的地方写成显式假设或待确认问题。',
      '6. 检查输出是否足以支撑设计阶段。',
    ], [
      '验收标准可逐条验证',
      '待确认问题已解决或显式标记',
      '输出能直接支撑设计',
    ], [
      output('background', '背景与问题', '为什么现在要做，当前哪里不满足。'),
      output('goal', '目标', '本任务要达成的结果，避免混入实现细节。'),
      output('scenarios', '用户场景', '谁在什么情况下如何使用。'),
      output('scope', '范围与不做', '本次包含的范围和明确不做的范围。'),
      output('acceptance', '验收标准', '可逐条核对的列表项。'),
      output('assumptions', '假设', '未被确认但暂时成立的前提。'),
      output('questions', '待确认问题', '需要人确认的问题；无则写“无”。'),
      output('designReady', '设计就绪检查', '说明输出为什么足够进入设计阶段。'),
    ]),
    checks: [
      { id: 'verifiable', label: '需求可验证：目标与验收标准清晰' },
      { id: 'scope', label: '边界明确：说明不做什么' },
      { id: 'acceptance', label: '验收标准逐条可核对' },
      { id: 'design-ready', label: '设计就绪检查完成' },
    ],
    references: ['AGENTS.md'],
    examples: ['.loom/examples/requirement-brief.md'],
  }),
  design: policy({
    playbook: playbook('design', '把需求转成可执行的技术方案与决策记录', [
      '基于需求简报做影响分析。',
      '至少给出两个备选方案并说明取舍。',
      '每个关键决策写清背景、选择、理由和风险。',
      '给出测试策略，指导测试阶段。',
    ], [
      '影响点覆盖模块/接口/数据/兼容性/安全/性能',
      '有明确决策，不只是列方案',
      '测试策略能指导测试阶段',
    ], [
      output('impact', '影响点', '模块、接口、数据结构、兼容性、安全、性能。'),
      output('alternatives', '方案与备选', '至少两个选项和取舍理由。'),
      output('decisions', '决策', '每个关键决策的背景、选择、理由和风险。'),
      output('interfaces', '接口与数据流', '接口、边界、数据流和关键约束。'),
      output('risks', '风险与回滚', '主要风险、触发条件和回滚策略。'),
      output('testStrategy', '测试策略', '需要覆盖的路径和验证方式。'),
    ]),
    checks: [
      { id: 'impact', label: '影响分析完整' },
      { id: 'decisions', label: '决策有理由' },
      { id: 'test-strategy', label: '测试策略可执行' },
    ],
    requiredInputs: ['需求简报'],
    references: ['AGENTS.md', 'docs/architecture.md'],
  }),
  code: policy({
    playbook: playbook('code', '按项目规范完成最小、可验证的代码改动', [
      '遵循项目代码风格和目录约定。',
      '只改任务范围内的文件。',
      '新增或更新聚焦测试。',
      '运行项目规定的 lint/typecheck/test。',
    ], [
      '改动范围与任务一致',
      '有聚焦测试',
      '验证命令和结果真实',
    ], [
      output('change', '改动', '文件或变更点，以及为什么改。'),
      output('decisions', '关键决策', '实现中做出的取舍。'),
      output('tests', '测试', '新增或更新的测试及覆盖行为。'),
      output('checks', '验证', 'lint / typecheck / test 的命令和结果。'),
      output('impact', '影响', '影响范围、兼容性和无关改动说明。'),
    ]),
    checks: [
      { id: 'change', label: '改动文件与任务范围一致' },
      { id: 'tests', label: '有新增/更新测试' },
      { id: 'checks', label: 'lint/typecheck/test 结果' },
      { id: 'scope', label: '无无关改动' },
    ],
    requiredInputs: ['设计文档', '需求验收标准'],
    commands: { lint: 'pnpm lint', typecheck: 'pnpm typecheck', test: 'pnpm test' },
    references: ['AGENTS.md', 'TYPESCRIPT.md'],
  }),
  test: policy({
    playbook: playbook('test', '用冒烟和边界用例验证本次交付', [
      '从验收标准提取主路径，生成冒烟用例。',
      '从设计影响点生成边界/异常用例：空值、上限、权限、失败路径。',
      '用 ouroboros.create-run 执行 Ouroboros 中已存在的用例（caseName），用 get-run 轮询终态、get-report 取证。',
      '在 ## 报告 里写真实 run_ id（必须 passed）；失败项要给出结论或修复说明。',
    ], [
      '冒烟覆盖主路径',
      '边界覆盖异常/空值/上限/权限',
      'run/report 可打开',
      '失败项有结论',
    ], [
      output('plan', '测试计划', '覆盖哪些验收标准和影响点。'),
      output('smoke', '冒烟用例', '主路径用例和预期结果。'),
      output('boundary', '边界用例', '异常、空值、上限、权限、失败路径。'),
      output('run', '执行结果', '用例、环境、通过/失败数量。'),
      output('report', '报告', '真实 run id 或报告链接。'),
      output('failures', '失败项', '无失败时写“无”，有失败时逐项解释。'),
    ]),
    checks: [
      { id: 'smoke', label: '已生成冒烟用例' },
      { id: 'boundary', label: '已生成边界用例' },
      { id: 'run', label: '已执行真实 Ouroboros run' },
      { id: 'report', label: '报告可核对' },
    ],
    requiredInputs: ['需求验收标准', '设计测试策略', '代码改动说明'],
    ouroboros: { requireRealRun: true },
  }),
  accept: policy({
    playbook: playbook('accept', '逐条确认验收标准并给出结论', [
      '把验收标准逐条转成验收矩阵。',
      '每条标准给出证据，不只写“通过”。',
      '列出阻塞项；没有阻塞就明确写“无”。',
    ], ['每条验收标准都有证据', '阻塞项明确', '结论与证据一致'], [
      output('matrix', '验收矩阵', '每条标准、结果和对应证据。'),
      output('evidence', '证据', '测试、日志或人工检查证据。'),
      output('blockers', '阻塞', '无阻塞时写“无”。'),
      output('conclusion', '结论', '可交付或不可交付的明确结论。'),
    ]),
    checks: [
      { id: 'criteria', label: '验收标准逐条覆盖' },
      { id: 'evidence', label: '每条标准有证据' },
      { id: 'blockers', label: '无未解决阻塞' },
    ],
    requiredInputs: ['验收标准', '测试报告'],
  }),
  delivery: policy({
    playbook: playbook('delivery', '形成可发布、可回滚的交付说明', [
      '列出交付物和对应路径/版本。',
      '写发布说明与 CI/构建结果。',
      '写部署步骤和回滚步骤。',
    ], ['CI 结果可核对', '部署和回滚步骤明确', '交付物清单完整'], [
      output('deliverables', '交付物', '文件、构建产物、版本或 commit。'),
      output('release', '发布', '发布说明和变更摘要。'),
      output('ci', 'CI', 'CI/构建结果或链接。'),
      output('deploy', '部署', '部署步骤、环境和验证方式。'),
      output('rollback', '回滚', '回滚步骤和触发条件。'),
      output('notes', '后续', '后续事项、未完成项和负责人。'),
    ]),
    checks: [
      { id: 'release', label: '发布说明完整' },
      { id: 'ci', label: 'CI / 构建结果' },
      { id: 'deploy', label: '部署与回滚信息' },
      { id: 'notes', label: '交付物与后续事项' },
    ],
    requiredInputs: ['验收结论', 'CI/构建结果'],
  }),
}

/** Shipped example profile for backend projects. */
export const BACKEND_STANDARD_PROFILE: DevProfile = {
  id: 'backend-standard',
  name: '后端标准规范',
  description: '需求归一化、设计影响与决策、代码命令、Ouroboros 真实测试的完整阶段契约。',
  scope: 'builtin',
  revision: contentRevision(stages),
  stages,
  createdAt: SHIPPED_PROFILE_TIME,
  updatedAt: SHIPPED_PROFILE_TIME,
}
