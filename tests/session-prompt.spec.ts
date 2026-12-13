import { describe, expect, it, vi } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import { createSessionPrompter } from '../src/host/service/session-prompt.ts'

describe('session prompter', () => {
  it('admits a queued user prompt through the native Session controller', async () => {
    const prompt = vi.fn().mockResolvedValue({ accepted: true })
    const ctx = {
      get: (name: string) => name === 'sessionController' ? { prompt } : undefined,
    } as unknown as Context
    await createSessionPrompter(ctx)('session-1', 'continue with design')
    expect(prompt).toHaveBeenCalledTimes(1)
    const [request, signal] = prompt.mock.calls[0] as [Record<string, unknown>, AbortSignal]
    expect(request).toMatchObject({
      sessionId: 'session-1',
      mode: 'queue',
      content: [{ type: 'text', text: 'continue with design' }],
    })
    expect(signal).toBeInstanceOf(AbortSignal)
  })

  it('fails clearly when the native controller is unavailable', async () => {
    const ctx = { get: () => undefined } as unknown as Context
    await expect(createSessionPrompter(ctx)('session-1', 'continue')).rejects.toThrow(/controller/u)
  })
})
