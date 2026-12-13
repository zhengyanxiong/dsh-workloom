/**
 * Code-owned content evidence for stage outputs.
 *
 * A policy decides which sections a stage requires; the regex that proves a
 * section is not a placeholder stays in code so a project profile can never
 * weaken or weaponize the deterministic check with arbitrary patterns.
 */

/** One evidence rule: the text after the heading must match it. */
export interface SectionEvidence {
  readonly pattern: RegExp
  readonly message: string
}

const listItem = /(?:^|\n)\s*[-*|]\s*\S/u
const alternatives = /(?:方案|option|alternative|[A-Z][/／、])/u
const testMention = /(?:测试|test|it\(|describe\()/iu
const commandResult = /(?:pnpm|npm|yarn|bun|test|lint|typecheck|通过|passed|failed)/iu
const runReference = /run_[A-Za-z0-9_-]+|https?:\/\//u
const failureConclusion = /(?:无|none|失败|failed|cleanup)/iu
const blockerConclusion = /(?:无|none|阻塞|blocked)/iu
const ciResult = /(?:通过|green|failed|失败|run|https?:\/\/)/iu

/** Evidence per stage and output id; a missing entry only checks the heading. */
export const SECTION_EVIDENCE: Readonly<Record<string, Readonly<Record<string, SectionEvidence>>>> = {
  requirement: {
    acceptance: { pattern: listItem, message: '验收标准至少需要一条可核对条目' },
  },
  design: {
    alternatives: { pattern: alternatives, message: '备选方案需要给出至少两个选项' },
  },
  code: {
    change: { pattern: listItem, message: '改动需要列出文件或变更点' },
    tests: { pattern: testMention, message: '测试章节需要说明新增/更新的测试' },
    checks: { pattern: commandResult, message: '验证章节需要给出执行命令或结果' },
  },
  test: {
    report: { pattern: runReference, message: '报告章节需要包含 run id 或报告链接' },
    run: { pattern: runReference, message: '执行结果需要包含真实 run id 或报告链接' },
    failures: { pattern: failureConclusion, message: '失败项需要写明无失败或列出失败项' },
  },
  accept: {
    criteria: { pattern: listItem, message: '验收矩阵需要至少一条标准' },
    matrix: { pattern: listItem, message: '验收矩阵需要至少一条标准' },
    blockers: { pattern: blockerConclusion, message: '阻塞项需要写明无阻塞或列出阻塞' },
  },
  delivery: {
    ci: { pattern: ciResult, message: 'CI 章节需要给出结果或链接' },
  },
}

/**
 * Read the evidence rule for one stage output.
 *
 * @param stageId - dev-flow stage id.
 * @param outputId - output id declared by the active policy.
 * @returns the rule, or undefined when the heading alone is enough.
 */
export function sectionEvidence(stageId: string, outputId: string): SectionEvidence | undefined {
  return SECTION_EVIDENCE[stageId]?.[outputId]
}
