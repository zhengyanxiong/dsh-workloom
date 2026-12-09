# Dev-flow (built in)

Dev-flow is a first-class Workloom capability, not an optional plugin bundle.
The earlier separate dev-flow monorepo is archived; its Git history is retained,
and no dev-flow package needs to be installed.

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
| Agent preset | `presets/dev-flow-standard.patch.yml` |
| Stage skills | `skills/requirement-author/SKILL.md`, `skills/dev-flow-stage-author/SKILL.md` |

`src/host/service.ts` builds a `FlowHost` through
`src/host/service/flow-host.ts`; that factory creates the extension host,
registers the built-ins and binds the stage runtime in one place. The package's
`dsh.bundle.patch` loads `cordis.patch.yml` plus the dev-flow preset, so an
isolated profile only needs `dsh-workloom`.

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
it per phase; release one version after the remaining stages and Settings work
are complete.
