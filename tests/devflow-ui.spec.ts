import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import { StageStepper } from '../src/client/features/devflow/StageStepper.tsx'
import { StageArtifacts } from '../src/client/features/devflow/StageArtifacts.tsx'
import { DEV_FLOW_STAGE_IDS, StageFlowPane, StageGateCard, StageHoverContent, TaskFlowFields } from '../src/client/features/devflow/index.ts'
import { formatWhen } from '../src/client/shared/format.ts'
import { failStage, initialFlowState, requestReview, startFlowState, type FlowExtensionId, type StageArtifact, type TaskFlowConfig } from '../src/domain/flow.ts'
import type { TaskRecord } from '../src/api/records.ts'
import { displayTaskStatus, pendingApprovalTasks } from '../src/client/shared/projection.ts'

const requirement = brandString<FlowExtensionId>('requirement')
const flow: TaskFlowConfig = {
  presetId: 'dev-flow-standard',
  stages: [{ extensionId: requirement, gate: { kind: 'human' } }],
}

const translate = (key: string): string => key

function taskWith(artifacts: readonly StageArtifact[]): TaskRecord {
  return {
    id: brandString<TaskRecord['id']>('task-1'),
    versionId: brandString<TaskRecord['versionId']>('version-1'),
    status: 'running',
    attempts: [],
    title: 'task',
    flow,
    flowState: startFlowState(flow, initialFlowState(flow)),
    artifacts,
  }
}

describe('dev-flow UI', () => {
  it('formats a local clock and ignores unusable timestamps', () => {
    expect(formatWhen(undefined)).toBeUndefined()
    expect(formatWhen('')).toBeUndefined()
    expect(formatWhen('not-a-date')).toBeUndefined()
    const at = '2026-12-07T08:27:42.000Z'
    expect(formatWhen(at, Date.parse(at) + 60_000)).toMatch(/^\d{2}:\d{2}$/u)
  })

  it('switches to the full local stamp once an entry is older than two days', () => {
    const at = '2026-12-07T08:27:42.000Z'
    const day = 24 * 60 * 60 * 1_000
    expect(formatWhen(at, Date.parse(at) + 2 * day)).toMatch(/^\d{2}:\d{2}$/u)
    const older = formatWhen(at, Date.parse(at) + 3 * day)
    expect(older).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/u)
    // The long form carries seconds, so a two-day-old row no longer reads as "just now".
    expect(older).toContain(':42')
  })

  it('renders the current stage, gate type and status', () => {
    const html = renderToStaticMarkup(createElement(StageStepper, { t: translate, task: taskWith([]) }))
    expect(html).toContain('stage.requirement')
    expect(html).toContain('stage.gate.human')
    expect(html).toContain('stage.status.running')
  })

  it('renders one trace row per stage with an empty product', () => {
    const html = renderToStaticMarkup(createElement(StageArtifacts, { t: translate, task: taskWith([]) }))
    expect(html).toContain('stage.requirement')
    expect(html).toContain('stage.noArtifact')
  })

  it('renders the six-stage rail and local activity time', () => {
    const task = taskWith([])
    const html = renderToStaticMarkup(createElement(StageFlowPane, { t: translate, task }))
    expect(html).toContain('stage.design')
    expect(html).toContain('stage.delivery')
    expect(html).toContain('stage.notConfigured')
    const firstAt = task.flowState?.history[0]?.at
    expect(firstAt).toBeDefined()
    expect(html).toContain(formatWhen(firstAt) ?? 'missing-clock')
  })

  it('lists the newest activity first and marks it as current', () => {
    const now = Date.now()
    const minute = 60_000
    const at = (offset: number): string => new Date(now - offset).toISOString()
    const history = [
      { at: at(9 * minute), kind: 'stage_enter', from: 'pending', to: 'running', by: 'machine', stageId: 'requirement' },
      { at: at(6 * minute), kind: 'gate_request', from: 'running', to: 'awaiting_review', by: 'agent', stageId: 'requirement' },
      { at: at(3 * minute), kind: 'gate_reject', from: 'awaiting_review', to: 'running', by: 'user', stageId: 'requirement', note: '边界不清' },
      { at: at(1 * minute), kind: 'gate_request', from: 'running', to: 'awaiting_review', by: 'agent', stageId: 'requirement' },
    ] as const
    const task: TaskRecord = {
      ...taskWith([]),
      flowState: {
        current: 0,
        stages: [{ extensionId: requirement, status: 'awaiting_review', gate: { kind: 'human', status: 'pending', checks: [] } }],
        history,
      },
    }
    const html = renderToStaticMarkup(createElement(StageFlowPane, { t: translate, task }))
    const newest = formatWhen(history[3].at)
    const oldest = formatWhen(history[0].at)
    expect(newest).toBeDefined()
    expect(oldest).toBeDefined()
    expect(html.indexOf(newest!)).toBeGreaterThanOrEqual(0)
    expect(html.indexOf(newest!)).toBeLessThan(html.indexOf(oldest!))
    // The newest row carries the current highlight, not the oldest one.
    expect(html.indexOf('data-current="true"')).toBeLessThan(html.indexOf(oldest!))
  })

  it('names the stage of each activity and shows the approval basis', () => {
    const artifact: StageArtifact = {
      id: 'artifact-1',
      stageId: requirement,
      content: '## 边界\n不做 X',
      at: '2026-12-07T00:00:00.000Z',
      updatedAt: '2026-12-07T00:00:00.000Z',
      by: 'agent',
      externalRef: 'loom:task-1/requirement',
    }
    const base = taskWith([artifact])
    const reviewing = requestReview(flow, base.flowState!, 'agent', undefined, [{ id: 'verifiable', label: '需求可验证' }])
    const task: TaskRecord = { ...base, flowState: reviewing }
    const html = renderToStaticMarkup(createElement(StageFlowPane, { t: translate, task, onOpenGate: () => undefined }))
    // Each activity row names the stage it moved, not only the stage name rail.
    expect(html).toMatch(/eventStage[^>]*>stage\.requirement/u)
    // The approval strip carries the resolved checklist and the submitted artifact.
    expect(html).toContain('stage.reviewBasis')
    expect(html).toContain('需求可验证')
    expect(html).toContain('stage.reviewArtifact')
    expect(html).toContain('stage.artifactBy')
    // The pending indicator becomes an actionable control when navigation exists.
    expect(html).toContain('stage.awaitingYou')
    expect(html).toMatch(/<button[^>]*>stage\.awaitingYou/u)
  })

  it('presents an awaiting gate as review without rewriting the catalog status', () => {
    const base = taskWith([])
    expect(displayTaskStatus(base)).toBe('running')
    const reviewing: TaskRecord = { ...base, flowState: requestReview(flow, base.flowState!, 'agent') }
    expect(displayTaskStatus(reviewing)).toBe('review')
    expect(reviewing.status).toBe('running')
    expect(displayTaskStatus({ ...reviewing, status: 'completed' })).toBe('completed')
  })

  it('renders the six stage cards with products and gate toggles', () => {
    const stages = DEV_FLOW_STAGE_IDS.map(extensionId => ({ extensionId, gate: 'human' as const }))
    const html = renderToStaticMarkup(createElement(TaskFlowFields, {
      t: translate,
      enabled: true,
      stages,
      onEnabledChange: () => undefined,
      onStagesChange: () => undefined,
    }))
    expect(html).toContain('task.flowCount')
    expect(html).toContain('stage.product.design')
    expect(html).toContain('stage.product.delivery')
    expect(html).toContain('stage.gate.human')
  })

  it('renders submitted artifact text verbatim', () => {
    const artifact: StageArtifact = {
      id: 'artifact-1',
      stageId: requirement,
      content: '## 边界\n不做 X',
      at: '2026-12-07T00:00:00.000Z',
      updatedAt: '2026-12-07T00:00:00.000Z',
      by: 'agent',
      externalRef: 'loom:task-1/requirement',
    }
    const html = renderToStaticMarkup(createElement(StageArtifacts, {
      t: translate,
      task: taskWith([artifact]),
      onOpenDiff: () => undefined,
    }))
    expect(html).toContain('loom:task-1/requirement')
    expect(html).toContain('<h2>边界</h2>')
    expect(html).toContain('不做 X')
    expect(html).toContain('stage.artifactDiff')
  })
})

describe('dev-flow stage gate card', () => {
  it('shows the checklist, artifact and review actions', () => {
    const reviewedFlow: TaskFlowConfig = {
      presetId: 'dev-flow-standard',
      stages: [{
        extensionId: requirement,
        gate: { kind: 'human', checks: [{ id: 'verifiable', label: '需求可验证' }] },
      }],
    }
    const flowState = requestReview(
      reviewedFlow,
      startFlowState(reviewedFlow, initialFlowState(reviewedFlow)),
      'agent',
    )
    const artifact: StageArtifact = {
      id: 'artifact-1',
      stageId: requirement,
      content: '## 边界\n不做 X',
      at: '2026-12-07T00:00:00.000Z',
      updatedAt: '2026-12-07T00:00:00.000Z',
      by: 'agent',
      externalRef: 'loom:task-1/requirement',
    }
    const task: TaskRecord = {
      ...taskWith([artifact]),
      flow: reviewedFlow,
      flowState,
    }
    const stage = flowState.stages[0]
    if (stage === undefined) throw new Error('stage missing')
    const html = renderToStaticMarkup(createElement(StageGateCard, {
      t: translate,
      task,
      stage,
      stageAction: async () => ({ ok: true, value: task }),
      onChanged: () => undefined,
    }))
    expect(html).toContain('需求可验证')
    expect(html).toContain('<h2>边界</h2>')
    expect(html).toContain('stage.approve')
    expect(html).toContain('stage.reject')
  })

  it('keeps manual review disabled while the Agent is still running', () => {
    const task = taskWith([])
    const stage = task.flowState?.stages[0]
    if (stage === undefined) throw new Error('stage missing')
    const html = renderToStaticMarkup(createElement(StageGateCard, {
      t: translate,
      task,
      stage,
      stageAction: async () => ({ ok: true, value: task }),
      onChanged: () => undefined,
      agentRunning: true,
    }))
    expect(html).toContain('stage.agentRunning')
    expect(html).toContain('disabled')
    expect(html).toContain('stage.agentRunningHint')
  })

  it('shows failures and recovery actions for a failed stage', () => {
    const failedFlow: TaskFlowConfig = {
      presetId: 'dev-flow-standard',
      stages: [{ extensionId: requirement, gate: { kind: 'auto' } }],
    }
    const flowState = failStage(
      failedFlow,
      startFlowState(failedFlow, initialFlowState(failedFlow)),
      [{ id: 'scope', severity: 'error', message: '边界缺失' }],
      'machine',
    )
    const task: TaskRecord = {
      ...taskWith([]),
      flow: failedFlow,
      flowState,
    }
    const stage = flowState.stages[0]
    if (stage === undefined) throw new Error('stage missing')
    const html = renderToStaticMarkup(createElement(StageGateCard, {
      t: translate,
      task,
      stage,
      stageAction: async () => ({ ok: true, value: task }),
      onChanged: () => undefined,
    }))
    expect(html).toContain('边界缺失')
    expect(html).toContain('stage.retry')
    expect(html).toContain('stage.fallback')
    expect(html).toContain('stage.takeover')
  })
})

describe('pending approvals', () => {
  it('aggregates only tasks whose current stage is awaiting review', () => {
    const reviewedFlow: TaskFlowConfig = {
      presetId: 'dev-flow-standard',
      stages: [{ extensionId: requirement, gate: { kind: 'human' } }],
    }
    const reviewedState = requestReview(
      reviewedFlow,
      startFlowState(reviewedFlow, initialFlowState(reviewedFlow)),
      'agent',
    )
    const reviewed: TaskRecord = { ...taskWith([]), flow: reviewedFlow, flowState: reviewedState }
    const running = taskWith([])
    const snapshot = {
      projects: [], versions: [], locks: [], tasks: [reviewed, running], workspaces: [],
      temporarySessions: [], audit: [], executions: [],
    }
    expect(pendingApprovalTasks(snapshot).map((task) => task.id)).toEqual([reviewed.id])
  })
})

describe('dev-flow stage hover', () => {
  it('shows gate checks and the latest artifact', () => {
    const artifact = {
      id: 'artifact-1',
      stageId: requirement,
      content: '## 目标\n完成结算',
      at: '2026-12-07T00:00:00.000Z',
      updatedAt: '2026-12-07T00:00:00.000Z',
      by: 'agent' as const,
      externalRef: 'loom:task-1/requirement',
    }
    const reviewed: TaskFlowConfig = {
      presetId: 'dev-flow-standard',
      stages: [{ extensionId: requirement, gate: { kind: 'human', checks: [{ id: 'verifiable', label: '需求可验证' }] } }],
    }
    const base = taskWith([artifact])
    const task: TaskRecord = {
      ...base,
      flow: reviewed,
      flowState: requestReview(reviewed, startFlowState(reviewed, initialFlowState(reviewed)), 'agent'),
    }
    const html = renderToStaticMarkup(createElement(StageHoverContent, { t: translate, task, extensionId: 'requirement', index: 0 }))
    expect(html).toContain('stage.reviewBasis')
    expect(html).toContain('需求可验证')
    expect(html).toContain('loom:task-1/requirement')
    expect(html).toContain('完成结算')
  })

  it('marks a stage outside the flow as not configured', () => {
    const html = renderToStaticMarkup(createElement(StageHoverContent, { t: translate, task: taskWith([]), extensionId: 'design', index: undefined }))
    expect(html).toContain('stage.notConfigured')
  })
})
