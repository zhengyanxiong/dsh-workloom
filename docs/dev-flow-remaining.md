# Dev-flow remaining work

The requirement stage, the five additional stage extensions, the six-stage
default flow and the stage hover card are committed. The package version stays
at 0.3.6 until the remaining Settings, FlowEditor and release work is complete.

## Current built-in inventory

- Stage extensions: `requirement`, `design`, `code`, `test`, `accept`,
  `delivery`. The latter five use the shared `stage-extension.ts` contract with
  `<stage>.submit` / `.list` / `.check` and required Markdown sections.
- Capability extension: `ouroboros` (`src/host/extensions/ouroboros/`), which
  provides the test run/report APIs and the Tests tab. The `test` stage reuses
  it; it does not duplicate the provider.
- Registered in `builtin.ts`: all six stages plus the Ouroboros capability.
- A dev-flow task defaults to all six stages (`n / 6`); the task stays `running`
  until the final stage is approved.
- Skills: `requirement-author` and `dev-flow-stage-author`.

## Remaining

### 1. Settings → Dev-flow

- Done: preset/persona overview, six-stage default flow editor, browser-local
  persistence, and TaskForm default integration.
- Blocked: Persona/profile-patch writing. DSH's preset registry has no write
  API; a new preset or override is a bundle patch installed through
  `plugin_manager`, not a Loom Remote. Decide whether to add a Host bundle-patch
  writer before implementing editable Persona.
- Still to do: a settings-level revision/optimistic lock if profile patches are
  added; tests for dark/light rendering of the new section.

### 2. FlowEditor

- Task-form stage cards are done: order, gate toggle, product label, move,
  remove and add.
- Remaining: Settings-level card/React Flow canvas with persistence and revision
  lock; keep the six-stage renderer data-driven and reuse the stage specs.

### 3. Per-stage evidence depth

- code: collect workspace diff/lint/typecheck evidence instead of only a
  Markdown section.
- test: bind the Ouroboros run/report into the test artifact and surface the
  Tests tab in the stage card.
- delivery: capture CI/deployment results and a rollback link.
- accept: render the acceptance matrix from structured evidence.

### 4. Real-agent validation and release

- Configure a model provider and drive a task through all six gates, including
  reject/retry/fallback and the Tests tab.
- Run `typecheck`, `test`, `build`, `smoke`, `devflow:smoke`.
- Migrate any interim records with `status=review` while a non-final stage is
  waiting.
- Only after all of the above: bump `package.json` once, rewrite `Unreleased`
  in `CHANGELOG.md`, and publish.

## Done

- `b09184d` dev-flow built in.
- `1c612d6` and `5e26f16` handoff/inventory docs.
- `c0c2e49` five remaining stage extensions, six-stage default flow and stage
  author skill.
- `ef9a60a` stage gate hover card.
- `6ede841` task-form stage cards.
- `f1c1be4` Settings Dev-flow overview and browser-local default flow.
- `c967003` TaskForm line-budget cleanup.

## Verification baseline

- Tests: 139 files / 763 tests.
- `pnpm run build`, `pnpm run smoke`, `DEVFLOW_SMOKE_PORT=3092 pnpm run devflow:smoke`.
