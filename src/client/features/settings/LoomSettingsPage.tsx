/** Settings route: appearance themes and the browser-local workbench defaults. */
import { useEffect, useRef, useState } from 'react'
import { IconCheckOutlineRegular, IconChevronLeftOutlineRegular, Switch } from '../../ui/primitives.ts'
import type { ProjectRecord } from 'dsh-workloom/types'
import { FONT_SIZES, SESSION_LIMITS, SelectField, SettingRow, WIP_LIMITS, type LoomPreferences } from './LoomSettings.tsx'
import type { LoomKey } from '../../shared/locales.ts'
import { resolveLoomTheme, type LoomThemeAttribute, type LoomThemePreference } from '../../theme/selection.ts'
import { LoomButton } from '../../ui/Button.tsx'
import { LoomUpdateSection } from './LoomUpdateSection.tsx'
import { LoomExtensionsSection } from './LoomExtensionsSection.tsx'
import { LoomDevFlowSection } from './LoomDevFlowSection.tsx'
import { LoomDevProfilesSection } from './LoomDevProfilesSection.tsx'
import { LoomOuroborosSection } from './LoomOuroborosSection.tsx'
import type { LoomDevFlowPort } from '../../../ports/loom-host.ts'
import type { RemoteResult } from '@deepseek-ai/dsh-typert-protocol'
import type {
  CreateOuroborosEnvironmentRequest, LoomExtensionInfo, LoomExtensionTaskConfig, OuroborosConfigView,
  OuroborosEnvironment, OuroborosInventory, SetExtensionEnabledRequest, UpdateOuroborosConfigRequest,
} from 'dsh-workloom/types'
import { LoomSegmented } from '../../ui/Segmented.tsx'
import classes from './LoomSettingsPage.module.css'

type Translate = (key: LoomKey) => string

type SectionId = 'appearance' | 'interface' | 'workspace' | 'devflow' | 'devprofiles' | 'extensions' | 'ouroboros' | 'startup' | 'pinned' | 'about'

const THEME_CARDS: readonly { readonly value: Exclude<LoomThemePreference, 'auto'>; readonly label: LoomKey; readonly hint: LoomKey }[] = [
  { value: 'paper', label: 'theme.paper', hint: 'theme.paperHint' },
  { value: 'white', label: 'theme.white', hint: 'theme.whiteHint' },
  { value: 'blue', label: 'theme.blue', hint: 'theme.blueHint' },
  { value: 'dark', label: 'theme.dark', hint: 'theme.darkHint' },
]

/** Inputs for the settings page. */
export interface LoomSettingsPageProps {
  readonly t: Translate
  readonly preferences: LoomPreferences
  readonly pinned: readonly ProjectRecord[]
  readonly onChange: (preferences: LoomPreferences) => void
  readonly onUnpin: (id: ProjectRecord['id']) => void
  readonly onBack: () => void
  /** Catalog-wide extension availability; an absent entry keeps the registered default. */
  readonly extensionCatalog: Readonly<Record<string, LoomExtensionTaskConfig>> | undefined
  readonly listExtensions: () => Promise<RemoteResult<readonly LoomExtensionInfo[]>>
  readonly setExtensionEnabled: (request: SetExtensionEnabledRequest) => Promise<RemoteResult<void>>
  readonly ouroborosConfig: () => Promise<RemoteResult<OuroborosConfigView>>
  readonly ouroborosInventory: () => Promise<RemoteResult<OuroborosInventory>>
  readonly ouroborosCreateEnvironment: (request: CreateOuroborosEnvironmentRequest) => Promise<RemoteResult<OuroborosEnvironment>>
  readonly updateOuroborosConfig: (request: UpdateOuroborosConfigRequest) => Promise<RemoteResult<OuroborosConfigView>>
  readonly devFlow: LoomDevFlowPort
  /** Projects a development-profile binding may target. */
  readonly projects: readonly ProjectRecord[]
  /** Re-read the catalog after an extension toggle. */
  readonly onCatalogChanged?: (() => void) | undefined
}

/** Map one theme card to the token sheet it previews. */
function previewTheme(value: Exclude<LoomThemePreference, 'auto'>): LoomThemeAttribute {
  return resolveLoomTheme(value, false)
}

/** Mini-window preview laid out like the design prototype. */
function ThemePreview({ theme }: { readonly theme: Exclude<LoomThemePreference, 'auto'> }): JSX.Element {
  return <span aria-hidden className={classes.preview} data-theme={previewTheme(theme)}>
    <span className={classes.previewBar}><span className={classes.previewDot} /><span className={classes.previewDot} /><span className={classes.previewDot} /><span className={classes.previewNav} /></span>
    <span className={classes.previewBody}>
      <span className={classes.previewRail} />
      <span className={classes.previewMain}>
        <span className={classes.previewLine} />
        <span className={`${classes.previewLine} ${classes.previewLineShort}`} />
        <span className={classes.previewChip} />
      </span>
    </span>
  </span>
}

/**
 * Render the settings route: theme cards, interface density and local defaults.
 *
 * @param props - current preferences and change callbacks.
 * @returns the settings page.
 */
export function LoomSettingsPage({ t, preferences, pinned, onChange, onUnpin, onBack, extensionCatalog, listExtensions, setExtensionEnabled, ouroborosConfig, ouroborosInventory, ouroborosCreateEnvironment, updateOuroborosConfig, devFlow, projects, onCatalogChanged }: LoomSettingsPageProps): JSX.Element {
  const [active, setActive] = useState<SectionId>('appearance')
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const contentRef = useRef<HTMLDivElement | null>(null)
  const spacerRef = useRef<HTMLDivElement | null>(null)
  // Reserve scroll room after the last section so every nav target can align
  // with the top of the scroll container instead of stopping at max scroll.
  useEffect(() => {
    const body = bodyRef.current
    const content = contentRef.current
    const spacer = spacerRef.current
    if (body === null || content === null || spacer === null) return
    const update = (): void => {
      const last = spacer.previousElementSibling
      if (!(last instanceof HTMLElement)) return
      spacer.style.height = `${String(Math.max(0, body.clientHeight - last.offsetHeight - 24))}px`
    }
    update()
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(update)
    observer?.observe(body)
    observer?.observe(content)
    return () => { observer?.disconnect() }
  }, [])
  // Keep the nav highlight in sync while the reader scrolls manually.
  useEffect(() => {
    const body = bodyRef.current
    const content = contentRef.current
    if (body === null || content === null) return
    const sections = [...content.querySelectorAll('section[id]')]
    const sync = (): void => {
      const top = body.getBoundingClientRect().top + 32
      let current = sections[0]
      for (const section of sections) if (section.getBoundingClientRect().top <= top) current = section
      const id = current?.id.replace('loom-settings-', '')
      if (id !== undefined && id !== '') setActive(id as SectionId)
    }
    sync()
    body.addEventListener('scroll', sync, { passive: true })
    return () => { body.removeEventListener('scroll', sync) }
  }, [])
  const sections: readonly { readonly id: SectionId; readonly label: LoomKey }[] = [
    { id: 'appearance', label: 'settings.appearance' },
    { id: 'interface', label: 'settings.interfaceSection' },
    { id: 'workspace', label: 'settings.workspace' },
    { id: 'devprofiles', label: 'settings.devProfiles' },
    { id: 'devflow', label: 'settings.devFlow' },
    { id: 'extensions', label: 'settings.extensions' },
    { id: 'ouroboros', label: 'settings.ouroboros' },
    { id: 'startup', label: 'settings.startup' },
    { id: 'pinned', label: 'settings.pinned' },
    { id: 'about', label: 'settings.about' },
  ]
  const jump = (id: SectionId): void => {
    setActive(id)
    if (typeof document !== 'undefined') document.getElementById(`loom-settings-${id}`)?.scrollIntoView({ block: 'start' })
  }
  return <main className={classes.root}>
    <header className={classes.header}>
      <div className={classes.headText}>
        <p className={classes.eyebrow}>{t('settings.eyebrow')}</p>
        <h1 className={classes.title}>{t('settings.pageTitle')}</h1>
        <p className={classes.hint}>{t('settings.localOnly')}</p>
      </div>
      <LoomButton variant="ghost" size="sm" icon={<IconChevronLeftOutlineRegular size={12} />} onClick={onBack}>{t('workbench.back')}</LoomButton>
    </header>
    <div ref={bodyRef} className={classes.body}>
      <nav className={classes.nav} aria-label={t('settings.navLabel')}>
        {sections.map(section => <button
          key={section.id}
          type="button"
          aria-current={active === section.id ? 'page' : undefined}
          className={`${classes.navItem} ${active === section.id ? classes.navActive : ''}`}
          onClick={() => jump(section.id)}
        >{t(section.label)}</button>)}
      </nav>
      <div ref={contentRef} className={classes.content}>
        <section id="loom-settings-appearance" className={classes.section} aria-label={t('settings.appearance')}>
          <div className={classes.sectionHead}><h2 className={classes.sectionTitle}>{t('settings.appearance')}</h2><span className={classes.sectionHint}>{t('settings.appearanceHint')}</span></div>
          <div className={classes.themeGrid}>
            {THEME_CARDS.map(theme => {
              const selected = preferences.theme === theme.value
              return <button
                key={theme.value}
                type="button"
                aria-pressed={selected}
                className={`${classes.themeCard} ${selected ? classes.themeActive : ''}`}
                onClick={() => onChange({ ...preferences, theme: theme.value })}
              >
                <ThemePreview theme={theme.value} />
                <span className={classes.cardFoot}>
                  <span className={classes.cardText}><span className={classes.cardName}>{t(theme.label)}</span><span className={classes.cardHint}>{t(theme.hint)}</span></span>
                  {selected && <span aria-hidden className={classes.check}><IconCheckOutlineRegular size={11} /></span>}
                </span>
              </button>
            })}
          </div>
          <div className={classes.panel}>
            <SettingRow divider={false} label={t('theme.auto')} description={t('theme.autoHint')} control={
              <Switch
                checked={preferences.theme === 'auto'}
                onChange={next => onChange({ ...preferences, theme: next ? 'auto' : 'blue' })}
                label={t('theme.auto')}
              />
            } />
          </div>
        </section>
        <section id="loom-settings-interface" className={classes.section} aria-label={t('settings.interfaceSection')}>
          <div className={classes.sectionHead}><h2 className={classes.sectionTitle}>{t('settings.interfaceSection')}</h2><span className={classes.sectionHint}>{t('settings.interfaceHint')}</span></div>
          <div className={classes.panel}>
            <SettingRow divider={false} label={t('settings.density')} description={t('settings.densityHint')} control={
              <LoomSegmented
                ariaLabel={t('settings.density')}
                value={preferences.density}
                options={[{ value: 'comfortable', label: t('settings.densityComfortable') }, { value: 'compact', label: t('settings.densityCompact') }]}
                onChange={value => onChange({ ...preferences, density: value === 'compact' ? 'compact' : 'comfortable' })}
              />
            } />
            <SettingRow label={t('settings.fontSize')} description={t('settings.fontSizeHint')} control={
              <LoomSegmented
                ariaLabel={t('settings.fontSize')}
                value={String(preferences.fontSize)}
                options={FONT_SIZES.map(size => ({ value: String(size), label: String(size) }))}
                onChange={value => onChange({ ...preferences, fontSize: FONT_SIZES.find(size => String(size) === value) ?? 14 })}
              />
            } />
            <SettingRow label={t('settings.reducedMotion')} description={t('settings.reducedMotionHint')} control={
              <Switch checked={preferences.reducedMotion} onChange={next => onChange({ ...preferences, reducedMotion: next })} label={t('settings.reducedMotion')} />
            } />
          </div>
        </section>
        <section id="loom-settings-workspace" className={classes.section} aria-label={t('settings.workspace')}>
          <div className={classes.sectionHead}><h2 className={classes.sectionTitle}>{t('settings.workspace')}</h2><span className={classes.sectionHint}>{t('settings.workspaceHint')}</span></div>
          <div className={classes.panel}>
            <SettingRow divider={false} label={t('settings.sessionLimit')} description={t('settings.sessionLimitHint')} control={
              <SelectField
                label={t('settings.sessionLimit')}
                value={String(preferences.sessionLimit)}
                options={SESSION_LIMITS.map(limit => ({ value: String(limit), label: t('side.sessionLimit').replace('{limit}', String(limit)) }))}
                onChange={value => { onChange({ ...preferences, sessionLimit: Number(value) }) }}
              />
            } />
            <SettingRow label={t('settings.defaultView')} control={
              <SelectField
                label={t('settings.defaultView')}
                value={preferences.view}
                options={[{ value: 'workbench', label: t('workbench') }, { value: 'kanban', label: t('view.kanban') }]}
                onChange={value => { onChange({ ...preferences, view: value === 'kanban' ? 'kanban' : 'workbench' }) }}
              />
            } />
            <SettingRow label={t('settings.kanbanMode')} control={
              <SelectField
                label={t('settings.kanbanMode')}
                value={preferences.kanbanMode}
                options={[{ value: 'grouped', label: t('kb.grouped') }, { value: 'flat', label: t('kb.flat') }]}
                onChange={value => { onChange({ ...preferences, kanbanMode: value === 'flat' ? 'flat' : 'grouped' }) }}
              />
            } />
            <SettingRow label={t('settings.boardView')} description={t('settings.boardViewHint')} control={
              <SelectField
                label={t('settings.boardView')}
                value={preferences.boardView}
                options={[{ value: 'kanban', label: t('view.kanban') }, { value: 'list', label: t('view.list') }]}
                onChange={value => { onChange({ ...preferences, boardView: value === 'list' ? 'list' : 'kanban' }) }}
              />
            } />
            <SettingRow label={t('settings.wipLimit')} description={t('settings.wipLimitHint')} control={
              <SelectField
                label={t('settings.wipLimit')}
                value={String(preferences.wipLimit)}
                options={WIP_LIMITS.map(limit => ({ value: String(limit), label: String(limit) }))}
                onChange={value => { onChange({ ...preferences, wipLimit: Number(value) }) }}
              />
            } />
            <SettingRow label={t('settings.contextOpen')} control={<Switch checked={preferences.contextOpen} onChange={next => onChange({ ...preferences, contextOpen: next })} label={t('settings.contextOpen')} />} />
          </div>
        </section>
        <section id="loom-settings-devprofiles" className={classes.section} aria-label={t('settings.devProfiles')}>
          <div className={classes.sectionHead}><h2 className={classes.sectionTitle}>{t('settings.devProfiles')}</h2><span className={classes.sectionHint}>{t('settings.devProfilesHint')}</span></div>
          <LoomDevProfilesSection
            t={t}
            devFlow={devFlow}
            projects={projects}
            extensionCatalog={extensionCatalog}
            listExtensions={listExtensions}
          />
        </section>
        <section id="loom-settings-devflow" className={classes.section} aria-label={t('settings.devFlow')}>
          <div className={classes.sectionHead}><h2 className={classes.sectionTitle}>{t('settings.devFlow')}</h2><span className={classes.sectionHint}>{t('settings.devFlowHint')}</span></div>
          <LoomDevFlowSection
            t={t}
            preferences={preferences}
            onChange={onChange}
            devFlow={devFlow}
            extensionCatalog={extensionCatalog}
            listExtensions={listExtensions}
          />
        </section>
        <section id="loom-settings-extensions" className={classes.section} aria-label={t('settings.extensions')}>
          <div className={classes.sectionHead}><h2 className={classes.sectionTitle}>{t('settings.extensions')}</h2><span className={classes.sectionHint}>{t('settings.extensionsHint')}</span></div>
          <LoomExtensionsSection
            t={t}
            catalog={extensionCatalog}
            listExtensions={listExtensions}
            setExtensionEnabled={setExtensionEnabled}
            onChanged={onCatalogChanged}
          />
        </section>
        <section id="loom-settings-ouroboros" className={classes.section} aria-label={t('settings.ouroboros')}>
          <div className={classes.sectionHead}><h2 className={classes.sectionTitle}>{t('settings.ouroboros')}</h2><span className={classes.sectionHint}>{t('settings.ouroborosHint')}</span></div>
          <LoomOuroborosSection t={t} load={ouroborosConfig} save={updateOuroborosConfig} loadInventory={ouroborosInventory} createEnvironment={ouroborosCreateEnvironment} />
        </section>
        <section id="loom-settings-startup" className={classes.section} aria-label={t('settings.startup')}>
          <div className={classes.sectionHead}><h2 className={classes.sectionTitle}>{t('settings.startup')}</h2><span className={classes.sectionHint}>{t('settings.startupHint')}</span></div>
          <div className={classes.panel}>
            <SettingRow divider={false} label={t('settings.openOnLoad')} control={<Switch checked={preferences.openOnLoad} onChange={next => onChange({ ...preferences, openOnLoad: next })} label={t('settings.openOnLoad')} />} />
            <SettingRow label={t('settings.collapseSidebar')} control={<Switch checked={preferences.collapseSidebar} onChange={next => onChange({ ...preferences, collapseSidebar: next })} label={t('settings.collapseSidebar')} />} />
            <SettingRow label={t('settings.autoCollapseSidebar')} description={t('settings.autoCollapseSidebarHint')} control={<Switch checked={preferences.autoCollapseSidebar} onChange={next => onChange({ ...preferences, autoCollapseSidebar: next })} label={t('settings.autoCollapseSidebar')} />} />
          </div>
        </section>
        <section id="loom-settings-pinned" className={classes.section} aria-label={t('settings.pinned')}>
          <div className={classes.sectionHead}><h2 className={classes.sectionTitle}>{t('settings.pinned')}</h2></div>
          <div className={classes.panel}>
            {pinned.length === 0
              ? <p className={classes.empty}>{t('settings.noPins')}</p>
              : pinned.map(project => <div key={project.id} className={classes.pinnedRow}>
                <span className={classes.pinnedName}>{project.config.name}</span>
                <LoomButton variant="ghost" size="sm" onClick={() => onUnpin(project.id)}>{t('settings.unpin')}</LoomButton>
              </div>)}
          </div>
        </section>
        <section id="loom-settings-about" className={classes.section} aria-label={t('settings.about')}>
          <div className={classes.sectionHead}><h2 className={classes.sectionTitle}>{t('settings.about')}</h2><span className={classes.sectionHint}>{t('settings.aboutHint')}</span></div>
          <div className={classes.panel}>
            <LoomUpdateSection t={t} />
          </div>
        </section>
        <div ref={spacerRef} aria-hidden className={classes.spacer} />
      </div>
    </div>
  </main>
}
