# Dev-flow remaining work

Package version stays **0.3.6** until every dev-flow phase is complete. The six
stages, the stage machine, artifacts, the right-side Diff, automatic
continuation, preset variants, persona editing and the Tests tab are in place.

The next architecture is designed in
[dev-flow-project-profile-design.md](dev-flow-project-profile-design.md): reusable
project dev profiles, per-stage policies, StageRun history and policy-driven
checks. It is not implemented.

## Done

- Built-in `requirement`, `design`, `code`, `test`, `accept`, `delivery`
  extensions with shared `submit` / `list` / `check` APIs and gate checks.
- Six-stage default flow; `n / 6`; the task stays `running` until the final
  stage is approved.
- Stage hover card, task-form stage cards, and per-variant Settings flow tabs.
- Editable per-stage playbooks (goal, how-to, extra criteria, output
  descriptions) with revision history and Host prompt injection.
- Stage evidence checks for code, test, accept and delivery.
- Artifacts persisted in the catalog and as Markdown files; backfill for old
  artifacts; Markdown rendering and the responsive right-side workspace Diff.
- Ouroboros connection settings in `Settings → Ouroboros`, with a write-only
  password, owner-only file and environment fallback.
- Approval continuation through the native Session controller, which resumes an
  idle persisted Session before admitting the next-stage prompt.
- Real Agent six-stage run; accept → delivery continuation verified on 3091.
- Task-detail sections collapse, section headers stick while scrolling, and
  the context task summary stays pinned.
- Three preset variants (`dev-flow-standard`, `dev-flow-backend`,
  `dev-flow-frontend`) with editable personas, revision locking, a 20-entry
  revision timeline and rollback through DSH's `configEditor.edit()`.
- The Tests tab was verified against a real local Ouroboros Master: three runs
  loaded for the task, the passed report rendered 17 steps and 45/45
  assertions, and task attribution replaced the earlier "unattributed" tag.
- `typecheck`, `test`, `build`, `smoke` and `devflow:smoke` pass.

## Remaining

### P0 — release blockers

1. **Release housekeeping**
   - The package version deliberately stays at `0.3.6` until the remaining P1
     work is complete; do not bump it per feature.
   - Then bump `package.json` once, move `Unreleased` to a release section, run
     the final verification set, and update README/design docs.
   - Confirm the archived `ouro-provider` repository is archived on its remote
     and keeps its Git history.
   - Effort: S.

### P1 — design completeness

2. **Automatic gates and evidence collection**
   - Current: all six stages default to human gates; code/test/accept/delivery
     evidence is text the Agent submits.
   - Design: code/test/delivery are automatic gates.
   - Remaining: decide the default gate policy; collect workspace diff and
     lint/typecheck for code, bind an Ouroboros run/report to test, and surface
     CI/deployment results for delivery.
   - Effort: L. Risk: long checks, credentials, non-deterministic CI.

3. **Floating approval entry**
   - Current: sidebar pending list, tab-title badge and system notification.
   - Design: a floating "stage complete, please review" card that does not
     require opening the task.
   - Remaining: a floating/side surface abstraction sharing the same gate data.
   - Effort: M.

4. **Settings flow canvas**
   - Current: ordered stage cards with gate toggles in the task form and
     Settings.
   - Remaining, if prototype fidelity is required: a card/React Flow canvas in
     Settings with persistence and a revision lock.
   - Effort: M.

5. **Real-Agent failure paths**
   - Remaining: verify reject, retry, fallback, takeover and check-timeout
     degradation with a real Agent, not only unit tests.
   - Effort: M verification.

6. **Theme QA**
   - Verify the new Settings, artifact Markdown, right-side Diff and sticky
     headers in both light and dark themes.
   - Effort: S.

### P2 — optional / later

- Move the Ouroboros password from the owner-only JSON file to a dedicated
  credential store.
- Revisit the 20-artifact retention bound and artifact history.
- Refresh README screenshots and architecture/design diagrams.
- Update the external design document after the release decision.
