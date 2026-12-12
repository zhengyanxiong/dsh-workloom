/**
 * Preset-variant cards for the dev-flow settings overview.
 *
 * A card opens the variant detail page; the default action stays a separate
 * control so opening and choosing a default never share one click target.
 */
import type { ReactNode } from 'react'
import type { DevFlowVariant } from 'dsh-workloom/types'
import { Tag } from '../../ui/primitives.ts'
import type { LoomKey } from '../../shared/locales.ts'
import classes from './LoomSettingsPage.module.css'

type Translate = (key: LoomKey, params?: Readonly<Record<string, string>>) => string

/** Inputs for the variant card list. */
export interface LoomDevFlowVariantListProps {
  readonly t: Translate
  readonly variants: readonly DevFlowVariant[]
  /** Loom-local default variant stored in preferences. */
  readonly defaultId: string
  /** Stage extension ids that are currently disabled, per preset. */
  readonly blockedExtensions?: Readonly<Record<string, readonly string[]>> | undefined
  readonly onOpen: (presetId: string) => void
  readonly onMakeDefault: (presetId: string) => void
}

/**
 * Render one selectable card per shipped dev-flow preset.
 *
 * @param props - translator, variants and selection callbacks.
 * @returns the variant grid.
 */
export function LoomDevFlowVariantList({ t, variants, defaultId, blockedExtensions, onOpen, onMakeDefault }: LoomDevFlowVariantListProps): ReactNode {
  if (variants.length === 0) return <p className={classes.hint}>{t('settings.devFlowEmpty')}</p>
  return <div className={classes.devFlowVariants} role="list" aria-label={t('settings.devFlowPreset')}>
    {variants.map(variant => {
      const isLocalDefault = variant.presetId === defaultId
      const blocked = blockedExtensions?.[variant.presetId] ?? []
      const revision = variant.revision === undefined ? undefined : variant.revision.slice(0, 8)
      return <article key={variant.presetId} className={classes.devFlowVariant} role="listitem">
        <button
          type="button"
          className={classes.devFlowVariantMain}
          aria-label={variant.name}
          onClick={() => onOpen(variant.presetId)}
        >
          <span className={classes.devFlowVariantText}>
            <span className={classes.devFlowVariantHead}>
              <span className={classes.devFlowVariantName}>{variant.name}</span>
              {variant.isDefault && <Tag tone="quiet">{t('settings.devFlowRegistryDefault')}</Tag>}
              {isLocalDefault && <Tag tone="solid">{t('settings.devFlowLocalDefault')}</Tag>}
              {variant.broken !== undefined && <Tag tone="danger">{t('settings.devFlowBroken')}</Tag>}
              {blocked.length > 0 && <Tag tone="warning">{t('settings.devFlowExtensionBlockedCount').replace('{count}', String(blocked.length))}</Tag>}
            </span>
            <span className={classes.devFlowVariantId}>{variant.presetId}</span>
            {variant.description !== undefined && <span className={classes.devFlowVariantDescription}>{variant.description}</span>}
          </span>
          <span className={classes.devFlowVariantAside}>
            <span className={classes.devFlowVariantMeta}>
              {variant.persona === undefined ? t('settings.devFlowPersonaUnavailable') : t('settings.devFlowStageCount')}
            </span>
            {revision !== undefined && <span className={classes.devFlowVariantMeta}>{revision}</span>}
          </span>
        </button>
        <div className={classes.devFlowVariantFoot}>
          <span className={classes.devFlowVariantFootText}>{t('settings.devFlowOpenHint')}</span>
          {!isLocalDefault && <button type="button" className={classes.devFlowLink} onClick={() => onMakeDefault(variant.presetId)}>{t('settings.devFlowMakeDefault')}</button>}
        </div>
      </article>
    })}
  </div>
}
