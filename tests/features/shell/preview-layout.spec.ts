import { expect, it } from 'vitest'
import { LOOM_FULLSCREEN_SURFACE, previewAsideStyle } from '../../../src/client/shell/preview-layout.ts'

it('expands every Loom fullscreen surface against the Loom root, not the window', () => {
  expect(LOOM_FULLSCREEN_SURFACE).toMatchObject({ position: 'absolute', inset: 0, zIndex: 90 })
  expect(LOOM_FULLSCREEN_SURFACE.position).not.toBe('fixed')
})

it('keeps the normal preview aside at its configured width', () => {
  expect(previewAsideStyle(false, 344)).toEqual({ width: 344 })
})

it('expands a fullscreen preview inside the Loom panel instead of the window', () => {
  const style = previewAsideStyle(true, 344)
  expect(style).toMatchObject({ position: 'absolute', inset: 0, width: 'auto', maxWidth: 'none', zIndex: 90 })
  // A window-pinned surface would cover the native DSH sidebar next to Loom.
  expect(style.position).not.toBe('fixed')
  expect(style.width).not.toBe('100vw')
})
