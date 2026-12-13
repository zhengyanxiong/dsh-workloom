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
| `ouroboros.create-run` | `{ "caseName": "<existing case id>" }` | `{ runId, caseName, status }` — `status` is `queued`/`running`/`passed`/`failed` |
| `ouroboros.get-run` | `{ "runId": "run_..." }` | the same run shape |
| `ouroboros.list-runs` | `{ "limit"?: 1..50, "onlyTask"?: true }` | run summaries for this Task |
| `ouroboros.get-report` | `{ "runId": "run_..." }` | `{ summary, cases, environment }` |
| `ouroboros.task-ref` | `{}` | `{ ref: "loom:<taskId>" }` |

`create-run` starts a case that **already exists in Ouroboros**; it does not
author or upload YAML. If the case is missing, author it with the
`ouroboros-case-author` skill first, then run it here. `variables` are rejected.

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
