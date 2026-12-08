/**
 * Built-in design, code, test, accept and delivery stage extensions.
 *
 * The test stage reuses the Ouroboros capability for execution and reports an
 * artifact; it does not duplicate the provider.
 */
import { createStageExtension, type StageExtensionSpec } from './stage-extension.ts'

const design: StageExtensionSpec = {
  id: 'design',
  gateChecks: [
    { id: 'adr', label: 'ADR 记录决策背景与目标' },
    { id: 'alternatives', label: '备选方案 ≥ 2，给出取舍理由' },
    { id: 'interfaces', label: '明确接口 / 边界 / 数据流' },
    { id: 'risks', label: '风险与回滚策略' },
  ],
  sections: [
    { id: 'adr', heading: '决策', message: '缺少决策记录（ADR）' },
    { id: 'alternatives', heading: '备选方案', message: '缺少备选方案与取舍理由', evidence: { pattern: /(?:方案|option|alternative|[A-Z][/／、])/u, message: '备选方案需要给出至少两个选项' } },
    { id: 'interfaces', heading: '接口与边界', message: '缺少接口 / 边界 / 数据流说明' },
    { id: 'risks', heading: '风险与回滚', message: '缺少风险与回滚策略' },
  ],
}

const code: StageExtensionSpec = {
  id: 'code',
  gateChecks: [
    { id: 'change', label: '代码改动与任务范围一致' },
    { id: 'tests', label: '新增或更新聚焦测试' },
    { id: 'checks', label: 'lint / typecheck / test 结果' },
    { id: 'scope', label: '无无关改动' },
  ],
  sections: [
    { id: 'change', heading: '改动', message: '缺少代码改动说明', evidence: { pattern: /(?:^|\n)\s*[-*]\s+\S|\.[cm]?[jt]sx?\b/u, message: '改动需要列出文件或变更点' } },
    { id: 'tests', heading: '测试', message: '缺少新增或更新的测试说明', evidence: { pattern: /(?:测试|test|it\(|describe\()/iu, message: '测试章节需要说明新增/更新的测试' } },
    { id: 'checks', heading: '验证', message: '缺少 lint / typecheck / test 结果', evidence: { pattern: /(?:pnpm|npm|yarn|bun|test|lint|typecheck|通过|passed|failed)/iu, message: '验证章节需要给出执行命令或结果' } },
    { id: 'scope', heading: '影响', message: '缺少影响范围说明' },
  ],
}

const test: StageExtensionSpec = {
  id: 'test',
  gateChecks: [
    { id: 'run', label: '已执行绑定用例' },
    { id: 'report', label: '执行报告 / 运行 ID 已附' },
    { id: 'evidence', label: '通过或失败证据可核对' },
    { id: 'failures', label: '失败项已解释或修复' },
  ],
  sections: [
    { id: 'run', heading: '执行结果', message: '缺少执行结果' },
    { id: 'report', heading: '报告', message: '缺少执行报告 / 运行 ID', evidence: { pattern: /run_[A-Za-z0-9_-]+|https?:\/\//u, message: '报告章节需要包含 run id 或报告链接' } },
    { id: 'evidence', heading: '证据', message: '缺少可核对的执行证据' },
    { id: 'failures', heading: '失败项', message: '缺少失败项说明', evidence: { pattern: /(?:无|none|失败|failed|cleanup)/iu, message: '失败项需要写明无失败或列出失败项' } },
  ],
}

const accept: StageExtensionSpec = {
  id: 'accept',
  gateChecks: [
    { id: 'criteria', label: '验收标准逐条覆盖' },
    { id: 'evidence', label: '每条标准有证据' },
    { id: 'blockers', label: '无未解决阻塞' },
  ],
  sections: [
    { id: 'criteria', heading: '验收矩阵', message: '缺少验收矩阵', evidence: { pattern: /(?:^|\n)\s*[-*|]\s*\S/u, message: '验收矩阵需要至少一条标准' } },
    { id: 'evidence', heading: '证据', message: '缺少逐条证据' },
    { id: 'blockers', heading: '阻塞', message: '缺少阻塞项说明', evidence: { pattern: /(?:无|none|阻塞|blocked)/iu, message: '阻塞项需要写明无阻塞或列出阻塞' } },
    { id: 'conclusion', heading: '结论', message: '缺少验收结论' },
  ],
}

const delivery: StageExtensionSpec = {
  id: 'delivery',
  gateChecks: [
    { id: 'release', label: '发布说明完整' },
    { id: 'ci', label: 'CI / 构建结果' },
    { id: 'deploy', label: '部署与回滚信息' },
    { id: 'notes', label: '交付物与后续事项' },
  ],
  sections: [
    { id: 'deliverables', heading: '交付物', message: '缺少交付物清单' },
    { id: 'release', heading: '发布', message: '缺少发布说明' },
    { id: 'ci', heading: 'CI', message: '缺少 CI / 构建结果', evidence: { pattern: /(?:通过|green|failed|失败|run|https?:\/\/)/iu, message: 'CI 章节需要给出结果或链接' } },
    { id: 'deploy', heading: '部署', message: '缺少部署信息' },
    { id: 'rollback', heading: '回滚', message: '缺少回滚信息' },
    { id: 'notes', heading: '后续', message: '缺少后续事项' },
  ],
}

/** All non-requirement built-in stage specs, in flow order. */
export const ADDITIONAL_STAGE_SPECS: readonly StageExtensionSpec[] = [design, code, test, accept, delivery]

/**
 * Build the five non-requirement stage definitions.
 *
 * @returns the definitions registered with the Loom extension host.
 */
export function createAdditionalStageExtensions() {
  return ADDITIONAL_STAGE_SPECS.map(createStageExtension)
}
