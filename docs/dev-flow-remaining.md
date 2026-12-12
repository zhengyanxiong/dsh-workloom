# Dev-flow remaining work

Package version stays **0.3.6** until every dev-flow phase is complete. The six
stages, the stage machine, artifacts, the right-side Diff, automatic
continuation, preset variants, persona editing and the Tests tab are in place.

Project dev profiles, per-stage policies, policy-driven checks and StageRun
history are implemented per
[dev-flow-project-profile-design.md](dev-flow-project-profile-design.md). The
remaining work below is what the implementation still lacks.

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
- Reusable development profiles with a shipped `builtin-default` and
  `backend-standard`, a project binding UI, revision history, optimistic locking
  and legacy playbook import.
- Layered policy resolution: more specific wins, same-scope newest wins, and a
  newer broader edit becomes a user-decided conflict that blocks new tasks.
- Task policy snapshot at creation; stage prompts and reviewer checks read the
  snapshot only, so profile edits never rewrite an in-flight task.
- Policy-driven checks: output sections come from the active policy, evidence
  patterns stay code-owned, and `LoomExtensionInfo.gateChecks` is gone.
- StageRun history per stage: iteration, session, attempt, policy revision,
  artifacts and check outcome, shown in the task stage pane.
- Stage prompt budget: only the current stage is injected, capped at 12k
  characters, with examples/references/instructions trimmed before the cap.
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

2. **Real evidence for code and test**
   - code: v1 validates the commands and results the Agent submits. Running
     `commands.lint/typecheck/test` through DSH jobs and sandbox, with timeouts and
     human-gate degradation, is still missing.
   - test: `requireRealRun` is stored and injected, and the report chapter must
     contain a run id or link, but the Host does not yet query Ouroboros to prove
     that run exists and passed. Unreachable Ouroboros should degrade to a human
     gate.
   - Effort: L. Risk: long checks, credentials, non-deterministic CI.

3. **Project override editor coverage**
   - The binding page edits goal and instructions. Overrides for outputs, checks,
     commands, Ouroboros and required inputs already work through the data model
     and Remote; they need the same form.
   - Effort: M.

4. **SQLite repository**
   - `DevProfileRepository` is the seam. The JSON file already uses the relational
     shape (`profile`, `stage`, `binding`, `binding override`, `conflict
     resolution`, `revision`). Swapping in SQLite must not change UI or task
     behaviour.
   - Effort: M.

5. **Floating approval entry**
   - Current: sidebar pending list, tab-title badge and system notification.
   - Design: a floating "stage complete, please review" card that does not
     require opening the task.
   - Remaining: a floating/side surface abstraction sharing the same gate data.
   - Effort: M.

6. **Settings flow canvas**
   - Current: ordered stage cards with gate toggles in the task form and Settings.
   - Remaining, if prototype fidelity is required: a card/React Flow canvas in
     Settings with persistence and a revision lock.
   - Effort: M.

7. **Real-Agent failure paths**
   - Remaining: verify reject, retry, fallback, takeover and check-timeout
     degradation with a real Agent, not only unit tests.
   - Effort: M verification.

8. **Theme QA**
   - Verify the new Settings profile pages, conflict cards, artifact Markdown,
     right-side Diff and sticky headers in both light and dark themes.
   - Effort: S.

### P2 — optional / later

- Move the Ouroboros password from the owner-only JSON file to a dedicated
  credential store.
- Revisit the 20-artifact retention bound and artifact history.
- Refresh README screenshots and architecture/design diagrams.
