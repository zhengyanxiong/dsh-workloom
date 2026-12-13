import { describe, expect, it } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import {
  approveStage, completeStage, failStage, fallbackStage, initialFlowState, pauseStage,
  rejectStage, requestReview, resolveGate, resumeStage, retryStage, stageActivity,
  startFlowState, type FlowExtensionId, type TaskFlowConfig,
} from '../src/domain/flow.ts'

const requirement = brandString<FlowExtensionId>('requirement')
const design = brandString<FlowExtensionId>('design')

const flow: TaskFlowConfig = {
  presetId: 'dev-flow-standard',
  stages: [{ extensionId: requirement, gate: { kind: 'human' } }],
}

function started(config: TaskFlowConfig = flow) {
  return startFlowState(config, initialFlowState(config))
}

describe('flow domain', () => {
  it('creates every stage pending, then enters the first one', () => {
    const pending = initialFlowState(flow)
    expect(pending.current).toBe(0)
    expect(pending.stages[0]?.status).toBe('pending')
    const running = started()
    expect(running.stages[0]?.status).toBe('running')
    expect(running.stages[0]?.gate).toEqual({ kind: 'human', status: 'pending', checks: [] })
    expect(startFlowState(flow, running)).toEqual(running)
  })

  it('moves running to awaiting_review and back on reject', () => {
    const review = requestReview(flow, started(), 'agent')
    expect(review.stages[0]?.status).toBe('awaiting_review')
    const rejected = rejectStage(flow, review, '边界不清', 'user')
    expect(rejected.stages[0]?.status).toBe('running')
    expect(rejected.stages[0]?.feedback).toBe('边界不清')
    expect(rejected.history.at(-1)?.kind).toBe('gate_reject')
  })

  it('attributes every history entry to the stage that moved', () => {
    const twoStage: TaskFlowConfig = {
      presetId: 'dev-flow-standard',
      stages: [{ extensionId: requirement, gate: { kind: 'human' } }, { extensionId: design, gate: { kind: 'human' } }],
    }
    const review = requestReview(twoStage, started(twoStage), 'agent')
    expect(review.history.map(entry => entry.stageId)).toEqual(['requirement', 'requirement'])
    const approved = approveStage(twoStage, review, 'user')
    expect(approved.history.slice(-2).map(entry => entry.stageId)).toEqual(['requirement', 'design'])
    const failed = failStage(twoStage, started(twoStage), [{ id: 'x', severity: 'error', message: 'x' }], 'machine')
    expect(failed.history.at(-1)?.stageId).toBe('requirement')
    const rejected = rejectStage(twoStage, review, '边界不清', 'user')
    expect(rejected.history.at(-1)?.stageId).toBe('requirement')
  })

  it('approves the last stage with completionBasis user', () => {
    const review = requestReview(flow, started(), 'agent')
    const approved = approveStage(flow, review, 'user')
    expect(approved.stages[0]?.status).toBe('passed')
    expect(approved.stages[0]?.completionBasis).toBe('user')
    expect(approved.history.at(-1)?.kind).toBe('gate_approve')
  })

  it('completes an auto gate with completionBasis auto', () => {
    const completed = completeStage(flow, started(), 'machine')
    expect(completed.stages[0]?.status).toBe('passed')
    expect(completed.stages[0]?.completionBasis).toBe('auto')
    expect(completed.history.at(-1)?.kind).toBe('gate_approve')
  })

  it('rejects blank feedback', () => {
    const review = requestReview(flow, started(), 'agent')
    expect(() => rejectStage(flow, review, '   ', 'user')).toThrow(/feedback/u)
  })

  it('supports retry, takeover and resume', () => {
    const failed = failStage(flow, started(), [{ id: 'e1', severity: 'error', message: 'bad' }], 'machine')
    expect(failed.stages[0]?.status).toBe('failed')
    expect(failed.stages[0]?.failures).toHaveLength(1)
    const retried = retryStage(flow, failed, 'user')
    expect(retried.stages[0]?.status).toBe('running')
    const paused = pauseStage(flow, failed, 'user')
    expect(paused.stages[0]?.status).toBe('paused')
    expect(resumeStage(flow, paused, 'user').stages[0]?.status).toBe('running')
  })

  it('falls back to the previous stage', () => {
    const twoStages: TaskFlowConfig = {
      presetId: 'dev-flow-standard',
      stages: [{ extensionId: requirement }, { extensionId: design }],
    }
    const approvedFirst = approveStage(
      twoStages,
      requestReview(twoStages, started(twoStages), 'agent'),
      'user',
    )
    expect(approvedFirst.stages[1]?.status).toBe('running')
    const failedSecond = failStage(twoStages, approvedFirst, [], 'machine')
    const fellBack = fallbackStage(twoStages, failedSecond, 'user')
    expect(fellBack.current).toBe(0)
    expect(fellBack.stages[1]?.status).toBe('pending')
    expect(fellBack.stages[0]?.status).toBe('running')
    expect(fellBack.history.at(-1)?.kind).toBe('stage_retry')
  })

  it('lets flow checks override extension checks', () => {
    const override: TaskFlowConfig = {
      presetId: 'dev-flow-standard',
      stages: [{ extensionId: requirement, gate: { kind: 'human', checks: [{ id: 'x', label: 'X' }] } }],
    }
    expect(resolveGate(override, 0, [{ id: 'y', label: 'Y' }]).checks).toEqual([{ id: 'x', label: 'X' }])
    expect(resolveGate(flow, 0, [{ id: 'y', label: 'Y' }]).checks).toEqual([{ id: 'y', label: 'Y' }])
  })

  it('projects the current activity', () => {
    const activity = stageActivity(flow, started())
    expect(activity.stage).toBe(requirement)
    expect(activity.status).toBe('running')
    expect(activity.activity).toBe('执行中')
    expect(activity.gate).toEqual({ kind: 'human', status: 'pending' })
  })
})
