# API Testing Real Runtime Smoke Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use subagent-driven development or executing-plans to implement this plan task-by-task.

**Goal:** Exercise the fake `api-testing` Extension through a real Workloom Host running in an isolated Loom profile on port 3090.

**Architecture:** Register the fake Extension in the real `LoomService`; expose one owner-only, smoke-only Remote that creates a trusted Session→Task binding, resolves the explicitly enabled profile policy, calls both controlled APIs, and always releases the binding. The smoke script invokes that Remote through the real Typert gateway, while process teardown proves Host disposal and Extension disposal.

**Tech Stack:** TypeScript, Cordis, Typert Remote, Vitest, Node.js smoke script, pnpm.

---

### Task 1: Add the failing Host integration contract

**Files:**
- Modify: `tests/service.spec.ts`
- Modify: `tsconfig.host.json`

- [ ] Add a real Cordis `LoomService` gateway test that invokes `extensionSmoke` with `sessionId`, `taskId`, `profile: { enabled: true, config: { provider: 'fake', autoComplete: true } }`, and `caseName`.
- [ ] Assert create/get both return `queued` with `autoComplete:false`, and both return `passed` with `autoComplete:true` in a separate activation. Do not change fake provider semantics. The two configurations require separate Host activations because activation configuration is process-scoped.
- [ ] Reject Session/Task IDs without a matching Host catalog association. The diagnostic endpoint must derive the trusted binding from catalog state rather than trust caller-supplied ownership.
- [ ] Run `pnpm exec vitest run tests/service.spec.ts -t "api-testing"`; expect failure because the Remote method is absent.

### Task 2: Implement the smoke-only Host Remote

**Files:**
- Modify: `src/host/service.ts`
- Modify: `src/host/service/config.ts` only if a config gate is required by existing conventions.
- Modify: `src/extensions/api-testing/definition.ts` only if the lifecycle needs an explicit test hook; otherwise do not change it.

- [ ] Register `apiTestingExtension` in the service constructor and retain its disposer with Host lifecycle ownership.
- [ ] Add typed request/response interfaces for the smoke-only Remote in a focused API module or the service boundary, with strict validation at the Typert boundary.
- [ ] Implement `extensionSmoke` as owner-only: bind the supplied Session to Task, resolve policy with explicit fake profile enablement, call `api-testing.create-run`, then `api-testing.get-run`, and return both results.
- [ ] Use `try/finally` to release the temporary Session binding; preserve Host disposal order so Extension activation is disposed before catalog settlement.
- [ ] Run the focused service test and confirm it passes.

### Task 3: Generate and verify Remote artifacts

**Files:**
- Modify: `lib/typert.host.js`
- Modify: `lib/typert.host.d.ts`
- Modify: `lib/typert.remote-client.js`
- Modify: `lib/typert.remote-client.d.ts`
- Modify: `lib/client.js` only if the generator emits a changed contract.
- Modify: `tests/typert-artifacts.spec.ts`

- [ ] Generate Typert artifacts using the checked-in repository workflow and do not hand-edit generated output.
- [ ] Add an artifact assertion that `extensionSmoke` exists in Host and remote-client schemas with strict request fields.
- [ ] Run the focused Typert and service tests.

### Task 4: Exercise the Remote from isolated smoke

**Files:**
- Modify: `scripts/smoke.mjs`
- Modify: `README.md` in the development/runtime verification section.

- [ ] Add a small Typert gateway WebSocket/HTTP client using the existing tokenized runtime URL and owner authentication mechanism; do not import Workloom source into the smoke script.
- [ ] Invoke `loom/extensionSmoke` with `autoComplete: true`, assert `queued` from create and `passed` from get, and log the trusted binding and cleanup evidence.
- [ ] Ensure the existing `finally` process shutdown runs after the Remote invocation and keeps port 3090 isolated.
- [ ] Document the smoke command and the fact that the fake provider remains process-local and network-free.

### Checkpoint: Runtime path

- [ ] `pnpm run typecheck` passes.
- [ ] `pnpm test` passes.
- [ ] `pnpm run build` passes.
- [ ] `pnpm run smoke` passes on isolated port 3090, including the real runtime API chain.

### Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Typert generator unavailable from standalone checkout | High | Use the checked-in artifacts workflow or run generation from the adjacent DSH checkout; never hand-edit generated schemas. |
| Runtime Remote authentication differs from unit gateway setup | High | Reuse the existing tokenized smoke URL and inspect the DSH gateway protocol before implementing the client. |
| Public diagnostic method becomes a business API | Medium | Name and document it as smoke-only, keep it owner-only, and avoid exposing it through normal Client actions. |
| Cleanup hides lifecycle failures | Medium | Assert binding cleanup in the Host test and capture disposal logs before terminating the real process. |
