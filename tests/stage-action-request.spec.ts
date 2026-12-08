import { expect, it } from 'vitest'
import { stageActionRequest } from '../src/host/service/requests.ts'

it('requires feedback for reject', () => {
  expect(() => stageActionRequest.parse({ taskId: 't1', action: 'reject' })).toThrow(/feedback/u)
  expect(() => stageActionRequest.parse({ taskId: 't1', action: 'reject', feedback: '   ' })).toThrow(/feedback/u)
})

it('rejects unknown actions and fields', () => {
  expect(() => stageActionRequest.parse({ taskId: 't1', action: 'explode' })).toThrow()
  expect(() => stageActionRequest.parse({ taskId: 't1', action: 'approve', extra: true })).toThrow()
})

it('admits approve and request_review', () => {
  expect(stageActionRequest.parse({ taskId: 't1', action: 'approve' }))
    .toEqual({ taskId: 't1', action: 'approve' })
  expect(stageActionRequest.parse({ taskId: 't1', action: 'request_review' }))
    .toEqual({ taskId: 't1', action: 'request_review' })
})
