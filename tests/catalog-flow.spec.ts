import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { afterEach, describe, expect, it } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createCatalog } from '../src/host/catalog.ts'
import { type FlowExtensionId, type TaskFlowConfig } from '../src/domain/flow.ts'

const exec = promisify(execFile)
const dirs: string[] = []
const requirement = brandString<FlowExtensionId>('requirement')
const design = brandString<FlowExtensionId>('design')

afterEach(async () => {
  for (const dir of dirs.splice(0)) {
    if (!resolve(dir).startsWith(join(tmpdir(), 'loom-flow-'))) throw new Error('unsafe cleanup')
    await rm(dir, { recursive: true, force: true })
  }
})

const flow: TaskFlowConfig = {
  presetId: 'dev-flow-standard',
  stages: [{ extensionId: requirement, gate: { kind: 'human' } }],
}

async function repoFixture(): Promise<{ readonly root: string; readonly repo: string }> {
  const root = await mkdtemp(join(tmpdir(), 'loom-flow-'))
  dirs.push(root)
  const repo = join(root, 'repo')
  await mkdir(repo)
  await writeFile(join(repo, 'README.md'), 'flow fixture\n')
  await exec('git', ['init', repo])
  await exec('git', ['-C', repo, 'add', '.'])
  await exec('git', ['-C', repo, '-c', 'user.email=test@example.com', '-c', 'user.name=Test', 'commit', '-m', 'init'])
  return { root, repo }
}

async function runningTask() {
  const { root, repo } = await repoFixture()
  const catalog = await createCatalog(join(root, 'state.json'), async () => 'a'.repeat(40))
  const project = await catalog.createProject({ name: 'Flow', sources: [{ id: 'web', repo, path: 'web' }], modules: [] })
  const version = await catalog.createVersion(project.id, 'Release', [{ sourceId: 'web', ref: 'HEAD' }])
  const lock = await catalog.generateLock(version.id)
  const workspace = await catalog.registerPreparedWorkspace({
    path: root,
    versionId: version.id,
    lockId: lock.id,
    mode: 'direct',
    rootOwner: 'user',
    repositories: [{ sourceId: 'web', path: 'web', targetPath: repo }],
  })
  const task = await catalog.createTask(version.id, 'Flow task', { flow })
  const started = await catalog.startAttempt(task.id, workspace.id)
  return { catalog, task, started, version, workspace }
}

describe('catalog flow persistence', () => {
  it('stores the declared flow with every stage pending, then starts it', async () => {
    const { catalog, task } = await runningTask()
    expect(task.flow).toEqual(flow)
    expect(task.flowState?.stages[0]?.status).toBe('pending')
    expect(task.flowState?.stages[0]?.gate).toEqual({ kind: 'human', status: 'pending', checks: [] })
    const started = await catalog.startFlow(task.id)
    expect(started.flowState?.stages[0]?.status).toBe('running')
    expect(started.flowState?.history.at(-1)?.kind).toBe('stage_enter')
    expect((await catalog.startFlow(task.id)).flowState?.stages[0]?.status).toBe('running')
  })

  it('applies a flow state with the task status atomically', async () => {
    const { catalog, task } = await runningTask()
    const started = await catalog.startFlow(task.id)
    const flowState = started.flowState
    if (flowState === undefined) throw new Error('flow state missing')
    const reviewState = {
      ...flowState,
      stages: flowState.stages.map((stage) => ({ ...stage, status: 'awaiting_review' as const })),
    }
    const updated = await catalog.applyStageState(task.id, {
      flowState: reviewState,
      targetStatus: 'review',
      actor: 'agent',
      audit: 'task.review-requested',
      detail: 'human gate',
    })
    expect(updated.status).toBe('review')
    expect(updated.flowState?.stages[0]?.status).toBe('awaiting_review')
    expect(catalog.snapshot().audit.some((entry) => entry.event === 'task.review-requested')).toBe(true)
  })

  it('completes a task only when a human approves the last stage', async () => {
    const { catalog, task } = await runningTask()
    const started = await catalog.startFlow(task.id)
    const state = started.flowState
    if (state === undefined) throw new Error('flow state missing')
    const passed = {
      ...state,
      stages: state.stages.map(stage => ({ ...stage, status: 'passed' as const })),
    }
    await expect(catalog.applyStageState(task.id, {
      flowState: passed,
      targetStatus: 'completed',
      actor: 'agent',
      audit: 'task.transitioned',
    })).rejects.toThrow(/human_confirmation_required/u)
    const completed = await catalog.applyStageState(task.id, {
      flowState: passed,
      targetStatus: 'completed',
      actor: 'human',
      audit: 'task.transitioned',
    })
    expect(completed.status).toBe('completed')
    expect(completed.attempts.at(-1)?.status).toBe('completed')
  })


  it('keeps a flow task running when the generic review report is recorded', async () => {
    const { catalog, task } = await runningTask()
    const started = await catalog.startFlow(task.id)
    const sessionId = brandString<'SessionId'>('session-flow-review')
    await catalog.attachSession(task.id, sessionId)
    const reported = await catalog.suggestTaskOutcome(task.id, {
      sessionId,
      suggestedStatus: 'review',
      agentSummary: 'requirement gate requested',
    })
    expect(reported.status).toBe('running')
    expect(reported.outcome?.suggestedStatus).toBe('review')
    expect(started.flowState?.stages[0]?.status).toBe('running')
  })

  it('rejects a flow state that no longer matches the declaration', async () => {
    const { catalog, task } = await runningTask()
    const started = await catalog.startFlow(task.id)
    const state = started.flowState
    if (state === undefined) throw new Error('flow state missing')
    await expect(catalog.applyStageState(task.id, {
      flowState: { ...state, stages: [] },
      actor: 'agent',
      audit: 'task.transitioned',
    })).rejects.toThrow(/invalid_task/u)
    await expect(catalog.applyStageState(task.id, {
      flowState: { ...state, current: 4 },
      actor: 'agent',
      audit: 'task.transitioned',
    })).rejects.toThrow(/invalid_task/u)
    await expect(catalog.applyStageState(task.id, {
      flowState: {
        ...state,
        stages: state.stages.map((stage, index) => index === 0 ? { ...stage, extensionId: design } : stage),
      },
      actor: 'agent',
      audit: 'task.transitioned',
    })).rejects.toThrow(/invalid_task/u)
  })

  it('deduplicates artifacts and bounds their count', async () => {
    const { catalog, task } = await runningTask()
    const first = await catalog.addStageArtifact(task.id, {
      stageId: requirement,
      content: 'spec',
      by: 'agent',
      externalRef: `loom:${String(task.id)}/requirement`,
      filePath: '/loom/artifacts/task-1/requirement/artifact-1.md',
    })
    const again = await catalog.addStageArtifact(task.id, {
      stageId: requirement,
      content: 'spec',
      by: 'agent',
      externalRef: `loom:${String(task.id)}/requirement`,
    })
    expect(again.id).toBe(first.id)
    expect(catalog.snapshot().tasks[0]?.artifacts).toHaveLength(1)
    expect(catalog.snapshot().tasks[0]?.artifacts?.[0]?.filePath)
      .toBe('/loom/artifacts/task-1/requirement/artifact-1.md')
    for (let index = 0; index < 25; index += 1) {
      await catalog.addStageArtifact(task.id, {
        stageId: requirement,
        content: `spec ${String(index)}`,
        by: 'agent',
        externalRef: `loom:${String(task.id)}/requirement`,
      })
    }
    expect(catalog.snapshot().tasks[0]?.artifacts).toHaveLength(20)
  })

  it('attaches a Host-written file path to an existing artifact', async () => {
    const { catalog, task } = await runningTask()
    const artifact = await catalog.addStageArtifact(task.id, {
      stageId: requirement,
      content: 'legacy spec',
      by: 'agent',
      externalRef: `loom:${String(task.id)}/requirement`,
    })
    const updated = await catalog.attachStageArtifactFile(task.id, artifact.id, '/loom/artifacts/legacy.md')
    expect(updated.artifacts?.[0]?.filePath).toBe('/loom/artifacts/legacy.md')
    const again = await catalog.attachStageArtifactFile(task.id, artifact.id, '/loom/artifacts/other.md')
    expect(again.artifacts?.[0]?.filePath).toBe('/loom/artifacts/legacy.md')
  })

  it('rejects an artifact whose stage is not part of the flow', async () => {
    const { catalog, task } = await runningTask()
    await expect(catalog.addStageArtifact(task.id, {
      stageId: design,
      content: 'spec',
      by: 'agent',
      externalRef: 'loom:task/design',
    })).rejects.toThrow(/invalid_task/u)
  })

  it('rejects empty flows and duplicate stage ids', async () => {
    const { catalog, version } = await runningTask()
    await expect(catalog.createTask(version.id, 'Empty', {
      flow: { presetId: 'x', stages: [] },
    })).rejects.toThrow(/invalid_task/u)
    await expect(catalog.createTask(version.id, 'Duplicate', {
      flow: { presetId: 'x', stages: [{ extensionId: requirement }, { extensionId: requirement }] },
    })).rejects.toThrow(/invalid_task/u)
  })

  it('refuses to replace the flow after an attempt started', async () => {
    const { catalog, task } = await runningTask()
    await expect(catalog.updateTask(task.id, 'renamed', { flow: { ...flow, stages: [{ extensionId: design }] } })).rejects.toThrow(/invalid_task/u)
    const updated = await catalog.updateTask(task.id, 'renamed')
    expect(updated.flow).toEqual(flow)
  })
})
