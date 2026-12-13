import { Context } from '@deepseek-ai/cordis'
import { Peer } from '@deepseek-ai/dsh-client-connection'
import Registry from '@deepseek-ai/dsh-typert-registry'
import Access from '@deepseek-ai/dsh-api-remote-access'
import Gateway from '@deepseek-ai/dsh-api-gateway'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import type {} from '@deepseek-ai/dsh-typert-protocol'
import Loom from '../src/index.ts'

const exec = promisify(execFile)
const contexts: Context[] = []
const dirs: string[] = []

afterEach(async () => {
  for (const ctx of contexts.splice(0)) await ctx.fiber.dispose()
  for (const dir of dirs.splice(0)) {
    if (!resolve(dir).startsWith(join(tmpdir(), 'loom-stage-'))) throw new Error('unsafe cleanup')
    await rm(dir, { recursive: true, force: true })
  }
})

const flow = {
  presetId: 'dev-flow-standard',
  stages: [{ extensionId: 'requirement', gate: { kind: 'human' as const } }],
}

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'loom-stage-'))
  dirs.push(dir)
  const ctx = new Context()
  contexts.push(ctx)
  await ctx.plugin(Registry)
  await ctx.plugin(Access)
  await ctx.plugin(Gateway)
  const fiber = ctx.plugin(Loom, { catalogFile: join(dir, 'catalog.json') })
  await fiber
  const peer = new Peer(ctx, { principal: { kind: 'owner' } })
  const call = (method: string, args: Record<string, unknown> = {}) =>
    ctx.typertGateway.invoke({ namespace: 'loom', method, args, peer })
  const repo = join(dir, 'repo')
  await mkdir(repo)
  await exec('git', ['init', '--quiet', repo])
  await exec('git', ['-C', repo, 'config', 'core.autocrlf', 'false'])
  await writeFile(join(repo, 'file'), 'content')
  await exec('git', ['-C', repo, 'add', 'file'])
  await exec('git', ['-C', repo, '-c', 'user.name=Loom Test', '-c', 'user.email=loom@example.invalid', 'commit', '-qm', 'initial'])
  const project = await call('createProject', {
    request: { name: 'Stage smoke', sources: [{ id: 'web', repo, path: 'web' }], modules: [] },
  }) as { id: string }
  const version = await call('createVersion', {
    request: { projectId: project.id, name: 'v', sources: [{ sourceId: 'web', ref: 'HEAD' }] },
  }) as { id: string }
  const lock = await call('generateLock', { request: { versionId: version.id } }) as { id: string }
  const workspace = await call('prepareWorkspace', {
    request: { path: join(dir, 'ws'), versionId: version.id, lockId: lock.id, branches: { web: 'loom/v1/web-stage0001' } },
  }) as { id: string }
  const createTask = async (title: string, taskFlow = flow): Promise<string> => {
    const task = await call('createTask', {
      request: { versionId: version.id, title, agentPreset: 'dev-flow-standard', flow: taskFlow },
    }) as { id: string }
    await call('startAttempt', { request: { taskId: task.id, workspaceId: workspace.id } })
    await call('attachSession', { request: { taskId: task.id, sessionId: `session-${task.id}` } })
    return task.id
  }
  return { call, dir, createTask, workspaceId: workspace.id }
}


it('runs the requirement human gate through the real gateway', async () => {
  const { call, createTask } = await setup()
  const taskId = await createTask('Requirement stage')
  const snapshot = await call('snapshot') as { tasks: { id: string; flowState: { stages: { status: string }[] } }[] }
  expect(snapshot.tasks[0]?.flowState.stages[0]?.status).toBe('running')
  const sessionId = `session-${taskId}`
  const submit = await call('callExtension', {
    request: {
      sessionId, taskId, extensionId: 'requirement', method: 'requirement.submit',
      input: JSON.stringify({ content: '## 目标\n完成结算。\n\n## 边界\n不做 X\n\n## 验收标准\n- A 通过' }),
    },
  }) as { value: string }
  expect(JSON.parse(submit.value)).toMatchObject({ externalRef: `loom:${taskId}/requirement` })
  const check = await call('callExtension', {
    request: { sessionId, taskId, extensionId: 'requirement', method: 'requirement.check', input: '{}' },
  }) as { value: string }
  expect(JSON.parse(check.value)).toMatchObject({ ok: true })
  const review = await call('stageAction', { request: { taskId, action: 'request_review' } }) as {
    status: string
    flowState: { stages: { status: string; gate: { checks: { id: string }[] } }[] }
  }
  expect(review.status).toBe('running')
  expect(review.flowState.stages[0]?.status).toBe('awaiting_review')
  expect(review.flowState.stages[0]?.gate?.checks.map((check) => check.id)).toEqual(['verifiable', 'scope', 'acceptance'])
  const approved = await call('stageAction', { request: { taskId, action: 'approve' } }) as {
    status: string
    flowState: { stages: { status: string; completionBasis: string }[] }
  }
  expect(approved.status).toBe('completed')
  expect(approved.flowState.stages[0]?.completionBasis).toBe('user')
})

it('releases the completed task execution ownership', async () => {
  const { call, createTask, workspaceId } = await setup()
  const taskId = await createTask('Completion release')
  const sessionId = `session-${taskId}`
  const acquired = await call('acquireExecution', { request: { workspaceId, sessionId } }) as { owner: { sessionId: string } | null }
  expect(acquired.owner?.sessionId).toBe(sessionId)
  await call('callExtension', {
    request: {
      sessionId, taskId, extensionId: 'requirement', method: 'requirement.submit',
      input: JSON.stringify({ content: '## 目标\n完成。\n\n## 边界\n不做 X\n\n## 验收标准\n- A 通过' }),
    },
  })
  await call('callExtension', {
    request: { sessionId, taskId, extensionId: 'requirement', method: 'requirement.check', input: '{}' },
  })
  await call('stageAction', { request: { taskId, action: 'request_review' } })
  const approved = await call('stageAction', { request: { taskId, action: 'approve' } }) as { status: string }
  expect(approved.status).toBe('completed')
  // A finished task no longer writes its workspace, so its Session must not keep
  // the execution token and queue every other task behind it.
  const snapshot = await call('snapshot') as {
    executions: { workspaceId: string; owner: unknown; waiting: string[] }[]
  }
  const row = snapshot.executions.find(execution => execution.workspaceId === workspaceId)
  expect(row?.owner ?? null).toBeNull()
  expect(row?.waiting ?? []).toEqual([])
})

it('rejects with feedback and returns the stage to running', async () => {
  const { call, createTask } = await setup()
  const taskId = await createTask('Requirement rejection')
  const sessionId = `session-${taskId}`
  await call('callExtension', {
    request: {
      sessionId, taskId, extensionId: 'requirement', method: 'requirement.submit',
      input: JSON.stringify({ content: '## 边界\n不做 X' }),
    },
  })
  await call('stageAction', { request: { taskId, action: 'request_review' } })
  const rejected = await call('stageAction', {
    request: { taskId, action: 'reject', feedback: '边界不清' },
  }) as { status: string; flowState: { stages: { status: string; feedback: string }[] } }
  expect(rejected.status).toBe('running')
  expect(rejected.flowState.stages[0]?.status).toBe('running')
  expect(rejected.flowState.stages[0]?.feedback).toBe('边界不清')
  await expect(call('stageAction', { request: { taskId, action: 'reject' } })).rejects.toThrow(/feedback/u)
})

it('runs the five additional stage extensions through the gateway', async () => {
  const { call, createTask } = await setup()
  const ids = ['requirement', 'design', 'code', 'test', 'accept', 'delivery'] as const
  const sixFlow = {
    presetId: 'dev-flow-standard',
    stages: ids.map((extensionId) => ({ extensionId, gate: { kind: 'human' as const } })),
  }
  const contents: Record<(typeof ids)[number], string> = {
    requirement: '## 目标\n完成。\n\n## 边界\n不做 X\n\n## 验收标准\n- A 通过',
    design: '## 决策\nADR\n\n## 备选方案\nA/B\n\n## 接口与边界\n接口\n\n## 风险与回滚\n回滚',
    code: '## 改动\n- src/a.ts\n\n## 测试\nit(\'a\')\n\n## 验证\npnpm test 通过\n\n## 影响\n无',
    test: '## 执行结果\nrun_1 通过\n\n## 报告\nrun_1\n\n## 证据\n报告\n\n## 失败项\n无',
    accept: '## 验收矩阵\n- A 通过\n\n## 证据\n日志\n\n## 阻塞\n无\n\n## 结论\n通过',
    delivery: '## 交付物\n代码\n\n## 发布\nv1\n\n## CI\n通过\n\n## 部署\n完成\n\n## 回滚\n回滚步骤\n\n## 后续\n无',
  }
  const taskId = await createTask('Six stages', sixFlow)
  const sessionId = `session-${taskId}`
  for (const [index, id] of ids.entries()) {
    const submitted = await call('callExtension', {
      request: {
        sessionId, taskId, extensionId: id, method: `${id}.submit`,
        input: JSON.stringify({ content: contents[id] }),
      },
    }) as { value: string }
    expect(JSON.parse(submitted.value)).toMatchObject({ externalRef: `loom:${taskId}/${id}` })
    const checked = await call('callExtension', {
      request: { sessionId, taskId, extensionId: id, method: `${id}.check`, input: '{}' },
    }) as { value: string }
    expect(JSON.parse(checked.value)).toMatchObject({ ok: true })
    const review = await call('stageAction', { request: { taskId, action: 'request_review' } }) as {
      flowState: { stages: { status: string }[]; current: number }
    }
    expect(review.flowState.stages[index]?.status).toBe('awaiting_review')
    const approved = await call('stageAction', { request: { taskId, action: 'approve' } }) as {
      status: string
      flowState: { current: number }
    }
    if (index === ids.length - 1) {
      expect(approved.status).toBe('completed')
    } else {
      expect(approved.flowState.current).toBe(index + 1)
    }
  }
})

it('fails a running stage when its extension is switched off and recovers after re-enable', async () => {
  const { call, createTask } = await setup()
  const taskId = await createTask('Toggle stage')
  await call('setExtensionEnabled', { request: { extensionId: 'requirement', enabled: false } })
  const failed = await call('snapshot') as {
    tasks: { id: string; status: string; flowState: { stages: { status: string; failures?: { id: string; message: string }[] }[] } }[]
  }
  const task = failed.tasks.find(entry => entry.id === taskId)
  expect(task?.status).toBe('running')
  expect(task?.flowState.stages[0]?.status).toBe('failed')
  expect(task?.flowState.stages[0]?.failures?.[0]).toMatchObject({ id: 'extension_disabled' })
  await call('setExtensionEnabled', { request: { extensionId: 'requirement', enabled: true } })
  const retried = await call('stageAction', { request: { taskId, action: 'retry' } }) as {
    flowState: { stages: { status: string }[] }
  }
  expect(retried.flowState.stages[0]?.status).toBe('running')
})
