import { describe, expect, it } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import {
  attachRunArtifact, currentStageRun, recordRunCheck, syncStageRuns,
} from '../src/domain/stage-run.ts'
import {
  initialFlowState, startFlowState,
  type FlowExtensionId, type TaskFlowConfig,
} from '../src/domain/flow.ts'

const requirement = brandString<FlowExtensionId>('requirement')
const design = brandString<FlowExtensionId>('design')

const flow: TaskFlowConfig = {
  presetId: 'dev-flow-standard',
  stages: [{ extensionId: requirement }, { extensionId: design }],
}

function context(id: string, at = '2026-12-12T10:00:00.000Z') {
  return { id, at, sessionId: 'session-1', devPolicyRevision: 'policy-r1' }
}

function running() {
  return syncStageRuns(startFlowState(flow, initialFlowState(flow)), context('run-1'))
}

describe('stage runs', () => {
  it('opens one run when a stage starts running', () => {
    const state = running()
    const run = state.stages[0]?.runs?.[0]
    expect(run).toMatchObject({
      id: 'run-1',
      stageId: 'requirement',
      iteration: 1,
      status: 'running',
      sessionId: 'session-1',
      devPolicyRevision: 'policy-r1',
    })
    expect(state.stages[0]?.currentRunId).toBe('run-1')
    expect(currentStageRun(state)?.id).toBe('run-1')
  })

  it('finalizes the run when the stage waits for review or passes', () => {
    const state = running()
    const awaitReview = syncStageRuns({
      ...state,
      stages: state.stages.map((stage, index) => index === 0 ? { ...stage, status: 'awaiting_review', currentRunId: 'run-1' } : stage),
    }, context('next'))
    expect(awaitReview.stages[0]?.runs?.[0]?.status).toBe('awaiting_review')
    const passed = syncStageRuns({
      ...awaitReview,
      stages: awaitReview.stages.map((stage, index) => index === 0 ? { ...stage, status: 'passed' } : stage),
    }, context('next-2', '2026-12-12T10:05:00.000Z'))
    expect(passed.stages[0]?.runs?.[0]).toMatchObject({ status: 'passed', finishedAt: '2026-12-12T10:05:00.000Z' })
  })

  it('appends a new iteration when a stage is retried', () => {
    const state = running()
    const failed = syncStageRuns({
      ...state,
      stages: state.stages.map((stage, index) => index === 0 ? { ...stage, status: 'failed' } : stage),
    }, context('fail'))
    const retried = syncStageRuns({
      ...failed,
      stages: failed.stages.map((stage, index) => index === 0 ? { ...stage, status: 'running' } : stage),
    }, context('run-2', '2026-12-12T10:10:00.000Z'))
    expect(retried.stages[0]?.runs?.map(run => run.iteration)).toEqual([1, 2])
    expect(retried.stages[0]?.runs?.map(run => run.status)).toEqual(['failed', 'running'])
    expect(retried.stages[0]?.currentRunId).toBe('run-2')
  })

  it('closes the rejected run when the stage returns to running', () => {
    const state = running()
    const awaiting = syncStageRuns({
      ...state,
      stages: state.stages.map((stage, index) => index === 0 ? { ...stage, status: 'awaiting_review' } : stage),
    }, context('review'))
    expect(awaiting.stages[0]?.runs?.[0]?.status).toBe('awaiting_review')
    const reworked = syncStageRuns({
      ...awaiting,
      stages: awaiting.stages.map((stage, index) => index === 0 ? { ...stage, status: 'running' } : stage),
    }, context('run-2', '2026-12-12T10:20:00.000Z'))
    expect(reworked.stages[0]?.runs?.map(run => [run.iteration, run.status]))
      .toEqual([[1, 'failed'], [2, 'running']])
    expect(reworked.stages[0]?.runs?.[0]?.finishedAt).toBe('2026-12-12T10:20:00.000Z')
    expect(reworked.stages[0]?.currentRunId).toBe('run-2')
    // A rejected review must not stay pending beside the rework iteration.
    expect(reworked.stages[0]?.runs?.some(run => run.status === 'awaiting_review')).toBe(false)
  })

  it('records artifacts and checks on the current run', () => {
    const state = running()
    const withArtifact = attachRunArtifact(state, requirement, 'artifact-1')
    expect(withArtifact.stages[0]?.runs?.[0]?.artifactIds).toEqual(['artifact-1'])
    const checked = recordRunCheck(withArtifact, { status: 'failed', summary: '边界缺失' })
    expect(checked.stages[0]?.runs?.[0]?.check).toEqual({ status: 'failed', summary: '边界缺失' })
    expect(attachRunArtifact(withArtifact, requirement, 'artifact-1')).toBe(withArtifact)
  })
})
