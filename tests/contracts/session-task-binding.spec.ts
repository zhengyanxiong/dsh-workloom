/**
 * The dispatcher must keep answering for a Task that already finished.
 *
 * A completed Task cleans its workspace, and the Tests tab still needs to read
 * that Task's runs, so the Session→Task lookup cannot require a live workspace.
 */
import { describe, expect, it } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { CatalogSnapshot, ProjectRecord, TaskRecord, VersionRecord } from 'dsh-workloom/types'
import type { VersionContextRuntime } from '../../src/host/service/version-context.ts'
import { VersionContextRegistry } from '../../src/host/service/version-context.ts'

const project: ProjectRecord = {
  id: brandString<'loom.project'>('p1'),
  config: { name: 'Shop', sources: [{ id: 'web', repo: '/repos/web', path: '.' }], modules: [] },
}
const version: VersionRecord = {
  id: brandString<VersionRecord['id']>('v1'),
  projectId: project.id,
  name: 'v1',
  description: 'Checkout work',
  sources: [],
}
const lock = {
  id: brandString<'loom.lock'>('lock1'),
  versionId: version.id,
  repositories: [{ sourceId: brandString<'loom.source'>('web'), commit: 'abcdef1' }],
}
const sessionId = brandString<'SessionId'>('session-1')
const attempt = {
  id: brandString<'loom.attempt'>('a1'),
  lock,
  workspaceId: brandString<'loom.workspace'>('w1'),
  sessionIds: [sessionId],
  status: 'running' as const,
}
const task: TaskRecord = {
  id: brandString<TaskRecord['id']>('t1'),
  versionId: version.id,
  title: 'Checkout flow',
  status: 'completed',
  priority: 'high',
  attempts: [attempt],
}
const workspace = {
  id: attempt.workspaceId,
  path: '/workspaces/w1',
  versionId: version.id,
  lockId: lock.id,
  cleaned: true,
}

const snapshot = (cleaned: boolean): CatalogSnapshot => ({
  projects: [project],
  versions: [version],
  locks: [lock],
  tasks: [task],
  workspaces: [{ ...workspace, cleaned }],
  temporarySessions: [],
  audit: [],
  executions: [],
})

/** Runtime stub: the registry only reads the snapshot in these lookups. */
const runtimeFor = (cleaned: boolean): VersionContextRuntime => ({
  isEnabled: () => true,
  isClosed: () => false,
  snapshot: () => snapshot(cleaned),
  limits: () => ({ maxTitleChars: 80, maxPathChars: 200, maxDescriptionChars: 200, maxTokens: 400 }),
  getAgent: () => undefined,
})

describe('Session to Task binding', () => {
  it('still resolves the Task after its workspace was cleaned', () => {
    const registry = new VersionContextRegistry(runtimeFor(true))
    expect(registry.findSessionTask(sessionId)).toEqual({ taskId: task.id })
    expect(registry.findSessionBinding(sessionId)).toBeUndefined()
  })

  it('resolves both lookups while the workspace is live', () => {
    const registry = new VersionContextRegistry(runtimeFor(false))
    expect(registry.findSessionTask(sessionId)?.taskId).toBe(task.id)
    expect(registry.findSessionBinding(sessionId)?.workspacePath).toBe('/workspaces/w1')
  })

  it('has no binding for a Session no attempt recorded', () => {
    const registry = new VersionContextRegistry(runtimeFor(true))
    expect(registry.findSessionTask(brandString<'SessionId'>('session-unknown'))).toBeUndefined()
    expect(registry.findSessionBinding(brandString<'SessionId'>('session-unknown'))).toBeUndefined()
  })
})
