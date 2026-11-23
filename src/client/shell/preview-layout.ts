/** Layout helpers for the workbench preview aside. */
import type { CSSProperties } from 'react'

/**
 * Layout for the right aside that hosts the file and turn previews.
 *
 * A fullscreen preview expands across the Loom panel itself — the aside is
 * absolutely positioned against the Loom root, which owns `position: relative`
 * — instead of pinning to the window. The native DSH sidebar, its conversation
 * frame and its right bar therefore keep their space around Loom.
 * @param fullscreen - whether a preview is expanded to the Loom-wide layout.
 * @param width - the aside width used when the preview is not expanded.
 * @returns the aside's inline layout.
 */
export function previewAsideStyle(fullscreen: boolean, width: number): CSSProperties {
  return fullscreen
    ? { position: 'absolute', inset: 0, width: 'auto', maxWidth: 'none', zIndex: 90, borderLeft: 'none' }
    : { width }
}
