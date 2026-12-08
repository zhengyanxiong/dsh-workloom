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

## Test stage

The `test` stage reuses the Ouroboros capability; it does not own a separate
provider.

1. Create/get a run with `ouroboros.create-run` / `ouroboros.get-report`.
2. Summarize the run id, status and evidence in `## 执行结果` / `## 证据`.
3. List every failed step, assertion or cleanup issue in `## 失败项`; write `无`
   only when the report has no failures.
4. Submit with `test.submit`, run `test.check`, then request review.

## Rules

- Never invent test results, CI output or acceptance evidence.
- Evidence checks: `code` must list a changed file/bullet and a command/result;
  `test` must include `run_...` or a report URL; `accept` must include a matrix
  bullet/table and a blocker statement; `delivery` must state the CI result.
- Keep artifacts concise and link run ids, file paths and commands.
- Do not skip a human gate; only a human can approve or reject.
- If a required section is missing, the check fails with the section id.
