import { expect, it } from 'vitest'
import { decodeRuns } from '../src/client/features/ouroboros/decode.ts'

const base = {
  runId: 'run_1',
  status: 'passed',
  envName: 'local',
  startedAt: '2026-12-09T01:55:36.330+00:00',
  total: 1,
  passed: 1,
  failed: 0,
  cleanupFailed: 0,
  assertionTotal: 1,
  assertionPassed: 1,
  caseNames: ['case'],
}

it('preserves run attribution from the extension list', () => {
  const [run] = decodeRuns(JSON.stringify([{
    ...base,
    triggeredBy: 'admin',
    externalRef: 'loom:task-1',
  }]))
  expect(run).toMatchObject({ triggeredBy: 'admin', externalRef: 'loom:task-1' })
})

it('keeps an unclaimed run unattributed', () => {
  const [run] = decodeRuns(JSON.stringify([base]))
  expect(run?.externalRef).toBeUndefined()
  expect(run?.triggeredBy).toBeUndefined()
})
