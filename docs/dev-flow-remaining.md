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
- Code evidence: the code stage really runs `commands.lint/typecheck/test`
  through the Host's sandboxed shell executor, in the task workspace, with a
  120s per-command and 300s total budget; failures carry the exit code and an
  output tail, and infrastructure failures degrade to human review.
- Test evidence: when the policy sets `requireRealRun`, the check reads the run
  id from the report section and asks Ouroboros whether it really passed;
  missing, running, failed or unverifiable runs fail or degrade accordingly.
- Start is a review step: the stage brief is pre-filled into the composer with
  the task description, and nothing runs until the human sends it.
- The bottom stage pane attributes activity to stages, shows the approval basis
  while a gate waits, and links the pending marker to the gate card.
- A flow task waiting on a gate presents `review` in the task header, sidebar,
  project table and version graph without changing its catalog status.
- Completing a task (final gate approval, or a human `transitionTask` to
  `completed`) releases the execution rights its Sessions hold, so a finished
  task no longer queues other tasks behind a workspace it will never write.
- `typecheck`, `test`, `build`, `smoke` and `devflow:smoke` pass.

## Test-record findings (2026-12-13)

A manual six-stage run of the OAuth task produced six findings; all are
addressed except the session-context one, which is analysed below.

| Finding | Outcome |
|---|---|
| Output sections: unclear what "required" means and which box holds what | Field labels and hint rewritten; a required section is still enforced by `*.check` |
| Profile card still says "used by 0 projects" after binding | Library re-reads on tab switch and after a binding write |
| Start runs the Agent immediately | Start attaches quietly and pre-fills the brief; the human sends it |
| Bottom pane too thin: no actor/stage/approval content, pending marker not clickable | Activity rows name the stage, a review strip lists the checks and artifact, the marker opens the gate |
| Task reads "running" while the gate waits | Display status folds the gate in; the catalog status is untouched |
| Session context filled up and the turn failed | See "Session context" below |

### Session context

The failing turn ended with `CONTEXT_WINDOW_EXCEEDED` after the session passed
262K tokens over 135 steps, and the persisted session log records no
`compaction/*` event at all.

Root cause: DSH's `dsh-web-app` bundle disables the host-plane
`compaction-basic`, `command-compact` and `tool-result-pruner` rows and moves
those services into each **agent preset** (they are isolated per agent). The
three `dev-flow-*` presets listed only persona, tools and skills, so an agent
running a dev-flow stage had no compaction service: no automatic condensation,
no overflow recovery and no `/compact`. The built-in `standard` preset does
mount the group, which is why this only showed up on dev-flow tasks.

Fixed by mounting the same isolated group in every dev-flow preset:

```yaml
- id: compaction
  name: cordis:group
  group: true
  isolate: { compaction: true, toolResultPruner: true }
  config:
    - id: compaction-basic
    - id: command-compact
    - id: tool-result-pruner
```

`pnpm run generate`-time composition is verified with
`dsh --profile <name> --dump-config`; `tests/devflow-preset.spec.ts` fails if a
preset loses the group again.

Still open:

- The shipped defaults condense at 80% of the window with a 65,536-token
  headroom; for a 262K window that is late for a single 100+ step turn. Tune
  `thresholdRatio`/`headroomTokens` (or add a per-model policy) once a real
  dev-flow task exercises condensation.
- Consider one Session per stage for very long tasks, or surfacing `/compact`
  in the stage panel.

### Ouroboros case authoring loop

`list-environments`, `list-modules`, `lint-case` and `create-case` are now
controlled APIs, so an Agent authors and creates a case without the Master CLI or
the Workloom source. `create-case` refuses YAML whose `project:` differs from the
requested project; previously only the YAML field decided where the case landed,
so a case for `auth_service` ended up under `default` while the module carried the
business name.

`create-run` resolves its environment from the case's own project: the case
detail names the project, its single environment is used automatically, and
`envId` is only required when that project has several. Settings no longer
configures an environment; the stored `envId` survives only for file
compatibility and no longer influences a run.

Remaining for a full loop:

- Environment creation is an Agent capability (`ouroboros.create-environment`);
  Loom's Settings panel is connection-only. A user who needs an environment
  without an Agent run must create it in Ouroboros. Still missing: editing or
  deleting an environment, and a user-facing create action somewhere other than
  a task.
- `update-case` for draft edits (`PUT /cases/{id}` with `expected_version`).
- Moving an already-created case between projects; the Master decides a case's
  project from its YAML, so the current remedy is creating it again.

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

2. **Long checks as DSH background jobs**
   - Current: the check runs project commands synchronously through the
     sandboxed shell, bounded at 120s per command and 300s total. The Agent's
     call blocks until it settles; output is summarized in the failure message.
   - Remaining: start a DSH job, return an accepted check with a job id, stream
     progress, settle the stage on completion, and expose the job log in the
     stage run. Timeout/cancel must degrade to a human gate.
   - Also missing: `commands.smoke` is defined but no stage runs it yet, so the
     profile editor no longer offers it and the stage brief leaves it out.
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
