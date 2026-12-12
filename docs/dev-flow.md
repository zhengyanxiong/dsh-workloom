# Dev-flow (built in)

Dev-flow is a first-class Workloom capability, not an optional plugin bundle.
The earlier separate dev-flow monorepo is archived; its Git history is retained,
and no dev-flow package needs to be installed.

The next architecture — reusable project dev profiles, stage policies and
StageRun observability — is written down in
[dev-flow-project-profile-design.md](dev-flow-project-profile-design.md). It is a
design draft, not implemented.

## Where the code lives

| Area | Location |
|---|---|
| Requirement stage | `src/host/extensions/requirement.ts` |
| Requirement parse/check | `src/host/extensions/requirement-parse.ts` |
| Additional stages | `src/host/extensions/stages.ts` |
| Shared stage contract | `src/host/extensions/stage-extension.ts` |
| Ouroboros test stage (Host) | `src/host/extensions/ouroboros/` |
| Built-in registration | `src/host/extensions/builtin.ts` |
| Dev-flow UI | `src/client/features/devflow/` |
| Ouroboros Tests tab | `src/client/features/ouroboros/` |
| Stage hover card | `src/client/features/devflow/StageHover.tsx` |
| Preset variants | `presets/dev-flow-standard.patch.yml`, `presets/dev-flow-backend.patch.yml`, `presets/dev-flow-frontend.patch.yml` |
| Persona Host service | `src/host/devflow-config-service.ts` |
| Persona store | `src/host/service/devflow-preset-store.ts` |
| Settings persona UI | `src/client/features/settings/LoomDevFlowSection.tsx` |
| Stage skills | `skills/requirement-author/SKILL.md`, `skills/dev-flow-stage-author/SKILL.md` |

`src/host/service.ts` builds a `FlowHost` through
`src/host/service/flow-host.ts`; that factory creates the extension host,
registers the built-ins and binds the stage runtime in one place. The package's
`dsh.bundle.patch` loads `cordis.patch.yml` plus the three dev-flow preset
variants, so an isolated profile only needs `dsh-workloom`.

## Contracts

- A task declares `flow.stages`; the Host persists `flowState` and `artifacts`.
- Extensions declare `gateChecks`; the stage machine resolves flow overrides over
  the extension default.
- Controlled API handlers receive Host-owned artifact services (`submit`,
  `list`, `read`); artifacts are bounded and use `expectedUpdatedAt` for the
  optimistic lock.
- `stageAction` applies `request_review`, `approve`, `reject`, `retry`,
  `fallback`, `takeover` and `resume`; a rejection writes feedback back to the
  bound Session. Approving a stage sends the next-stage instruction through the
  native Session controller, which resumes an idle persisted Session before
  admitting the prompt; the Agent continues automatically.
- The UI hardcodes the six stage labels because dev-flow is built in; there is no
  "no extensions installed" half-state.

## Artifact storage

Each submitted artifact has two Host-owned copies:

- the bounded text in the catalog (`task.artifacts`, at most 20 entries), used
  by the task page and the approval card;
- a Markdown file under
  `<DSH_HOME>/loom/artifacts/<taskId>/<stageId>/<artifactId>.md` (mode `0600`),
  exposed as `artifact.filePath`.

When a direct workspace does not contain its Lock commit, the Diff compares
against the empty tree so committed task work is still visible; editor swap
files and `.DS_Store` are ignored.

Startup backfills the file and path for artifacts recorded before this storage
existed. A missing or read-only data directory does not block startup; the
catalog copy remains readable.

The task page renders artifact content as Markdown. `查看代码 Diff` opens the
whole-workspace comparison in the right aside (the same `LoomDiff` component as
the bottom panel). The Diff opens in a 680px rail with the file tree beside the
hunks; below 620px it switches to the stacked layout. It is hidden when the
workspace was cleaned. The numbered task-detail sections can be collapsed, and
the task summary stays pinned in the scrolling context aside. Each numbered
task-detail section header also stays at the top while its section scrolls.

## Preset variants and persona

Three variants ship with the package and register in the DSH agent-preset
registry:

| Preset id | Persona focus |
|---|---|
| `dev-flow-standard` | general software-development agent |
| `dev-flow-backend` | API contracts, data invariants and failure modes |
| `dev-flow-frontend` | accessible, responsive UI and visual evidence |

All three compose the same tools and skills; only the persona differs. Project
and task forms already select presets through `agentPreset`, so the variants
need no new selection field.

`Settings → 开发流程` is a two-level page. The overview lists full-width
variant cards and marks the DSH default and the Loom-local "new task default";
selecting a card opens its detail page, which has a back action and two tabs:
**角色** edits the four persona fields (`prefix`, `suffix`, `complete`,
`includeRuntimeContext`), the prompt-policy toggles and the revision timeline;
**编排** edits that variant's own stage order and gates. Persona writes go
through DSH's `configEditor.edit()` into the active profile patch, so the atomic
write, HMR reconciliation and failure rollback stay owned by DSH. Workloom does
not write YAML itself. The orchestration is a browser-local preference stored
per preset id; new tasks use the flow of the default variant.

- Each save carries the revision the page read; a different current revision is
  rejected instead of overwriting another window's edit.
- The Host keeps the last 20 revisions per preset in
  `<DSH_HOME>/loom/devflow-revisions.json` (mode `0600`); restoring one writes
  that persona through the same config-editor path.
- Saving pins the complete current preset composition at the profile layer.
  Later changes to the shipped composition do not merge into an edited preset;
  this is the documented config-editor tradeoff.
- The Loom-local default variant is a browser preference. A new task uses it
  only when the project declares no `agentPreset`; a project preset still wins.

The Loom-local default flow remains a browser preference; the persona is
profile-owned.

## Stage playbooks

Each stage has a maintained playbook: the goal, how-to instructions, additional
done criteria and the output contract. The six shipped defaults live in
`src/host/extensions/stage-playbook-defaults.ts`; user overrides live in
`<DSH_HOME>/loom/stage-playbooks.json` (mode `0600`) with revision locking, a
20-entry history, reset to built-in and restore.

`Settings → 开发流程 → 变体详情 → 编排` adds a **阶段手册** action to every
stage card. The detail page edits the goal, instructions, additional criteria
and output descriptions; built-in gate checks and required output labels stay
code-owned and read-only. Its preview shows the exact stage instruction.

The Host reads the effective playbook when a Session joins a running stage and
when a human gate advances, retries, falls back or resumes, then sends the
formatted stage brief. Existing running stages keep the instruction they already
received; saves apply from the next stage entry.

## Extension availability during a flow

Extension availability is resolved live, not snapshotted at task creation.
Turning an extension off therefore takes effect on the next call:

- the extension host rejects `submit`/`check` with `extension_disabled`;
- a **running** stage whose extension is now disabled is moved to `failed` with
  a structured `extension_disabled` failure, so the review card shows the reason
  and the retry/fallback/takeover actions instead of waiting forever;
- a **pending** future stage is not touched until it starts; entering it while
  disabled fails it immediately;
- an **awaiting_review** stage stays reviewable because its artifact already
  exists; approving into a disabled next stage fails that next stage;
- a task-level `enabled: true` override wins over a catalog-wide disable.

The Dev-flow overview marks a variant with an amber "extensions off" badge when
its bound flow uses a disabled extension, and the orchestration tab names the
affected stages. After re-enabling the extension, retry the failed stage; if the
extension is still disabled, retry fails again with the same reason.

## Workloom Settings

`Settings → Ouroboros` maintains the test extension's base URL, environment,
user, timeout and password. Saving writes `ouroboros.json` beside the catalog
(mode `0600`), re-registers the extension and applies the new provider on the
next call. The password is write-only; the Host only reports whether it is set
and whether it came from the file or `OURO_MASTER_PASSWORD`.

## Verification

```bash
pnpm run typecheck
pnpm test
pnpm run build
pnpm run smoke              # 3090, api-testing fixture + browser
pnpm run devflow:smoke      # 3091/3092, built-in requirement flow + browser
```

The isolated profile uses a fresh `DSH_HOME` and never touches the user's
running instance.

## Versioning

The package version stays at 0.3.6 during the phased dev-flow work. Do not bump
it per phase; release one version after the remaining design-completeness work
is complete.

## Manual verification

The preset/persona path needs the profile config editor, which the base bundle
mounts. On an isolated instance:

1. Open `Settings → 开发流程`; the three variants and the four persona fields
   should load.
2. Edit a persona and save; the revision timeline should gain a row and the
   current persona should show the new revision.
3. Restore the previous row; the persona text should return.
4. Open a task session's `测试` tab; it should list that task's Ouroboros runs
   and render the selected report.

The Tests tab needs a reachable Ouroboros Master and a configured password in
`Settings → Ouroboros`; without either, it renders the provider or credential
error instead of fabricating a run.
