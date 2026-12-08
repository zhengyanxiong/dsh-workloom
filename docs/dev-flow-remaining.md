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

- Done: stage checks require code file/command, test run id/report link,
  acceptance matrix/blockers and delivery CI status.
- Remaining: collect workspace diff/lint/typecheck automatically; bind the
  Ouroboros report into the test artifact; surface CI/deployment links in the
  stage card.

### 4. Real-agent validation and release

- Done: with the 3091 provider, task `eabaa4a0-041b-4f2d-9580-dcc737ce51fc`
  ran the real Agent through all six human gates. Requirement/design/code/test/
  accept/delivery all passed by `user`; the code/test artifacts and the
  `web` repo commit `6defee5` are real.
- The real Agent initially exposed two bugs (tool config fields and
  `loom_request_review` moving flow tasks to review); both are fixed.
- Done: an API-driven six-stage task `61038a88-9cf9-4358-a39a-b5bae5047110`
  completed earlier as a flow baseline.
- Remaining: reject/retry/fallback paths with the real Agent; dark/light
  settings rendering; and the Persona decision below.
- Run `typecheck`, `test`, `build`, `smoke`, `devflow:smoke` after any change.
- Only after the Persona decision and remaining checks: bump `package.json`
  once, rewrite `Unreleased` in `CHANGELOG.md`, and publish.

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
