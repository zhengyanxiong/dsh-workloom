# Dev-flow remaining work

The requirement slice and the built-in Ouroboros test stage are committed. This
is the handoff for the next task; the package version intentionally stays at
0.3.6 until all items below are complete.

## Current built-in inventory

- Stage extension: `requirement` (`src/host/extensions/requirement.ts`), with
  three gate checks and the requirement author skill.
- Capability extension: `ouroboros` (`src/host/extensions/ouroboros/`), which
  provides the test run/report APIs and the Tests tab. It is **not** the `test`
  stage extension and is not part of `DEV_FLOW_STAGE_IDS`.
- Registered in `builtin.ts`: only `requirement` and `ouroboros`.
- Missing stage extensions: `design`, `code`, `test`, `accept`, `delivery`.
- The six-stage rail in the UI is currently a template; a task flow still
  declares only `requirement` until the other five exist.

## 1. Settings → Dev-flow

- Overview: preset variants, default preset, six-stage summary.
- Persona: prefix/suffix, complete, includeRuntimeContext; persist to the profile
  patch, not task or Session data.
- Flow: card editor for stage order, gate kind and gate description; add/remove
  stages; save with revision/optimistic lock.
- Extensions: enable/disable the built-in stage extensions and show their
  capabilities.
- Tests: settings read/write, validation and dark/light rendering.

## 2. Stage hover and flow editor

- Hover popup on stepper/rail nodes: stage, gate kind, gate checks, latest
  artifact, current status.
- Flow editor cards and/or React Flow canvas: stage order, gate toggle, product
  name, drag/reorder, add/remove, keyboard and focus behavior.
- Keep the six-stage renderer data-driven; do not hardcode a second order in JSX.

## 3. Remaining stage extensions

Implement built-in extensions for:

- `design`: ADR/decision record, interface and risk checklist.
- `code`: code change + lint/typecheck gate, workspace diff evidence.
- `test`: add the missing `test` stage extension; reuse the existing
  `ouroboros` Host API/Tests tab rather than duplicating the provider.
- `accept`: acceptance matrix, per-criterion evidence.
- `delivery`: release notes, CI/deployment result, final completion.

For each: `gateChecks`, controlled APIs, artifact shape, skill/preset guidance,
focused tests, and skipped/disabled behavior.

## 4. Six-stage flow as the real flow

- Define one built-in six-stage flow source shared by the preset, create-task
  default and UI rail; remove the current UI-only template.
- Task form defaults to the six stages for `dev-flow-*` presets; advanced editing
  still works.
- Right context stage count becomes `n / 6`; stage gate semantics remain:
  task stays `running` until the final stage is approved.
- Add migration/normalization for any persisted interim tasks with
  `status=review` while a non-final stage is waiting.

## 5. Verification and release

- Unit/contract tests for every new extension and settings writer.
- `pnpm run typecheck`, `pnpm test`, `pnpm run build`.
- `pnpm run smoke` and `pnpm run devflow:smoke` on isolated ports.
- Real Agent validation with a configured model provider: create a task, drive
  each gate, open the Tests tab, approve/reject.
- Only after all phases: bump `package.json` once, rewrite `Unreleased` in
  `CHANGELOG.md`, and publish.

## Current baseline

- Workloom commit: `b09184d` (`feat(workloom): build dev-flow into the workbench`).
- Dev-flow archive commit: `695ac26` (`chore: archive dev-flow repository after migration`).
- Built-in stages today: `requirement`, plus the Ouroboros test Host API/Tests tab.
- Tests: 138 files / 753 tests; dev-flow smoke passes.
