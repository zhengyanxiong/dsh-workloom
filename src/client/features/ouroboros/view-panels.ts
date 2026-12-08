/**
 * Reusable panels for the built-in Ouroboros Tests tab.
 */
import { createElement } from 'react'
import type { ReactElement } from 'react'
import { TEXT, MONO_FONT, hairline, muted, tint } from './view-styles.ts'

/**
 * Render a centered state panel with an icon, a title, an explanation and an
 * optional monospaced detail block.
 *
 * @param kind - the state the panel reports.
 * @param title - the panel heading.
 * @param bodyText - the explanation under the heading.
 * @param detail - the monospaced detail lines, when the state carries any.
 * @returns the panel element.
 */
export function statePanel(
  kind: 'waiting' | 'warning' | 'error' | 'empty',
  title: string,
  bodyText: string,
  detail?: string,
): ReactElement {
  const color = kind === 'error'
    ? 'var(--dsw-alias-state-error-primary)'
    : kind === 'warning'
      ? 'var(--dsw-alias-state-warn-primary)'
      : 'var(--dsw-alias-label-secondary)'
  const symbol = kind === 'error' ? '×' : kind === 'warning' ? '!' : '⋯'
  return createElement('div', {
    style: {
      padding: '1.8em 1.4em',
      border: hairline,
      borderRadius: 10,
      background: 'var(--dsw-alias-bg-layer-2)',
      textAlign: 'center',
      marginTop: '1.2em',
    },
  },
  createElement('div', {
    style: {
      width: '2.2em',
      height: '2.2em',
      margin: '0 auto 0.7em',
      borderRadius: '50%',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      color,
      background: tint(color),
      fontSize: TEXT.title,
    },
  }, symbol),
  createElement('h4', { style: { margin: '0 0 0.35em', fontSize: TEXT.body, fontWeight: 500 } }, title),
  createElement('p', { style: { ...muted, margin: 0, fontSize: TEXT.small } }, bodyText),
  detail === undefined ? null : createElement('pre', {
    style: {
      margin: '0.9em 0 0',
      padding: '0.7em 0.85em',
      borderRadius: 8,
      background: 'var(--dsw-alias-bg-base)',
      color: 'var(--dsw-alias-label-secondary)',
      fontFamily: MONO_FONT,
      fontSize: TEXT.nano,
      textAlign: 'left',
      whiteSpace: 'pre-wrap',
      wordBreak: 'break-all',
    },
  }, detail))
}

/**
 * Render the centered panel that replaces the two columns when there is nothing
 * to show yet, matching the prototype's empty and loading presentation.
 *
 * @param icon - the glyph in the dashed tile.
 * @param title - the panel heading.
 * @param bodyText - the explanation under the heading.
 * @returns the panel element.
 */
export function centeredPanel(icon: string, title: string, bodyText: string): ReactElement {
  return createElement('div', { style: { flex: 1, display: 'grid', placeItems: 'center', padding: '2em' } },
    createElement('div', { style: { maxWidth: '26em', textAlign: 'center' } },
      createElement('div', {
        style: {
          width: '3.2em',
          height: '3.2em',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          margin: '0 auto 0.9em',
          border: '1px dashed var(--dsw-alias-border-l2)',
          borderRadius: 12,
          color: 'var(--dsw-alias-label-secondary)',
          fontSize: TEXT.heading,
        },
      }, icon),
      createElement('h3', { style: { margin: 0, fontSize: TEXT.body, fontWeight: 500 } }, title),
      bodyText.length === 0 ? null : createElement('p', {
        style: { ...muted, margin: '0.55em 0 0', fontSize: TEXT.small, lineHeight: 1.8 },
      }, bodyText)))
}

/**
 * Render one labeled statistic of the report summary.
 *
 * @param label - the statistic label.
 * @param value - the rendered value.
 * @param tone - the state color the value carries, when it reports one.
 * @returns the statistic cell.
 */
export function statistic(label: string, value: ReactElement | string, tone?: string): ReactElement {
  return createElement(
    'div',
    { style: { flex: 1, minWidth: 0, padding: '0.7em 0.85em', borderRight: hairline } },
    createElement('span', { style: { color: tone ?? 'var(--dsw-alias-label-primary)', display: 'block', fontSize: TEXT.title } }, value),
    createElement('span', { style: { ...muted, display: 'block', fontSize: TEXT.micro } }, label),
  )
}

/**
 * Pretty-print a JSON body, leaving anything unparsable exactly as received.
 *
 * @param text - the body the run recorded.
 * @returns the indented JSON, or the original text.
 */
export function prettyJson(text: string): string {
  const trimmed = text.trim()
  if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return text
  try {
    return JSON.stringify(JSON.parse(trimmed), null, 2)
  } catch {
    return text
  }
}

