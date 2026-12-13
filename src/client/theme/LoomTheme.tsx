/**
 * Inject the design token sheet once for every Loom mount.
 *
 * Theme selection only swaps the `data-theme` attribute on the Loom shell; DSH
 * itself keeps its own theme because the variables are scoped to the Loom tree.
 */
import type { JSX } from 'react'
import { cssText as themeCss } from './tokens.module.css'
import { cssText as bridgeCss } from './LoomTheme.module.css'
import { cssText as topbarCss } from '../shell/LoomTopbar.module.css'
import { cssText as sidebarCss } from '../shell/LoomSidebarParts.module.css'
import { cssText as buttonCss } from '../ui/Button.module.css'
import { cssText as selectCss } from '../ui/Select.module.css'
import { cssText as segmentedCss } from '../ui/Segmented.module.css'
import { cssText as emptyCss } from '../ui/EmptyState.module.css'
import { cssText as shellCss } from '../shell/LoomShell.module.css'
import { cssText as bottomCss } from '../shell/LoomBottomPanel.module.css'
import { cssText as collapseOverlayCss } from '../shell/LoomCollapseOverlay.module.css'
import { cssText as overviewCss } from '../features/overview/LoomOverview.module.css'
import { cssText as projectCss } from '../features/project/LoomProjectPage.module.css'
import { cssText as commandPaletteCss } from '../features/palette/LoomCommandPalette.module.css'
import { cssText as kanbanCss } from '../features/board/LoomKanban.module.css'
import { cssText as boardListCss } from '../features/board/LoomBoardList.module.css'
import { cssText as taskCss } from '../features/task/LoomTaskWorkbench.module.css'
import { cssText as stageStepperCss } from '../features/devflow/StageStepper.module.css'
import { cssText as stageArtifactsCss } from '../features/devflow/StageArtifacts.module.css'
import { cssText as stageGateCss } from '../features/devflow/StageGateCard.module.css'
import { cssText as stageFlowCss } from '../features/devflow/StageFlowPane.module.css'
import { cssText as stageHoverCss } from '../features/devflow/StageHover.module.css'
import { cssText as taskFlowCss } from '../features/devflow/TaskFlowFields.module.css'
import { cssText as devFlowVariantCss } from '../features/devflow/DevFlowVariant.module.css'
import { cssText as devFlowRibbonCss } from '../features/devflow/DevFlowRibbon.module.css'
import { cssText as settingsRowsCss } from '../features/settings/LoomSettings.module.css'
import { cssText as settingsCss } from '../features/settings/LoomSettingsPage.module.css'
import { cssText as settingsUpdateCss } from '../features/settings/LoomUpdateSection.module.css'
import { cssText as settingsOuroborosCss } from '../features/settings/LoomOuroborosSection.module.css'
import { cssText as sessionHeaderCss } from '../features/session/LoomSessionHeader.module.css'
import { cssText as sessionGraphCss } from '../features/session/LoomSessionGraph.module.css'
import { cssText as sessionActivityCss } from '../features/session/LoomSessionActivity.module.css'
import { cssText as runGraphCss } from '../features/session/LoomRunGraph.module.css'
import classes from './LoomTheme.module.css'

/** Class that bridges DSH component aliases onto Loom design tokens. */
export const LOOM_ROOT_CLASS = classes.loomRoot
/**
 * Extra classes for surfaces the primitives portal to `document.body` (menus,
 * modals): the portal leaves the Loom root, so it carries the alias bridge and
 * the scoped token names itself while `body[data-theme]` supplies the palette.
 */
export const LOOM_PORTAL_CLASS = `${LOOM_ROOT_CLASS} loom-root`

/** Global Loom token variables and `.type-*` classes. */
export function LoomThemeStyles(): JSX.Element {
  return <>
    <style data-loom-theme>{themeCss}</style>
    <style data-loom-bridge>{bridgeCss}</style>
    <style data-loom-topbar>{topbarCss}</style>
    <style data-loom-sidebar>{sidebarCss}</style>
    <style data-loom-button>{buttonCss}</style>
    <style data-loom-select>{selectCss}</style>
    <style data-loom-segmented>{segmentedCss}</style>
    <style data-loom-empty>{emptyCss}</style>
    <style data-loom-shell>{shellCss}</style>
    <style data-loom-bottom>{bottomCss}</style>
    <style data-loom-collapse-overlay-style>{collapseOverlayCss}</style>
    <style data-loom-overview>{overviewCss}</style>
    <style data-loom-project>{projectCss}</style>
    <style data-loom-palette>{commandPaletteCss}</style>
    <style data-loom-kanban>{kanbanCss}</style>
    <style data-loom-board-list>{boardListCss}</style>
    <style data-loom-task>{taskCss}</style>
    <style data-loom-stage-stepper>{stageStepperCss}</style>
    <style data-loom-stage-artifacts>{stageArtifactsCss}</style>
    <style data-loom-stage-gate>{stageGateCss}</style>
    <style data-loom-stage-flow>{stageFlowCss}</style>
    <style data-loom-stage-hover>{stageHoverCss}</style>
    <style data-loom-task-flow>{taskFlowCss}</style>
    <style data-loom-devflow-variant>{devFlowVariantCss}</style>
    <style data-loom-devflow-ribbon>{devFlowRibbonCss}</style>
    <style data-loom-settings-rows>{settingsRowsCss}</style>
    <style data-loom-settings>{settingsCss}</style>
    <style data-loom-settings-update>{settingsUpdateCss}</style>
    <style data-loom-settings-ouroboros>{settingsOuroborosCss}</style>
    <style data-loom-session-header>{sessionHeaderCss}</style>
    <style data-loom-session-graph>{sessionGraphCss}</style>
    <style data-loom-session-activity>{sessionActivityCss}</style>
    <style data-loom-run-graph>{runGraphCss}</style>
  </>
}
