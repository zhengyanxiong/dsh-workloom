/**
 * Real evidence on top of the section contract.
 *
 * The artifact sections prove the Agent wrote the expected chapters; these
 * checks prove the claims: project commands really exit zero, and a claimed
 * Ouroboros run really passed. Infrastructure failures throw
 * `evidence_unavailable`, which the stage machine degrades to human review.
 */
import type { CheckResult, StageCommandOutcome, StageCommandSpec, StageEvidenceAccess, StageFailure } from '../../api/extensions.ts'
import { LoomExtensionError } from '../../api/extensions.ts'
import type { StagePolicy } from '../../api/dev-profile.ts'

const CODE_COMMANDS = ['lint', 'typecheck', 'test'] as const
const RUN_ID = /run_[A-Za-z0-9_-]+/gu
const MESSAGE_LIMIT = 1_900

/** Commands the code stage executes, in a stable order. */
export function codeCommands(policy: StagePolicy): readonly StageCommandSpec[] {
  return CODE_COMMANDS.flatMap(name => {
    const command = policy.commands?.[name]
    return command === undefined || command.trim() === '' ? [] : [{ name, command }]
  })
}

function failed(outcome: StageCommandOutcome): boolean {
  return outcome.exitCode !== 0 || outcome.sandboxDenied === true
}

function messageOf(outcome: StageCommandOutcome): string {
  const reason = outcome.sandboxDenied === true
    ? '沙箱拒绝执行'
    : `exit ${outcome.exitCode === null ? 'signal' : String(outcome.exitCode)}`
  const text = `命令 ${outcome.name} 执行失败（${reason}）：${outcome.command}\n${outcome.output}`
  return text.length <= MESSAGE_LIMIT ? text : text.slice(0, MESSAGE_LIMIT)
}

/**
 * Execute the policy's project commands and report every failing one.
 *
 * @param policy - active code stage policy.
 * @param evidence - Host evidence, absent when the Host has no sandboxed shell.
 * @returns the command evidence result.
 */
export async function checkCodeEvidence(
  policy: StagePolicy,
  evidence: StageEvidenceAccess | undefined,
): Promise<CheckResult> {
  const commands = codeCommands(policy)
  if (commands.length === 0) return { ok: true, failures: [] }
  if (evidence === undefined) {
    throw new LoomExtensionError('evidence_unavailable', 'Host cannot execute project commands')
  }
  const outcomes = await evidence.runCommands(commands)
  const failures: StageFailure[] = outcomes.filter(failed).map(outcome => ({
    id: `command_${outcome.name}`,
    severity: 'error',
    message: messageOf(outcome),
  }))
  return { ok: failures.length === 0, failures }
}

/**
 * Most recent run id in the artifact.
 *
 * The report section wins when present so a later evidence note cannot point
 * the check at a different run; without a report section the whole artifact is
 * searched.
 */
export function latestRunId(content: string): string | undefined {
  const report = /^##\s*报告[^\n]*\n([\s\S]*?)(?=^##\s|$)/mu.exec(content)?.[1]
  const ids = (report ?? content).match(RUN_ID)
  return ids?.at(-1)
}

function runFailure(runId: string, detail: string): StageFailure {
  return { id: 'real-run', severity: 'error', message: `Ouroboros run ${runId} ${detail}` }
}

/**
 * Require one real, passed Ouroboros run when the policy demands it.
 *
 * @param content - submitted test artifact.
 * @param policy - active test stage policy.
 * @param evidence - Host evidence, absent when Ouroboros is not wired.
 * @returns the run evidence result, or `ok` when the project did not opt in.
 */
export async function checkTestEvidence(
  content: string,
  policy: StagePolicy,
  evidence: StageEvidenceAccess | undefined,
): Promise<CheckResult> {
  if (policy.ouroboros?.requireRealRun !== true) return { ok: true, failures: [] }
  const runId = latestRunId(content)
  if (runId === undefined) {
    return {
      ok: false,
      failures: [{
        id: 'real-run-missing',
        severity: 'error',
        message: '项目规范要求真实 Ouroboros run，但产物里没有 run id',
      }],
    }
  }
  if (evidence === undefined) {
    throw new LoomExtensionError('evidence_unavailable', 'Host cannot verify Ouroboros runs')
  }
  const verification = await evidence.verifyOuroborosRun(runId)
  if (verification.status === 'passed') return { ok: true, failures: [] }
  if (verification.status === 'not_found') return { ok: false, failures: [runFailure(runId, '不存在，请确认 run id')] }
  if (verification.status === 'running') return { ok: false, failures: [runFailure(runId, '仍在执行，请等待完成')] }
  return { ok: false, failures: [runFailure(runId, verification.detail ?? '未通过')] }
}
