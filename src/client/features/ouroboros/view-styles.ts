/**
 * Tokens, layout and shared status rendering for the built-in Ouroboros Tests tab.
 */
import { createElement } from 'react'
import type { CSSProperties, ReactElement } from 'react'
import type { OuroborosRunStatus } from '../../../api/ouroboros.ts'
import { statusKey, type OuroborosTranslate } from './locales.ts'

/**
 * User-configured content font size, applied by the host on document.body.
 */
export const BASE_FONT = 'var(--dsh-content-font-size, 14px)'
/**
 * User-configured code font list; request payloads render in it.
 */
export const MONO_FONT = 'var(--dsh-font-family-code, ui-monospace, monospace)'
export const TEXT = {
  nano: '0.72em',
  micro: '0.78em',
  small: '0.85em',
  body: '1em',
  title: '1.15em',
  heading: '1.3em',
} as const

export const surface: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  height: '100%',
  minHeight: 0,
  color: 'var(--dsw-alias-label-primary)',
  fontSize: BASE_FONT,
  lineHeight: 1.5,
}

export const toolbar: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: '0.55em',
  padding: '0.7em 1em',
  borderBottom: '1px solid var(--dsw-alias-border-l1)',
}

export const heading: CSSProperties = { display: 'flex', alignItems: 'center', gap: '0.55em', marginRight: 'auto' }

export const badge: CSSProperties = {
  padding: '0.1em 0.45em',
  borderRadius: 4,
  border: '1px solid var(--dsw-alias-border-l1)',
  color: 'var(--dsw-alias-label-secondary)',
  fontSize: TEXT.micro,
}

export const input: CSSProperties = {
  width: '16em',
  padding: '0.3em 0.55em',
  borderRadius: 6,
  border: '1px solid var(--dsw-alias-border-l2)',
  background: 'transparent',
  color: 'inherit',
  font: 'inherit',
}

export const button: CSSProperties = {
  padding: '0.3em 0.7em',
  borderRadius: 6,
  border: '1px solid var(--dsw-alias-border-l2)',
  background: 'transparent',
  color: 'inherit',
  font: 'inherit',
  cursor: 'pointer',
}

export const body: CSSProperties = { display: 'flex', flex: 1, minHeight: 0 }
export const listColumn: CSSProperties = {
  width: '19em',
  flex: 'none',
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
  borderRight: '1px solid var(--dsw-alias-border-l1)',
}
export const listHeader: CSSProperties = {
  display: 'flex',
  alignItems: 'baseline',
  justifyContent: 'space-between',
  padding: '0.85em 1em 0.55em',
}
export const listBody: CSSProperties = { overflowY: 'auto', padding: '0 0.55em 0.55em' }
export const reportColumn: CSSProperties = { flex: 1, minWidth: 0, overflowY: 'auto', padding: '1em 1.25em' }
export const muted: CSSProperties = { color: 'var(--dsw-alias-label-secondary)' }
export const hairline = '1px solid var(--dsw-alias-border-l1)'

export const STATE_COLORS: Readonly<Record<OuroborosRunStatus, string>> = {
  queued: 'var(--dsw-alias-state-idle-primary)',
  running: 'var(--dsw-alias-state-warn-primary)',
  passed: 'var(--dsw-alias-state-success-primary)',
  failed: 'var(--dsw-alias-state-error-primary)',
  unknown: 'var(--dsw-alias-state-warn-primary)',
  not_run: 'var(--dsw-alias-state-idle-primary)',
}

/**
 * Tint a state color for a row or badge background.
 *
 * @param color - one `--dsw-alias-state-*` expression.
 * @returns a translucent background derived from the same token.
 */
export function tint(color: string): string {
  return `color-mix(in srgb, ${color} 12%, transparent)`
}

/**
 * Render one status label in its state color.
 *
 * @param status - the status a step or assertion reports.
 * @param t - the bound translate function.
 * @returns the inline label.
 */
export function statusLabel(status: OuroborosRunStatus, t: OuroborosTranslate): ReactElement {
  return createElement('span', { style: { color: STATE_COLORS[status], fontWeight: 500 } }, t(statusKey(status)))
}

/**
 * Render the bordered status pill a run carries in the list and the report head.
 *
 * @param status - the run status.
 * @param t - the bound translate function.
 * @returns the pill element.
 */
export function statusPill(status: OuroborosRunStatus, t: OuroborosTranslate): ReactElement {
  const color = STATE_COLORS[status]
  return createElement('span', {
    style: {
      display: 'inline-flex',
      alignItems: 'center',
      gap: '0.35em',
      flex: 'none',
      padding: '0.05em 0.45em',
      borderRadius: 5,
      border: `1px solid color-mix(in srgb, ${color} 40%, transparent)`,
      background: tint(color),
      color,
      fontSize: TEXT.micro,
      fontWeight: 500,
      whiteSpace: 'nowrap',
    },
  },
  createElement('span', { style: { width: '0.35em', height: '0.35em', borderRadius: '50%', background: 'currentColor' } }),
  t(statusKey(status)))
}

/**
 * Substitute `{name}` placeholders in one locale template.
 *
 * @param template - the locale text carrying the placeholders.
 * @param values - the values to substitute.
 * @returns the filled text.
 */
export function fill(template: string, values: Readonly<Record<string, number | string>>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => String(values[key] ?? match))
}

/**
 * Render the status dot a run list entry leads with.
 *
 * @param status - the run status.
 * @returns the dot element.
 */
export function statusDot(status: OuroborosRunStatus): ReactElement {
  return createElement('span', {
    style: { width: '0.5em', height: '0.5em', flex: 'none', borderRadius: '50%', background: STATE_COLORS[status] },
  })
}

/**
 * Render a message line.
 *
 * @param text - the message to show.
 * @param isError - whether the message reports a failure.
 * @returns the message element.
 */
export function message(text: string, isError = false): ReactElement {
  return createElement('p', {
    style: isError
      ? { color: 'var(--dsw-alias-state-error-primary)', margin: '0.6em 1em', fontSize: TEXT.small }
      : { ...muted, marginTop: '1.2em', fontSize: TEXT.small },
  }, text)
}

