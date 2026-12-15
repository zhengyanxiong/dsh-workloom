# Changelog

All notable changes to `dsh-workloom` are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project
follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html). Catalog
format changes that need a manual migration are documented in the release that
introduces them. Releases start at 0.1.8 in this repository.

## [1.0.1] - 2026-12-15

### Added

- The bottom panel's `阶段` tab carries a warning badge while the current task
  has a stage awaiting a human decision, so the pending approval stays visible
  when the pane is collapsed.

### Fixed

- macOS desktop: the Loom panel owns the window drag over the shell's top
  clearance band again, so dragging the empty strip above the top bar moves the
  window while the shell's leading controls and the top bar stay clickable.
- The bottom dock's `全屏` (expanded Diff) covers the Loom panel again: the
  overlay rendered inside the dock, and the dock's own `position: relative`
  trapped it in the dock's box, so expanding changed nothing.
- Stage activity lists the newest event first and draws its connector per row,
  so a long, scrolled timeline no longer shows a broken rail or cuts the line
  behind the highlighted row.
- Activity timestamps share one Loom format: a local clock while an entry is
  recent and the full `YYYY-MM-DD HH:MM:SS` stamp once it is older than two
  days. The activity columns widened to keep the long stamp on one line.
- Stage runs: rejecting a review closes that run before the rework opens the
  next iteration, so the run history no longer shows two runs awaiting a
  decision for one stage.
- Stage pane: explicit grid rows keep the run history below the stage rail and
  let the activity column span the full height. A short bottom pane used to
  collapse the rail and overlap the run history.

## [1.0.0] - 2026-12-13

### Added

- Dev-flow presets now carry the DSH standard agent capabilities: background
  jobs, web search/fetch, goals, plan mode, and subagent/workflow delegation.

- Reusable development profiles (`Settings → 开发规范`). A profile owns one
  contract per stage: goal, how-to, done criteria, output sections, reviewer
  checks, required inputs, project commands, a real-Ouroboros-run requirement,
  references and examples. Two profiles ship: `builtin-default` (generated from the stage
  playbook defaults) and `backend-standard` (the fuller requirement, design, code
  and real-test contract). User profiles live in
  `<DSH_HOME>/loom/dev-profiles.json` (mode `0600`) with revision locking, a
  20-entry history, restore and usage counts.
- Project bindings reference profiles in priority order, support project
  overrides and resolve them per rule. A more specific layer wins; within a scope
  the newest edit wins; a newer broader edit becomes a user-decided conflict that
  blocks new task creation until resolved.
- Tasks freeze the resolved policy at creation. Stage briefs and reviewer checks
  read only that snapshot, so later profile edits never rewrite an in-flight task.
- Stage briefs are budgeted: only the current stage is injected, capped at
  12,000 characters, dropping examples, references, then instructions before the
  hard cap. The profile editor shows the rendered brief and its size.
- Stage runs: every execution of a stage records an iteration, session, attempt,
  policy revision, artifact ids and check outcome. Retrying a stage appends a new
  run; the task stage pane shows the current run and the run history.
- Legacy global stage playbooks are imported once into the `legacy-custom`
  shared profile and remain the implicit binding for unbound projects.
- Code stage evidence: `commands.lint/typecheck/test` now really run in the task
  workspace through the Host's sandboxed shell executor, with a 120s
  per-command and 300s total budget; failures carry the exit code and output
  tail, and missing shell/workspace degrades to human review.
- Test stage evidence: `requireRealRun` now queries Ouroboros for the run id in
  the report section and requires a real `passed` run; failed, running, missing
  or unreachable runs are reported instead of trusting the text.
- Stage checks now receive the task's resolved policy through the extension
  host; previously they silently fell back to the shipped built-in sections.
- The project binding tab is an overview: every project shows its referenced
  profiles, conflicts, override count and revision, with explicit edit and
  unbind actions. Unbinding deletes the stored binding so the project falls back
  to the default.
- Starting a task no longer sends the stage brief behind the user's back: the
  attempt starts, the Session attaches quietly, and the composer is pre-filled
  with the task description plus the current stage brief so it can be extended
  before the Agent runs. `attachSession` accepts `quiet` to record an attachment
  without prompting, and the new `stageBrief` Remote returns the text that would
  be injected.
- The bottom stage pane attributes every activity row to its stage, shows the
  approval basis (checklist and submitted artifact) while a gate waits, and the
  "awaiting you" marker scrolls the task detail to the gate card.
- A turn that ends on the model context window raises `loom/session-warning`;
  the Loom client reports it with the recovery path instead of leaving the user
  at a dead end.
- Every `dev-flow-*` preset now mounts the context-compaction group
  (`compaction-basic`, `command-compact`, `tool-result-pruner`) in its own
  isolated scope. `dsh-web-app` disables the host-plane rows and leaves
  compaction to presets, so dev-flow agents previously had no automatic
  condensation, no overflow recovery and no `/compact` — a long stage could
  exhaust the model window with no warning.

- Built-in design, code, test, accept and delivery stage extensions with shared
  `submit`/`list`/`check` APIs; the check contract now comes from the resolved
  project policy. The test stage reuses the Ouroboros capability.
- The `dev-flow-standard` task default now declares all six stages, and the
  stage author skill documents each stage's required sections and APIs.
- Stage nodes expose a hover/focus card with the current status, gate checks and
  latest artifact.
- The task form's advanced flow editor uses ordered stage cards with move,
  remove and gate toggles.
- Stage checks now require concrete evidence: code file/command, test run id or
  report link, acceptance matrix/blockers, and delivery CI status.
- Stage playbooks add a maintained per-stage goal, how-to, additional done
  criteria and output descriptions. Six shipped defaults cover requirement
  through delivery. The old global overrides moved to the `legacy-custom`
  development profile.
- The Host injects the effective stage policy as the Agent's stage instruction
  when a Session joins a running stage and when a human gate advances, retries,
  falls back or resumes.
- The Dev-flow overview marks a variant with an amber "extensions off" badge
  when any stage in that variant's bound flow uses a disabled extension; the
  orchestration tab lists the affected stage ids.
- Settings gains a two-level Dev-flow section: full-width variant cards open a
  detail page with a back action and two tabs. The role tab edits prefix,
  suffix, complete and runtime context with revision locking and a 20-entry
  timeline with restore. The orchestration tab edits that variant's own stage
  order and gates, stored per preset in the browser. New tasks use the default
  variant's flow.
- Preset persona writes go through DSH's `configEditor.edit()`; Workloom keeps
  the atomic write, HMR reconciliation and failure rollback in the Host and
  stores revision snapshots in `<DSH_HOME>/loom/devflow-revisions.json`.
- `dev-flow-backend` and `dev-flow-frontend` variants ship beside the standard
  preset, with distinct personas and the same tools and skills.
- Dev-flow stage model: tasks may declare `flow.stages`, carry a seven-state
  `flowState`, and store Host-owned `artifacts`. A new `stageAction` Remote
  approves, rejects, retries, falls back, takes over and resumes the current
  stage.
- Extensions may declare a static `gateChecks` checklist; `LoomExtensionInfo`
  exposes it and the stage machine resolves flow overrides over the extension
  default.
- Controlled API handlers receive Host-owned artifact services. `submit` text
  is deduplicated by content, bounded by `STAGE_ARTIFACT_MAX_CHARS`, and guarded
  by an `expectedUpdatedAt` optimistic lock.
- Dev-flow is built in: the `requirement` stage, the `dev-flow-standard`
  preset, the `requirement-author` skill and the Ouroboros test stage (Host API
  plus Tests tab) ship with this package. The isolated `devflow-smoke` harness
  installs only `dsh-workloom` and verifies the full stage loop on port 3091.
- Stage artifacts now have a Host-written Markdown copy under
  `<DSH_HOME>/loom/artifacts/<task>/<stage>/<artifact>.md`; startup backfills
  paths for artifacts recorded before files existed.
- Settings gains an Ouroboros section for the base URL, environment, user,
  password and timeout. The password is write-only, stored in an owner-only
  file beside the catalog, and falls back to `OURO_MASTER_PASSWORD`.

### Changed

- Upgrade to DeepSeek Harness `0.3.0-rc.1`: React 19 and Node.js 24.22.3 baselines,
  Session data/store and `desktopFiles` Remote APIs, `ui-session-status` for
  `useSessionStatus`, `/client` specifiers for the dynamic UI packages, and regenerated
  Typert declarations with their declaration map.
- `prepack` and `install-local` regenerate the Typert declarations before building,
  so a packed bundle carries every exported artifact.
- Published packages now ship compiled output only: `files` covers `lib/`,
  `./types` and `./extensions` resolve compiled declarations, and PR CI uploads
  the `dsh-workloom-tarball` artifact for installation.
- The workbench tab order is Overview, Board, Projects, Tasks, Sessions; dock
  splitters tint only their own pane and follow the pointer with a directional chevron,
  then animate shut; Settings sections no longer repeat
  their page title; About flags major upgrades whose DSH range the runtime misses;
  the top bar restores the Desktop window drag region.
- Stage checks now read the resolved project policy: required output sections come
  from the stage policy, while content-evidence patterns stay code-owned. The
  hardcoded per-stage section lists and `requirement-parse` are gone.
- `LoomExtensionInfo` no longer returns `gateChecks`; the reviewer checklist is
  project-policy data, not extension metadata.
- The Settings dev-flow page no longer links to a global stage-playbook editor;
  stage contracts are edited inside a development profile.
- Stage summaries in the task pane show the current run number and policy
  revision.
- A flow task whose current stage waits for a human now presents the `review`
  business status in the task header, sidebar, project table and version graph.
  The catalog status still stays `running`, so approval routing is unchanged.
- Output sections in the profile editor label the section title, the section
  brief and the required flag separately, and the hint states that a required
  section is enforced by the stage check.
- Project commands are edited only on the code stage and the Ouroboros opt-in
  only on the test stage, which are the stages whose checks consume them; the
  commands hint states the real execution budget. Stage briefs include project
  commands only for the code stage, so no stage promises commands nothing runs.
- Native form controls follow the Loom appearance through `color-scheme`; a dark
  DSH page under a light Loom no longer renders checkboxes as black squares.
- Registered extensions activate at registration, so Settings and the task
  extension list report their methods and capabilities immediately instead of
  showing every built-in as "not activated yet" until a Session happens to call
  one. The inactive state now means the Host failed to instantiate it, and a
  later policy resolution retries.
- A controlled API may declare a one-line `summary`; the extension inventory
  renders it under each method id, and capability kinds read as localizable
  words (`Controlled API · …`) instead of raw discriminators. Every built-in
  stage and Ouroboros method now carries copy.
- The task extension section states that its switches apply to that task only
  and never change the global setting; the previous "task setting overrides
  global" wording read as if it rewrote the global switch.
- `loom_list_extensions` gives the Agent the registered extension ids, method
  ids and one-line summaries at runtime, so it no longer has to read the
  Workloom source to discover an extension API. `loom_call_extension` points at
  it in its description.
- The stage skill documents the exact payloads for `<stage>.submit/list/check`
  and every Ouroboros method, and states that `create-run` starts a case that
  already exists in Ouroboros and that `test.check` verifies the last `run_...`
  id in `## 报告`. The shipped test-stage instructions name the methods too.
- Ouroboros case authoring closes inside Loom: `list-environments`,
  `list-modules`, `lint-case` and `create-case` are controlled APIs, so an Agent
  no longer needs the Master CLI or the Workloom source. `create-case` refuses
  YAML whose `project:` differs from the requested project — a case for
  `auth_service` was silently landing under `default` because only the YAML
  field decides the project.
- A run's environment is resolved per project instead of from the single
  configured `envId`: `create-run` reads the case's project, picks that project's
  environment (the configured one when it belongs there, otherwise the only
  one), and requires an explicit `envId` when the project has several. A project
  with no environment fails with that reason instead of running in the default
  project's environment.
- Ouroboros project and environment inventory: `list-projects` is a controlled
  API, and `Settings → Ouroboros` lists every Master project with its
  environments, marking a project that has none as unable to run its cases. This
  is the user-facing prompt the run error alone could not give.
- The Ouroboros section is connection-only: the environment-ID field, the
  per-project environment list and the create-environment button are gone,
  because a run resolves its environment from the case's own project. The stored
  `envId` stays in the file for compatibility but no longer influences a run; a
  project with several environments requires an explicit `envId`.
- `ouroboros.create-environment` remains as a controlled API for an Agent whose
  project has no environment yet, so a run can still be made possible from
  inside a task.
- Completing a task releases its Sessions' execution rights: approving the final
  gate or a human `transitionTask` to `completed` drops the workspace owner and
  any queued entry, so a finished task cannot hold a workspace no one will
  write. The release is audited as `execution.released`.

- Dev-flow is a built-in Workloom capability rather than an optional profile
  bundle. The requirement/preset packages and the Ouroboros test stage moved
  into this package; the dev-flow repository is archived and needs no install.
- `loom_request_review` notifies the stage machine after recording its evidence;
  a human gate moves the task to `awaiting_review` and a rejection enqueues the
  feedback draft into the bound Session.
- `initialFlowState` keeps every stage pending until the first attempt starts;
  `startFlowState` enters stage one.
- A flow task's decision area is now the current stage review only; the generic
  acceptance form remains for tasks without a flow.
- The task form separates the Agent preset from the development-flow choice and
  describes the two flow options as cards instead of variant chips.
- Artifact content renders as Markdown, shows its on-disk path and opens the
  workspace comparison in the right-side preview; a cleaned workspace hides
  the Diff action. Task-detail sections are collapsible.
- The right-side workspace Diff opens in a 680px rail and uses a side-by-side
  tree/hunks layout; dragging the rail below 620px switches it to the stacked
  layout. The task summary stays pinned while the context aside scrolls, and
  each numbered task-detail section header sticks while that section scrolls.
- Manual review requests stay disabled while the bound Agent Session is running
  or before a stage artifact exists.
- The profile library re-reads profiles when the library tab is shown and after
  a binding is saved or removed, so usage counts no longer stay at zero right
  after binding.


### Added

- Optional extensions: a business capability ships as a separate bundle that
  declares methods, registers views and is enabled per task or per catalog. The
  task setting wins over the global switch, and a disabled or unbound extension
  renders an explicit placeholder. Hosts call it through
  `dsh-workloom/extensions`; Agent Sessions reach the same boundary through the
  `loom_call_extension` tool.
- Extension-provided views render inside the task workbench, so a bundle can
  add its own page (a Tests tab, for example) without changing Workloom.

### Changed

- README documents the platform with a four-view diagram and keeps the
  extension contract in its own section instead of the feature list.
- Generated Typert artifacts (`lib/typert.*`) are no longer committed;
  `pnpm run generate` writes them from a Harness protocol checkout, and CI runs
  that step before typechecking.
- Cleaning a direct workspace no longer copies its `.loomtmp`: cleanup keeps
  the files on disk, so the archive was a second full copy. A managed or linked
  cleanup that destroys its root still archives, and the cleaned record is kept
  while it owns that archive (an explicit delete-files action does not archive).
- Scratch archives are fingerprinted before copying. An unchanged `.loomtmp`
  reuses its existing archive instead of writing another full copy, and file
  copies run in parallel instead of one sequential `fs.cp` pass.
- The cleanup dialog shows archived-file progress (`done / total`) while a
  scratch archive is being written.

### Removed

- The superseded `assets/architecture.html` and `assets/architecture.svg`;
  `assets/workloom-arch-layers.drawio` and its PNG describe the platform now.

### Fixed

- Extension toggles now re-read the catalog as soon as the write succeeds, so
  the dev-flow preset warning badges update immediately instead of waiting for
  the next snapshot poll or a page refresh.
- Turning an extension off now fails a running stage that depends on it with an
  `extension_disabled` failure instead of leaving the Task waiting for a call
  that can never succeed. Re-enabling and retrying resumes the stage; pending
  and awaiting-review stages are left untouched, and a task-level override can
  keep one Task running.
- The Ouroboros Tests tab now keeps `externalRef` and `triggeredBy` when it
  decodes run summaries, so runs started for the task no longer render as
  "unattributed" even though the task filter lists them.
- The built-in dev-flow preset now supplies the required `tool-fs-search` and
  `tool-todo` composition fields, so a real Agent Session can mount it.
- A flow task keeps its `running` status when `loom_request_review` records a
  stage gate; only non-flow tasks use the legacy running→review transition.
- Approving a stage now sends the next-stage instruction through the native
  Session controller, which resumes an idle persisted Session before admitting
  the prompt; the Agent continues without a manual "continue" message.
- A direct workspace whose Lock commit is absent now falls back to the empty
  tree, so work the Agent already committed still appears in the Diff instead
  of only untracked leftovers. Editor swap and `.DS_Store` files are ignored.
- Automatic workspace repository directories no longer have extra subproject prefixes when they should not. Repositories sit at the root level when `subProjectId` is `default` or undefined, and only use subproject directories for a real subproject.
- The Session header's "Task details" button now opens the task workbench from
  the Sessions tab instead of only closing the session panel and returning to
  the session list.
- Archive directories that no catalog record references are reclaimed during
  cleanup, so failed pre-0.3.6 attempts stop consuming hundreds of megabytes
  that the UI can neither list nor restore.
- A managed or linked cleanup removes the archived `.loomtmp` after the copy
  succeeds. A non-empty scratch directory no longer makes a linked container
  fail its final `rmdir` and report a partial cleanup.

## [0.3.6] - 2026-11-29

### Added

- The task brief renders as GFM Markdown in the task workbench and the
  New-task confirm step. Board cards and rows show its plain text, and the
  checklist stays the acceptance section.

### Changed

- The panel reads the Host catalog when a Session starts or stops and then
  every 4 s while a turn runs (10 s when idle) instead of every 1.2 s / 5 s.
  Workflow runs are read only while a Session runs, and a hidden tab polls
  nothing; both refresh as soon as the tab is visible again.

### Fixed

- Creating a workspace from the task panel or the version workspace form now
  works on Windows: the client sends the parent directory and name, and the
  Host joins them with its native separator instead of rejecting the mixed
  `/` and `\` path.
- Cleaning up or deleting a workspace whose `.loomtmp` contains files no longer
  fails with `write_failed`; the scratch archive is persisted on the workspace
  record, so the project page can list and restore it.
- An expanded file or turn preview and the expanded bottom Diff fill the Loom
  panel instead of the whole window, so the native DSH sidebar and conversation
  frame stay visible.
- Native tooltip, toast, overlay, toolbar and menu-icon tokens resolve to the
  host's own light and dark values again instead of being inverted by Loom.

## [0.3.5] - 2026-11-15

### Added

- A project page now lists workspaces from every version with branch, actual
  HEAD, uncommitted, unpushed and ownership facts.
- Reused directories check out the adopting version's selected branch, record
  the actual HEAD and mark a divergence from the Lock baseline.
- Every workspace gets a `.loomtmp` scratch directory that local Git excludes
  without editing tracked `.gitignore` files; the Agent prompt points temporary
  files there.
- The bottom panel's Run graph recursively shows the active task's Sessions,
  workflow runs, phases, descendant subagents and each Session's background
  jobs, with animated running status and Session navigation.
- Cleaning up or deleting a workspace archives its `.loomtmp` under the Loom
  artifacts directory before the root can be removed, and the project page can
  list, open and restore those archives.
- The execution panel offers an explicit checkpoint with per-file selection;
  starting a task or forking still never commits automatically.

### Fixed

- Starting a task or forking a Session no longer commits the workspace
  automatically. Uncommitted work stays untouched and a dirty workspace is
  refused by the Host's existing precondition.
- Switching Sessions in the sidebar or creating a temporary Session now aligns
  the topbar's project and version, including temporary and unbound Sessions.
- Pinned projects have an independent dropdown for versions and tasks with
  their own open, new version, edit, delete and unpin actions; expanding or
  selecting a pinned version never drives the lower project tree.

## [0.3.4] - 2026-11-12

### Added

- Text size adds a 16px step alongside 13–15px.
- Task execution controls now use a theme-aware primary, neutral and
  destructive action hierarchy instead of identical outline buttons.
- Kanban columns and cards use distinct business-status accents in every
  theme, with card entrance, hover lift, drag-target pulse and running-card
  motion; the reduced-motion preference still disables them.

### Fixed

- Appearance preview cards now keep their own palette when another theme is
  selected, so the Blue preview no longer turns dark with the Dark theme.
- The native primary action keeps the solid accent fill across Loom themes, so
  the Session send button stays prominent instead of fading into the composer
  surface.
- Text size now scales every Workloom text role except headings: body, compact,
  description, labels, micro text and mono metadata, plus embedded Session
  content.

## [0.3.3] - 2026-11-11

### Added

- Turn reviews can hide and restore their changed-file list to focus on the
  selected diff, and the review can expand into fullscreen.
- The Workloom left sidebar is now resizable by dragging its splitter (or with
  the arrow keys), with the width remembered across sessions; long project and
  version names expose their full text through a row tooltip and the wider tree
  column. The splitter hides on narrow layouts, where the sidebar becomes an
  overlay.

### Fixed

- Closing a turn review or changing tasks now leaves fullscreen mode, restores
  the aside resize handle, and prevents the next review from inheriting stale
  fullscreen state.
- The update check now offers a stable release when the running bundle uses the
  same-numbered prerelease version, without treating hyphens in build metadata
  as a prerelease.
- Menus, modals and notices portalled outside the Loom root now carry the Loom
  theme themselves: the panel mirrors its resolved palette onto
  `body[data-theme]`, and every portalled surface gets the same alias bridge
  and token classes instead of falling back to host aliases.
- Explicit Loom dark and light themes now synchronize DSH chrome to the same
  palette, including when the host chrome initializes after the Loom panel.
- Sidebar and aside resizing now remains effective at medium desktop widths
  instead of being overridden by legacy fixed-width and maximum-width rules.

## [0.3.2] - 2026-11-10

### Added

- Settings now carry an About & updates section: the panel shows the plugin
  version compiled into the bundle, checks the npm registry on demand, and for a
  newer release shows a copyable `dsh plugin add` command that upgrades the
  profile in place instead of requiring an uninstall first.
- The temporary-Session dialog is reworked for scanning: the independent folder
  stays the primary action, workspace rows are compact (name, project/version
  chips, execution/queue and cleanup badges, one-line path in a scrollable
  list), and the long owner/cleanup details appear only for the selected
  workspace.

### Fixed

- The Loom full-bleed layout now reserves the desktop window chrome: on macOS
  panels pad by the shell clearance so content never sits under the hidden
  titlebar, and the full-bleed root is offset below the Windows caption row and
  the macOS traffic lights, so the Loom topbar no longer covers the native app
  menu, window controls or the shell's leading buttons.

- Loom dark theme now bridges DSH composer, inline-code and elevation tokens, and scopes native Markdown code colors to the Loom surface so dark Sessions no longer show white input cards or code pills.

### Changed

- The client shell was split into focused `useLoom*` hooks: catalog loading, workspace actions, execution ownership, selection, tree state, Session rows, layout sizing and chrome state. `LoomPanel` is roughly 40% smaller and no longer owns those mutations directly.
- Shell controls now reach DSH UI primitives through `src/client/ui/primitives.ts` instead of importing the DSH package directly.

## [0.3.1] - 2026-11-09

### Added

- Session archive and restore for every Loom Session list: rows hide by default
  once archived, a per-list toggle reveals them with their count, and archiving
  a running Session asks before stopping its work. Execution owners and queued
  Sessions must release access first.
- Version editing can reuse a finished direct workspace: an idle, clean
  workspace from another version of the same project is retired and re-bound to
  the edited version and its Lock, without copying directories. The new-version
  wizard offers the same reuse: it creates the version, generates its Lock,
  binds the workspace, and rolls the version back if a step fails. A cleaned
  direct workspace keeps its directory, so it can be re-bound too, and the
  candidate list follows the sub-projects selected in the wizard instead of the
  whole project. A linked directory that this project already registered is
  adopted the same way instead of failing the one-record-per-directory rule.
- Loom Sessions waiting for an approval keep a title badge and raise a system
  notification; clicking the notification returns to the blocked Session.
- Reading version branches lists local and remote tracking branches without
  waiting for the network: the Host refreshes the default remote in the
  background, the picker quietly re-reads once it finishes, and Lock resolution
  fetches the chosen branch (or the branch a remote-tracking ref names) so a
  stale local clone cannot pin an old commit.

### Fixed

- The Kanban board orders columns as pending, running, in review, completed,
  failed instead of showing running before pending.
- A new task is bound to the version's first ready workspace by default,
  including when that workspace list arrives after the dialog opened; the
  workspace control no longer defaults to creating or locating one.
- The task dialog names the target project and version, and an empty workspace
  list now says whether the version binds nothing or which bound workspaces are
  still preparing, failed or cleaned, with a refresh action.
- The version wizard refuses to advance to the preview until its workspace
  draft exists; it previously showed a required hint but still created a version
  with no place to run tasks.
- In a linked version workspace, leaving a repository directory empty or as `.`
  now means the workspace root is that repository, which is the usual
  single-repository layout.
- The reuse section names the existing workspaces it cannot offer yet and why
  (a Session holds execution, or a running/under-review task uses them), so a
  disabled reuse button is actionable instead of silent.
- Reusing an already cleaned direct workspace no longer re-runs the active-record
  checks: the record is re-registered as-is instead of failing with an
  uncommitted-changes error and rolling the half-created version back.
- Starting a round now verifies that the workspace maps every repository the
  task needs: a managed workspace materializes the worktrees it was missing,
  while a direct or linked workspace refuses with the repository names instead
  of letting an Agent write a new repository's files into a sibling checkout. A
  task module from a repository the version Lock never resolved reports that the
  version Lock must advance first.

## [0.3.0] - 2026-11-08

### Added

- A reworked workbench shell: Overview, Kanban, task document, native Session,
  project and Settings routes, plus four themes (Paper, White, Blue, Dark) with
  a Follow DSH mode, density, body-size and reduced-motion controls.
- Project pages, version details and version context with Lock history, task
  occupancy and session round cards.
- Task workspace selection can reuse a ready workspace, create a managed
  worktree with editable branch prefix/name, or register an existing directory
  as a direct workspace without copying files.
- Per-task Agent preset overrides that survive the Remote boundary and apply to
  Sessions created for that task.
- The bottom session dock is bound to the active task and supports releasing
  execution, joining the wait queue, leaving it and acquiring access inline.
- Lock repository commit timestamps, including startup backfill for catalogs
  created before the field existed.
- Ctrl/Cmd+K command palette, project/session summaries and README screenshots.

### Changed

- The Host, domain, platform and client layers are split into modules; the
  shell state, forms, sidebar, route content and feature domains no longer live
  in one `LoomPanel`.
- Workspace branch names are sanitized to valid ASCII Git names derived from the
  workspace label.
- On compact widths the context rail, its resizer and its top-bar toggle are
  hidden so the main column stays readable.
- Generated Typert schemas carry workspace selection, Agent preset and commit
  timestamp fields across the Remote boundary.

### Fixed

- Creating a task no longer loses the selected workspace when the task record or
  snapshot arrives asynchronously; the start form adopts the task workspace.
- Cleaning a workspace after its Lock baseline advanced no longer reports old
  baseline commits as unpushed or uncommitted workspace changes.
- Unicode workspace names no longer produce invalid Git branches or a misleading
  “existing code directory is invalid” error.
- The Paper-theme context rail uses the same side-panel surface as the left
  sidebar, and version baselines show the pinned commit time.
- Workspace creation and directory registration no longer reset the open task
  form when the catalog snapshot refreshes.

## [0.2.1] - 2026-11-02

### Added

- Excel workbook preview in the file aside: reads real `.xlsx` bytes, switches
  between worksheets, preserves Chinese text and numeric amounts, and renders
  cached formula values instead of formula text.
- One native split open control for file previews and workspace folders: the
  default application opens from the main button and the menu lists registered
  handlers with icons plus "Show in folder".
- Workspace open menu now merges Windows file handlers discovered from a real
  workspace probe file, so WSL installations expose IntelliJ IDEA, PyCharm,
  DataGrip and Visual Studio Code alongside the directory catalog.
- Right-click-free version and task actions on hover in the project tree:
  version edit/new task/delete and task edit/delete.

### Changed

- Workloom follows the selected DSH light/dark theme through
  `body[data-ds-dark-theme]` instead of the operating-system color scheme.
- The settings modal and New menu were rebuilt with grouped cards, custom
  selects, switches and clearer disabled states.
- The left project sidebar and its pinned/project/session sections can be
  collapsed independently; the new-header button hides the complete sidebar.
- File previews now use the shared split open control instead of three separate
  text actions.
- Version detail actions share one baseline, and the Lock button no longer
  offsets itself from Edit version and New task.
- Workspace open requests report a visible failure or success notice instead of
  silently disappearing.

### Fixed

- WSL Windows file-association queries submit a compressed encoded PowerShell
  command because Windows PowerShell cannot read Linux `-File` temp paths.
- Selecting a workspace application updates the split button immediately,
  including when browser storage is unavailable.

## [0.2.0] - 2026-11-01

Workloom V2: versions own Locks and workspaces, tasks only select a workspace,
and execution rights belong to a Session instead of a turn.

### Added

- V2 data model: projects contain sub-projects; versions carry per-repository
  targets and immutable Lock entries; workspaces belong to a version and are
  either created automatically on branches or linked from existing directories.
- Version creation wizard (name, sub-project refs, workspace, preview) with a
  Lock preview, and a task form that selects one ready workspace instead of
  creating one.
- Workspace lifecycle with preparation status and retry, cleanup that only
  unregisters direct and linked directories, and automatic layout under
  `<subProjectSlug>/<repoPath>`.
- Per-workspace execution gate: FIFO queue, owner card, takeover, and
  session-scoped queue actions (select, continue, leave, reorder).
- Agent takeover through the native approval prompt (`loom_request_takeover`):
  the human confirms before the previous owner is stopped.
- Task workbench session view: sessions grouped by task with owner, queue,
  running and fork state, plus session management in the task detail.
- Execution activity card: an ECG-shaped trace of the owner Session's read and
  write token rates, where the beat height and rhythm follow those rates.
- Settings: two startup switches ("open Workloom after DSH loads", "collapse
  the native left sidebar on load"); the project tree now starts collapsed.

### Changed

- Execution rights are Session-scoped: a Session keeps its workspace across
  turns and gives it back only when the user releases it or the Session is
  disposed; disposing the owner promotes the queue head.
- A running turn claims a free workspace when it starts, and the catalog
  snapshot polls every 1.2s while a bound Session runs (5s otherwise), so the
  owner appears promptly instead of after a poll.
- The activity trace draws only for a real owner, resolves theme tokens on the
  card (including body-declared alias tokens), repaints on palette changes, and
  batches its strokes instead of one per pixel column.
- Task execution shows sessions instead of execution rounds; starting a task
  uses its selected workspace directly.

### Fixed

- The execution gate only gates sessions bound to a task round and honors
  legacy direct workspace status.
- Continuing a session continues the selected task session, not the latest
  bound one.
- Large workspace diffs are read without failing on the child process buffer.
- Deleting a task keeps a workspace that another task still references.
- A catalog write failure names its cause next to the file path.
- Version editing keeps the version targets, failed version creation rolls back
  its Lock and workspaces, and linked workspaces no longer collide on path.
- A Lock stays valid when a version later gains a repository, and workspace
  dirtiness is checked against the working tree rather than the Lock baseline.
- Cleaning a direct or linked workspace only unregisters it and no longer
  requires a clean tree or pushed commits; managed workspaces keep those guards.

### Removed

- Automatic release of execution rights at the end of every Agent turn.
- The numeric token counter and the execution-round history lists in the
  execution card and task detail.

## [0.1.8] - 2026-10-22

### Added

- Native file previews inside the workbench: Markdown, images, code with
  syntax highlighting, open-with/default-app actions and page-level fullscreen.
- Diff tree that reads one directory level at a time and renders inline diffs
  instead of loading every changed file up front.
- A lightweight `workspaceChangeCount` Host remote so the workbench can show
  change counts without loading full diffs.
- Context panel split into the version baseline and the workspace branches, with
  session skills read from the native DSH skill catalog.
- Filterable branch picker with arrow keys, Escape and Enter.
- Host skill-link aggregation under `<root>/.dsh/skills` for direct multi-repo
  workspaces, with cleanup when tasks go away.

### Changed

- The plugin now lives in its own repository and is self-contained: it
  installs, typechecks, tests and builds from its own checkout, with Harness
  packages resolved from npm.
- Git C-quoted paths are decoded before they reach the UI.

### Fixed

- Preview comparisons scroll and wrap correctly in narrow panels.
- The workspace-mode picker highlights the selected mode instead of its
  neighbours.
- A direct workspace stays single-use and only starts from a clean tree.
