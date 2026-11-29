import { expect, it } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { Lock } from 'dsh-workloom/types'
import { autoWorkspaceRequest } from '../../../src/client/features/workspace/auto-workspace.ts'

const versionId = brandString<'loom.version'>('v1')
const lock: Lock = {
  id: brandString<'loom.lock'>('lock1'),
  versionId,
  repositories: [
    { sourceId: brandString<'loom.source'>('web'), commit: 'a'.repeat(40) },
    { sourceId: brandString<'loom.source'>('api'), commit: 'b'.repeat(40) },
  ],
}

it('asks the Host to join an auto workspace root instead of building it in the browser', () => {
  const request = autoWorkspaceRequest(versionId, lock, {
    parentPath: 'E:\\work', name: 'demo', branchPrefix: 'feature', branchName: 'x',
  })
  expect(request).toEqual({
    auto: { parentPath: 'E:\\work', name: 'demo' },
    versionId,
    lockId: lock.id,
    mode: 'managed',
    branches: { web: 'feature/x', api: 'feature/x' },
    requireBranches: true,
  })
  expect(request).not.toHaveProperty('path')
  expect(request).not.toHaveProperty('repositories')
})

it('derives one branch per repository from the workspace label', () => {
  const request = autoWorkspaceRequest(versionId, lock, { parentPath: '/work', name: 'race-condition', branchPrefix: '' })
  expect(request.branches).toEqual({ web: 'loom/race-condition', api: 'loom/race-condition' })
})
