/** Small display formatters shared by Loom pages. */
import type { Lock } from 'dsh-workloom/types'
import type { LoomKey } from './locales.ts'

/**
 * Short commit label for chips and context rows.
 * @param lock - version lock, when one exists.
 * @returns the first seven commit characters.
 */
export function shortCommit(lock: Lock | undefined): string | undefined {
  return lock?.repositories[0]?.commit.slice(0, 7)
}

/**
 * Render a task count with the localized unit.
 * @param count - number of cards.
 * @param t - locale lookup.
 * @returns label such as `3 卡片`.
 */
export function cardCount(count: number, t: (key: LoomKey) => string): string {
  return `${String(count)} ${t('kb.cardsUnit')}`
}

/** Local clock label used by compact status labels.
 *
 * @param value - ISO 8601 timestamp or epoch milliseconds.
 * @returns the local HH:MM label, or undefined for an unusable timestamp.
 */
export function formatClock(value: string | number | undefined): string | undefined {
  if (value === undefined || value === '') return undefined
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return undefined
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
}

/** Activity rows switch to the full local stamp past this distance from now. */
const FULL_STAMP_AFTER_MS = 2 * 24 * 60 * 60 * 1_000

/**
 * Loom activity timestamp: the clock while an entry is recent, the full local
 * `YYYY-MM-DD HH:MM:SS` once it is more than two days old.
 *
 * The long form is assembled from the numeric fields rather than
 * `toLocaleString` so the stamp keeps one shape across browser locales, and it
 * carries seconds because a two-day-old row no longer reads as "just now".
 *
 * @param value - ISO 8601 timestamp or epoch milliseconds.
 * @param now - current epoch milliseconds; injectable so the cutoff is testable.
 * @returns the label, or undefined for an unusable timestamp.
 */
export function formatWhen(value: string | number | undefined, now: number = Date.now()): string | undefined {
  if (value === undefined || value === '') return undefined
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return undefined
  if (now - date.getTime() <= FULL_STAMP_AFTER_MS) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
  }
  const pad = (part: number): string => String(part).padStart(2, '0')
  const day = `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
  return `${day} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

/**
 * Localized date-time for an ISO timestamp.
 * @param value - ISO 8601 timestamp from the catalog.
 * @returns readable local time, or undefined for legacy records without one.
 */
export function formatTimestamp(value: string | undefined): string | undefined {
  if (value === undefined || value === '') return undefined
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString([], { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
}
