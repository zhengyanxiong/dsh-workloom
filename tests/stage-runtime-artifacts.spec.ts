import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { Catalog } from '../src/host/catalog.ts'
import type { LoomExtensionHost } from '../src/api/extensions.ts'
import { StageRuntime } from '../src/host/service/stage-runtime.ts'
import type { StageArtifact } from '../src/domain/flow.ts'
import type { TaskRecord } from '../src/api/records.ts'

const taskId = brandString<TaskRecord['id']>('task-1')
const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('stage runtime artifacts', () => {
  it('writes the artifact Markdown beside the catalog and stores its path', async () => {
    const root = await mkdtemp(join(tmpdir(), 'loom-artifacts-'))
    roots.push(root)
    const stored: StageArtifact[] = []
    const catalog = {
      snapshot: () => ({ tasks: [{ id: taskId, artifacts: stored }] }),
      addStageArtifact: async (_taskId: string, input: Omit<StageArtifact, 'at' | 'updatedAt'>) => {
        const artifact: StageArtifact = { ...input, at: '2026-12-07T00:00:00.000Z', updatedAt: '2026-12-07T00:00:00.000Z' }
        stored.push(artifact)
        return artifact
      },
      recordStageRunArtifact: async () => ({ id: taskId }),
    } as unknown as Catalog
    const host = { listExtensions: () => [] } as unknown as LoomExtensionHost
    const runtime = new StageRuntime({
      catalog: async () => catalog,
      extensionHost: host,
      getAgent: () => undefined,
      refresh: () => undefined,
      artifactsDir: root,
    })
    const access = runtime.artifactAccess({
      extensionId: brandString<'loom.extension.id'>('requirement'),
      caller: { sessionId: 'session-1', taskId },
    } as never)
    const written = await access.write({ content: '# 需求\n\n## 目标\n完成登录' })
    const artifact = stored.find(item => item.id === written.id)
    expect(artifact?.filePath).toBe(join(root, String(taskId), 'requirement', `${written.id}.md`))
    expect(await readFile(artifact?.filePath ?? '', 'utf8')).toContain('完成登录')
  })
})
