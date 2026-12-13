/** Page scrim and icon shown while a dock drag would collapse a Loom pane. */
import type { ReactNode } from 'react'
import { IconChevronDownOutlineRegular, IconPanelLeftOutlineRegular } from '../ui/primitives.ts'
import type { LoomKey } from '../shared/locales.ts'
import classes from './LoomCollapseOverlay.module.css'

/** The dock a resize drag is collapsing. */
export type LoomCollapsePane = 'sidebar' | 'aside' | 'bottom'

/** Inputs for the collapse preview. */
export interface LoomCollapseOverlayProps {
  /** Dock the drag would close. */
  readonly pane: LoomCollapsePane
  /** Fades the scrim out while the dock finishes closing. */
  readonly leaving: boolean
  /** Locale lookup for the pane's release copy. */
  readonly t: (key: LoomKey) => string
}

const LABEL: Readonly<Record<LoomCollapsePane, LoomKey>> = {
  sidebar: 'layout.collapseSidebar',
  aside: 'layout.collapseAside',
  bottom: 'layout.collapseBottom',
}

/**
 * Dim the page and name the dock a release would collapse.
 * @param props - collapsed dock, leaving state and locale lookup.
 * @returns the scrim, or nothing while no collapse is pending.
 */
export function LoomCollapseOverlay({ pane, leaving, t }: LoomCollapseOverlayProps): ReactNode {
  return <div
    className={classes.overlay}
    data-loom-collapse-overlay={pane}
    data-leaving={leaving ? 'true' : undefined}
    role="status"
    aria-live="polite"
  >
    <div className={classes.card}>
      <span className={classes.icon} data-pane={pane} aria-hidden="true">
        {pane === 'bottom'
          ? <IconChevronDownOutlineRegular size={20} />
          : <IconPanelLeftOutlineRegular size={20} />}
      </span>
      <span className={classes.label}>{t(LABEL[pane])}</span>
    </div>
  </div>
}
