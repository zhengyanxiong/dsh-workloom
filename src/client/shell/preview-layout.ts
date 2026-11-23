/** Layout helpers for workbench surfaces that expand over the Loom panel. */
import type { CSSProperties } from 'react'

/**
 * Inline containment for a surface expanded across the Loom panel.
 *
 * The surface is positioned against the Loom root, which owns
 * `position: relative`, instead of pinning to the window. The native DSH
 * sidebar, its conversation frame and its right bar keep their space around
 * Loom, so an expanded preview never covers the rest of the application.
 */
export const LOOM_FULLSCREEN_SURFACE: CSSProperties = { position: 'absolute', inset: 0, zIndex: 90 }

/**
 * Layout for the right aside that hosts the file and turn previews.
 *
 * A fullscreen preview expands across the Loom panel itself — the aside is
 * absolutely positioned against the Loom root — instead of pinning to the
 * window.
 * @param fullscreen - whether a preview is expanded to the Loom-wide layout.
 * @param width - the aside width used when the preview is not expanded.
 * @returns the aside's inline layout.
 */
export function previewAsideStyle(fullscreen: boolean, width: number): CSSProperties {
  return fullscreen
    ? { ...LOOM_FULLSCREEN_SURFACE, width: 'auto', maxWidth: 'none', borderLeft: 'none' }
    : { width }
}
