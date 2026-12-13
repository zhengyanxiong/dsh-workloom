import { describe, expect, it, vi } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import { createOuroborosClient, parseOuroborosRun } from '../src/host/extensions/ouroboros/provider.ts'
import type { OuroborosRunId } from '../src/api/ouroboros.ts'
import { config } from './support/ouroboros-fixtures.ts'

describe('Ouroboros Report', () => {
  it('maps and validates a real report response', () => {
    const run = parseOuroborosRun({
      run: { id: 'run_1', status: 'passed', env_id: 'self_local', scope: { case_ids: ['case_a'] } },
      cases: [], plan: [], cleanup_failed_cases: [],
    })
    expect(run).toMatchObject({ runId: 'run_1', caseName: 'case_a', status: 'passed', variables: {} })
  })

  it('maps a run report with its cases and environment', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { token: 'ignored' } }), { status: 200, headers: { 'set-cookie': 'session=secret' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        data: {
          run: { id: 'run_9', status: 'passed', env_name: 'iems_boi', assertion_total: 8, assertion_passed: 8 },
          cases: [
            { case_id: 'case_a', case_name: '订单链路', status: 'passed', duration_ms: 342, assertion_total: 8, assertion_passed: 8, cleanup_status: 'passed' },
            { case_id: 'case_b', case_name: '订单失败', status: 'failed', error_summary: 'status == 201 failed', assertion_total: 2, assertion_passed: 1 },
          ],
          environment: { id: 'boi_workspace', name: 'iems_boi', base_url: 'https://boi.example.com' },
        },
      }), { status: 200 }))
    const client = createOuroborosClient(config, fetcher)
    const report = await client.getRunReport(brandString<OuroborosRunId>('run_9'))
    expect(report.summary).toMatchObject({ runId: 'run_9', status: 'passed', assertionPassed: 8 })
    expect(report.cases).toHaveLength(2)
    expect(report.cases[0]).toMatchObject({ caseId: 'case_a', status: 'passed', assertionTotal: 8 })
    expect(report.cases[1]).toMatchObject({ caseId: 'case_b', status: 'failed', error: 'status == 201 failed' })
    expect(report.environment).toMatchObject({ name: 'iems_boi', baseUrl: 'https://boi.example.com' })
  })

  it('maps executed steps, their assertions and the cleanup steps', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { token: 'ignored' } }), { status: 200, headers: { 'set-cookie': 'session=secret' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        data: {
          run: { id: 'run_7', status: 'passed', assertion_total: 3, assertion_passed: 3 },
          cases: [{
            case_id: 'case_a',
            case_name: '健康检查',
            status: 'passed',
            cleanup_status: 'passed',
            result: {
              steps: [{
                index: 0,
                name: '公共健康检查',
                method: 'GET',
                path: '/system/health',
                status: 'passed',
                status_code: 200,
                duration_ms: 22,
                request_id: 'req_1',
                response_preview: '{"code":"OK"}',
                assertions: [{ expression: 'status == 200', status: 'passed', message: '通过', actual: 'True' }],
              }],
              cleanup_steps: [{ index: 0, name: '退出自测会话', method: 'POST', path: '/auth/logout', status: 'passed', status_code: 200 }],
            },
          }],
        },
      }), { status: 200 }))
    const client = createOuroborosClient(config, fetcher)
    const report = await client.getRunReport(brandString<OuroborosRunId>('run_7'))
    expect(report.cases[0]?.steps[0]).toMatchObject({
      name: '公共健康检查',
      method: 'GET',
      path: '/system/health',
      statusCode: 200,
      durationMs: 22,
      requestId: 'req_1',
      assertions: [{ expression: 'status == 200', status: 'passed', actual: 'True' }],
    })
    expect(report.cases[0]?.cleanup[0]).toMatchObject({ name: '退出自测会话', status: 'passed' })
    expect(report.cases[0]?.cleanupStatus).toBe('passed')
  })

  it('renders the plan steps of a case that has not executed yet', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { token: 'ignored' } }), { status: 200, headers: { 'set-cookie': 'session=secret' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        data: {
          run: { id: 'run_8', status: 'running' },
          cases: [{ case_id: 'case_a', case_name: '订单链路', status: 'running', result: { steps: [] } }],
          plan: [{ case_id: 'case_a', steps: [{ index: 0, name: '创建订单', method: 'POST', path: '/api/orders' }] }],
        },
      }), { status: 200 }))
    const client = createOuroborosClient(config, fetcher)
    const report = await client.getRunReport(brandString<OuroborosRunId>('run_8'))
    expect(report.cases[0]?.steps[0]).toMatchObject({ name: '创建订单', method: 'POST', status: 'queued', assertions: [] })
  })

  it('maps an inconclusive terminal status to unknown and keeps the remote name', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { token: 'ignored' } }), { status: 200, headers: { 'set-cookie': 'session=secret' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        data: {
          items: [
            { id: 'run_t', status: 'timed_out', env_name: 'self_local', started_at: '2026-11-28T03:00:00Z', total: 1 },
            { id: 'run_c', status: 'cancelled', env_name: 'self_local', started_at: '2026-11-28T03:00:00Z', total: 1 },
            { id: 'run_f', status: 'failed', env_name: 'self_local', started_at: '2026-11-28T03:00:00Z', total: 1 },
          ],
        },
      }), { status: 200 }))
    const client = createOuroborosClient(config, fetcher)
    const runs = await client.listRuns(5)
    expect(runs.map(run => run.status)).toEqual(['unknown', 'unknown', 'failed'])
    expect(runs[0]?.remoteStatus).toBe('timed_out')
  })

  it('keeps a skipped step out of the failure count', async () => {
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: { token: 'ignored' } }), { status: 200, headers: { 'set-cookie': 'session=secret' } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        data: {
          run: { id: 'run_s', status: 'cancelled' },
          cases: [{
            case_id: 'case_a',
            case_name: '订单链路',
            status: 'cancelled',
            result: {
              steps: [
                { index: 0, name: '创建订单', method: 'POST', path: '/api/orders', status: 'passed' },
                { index: 1, name: '查询订单', method: 'GET', path: '/api/orders/1', status: 'skipped' },
              ],
            },
          }],
        },
      }), { status: 200 }))
    const client = createOuroborosClient(config, fetcher)
    const report = await client.getRunReport(brandString<OuroborosRunId>('run_s'))
    expect(report.summary.status).toBe('unknown')
    expect(report.cases[0]?.steps.map(step => step.status)).toEqual(['passed', 'not_run'])
  })
})
