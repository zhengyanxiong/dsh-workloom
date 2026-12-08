/**
 * Report rendering for the built-in Ouroboros Tests tab.
 */
import { createElement, useEffect, useState } from 'react'
import type { ReactElement } from 'react'
import type {
  OuroborosRunReport,
  OuroborosRunStep,
  OuroborosRunSummary,
} from '../../../api/ouroboros.ts'
import { statusKey, type OuroborosTranslate } from './locales.ts'
import { TEXT, MONO_FONT, STATE_COLORS, badge, fill, hairline, message, muted, statusLabel, tint } from './view-styles.ts'
import { prettyJson, statistic } from './view-panels.ts'

/**
 * Render one step's response body with a copy control.
 *
 * The body is copied as recorded rather than as displayed: an indented copy is
 * convenient to read and inconvenient to paste into a request.
 *
 * @param props - the recorded body, the request id it belongs to, and the translator.
 * @returns the collapsible response block.
 */
export function ResponsePreview(props: {
  readonly text: string
  readonly requestId: string | undefined
  readonly t: OuroborosTranslate
}): ReactElement {
  const { text, requestId, t } = props
  const [state, setState] = useState<'idle' | 'done' | 'failed'>('idle')
  useEffect(() => {
    if (state === 'idle') return undefined
    const timer = setTimeout(() => setState('idle'), 1600)
    return () => clearTimeout(timer)
  }, [state])
  const copy = (): void => {
    void navigator.clipboard.writeText(text).then(
      () => setState('done'),
      () => setState('failed'),
    )
  }
  return createElement('details', {
    style: { padding: '0.4em 0.85em', borderTop: hairline },
  },
  createElement('summary', {
    style: { ...muted, cursor: 'pointer', fontSize: TEXT.micro, display: 'flex', alignItems: 'center', gap: '0.5em' },
  },
  createElement('span', { style: { flex: 1, minWidth: 0 } },
    requestId === undefined ? t('view.responsePreview') : `${t('view.responsePreview')} · ${requestId}`),
  createElement('button', {
    type: 'button',
    onClick: (event: { preventDefault: () => void; stopPropagation: () => void }) => {
      event.preventDefault()
      event.stopPropagation()
      copy()
    },
    style: { ...badge, cursor: 'pointer', font: 'inherit', fontSize: TEXT.nano },
  }, state === 'done' ? t('view.copied') : state === 'failed' ? t('view.copyFailed') : t('view.copy'))),
  createElement('pre', {
    style: {
      margin: '0.4em 0 0',
      maxHeight: '16em',
      overflow: 'auto',
      fontFamily: MONO_FONT,
      fontSize: TEXT.micro,
      whiteSpace: 'pre-wrap',
      wordBreak: 'break-all',
    },
  }, prettyJson(text)))
}

/**
 * Render one executed step with its assertions and response preview.
 *
 * @param step - the step to render.
 * @param t - the bound translate function.
 * @returns the step block.
 */
export function stepBlock(step: OuroborosRunStep, t: OuroborosTranslate): ReactElement {
  const failure = 'var(--dsw-alias-state-error-primary)'
  const failed = step.status === 'failed'
  return createElement('article', {
    key: `${step.index}-${step.name}`,
    style: { border: hairline, borderRadius: 8, marginBottom: '0.7em', overflow: 'hidden' },
  },
  createElement('header', {
    style: { display: 'flex', alignItems: 'center', gap: '0.55em', padding: '0.55em 0.85em', background: 'var(--dsw-alias-bg-layer-2)' },
  },
  createElement('span', {
    style: {
      ...muted,
      width: '1.4em',
      fontSize: TEXT.small,
      ...(failed ? { color: failure, background: tint(failure), borderRadius: 4 } : {}),
    },
  }, String(step.index + 1)),
  createElement('span', { style: { flex: 1, minWidth: 0 } }, step.name),
  step.method.length === 0 ? null : createElement('span', { style: { ...badge, textTransform: 'uppercase' } }, step.method),
  step.statusCode === undefined ? null : createElement('span', {
    style: { ...muted, fontSize: TEXT.micro, ...(failed ? { color: failure } : {}) },
  }, String(step.statusCode)),
  statusLabel(step.status, t),
  step.durationMs === undefined ? null : createElement('span', { style: { ...muted, fontSize: TEXT.micro } }, `${step.durationMs} ms`)),
  step.path.length === 0 ? null : createElement('div', {
    style: { display: 'flex', justifyContent: 'space-between', gap: '0.7em', padding: '0.4em 0.85em', borderTop: hairline },
  },
  createElement('span', { style: { ...muted, fontFamily: MONO_FONT, fontSize: TEXT.small } }, step.path),
  step.requestId === undefined ? null : createElement('span', { style: { ...muted, fontSize: TEXT.nano } }, step.requestId)),
  step.assertions.map(assertion => {
    const assertionFailed = assertion.status === 'failed'
    return createElement('div', {
      key: assertion.expression,
      style: {
        display: 'flex',
        alignItems: 'center',
        gap: '0.55em',
        padding: '0.35em 0.85em',
        borderTop: hairline,
        ...(assertionFailed ? { background: tint(failure) } : {}),
      },
    },
    createElement('span', {
      style: { flex: 'none', color: assertionFailed ? failure : 'var(--dsw-alias-state-success-primary)', fontSize: TEXT.small },
    }, assertionFailed ? '×' : '✓'),
    createElement('span', { style: { flex: 1, minWidth: 0, fontFamily: MONO_FONT, fontSize: TEXT.small } }, assertion.expression),
    createElement('span', { style: { color: STATE_COLORS[assertion.status], fontSize: TEXT.small } }, t(statusKey(assertion.status))),
    assertion.actual === undefined ? null : createElement('span', {
      style: {
        ...muted,
        minWidth: '3.5em',
        textAlign: 'right',
        fontSize: TEXT.nano,
        ...(assertionFailed ? { color: failure, fontWeight: 500 } : {}),
      },
    }, assertion.actual))
  }),
  step.error === undefined ? null : createElement('div', {
    style: { padding: '0.4em 0.85em', borderTop: hairline, color: failure, fontSize: TEXT.small },
  }, step.error),
  step.responsePreview === undefined ? null
    : createElement(ResponsePreview, { text: step.responsePreview, requestId: step.requestId, t }))
}

/**
 * Render the two-line list metadata for one run, which depends on its state.
 *
 * @param run - the run summary.
 * @param t - the bound translate function.
 * @returns the metadata text.
 */
export function runMeta(run: OuroborosRunSummary, t: OuroborosTranslate): string {
  if (run.status === 'passed' || run.status === 'failed') {
    return `${run.total} ${t('view.cases')} · ${run.assertionPassed}/${run.assertionTotal} ${t('view.assertions')} · ${run.envName}`
  }
  if (run.status === 'running' || run.status === 'queued') return t('view.meta.awaiting')
  if (run.status === 'unknown') return t('view.meta.reconcile')
  return t('view.meta.notRun')
}

/**
 * Render the completed report: summary strip, business steps and cleanup.
 *
 * @param report - the decoded report.
 * @param t - the bound translate function.
 * @returns the report body.
 */
export function completedReport(report: OuroborosRunReport, t: OuroborosTranslate): ReactElement {
  const { summary } = report
  const steps = report.cases.reduce((total, entry) => total + entry.steps.length, 0)
  const success = 'var(--dsw-alias-state-success-primary)'
  const failure = 'var(--dsw-alias-state-error-primary)'
  return createElement('div', null,
    createElement('div', { style: { display: 'flex', marginTop: '0.85em', marginBottom: '1.15em', border: hairline, borderRadius: 8 } },
      statistic(t('view.steps'), String(steps)),
      statistic(t('view.assertions'), `${summary.assertionPassed}/${summary.assertionTotal}`,
        summary.status === 'failed' ? failure : success),
      statistic(t('view.cleanup'), summary.cleanupFailed === 0 ? t('status.passed') : `${summary.cleanupFailed} ${t('view.cleanupFailed')}`,
        summary.cleanupFailed === 0 ? success : failure),
      statistic(t('view.duration'), summary.durationMs === undefined ? '—' : `${summary.durationMs} ms`)),
    report.cases.map(entry => {
      const cleanupAssertions = entry.cleanup.flatMap(step => step.assertions)
      const cleanupPassed = cleanupAssertions.filter(assertion => assertion.status === 'passed').length
      return createElement('section', { key: entry.caseId, style: { marginBottom: '1.3em' } },
        createElement('div', { style: { display: 'flex', alignItems: 'baseline', gap: '0.55em', margin: '0 0 0.55em' } },
          createElement('h4', { style: { margin: 0, fontSize: TEXT.body, fontWeight: 500 } }, t('view.steps')),
          createElement('span', { style: { ...muted, fontSize: TEXT.micro } },
            fill(t('view.stepsCount'), { count: entry.steps.length, passed: entry.assertionPassed, total: entry.assertionTotal }))),
        entry.steps.map(step => stepBlock(step, t)),
        entry.cleanup.length === 0
          ? createElement('div', {
            style: {
              display: 'flex',
              alignItems: 'center',
              gap: '0.5em',
              padding: '0.55em 0.85em',
              border: '1px solid var(--dsw-alias-border-l1)',
              borderRadius: 8,
              color: success,
              fontSize: TEXT.small,
            },
          }, '✓', t('view.noCleanup'))
          : createElement('div', null,
            createElement('div', { style: { display: 'flex', alignItems: 'baseline', gap: '0.55em', margin: '0.85em 0 0.55em' } },
              createElement('h4', { style: { margin: 0, fontSize: TEXT.body, fontWeight: 500 } }, t('view.cleanup')),
              createElement('span', { style: { ...muted, fontSize: TEXT.micro } },
                fill(t('view.cleanupCount'), { count: entry.cleanup.length, passed: cleanupPassed, total: cleanupAssertions.length }))),
            entry.cleanup.map(step => stepBlock(step, t))),
        entry.error === undefined ? null : message(entry.error, true))
    }))
}

