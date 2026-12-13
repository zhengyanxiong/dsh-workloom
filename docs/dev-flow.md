# Dev-flow (built in)

Dev-flow is a first-class Workloom capability, not an optional plugin bundle.
The earlier separate dev-flow monorepo is archived; its Git history is retained,
and no dev-flow package needs to be installed.

Reusable project dev profiles, per-stage policies, policy-driven checks and
StageRun observability are implemented as described in
[dev-flow-project-profile-design.md](dev-flow-project-profile-design.md).

## Where the code lives

| Area | Location |
|---|---|
| Requirement stage | `src/host/extensions/requirement.ts` |
| Additional stages | `src/host/extensions/stages.ts` |
| Shared stage contract | `src/host/extensions/stage-extension.ts` |
| Section evidence registry | `src/host/extensions/section-evidence.ts` |
| Shipped profiles | `src/host/extensions/stage-policy-defaults.ts`, `src/host/extensions/backend-standard-profile.ts` |
| Policy merge and conflicts | `src/shared/dev-policy.ts` |
| Stage prompt budget | `src/shared/dev-profile-prompt.ts` |
| Profile repository | `src/host/service/dev-profile-store.ts` |
| Profile Remote | `src/host/dev-profile-service.ts` |
| Profile Settings UI | `src/client/features/settings/LoomDevProfilesSection.tsx` |
| Stage run recording | `src/domain/stage-run.ts` |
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
- Each task freezes a resolved `devPolicy` snapshot at creation. The stage machine
  reads reviewer checks and output sections from that snapshot, never from an
  extension-declared checklist.
- Extensions only expose `<stage>.submit`, `<stage>.list` and `<stage>.check`. A
  check validates the artifact against the outputs of the active stage policy and
  the code-owned evidence registry.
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
- `gateChecks` is no longer part of `LoomExtensionInfo`; `Settings → 扩展` only owns
  availability and activation state.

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

Each preset also mounts its own context-compaction group
(`compaction-basic`, `command-compact`, `tool-result-pruner`). `dsh-web-app`
disables the host-plane compaction rows and leaves the service to presets, so a
preset without that group runs without automatic condensation, overflow recovery
or `/compact`.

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

## Project dev profiles

A development profile is a reusable, per-stage contract: goal, how-to
instructions, additional done criteria, output sections, reviewer checks,
required inputs, project commands, whether the test stage must perform a real
Ouroboros run, references and examples.
Presets stay what they were — persona and tool composition — and profiles stay
what they are — engineering standards. A preset does not carry a profile.

`Settings` lists **开发规范** before **开发流程**: a profile defines the stage
contracts, and the flow only orchestrates those stages, so the contract is
maintained first.

`Settings → 开发规范` has two tabs:

- **规范库** lists shipped and user profiles with scope, revision, stage count and
  how many projects use them. A shipped profile is read-only; copying one creates
  an editable profile. Each profile is edited by stage tab and shows the exact
  rendered stage instruction with its size estimate.
- **项目绑定** picks a project, orders the profiles it references, records project
  overrides and settles conflicts. The resolved policy preview lists the output and
  check counts per stage.

Shipped profiles:

| Profile | Purpose |
|---|---|
| `builtin-default` | Generated from the shipped stage playbook defaults; the baseline every project inherits |
| `backend-standard` | Fuller requirement/design/code/test contracts, project commands and a real Ouroboros run requirement |

Storage is `<DSH_HOME>/loom/dev-profiles.json` (mode `0600`), beside the catalog.
It holds profiles, a 20-entry revision history per profile and project bindings.
`DevProfileRepository` is the storage seam; a SQLite implementation can replace
the file without touching prompt injection, checks or the Settings page.

Resolution order is `builtin-default → referenced profiles → project overrides`.
Within one scope the newest edit wins; when a broader-scope profile edited the
same rule later than a more specific one, resolution reports a conflict instead of
picking a side. A conflicted project policy blocks new task creation until the
user chooses **保留更具体** or **采用更宽范围** in the binding page.

Legacy global stage playbooks (`stage-playbooks.json`) are imported once into the
`legacy-custom` shared profile and kept as the implicit binding for projects that
never chose a profile, so existing tasks keep their behaviour. New projects should
bind `builtin-default` or a copied profile explicitly.

## Stage prompt injection

The stage machine injects one brief per stage entry:

- when a Session joins a running stage, unless the attach is explicit `quiet`
  (the task start does this so a human can extend the brief first);
- when a human gate advances into the next stage;
- on retry, fallback and resume.

Starting a task therefore opens the Session with the task description and the
current stage brief already in the composer. Nothing reaches the model until the
user sends that message; `stageBrief` returns the same text for the client.

The brief is rendered from the task's frozen `devPolicy` only. There is no second
injection of the global stage playbook. References and examples are injected as
paths, not contents; required inputs and the previous stage are summarized, and
the whole brief is capped at 12,000 characters (about 6k tokens). Over-budget
briefs drop examples, then references, then required-input detail, then trim
instructions and output descriptions. Stage Run records what was trimmed.

## Stage runs

A stage can run many times. Entering a running stage opens a `StageRun` with a
1-based iteration, the Session, the attempt, the dev policy revision and the
profile sources. The run is finalized to `awaiting_review`, `passed`, `failed` or
`cancelled` when the stage leaves `running`; retrying a failed stage appends a new
iteration instead of overwriting the previous one.

Submitted artifacts record their `runId`, and checks record their status and
summary on the current run. The task stage pane shows the current run number, the
policy revision, the artifact count and the per-stage run list.

## Real evidence for code and test

Sections prove the artifact shape; two checks now prove the claims. Both read
the task's frozen `devPolicy` stage snapshot — not a shipped fallback — because
the extension host now receives the resolved policy port alongside artifacts.

**Code.** When the active policy defines `commands.lint`, `typecheck` or `test`,
the check runs them in order through the Host's sandboxed shell executor
(`ctx.shell`) in the task workspace. Each command has a 120s deadline and the
whole run a 300s budget; the sandbox policy comes from the Host composition, not
from the project. A nonzero exit, a denied sandbox operation or a timeout is
reported with the command, exit code and an output tail. If the Host has no shell
service or the task has no prepared workspace, the check fails as
`evidence_unavailable` and the stage degrades to human review instead of
pretending.

`commands.smoke` is stored but not executed by any stage yet.

**Test.** When the policy sets `ouroboros.requireRealRun`, the check takes the
last run id in the report section (`run_...`) and asks Ouroboros for that run.
Only `passed` satisfies the check; `failed`, `running`, `not_found` or an
unreachable/unconfigured Ouroboros is reported, with infrastructure failures
degrading to human review. Projects that do not opt in keep the text-only report
contract.

Both paths were verified against a configured local Ouroboros Master
(`127.0.0.1:8000`, environment `self_local`): a real passed run
`run_20261209015536_16347f` satisfied `test.check`, while
`run_does_not_exist` produced a structured `real-run` failure. The isolated
smoke also executes a real code command that exits `7` and asserts the check
reports `command_test` with `exit 7`.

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

1. Open `Settings → 开发规范`; the two shipped profiles should load. Create a
   profile, bind it to a project, and check the resolved preview.
2. Open a task; the stage pane should show the current run number and the policy
   revision once a stage starts.
3. Open `Settings → 开发流程`; the three variants and the four persona fields
   should load.
4. Edit a persona and save; the revision timeline should gain a row and the
   current persona should show the new revision.
5. Restore the previous row; the persona text should return.
6. Open a task session's `测试` tab; it should list that task's Ouroboros runs
   and render the selected report.

The Tests tab needs a reachable Ouroboros Master and a configured password in
`Settings → Ouroboros`; without either, it renders the provider or credential
error instead of fabricating a run.
