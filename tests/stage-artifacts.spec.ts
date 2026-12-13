import { describe, expect, it } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import {
  createStageArtifactAccess,
  type StageArtifactStore,
} from '../src/host/service/stage-artifacts.ts'
import {
  STAGE_ARTIFACT_MAX_CHARS,
  type FlowExtensionId,
  type StageArtifact,
} from '../src/domain/flow.ts'

const requirement = brandString<FlowExtensionId>('requirement')

function fakeStore(): StageArtifactStore & { readonly items: StageArtifact[] } {
  const items: StageArtifact[] = []
  return {
    items,
    list: async () => [...items],
    add: async (input) => {
      const artifact: StageArtifact = {
        ...input,
        at: '2026-12-07T00:00:00.000Z',
        updatedAt: '2026-12-07T00:00:00.000Z',
      }
      items.push(artifact)
      return artifact
    },
  }
}

function accessFor(store: StageArtifactStore) {
  return createStageArtifactAccess({
    store,
    stageId: requirement,
    externalRef: 'loom:task-1/requirement',
  })
}

describe('stage artifacts', () => {
  it('deduplicates identical content and enforces the optimistic lock', async () => {
    const store = fakeStore()
    const access = accessFor(store)
    const first = await access.write({ content: 'spec' })
    const again = await access.write({ content: 'spec' })
    expect(again.id).toBe(first.id)
    expect(store.items).toHaveLength(1)
    await expect(access.write({ content: 'v2', expectedUpdatedAt: '1999-01-01T00:00:00.000Z' }))
      .rejects.toMatchObject({ code: 'revision-conflict' })
  })

  it('accepts a write when the expected revision matches', async () => {
    const store = fakeStore()
    const access = accessFor(store)
    const first = await access.write({ content: 'v1' })
    const second = await access.write({ content: 'v2', expectedUpdatedAt: first.updatedAt })
    expect(second.id).not.toBe(first.id)
    expect(store.items.map((item) => item.content)).toEqual(['v1', 'v2'])
  })

  it('list filters by stage and read returns one artifact', async () => {
    const store = fakeStore()
    const access = accessFor(store)
    const first = await access.write({ content: 'spec' })
    expect(await access.list()).toHaveLength(1)
    expect(await access.list({ stageId: 'design' })).toHaveLength(0)
    expect((await access.read({ id: first.id }))?.content).toBe('spec')
    expect(await access.read({ id: 'missing' })).toBeUndefined()
  })

  it('rejects empty content and truncates oversized content', async () => {
    const store = fakeStore()
    const access = accessFor(store)
    await expect(access.write({ content: '   ' })).rejects.toMatchObject({ code: 'invalid-input' })
    const oversized = 'x'.repeat(STAGE_ARTIFACT_MAX_CHARS + 10)
    const written = await access.write({ content: oversized })
    expect(written.id).toBeTruthy()
    expect(store.items[0]?.content).toHaveLength(STAGE_ARTIFACT_MAX_CHARS)
  })
})
