/**
 * The built-in Ouroboros Tests tab rendered inside the conversation view list.
 */
import { createElement, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactElement } from 'react'
import type { OuroborosRunReport, OuroborosRunSummary } from '../../../api/ouroboros.ts'
import { OUROBOROS_EXTENSION_ID } from '../../../api/ouroboros.ts'
import { createBridge } from './bridge.ts'
import type { ExtensionAvailability, LoomRemoteFace } from './dsh-types.ts'
import { statusKey, type OuroborosTranslate } from './locales.ts'
import {
  TEXT, MONO_FONT, badge, body, button, hairline, heading, input, listBody, listColumn, listHeader,
  message, muted, reportColumn, statusDot, statusPill, surface, toolbar,
} from './view-styles.ts'
import { centeredPanel, statePanel } from './view-panels.ts'
import { completedReport, runMeta, stepBlock } from './view-report.ts'

/**
 * Props the view receives from its conversation slot.
 */
export interface OuroborosViewProps {
  readonly sessionId: string
  readonly remote: LoomRemoteFace
  /**
   * Subscribe to Loom's extension-call events; returns the disposer.
   */
  readonly subscribeCalled: (
    handler: (sessionId: string, extensionId: string, method: string) => void,
  ) => () => void
  readonly t: OuroborosTranslate
}

/**
 * Render the run picker and the selected report.
 *
 * @param props - the Session, the Loom Remote namespace and the translator.
 * @returns the tab body.
 */
export function OuroborosView(props: OuroborosViewProps): ReactElement {
  const { remote, sessionId, t, subscribeCalled } = props
  // The slot re-renders this entry with fresh props, and a Remote namespace read
  // is not guaranteed to hand back the same object. Keying the bridge on the
  // Session alone keeps one boundary per conversation tab: a new bridge per
  // render would re-resolve the Task and re-call the extension on every pass.
  const remoteLatest = useRef(remote)
  remoteLatest.current = remote
  const bridge = useMemo(() => createBridge(remoteLatest.current, sessionId), [sessionId])
  const [runs, setRuns] = useState<readonly OuroborosRunSummary[] | undefined>(undefined)
  const [selected, setSelected] = useState<string | undefined>(undefined)
  const [report, setReport] = useState<OuroborosRunReport | undefined>(undefined)
  const [error, setError] = useState<string | undefined>(undefined)
  const [query, setQuery] = useState('')
  const [availability, setAvailability] = useState<ExtensionAvailability | undefined>(undefined)
  const [unbound, setUnbound] = useState(false)
  const [scope, setScope] = useState<'task' | 'all'>('task')
  const [reportPending, setReportPending] = useState(false)

  useEffect(() => {
    let live = true
    void bridge.availability()
      .then(next => {
        if (!live) return
        setAvailability(next)
        // A refusal that raced with the switch stays out of the disabled panel.
        if (next.enabled === false) setError(undefined)
      })
      .catch((cause: unknown) => {
        if (live) setError(`${t('view.failed')}: ${String(cause instanceof Error ? cause.message : cause)}`)
      })
    return () => { live = false }
  }, [bridge, t])

  const enabled = availability?.enabled !== false

  // A refusal is the only live signal that Loom turned the extension off, so
  // re-read availability before deciding whether to report the failure.
  const fail = useCallback(async (cause: unknown): Promise<void> => {
    const text = String(cause instanceof Error ? cause.message : cause)
    if (text.includes('extension_disabled')) {
      try {
        const next = await bridge.availability()
        setAvailability(next)
        if (next.enabled === false) return
      } catch {
        // Keep the original failure when availability cannot be read.
      }
    }
    setError(`${t('view.failed')}: ${text}`)
  }, [bridge, t])

  const refresh = useCallback(async (): Promise<void> => {
    setError(undefined)
    try {
      const next = await bridge.listRuns(20, scope === 'task')
      setUnbound(false)
      setRuns(next)
      setSelected(current => current ?? next[0]?.runId)
      // Reading a report costs about a second of host work, so start the first
      // few now: by the time the pointer lands on one, it is already decoded.
      for (const run of next.slice(0, 5)) void bridge.getReport(run.runId).catch(() => undefined)
    } catch (cause) {
      const text = String(cause instanceof Error ? cause.message : cause)
      if (text.includes('extension_binding_required')) {
        setUnbound(true)
        setRuns([])
        return
      }
      setRuns(current => current ?? [])
      await fail(cause)
    }
  }, [bridge, fail, scope])

  const refreshLatest = useRef(refresh)
  refreshLatest.current = refresh
  useEffect(() => {
    if (!enabled) return
    void refreshLatest.current()
    // Mount, enablement and the attribution scope only: a refresh failure
    // re-renders the error banner, and re-running this effect on that render
    // would call the extension again.
  }, [enabled, scope])

  // The Agent can start a run from the conversation, which never re-renders this
  // view. Only a run-creating call changes the list: Loom announces extension
  // calls, including this view's own reads, so any other method would feed back
  // into another refresh. The interval is a safety net for missed events.
  const latest = useRef({ refresh, subscribeCalled })
  latest.current = { refresh, subscribeCalled }
  useEffect(() => {
    if (!enabled || unbound) return
    let running = false
    const reload = (): void => {
      if (running) return
      running = true
      void latest.current.refresh().finally(() => { running = false })
    }
    const dispose = latest.current.subscribeCalled((calledSession, extensionId, method) => {
      if (calledSession === sessionId && extensionId === OUROBOROS_EXTENSION_ID && method.endsWith('create-run')) reload()
    })
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
      reload()
    }, 30000)
    return () => { dispose(); clearInterval(timer) }
  }, [enabled, sessionId, unbound])

  useEffect(() => {
    if (selected === undefined) { setReport(undefined); return }
    let live = true
    setReportPending(true)
    void bridge.getReport(selected)
      .then(next => { if (live) setReport(next) })
      .catch((cause: unknown) => { if (live) void fail(cause) })
      .finally(() => { if (live) setReportPending(false) })
    return () => { live = false }
  }, [bridge, fail, selected])

  const needle = query.trim().toLowerCase()
  const visible = (runs ?? []).filter(run => needle.length === 0
    || [run.caseNames.join(' '), run.envName, t(statusKey(run.status))].join(' ').toLowerCase().includes(needle))

  const items = visible.map(run => createElement('button', {
    key: run.runId,
    type: 'button',
    onClick: () => setSelected(run.runId),
    style: {
      ...button,
      display: 'block',
      width: '100%',
      textAlign: 'left',
      border: hairline,
      borderColor: run.runId === selected ? 'var(--dsw-alias-brand-primary)' : 'transparent',
      background: run.runId === selected ? 'var(--dsw-alias-bg-layer-2)' : 'transparent',
      marginBottom: '0.3em',
      padding: '0.55em 0.7em',
    },
  },
  createElement('div', { style: { display: 'flex', alignItems: 'center', gap: '0.45em' } },
    statusDot(run.status),
    createElement('span', { style: { flex: 1, minWidth: 0 } }, run.caseNames[0] ?? run.runId),
    run.externalRef === undefined
      ? createElement('span', {
        style: {
          flex: 'none',
          fontSize: TEXT.nano,
          padding: '0.1em 0.4em',
          borderRadius: '0.4em',
          border: hairline,
          color: 'var(--dsw-alias-text-secondary)',
        },
      }, t('view.unattributed'))
      : null,
    statusPill(run.status, t)),
  createElement('div', { style: { ...muted, fontSize: TEXT.micro, marginTop: '0.15em', display: 'flex', justifyContent: 'space-between', gap: '0.5em' } },
    createElement('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, runMeta(run, t)),
    createElement('span', { style: { flex: 'none' } }, run.startedAt.slice(11, 16)))))

  const detail = report === undefined
    ? message(t('view.empty.report'))
    : createElement('div', null,
      createElement('header', { style: { display: 'flex', alignItems: 'center', gap: '0.55em', marginBottom: '0.3em' } },
        createElement('h3', { style: { margin: 0, fontSize: TEXT.heading, fontWeight: 500, lineHeight: 1.3 } },
          report.summary.caseNames[0] ?? report.summary.runId),
        reportPending ? createElement('span', { style: { ...muted, fontSize: TEXT.nano } }, t('view.loading')) : null,
        statusPill(report.summary.status, t)),
      createElement('div', { style: { ...muted, fontSize: TEXT.small } },
        `${t('view.provider')} · ${report.environment.name || report.environment.id} · ${report.cases[0]?.caseId ?? ''}`),
      createElement('div', { style: { ...muted, fontSize: TEXT.nano, marginTop: '0.15em', fontFamily: MONO_FONT } },
        report.summary.runId),
      report.summary.status === 'passed' || report.summary.status === 'failed'
        ? completedReport(report, t)
        : report.summary.status === 'unknown'
          ? statePanel('warning', t('view.unknown.title'), t('view.unknown.body'),
            [`remote_status: ${report.summary.remoteStatus ?? 'unknown'}`, `run_id: ${report.summary.runId}`,
              `finished_at: ${report.summary.finishedAt ?? '—'}`].join('\n'))
          : report.summary.status === 'not_run'
            ? statePanel('error', t('view.notRun.title'), t('view.notRun.body'),
              `run_id: ${report.summary.runId}`)
            : createElement('div', null,
              statePanel('waiting', t('view.waiting.title'), t('view.waiting.body'), t('view.waiting.detail')),
              report.cases.flatMap(entry => entry.steps).length === 0 ? null : createElement('details', {
                style: { marginTop: '0.9em' },
              },
              createElement('summary', { style: { ...muted, cursor: 'pointer', fontSize: TEXT.small } }, t('view.planSteps')),
              report.cases.map(entry => createElement('div', { key: entry.caseId, style: { marginTop: '0.6em' } },
                entry.steps.map(step => stepBlock(step, t)))))))

  const disabled = availability?.enabled === false
  // Runs are started by the Agent, which stamps the Task reference on the way in;
  // the tab reads them and never creates one itself.
  const controls = disabled
    ? []
    : [
      createElement('button', {
        key: 'refresh',
        type: 'button',
        style: button,
        onClick: () => void refresh(),
      }, t('view.refresh')),
    ]

  return createElement('section', { style: surface, 'data-ouro-view': sessionId },
    createElement('header', { style: toolbar },
      createElement('div', { style: heading },
        createElement('h2', { style: { margin: 0, fontSize: TEXT.title, fontWeight: 500, lineHeight: 1.3 } }, t('view.title')),
        createElement('span', { style: badge }, t('view.provider'))),
      ...controls),
    disabled || error === undefined ? null : message(error, true),
    disabled
      ? centeredPanel('⏸', t('view.disabled.title'),
        t(availability?.source === 'task' ? 'view.disabled.task' : 'view.disabled.global'))
      : unbound
        ? centeredPanel('🔗', t('view.unbound.title'), t('view.unbound.body'))
      : createElement('div', { style: body },
        createElement('nav', { style: listColumn },
          createElement('div', { style: listHeader },
            createElement('strong', { style: { fontWeight: 500 } }, t('view.history')),
            createElement('span', { style: { ...muted, fontSize: TEXT.micro } }, `${visible.length} / ${runs?.length ?? 0}`)),
          createElement('div', { style: { display: 'flex', gap: '0.3em', padding: '0 0.55em 0.45em' } },
            ...(['task', 'all'] as const).map(next => createElement('button', {
              key: next,
              type: 'button',
              onClick: () => setScope(next),
              style: {
                ...button,
                flex: 1,
                border: hairline,
                borderColor: scope === next ? 'var(--dsw-alias-brand-primary)' : 'transparent',
                color: scope === next ? 'var(--dsw-alias-brand-primary)' : 'var(--dsw-alias-text-secondary)',
                fontSize: TEXT.micro,
              },
            }, t(next === 'task' ? 'view.scope.task' : 'view.scope.all')))),
          createElement('div', { style: { padding: '0 0.55em 0.5em' } },
            createElement('input', {
              style: { ...input, width: '100%', boxSizing: 'border-box' },
              value: query,
              placeholder: t('view.searchPlaceholder'),
              onChange: (event: { currentTarget: { value: string } }) => setQuery(event.currentTarget.value),
            })),
          createElement('div', { style: listBody },
            runs === undefined
              ? message(t('view.loading'))
              : runs.length === 0
                ? message(t(scope === 'task' ? 'view.empty.task' : 'view.empty.body'))
                : visible.length === 0 ? message(t('view.noMatch')) : items)),
        createElement('section', { style: reportColumn }, detail)))
}
