---
name: dev-flow-stage-author
description: Author design, code, test, accept and delivery stage artifacts for the built-in Loom dev-flow, call the stage APIs, run deterministic checks and request human review.
---

# Dev-flow stage author

Use this skill for the built-in stages after `requirement`:

| Stage | API prefix | Required sections |
|---|---|---|
| `design` | `design.*` | `## 决策`, `## 备选方案`, `## 接口与边界`, `## 风险与回滚` |
| `code` | `code.*` | `## 改动`, `## 测试`, `## 验证`, `## 影响` |
| `test` | `test.*` | `## 执行结果`, `## 报告`, `## 证据`, `## 失败项` |
| `accept` | `accept.*` | `## 验收矩阵`, `## 证据`, `## 阻塞`, `## 结论` |
| `delivery` | `delivery.*` | `## 交付物`, `## 发布`, `## CI`, `## 部署`, `## 回滚`, `## 后续` |

For `requirement`, use the `requirement-author` skill instead.

## APIs

- `design.submit`, `design.check`, `design.list`
- `code.submit`, `code.check`, `code.list`
- `test.submit`, `test.check`, `test.list`
- `accept.submit`, `accept.check`, `accept.list`
- `delivery.submit`, `delivery.check`, `delivery.list`

## Workflow

1. Read the current task and stage from Loom.
2. Produce the stage artifact in the required Markdown sections.
3. Submit it with `loom_call_extension`:
   - extension id: the stage id
   - method: `<stage>.submit`
   - input: `{ "content": "..." }`
   - pass `expectedUpdatedAt` when updating an existing artifact.
4. Run `<stage>.check` with `{}`; fix every failure and submit again.
5. At a human gate, call `loom_request_review`; do not approve your own work.
6. The human approves or rejects. A rejection returns feedback to the Session.

## Extension API payloads

Call every method through `loom_call_extension`. You do not need the Workloom
source: the payload shapes are below, and `loom_list_extensions` returns the
registered extension ids with each method's summary at runtime.

Stage methods (extension id = stage id):

| Method | Input | Output |
|---|---|---|
| `<stage>.submit` | `{ "content": "<markdown>", "expectedUpdatedAt"?: "<iso>" }` | `{ id, externalRef, updatedAt }` — identical content dedupes |
| `<stage>.list` | `{}` | `{ items: [{ id, stageId, content, at, by, ... }] }` |
| `<stage>.check` | `{}` or `{ "content": "<markdown>" }` | `{ ok, failures: [{ id, severity, message }] }` |

## Ouroboros methods

Extension id is `ouroboros`. The environment (`env_id`) and case scope come from
the Ouroboros Master configuration; do not pass them.

| Method | Input | Output |
|---|---|---|
| `ouroboros.create-run` | `{ "caseName": "<existing case id>", "envId"?: "<environment of that project>" }` | `{ runId, caseName, status }` — `status` is `queued`/`running`/`passed`/`failed` |
| `ouroboros.get-run` | `{ "runId": "run_..." }` | the same run shape |
| `ouroboros.list-runs` | `{ "limit"?: 1..50, "onlyTask"?: true }` | run summaries for this Task |
| `ouroboros.get-report` | `{ "runId": "run_..." }` | `{ summary, cases, environment }` |
| `ouroboros.task-ref` | `{}` | `{ ref: "loom:<taskId>" }` |
| `ouroboros.list-projects` | `{}` | `[{ projectId, name }]` |
| `ouroboros.create-environment` | `{ "projectId": "auth_service", "envId": "auth_service_local", "name": "认证服务本地", "baseUrl": "http://127.0.0.1:19090", "stage"?: "local" }` | `{ envId, name, projectId, baseUrl }` |
| `ouroboros.list-environments` | `{ "projectId"?: "auth_service" }` | `[{ envId, name, projectId, baseUrl? }]` |
| `ouroboros.list-modules` | `{ "projectId": "auth_service" }` | `["认证服务", ...]` |
| `ouroboros.lint-case` | `{ "caseId": "auth_login", "content": "<yaml>" }` | `{ valid, errors, warnings }` — no write |
| `ouroboros.create-case` | `{ "project": "auth_service", "content": "<yaml>" }` | `{ case: { caseId, projectId, status }, lint }` |

`create-run` starts a case that **already exists in Ouroboros**. `variables` are
rejected, and the run uses the configured environment unless `envId` names one.

### Where a case lives

A case belongs to the project written in its YAML `project:` field — not to the
environment and not to the module. Two consequences:

- `create-case` refuses content whose `project:` differs from the request, so a
  case for `auth_service` cannot silently land in `default` again.
- `create-run` must use an environment of that project. Loom resolves it from
  the case itself: the case detail names its project, and the project's
  environments decide. One environment is used automatically, the configured
  environment wins when it belongs to that project, and several environments
  require an explicit `envId`. A project with no environment fails with that
  message instead of running in the configured (default) one.

`create-environment` exists for a project that has no environment yet; it writes
to the Master and needs the configured user's management permission. Prefer the
Settings panel (it offers the button on a project without an environment) and
only call this when a project still lacks one.

### Authoring a case through Loom

1. `list-projects` (and `list-environments { "projectId": ... }`) to confirm the
   target project exists and, when you want a specific environment, take its
   `envId`; a project with no environment is reported by that empty list.
2. `list-modules { "projectId": ... }` and reuse an exact existing module name
   instead of inventing one.
3. Write the YAML. The `ouroboros-case-author` skill owns the case schema,
   assertion rules and lint semantics; `id` and `project` follow
   `^[a-z][a-z0-9_]{2,63}$`.
4. `lint-case` and fix every `errors[]` entry before writing.
5. `create-case { "project": "<same project>", "content": "<yaml>" }`; it lints
   again and creates a `draft`.
6. `create-run { "caseName": "<case id>" }`; the project's single environment is
   used automatically. Pass `envId` only when that project has several.

## Test stage

The `test` stage reuses the Ouroboros capability; it does not own a separate
provider.

1. Call `ouroboros.list-runs` with `{ "onlyTask": true }` to see what this Task
   already executed.
2. Start a real run with `ouroboros.create-run` (`{ "caseName": ... }`) or, when
   a run already exists, take its id from `ouroboros.list-runs`.
3. Poll `ouroboros.get-run` until it is no longer `queued`/`running`; never call
   a run `passed` before the Master reports it.
4. Read `ouroboros.get-report` for steps, assertions and failures.
5. Put the real `run_...` id in `## 报告` and the observed outcome in
   `## 执行结果` / `## 证据`; write `无` in `## 失败项` only when the report has
   no failures.
6. `test.check` extracts the **last** `run_...` id from `## 报告` and asks
   Ouroboros whether it exists and passed. A missing id, a non-passed run or an
   unreachable Master fails the check or degrades to human review — write the id
   honestly instead of inventing one.
7. Submit with `test.submit`, run `test.check`, then request review.

## Rules

- Never invent test results, CI output or acceptance evidence.
- Evidence checks: `code` must list a changed file/bullet and a command/result;
  `test` must include `run_...` or a report URL; `accept` must include a matrix
  bullet/table and a blocker statement; `delivery` must state the CI result.
- Keep artifacts concise and link run ids, file paths and commands.
- Do not skip a human gate; only a human can approve or reject.
- If a required section is missing, the check fails with the section id.
