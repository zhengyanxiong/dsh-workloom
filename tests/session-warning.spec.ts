import { describe, expect, it } from 'vitest'
import { isContextWindowOverflow } from '../src/host/service/session-warning.ts'

const overflow = {
  type: 'turn/end',
  data: { turn: 7, reason: { kind: 'error', error: { message: 'pi-ai detected context overflow', code: 'CONTEXT_WINDOW_EXCEEDED' } } },
}

describe('session warning classification', () => {
  it('recognizes a context-window overflow turn ending', () => {
    expect(isContextWindowOverflow(overflow)).toBe(true)
  })

  it('ignores other turn endings and malformed payloads', () => {
    expect(isContextWindowOverflow({ type: 'turn/end', data: { turn: 7, reason: { kind: 'completed' } } })).toBe(false)
    expect(isContextWindowOverflow({ type: 'turn/end', data: { reason: { kind: 'error', error: { code: 'UNKNOWN' } } } })).toBe(false)
    expect(isContextWindowOverflow({ type: 'turn/end' })).toBe(false)
    expect(isContextWindowOverflow({ type: 'step/end', data: overflow.data })).toBe(false)
    expect(isContextWindowOverflow({ type: 'turn/end', data: { reason: null } })).toBe(false)
  })
})
