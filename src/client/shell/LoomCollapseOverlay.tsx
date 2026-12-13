/** Pane-local tint and pointer hint shown while a resize drag would collapse a dock. */
import type { CSSProperties, ReactNode } from 'react'
import { IconChevronDownOutlineRegular, IconChevronLeftOutlineRegular, IconChevronRightOutlineRegular } from '../ui/primitives.ts'
import type { LoomKey } from '../shared/locales.ts'
import classes from './LoomCollapseOverlay.module.css'

/** The dock a resize drag is collapsing. */
export type LoomCollapsePane = 'sidebar' | 'aside' | 'bottom'

const LABEL: Readonly<Record<LoomCollapsePane, LoomKey>> = {
  sidebar: 'layout.collapseSidebar',
  aside: 'layout.collapseAside',
  bottom: 'layout.collapseBottom',
}

/** Inputs for the pane-local collapse tint. */
export interface LoomCollapseScrimProps {
  /** Dock whose area is tinted. */
  readonly pane: LoomCollapsePane
  /** Fades the tint out while the dock finishes closing. */
  readonly leaving: boolean
  /** Pane geometry; the tint fills its own pane when omitted. */
  readonly style?: CSSProperties | undefined
}

/**
 * Tint only the dock a release would close.
 * @param props - pane, leaving state and optional pane geometry.
 * @returns the pane-local scrim.
 */
export function LoomCollapseScrim({ pane, leaving, style }: LoomCollapseScrimProps): ReactNode {
  return <div
    className={classes.scrim}
    data-loom-collapse-scrim={pane}
    data-leaving={leaving ? 'true' : undefined}
    style={style}
    aria-hidden="true"
  />
}

/** Inputs for the pointer-following collapse hint. */
export interface LoomCollapseHintProps {
  /** Dock the drag would close. */
  readonly pane: LoomCollapsePane
  /** Viewport x for the hint anchor, already clamped by the caller. */
  readonly x: number
  /** Viewport y for the hint anchor, already clamped by the caller. */
  readonly y: number
  /** Locale lookup for the dock's release copy. */
  readonly t: (key: LoomKey) => string
}

/**
 * Put the dock's icon and release copy beside the pointer, without a surface.
 * @param props - dock, pointer anchor and locale lookup.
 * @returns the floating hint.
 */
export function LoomCollapseHint({ pane, x, y, t }: LoomCollapseHintProps): ReactNode {
  return <div
    className={classes.hint}
    style={{ left: x, top: y }}
    role="status"
    aria-live="polite"
  >
    <span className={classes.hintIcon} data-pane={pane} aria-hidden="true">
      {pane === 'sidebar'
        ? <IconChevronLeftOutlineRegular size={15} />
        : pane === 'aside'
          ? <IconChevronRightOutlineRegular size={15} />
          : <IconChevronDownOutlineRegular size={15} />}
    </span>
    <span>{t(LABEL[pane])}</span>
  </div>
}
