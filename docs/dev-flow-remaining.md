# Dev-flow remaining work

Current baseline: `9bbe41b`, package version **0.3.6**, 143 test files /
776 tests. The six stages, the stage machine, artifacts, the right-side Diff,
automatic continuation and the Settings/Ouroboros connection are in place.

## Done

- Built-in `requirement`, `design`, `code`, `test`, `accept`, `delivery`
  extensions with shared `submit` / `list` / `check` APIs and gate checks.
- Six-stage default flow; `n / 6`; the task stays `running` until the final
  stage is approved.
- Stage hover card, task-form stage cards, Settings default-flow cards.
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
- `typecheck`, `test`, `build`, `smoke` and `devflow:smoke` pass.

## Remaining

### P0 — release blockers

1. **Persona and preset variants**
   - Current: Persona is read-only and only `dev-flow-standard` is shipped.
   - The design specifies `dsh-config-editor.edit()` plus profile-patch
     reconciliation for persona writes, so this is feasible; it needs a
     decision on whether Loom should own profile writes.
   - Remaining: `prefix` / `suffix` / `complete` / `includeRuntimeContext`
     editing, variant catalog (backend / standard / frontend), default variant,
     validation, revision/optimistic lock and rollback tests.
   - Effort: M–L. Risk: profile reload, preset composition, failed-write
     rollback.

2. **Tests tab and Ouroboros, end to end**
   - Current: the test stage ran through the Ouroboros CLI in the Python task;
     the extension Host API and Tests tab exist.
   - Remaining: configure the password in `Settings → Ouroboros`, open the
     Tests tab in a real Agent session, start a case and render the report; the
     earlier `ouroboros.get-report` failure was only the missing password.
   - Effort: S verification, plus fixes if the provider path fails.

3. **Release housekeeping**
   - Bump `package.json` once, move `Unreleased` to a release section, run the
     final verification set, and update README/design docs.
   - Confirm the archived `ouro-provider` repository is archived on its remote
     and keeps its Git history.
   - Effort: S.

### P1 — design completeness

4. **Automatic gates and evidence collection**
   - Current: all six stages default to human gates; code/test/accept/delivery
     evidence is text the Agent submits.
   - Design: code/test/delivery are automatic gates.
   - Remaining: decide the default gate policy; collect workspace diff and
     lint/typecheck for code, bind an Ouroboros run/report to test, and surface
     CI/deployment results for delivery.
   - Effort: L. Risk: long checks, credentials, non-deterministic CI.

5. **Floating approval entry**
   - Current: sidebar pending list, tab-title badge and system notification.
   - Design: a floating "stage complete, please review" card that does not
     require opening the task.
   - Remaining: a floating/side surface abstraction sharing the same gate data.
   - Effort: M.

6. **Settings flow canvas and variants**
   - Current: ordered stage cards with gate toggles in the task form and
     Settings.
   - Remaining, if prototype fidelity is required: a card/React Flow canvas in
     Settings with persistence and a revision lock.
   - Effort: M.

7. **Real-Agent failure paths**
   - Remaining: verify reject, retry, fallback, takeover and check-timeout
     degradation with a real Agent, not only unit tests.
   - Effort: M verification.

8. **Theme QA**
   - Verify the new Settings, artifact Markdown, right-side Diff and sticky
     headers in both light and dark themes.
   - Effort: S.

### P2 — optional / later

- Move the Ouroboros password from the owner-only JSON file to a dedicated
  credential store.
- Revisit the 20-artifact retention bound and artifact history.
- Refresh README screenshots and architecture/design diagrams.
- Update the external design document after the release decision.
