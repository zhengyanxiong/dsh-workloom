/** Shared Markdown rendering for Loom-authored prose and workspace files. */
import { useMemo, type ReactNode } from 'react'
import { MarkdownText, type MarkdownLabels } from './primitives.ts'
import type { LoomKey } from '../shared/locales.ts'

type Translate = (key: LoomKey) => string

/**
 * Localized chrome every Loom Markdown surface forwards to the shared renderer.
 * The returned object keeps one identity per translator, so the renderer's
 * block cache is not discarded on every render.
 * @param t - translator bound to the Loom namespace.
 * @returns the fence and footnote labels.
 */
export function useMarkdownLabels(t: Translate): MarkdownLabels {
  return useMemo<MarkdownLabels>(() => ({
    code: {
      copyLabel: t('diff.copy'), copiedLabel: t('diff.copied'),
      toolbarLabels: { codeLabel: t('diff.codeLabel'), wrapLabel: t('diff.wrap'), unwrapLabel: t('diff.unwrap') },
    },
    footnotes: t('diff.footnotes'),
  }), [t])
}

/** Inputs for one Loom-authored Markdown block. */
export interface LoomMarkdownProps {
  readonly t: Translate
  readonly text: string
  /** Optional layout class for the wrapper around the rendered document. */
  readonly className?: string | undefined
}

/**
 * Render task- and version-authored Markdown as a read-only document.
 * @param props - translator, Markdown source and an optional layout class.
 * @returns the rendered document inside its layout wrapper.
 */
export function LoomMarkdown({ t, text, className }: LoomMarkdownProps): ReactNode {
  const labels = useMarkdownLabels(t)
  return <div className={className}><MarkdownText text={text} labels={labels} /></div>
}
