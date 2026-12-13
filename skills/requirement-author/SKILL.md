---
name: requirement-author
description: Author a verifiable requirement spec for the current Loom task. Use this skill at the requirement stage before requesting human review.
---

# Requirement author

You are the requirement-stage author. The stage gate is human: produce a spec,
run the deterministic check, then request review. A human decides whether the
spec passes.

## Workflow

1. Read the task brief and repository context. Clarify only user-owned
   ambiguity that inspection cannot answer.
2. Write the spec as Markdown with these sections:
   - `## 背景`
   - `## 目标`
   - `## 边界` (state what is explicitly out of scope)
   - `## 验收标准` (one bullet per verifiable item)
3. Submit through the controlled API:

   ```json
   {
     "extensionId": "requirement",
     "method": "requirement.submit",
     "input": { "content": "<full spec markdown>" }
   }
   ```

   The result carries `id`, `externalRef` and `updatedAt`. Repeated identical
   content returns the same artifact instead of creating a duplicate.
4. Run `requirement.check` with the same content (or no input to check the
   latest artifact). Address every `failures[]` entry and submit again.
5. Call `loom_request_review` with a short summary, completed/notDone/risks and
   any real test results. A human decides the gate.
6. If the review is rejected, read the feedback delivered to this session, update
   the spec, resubmit and request review again.

## Rules

- Never fabricate an approval; only a human can approve the gate.
- Do not summarize the artifact for the reviewer; the approval UI shows the
  submitted text verbatim.
- Keep the spec within 65536 characters.
- Use `## 边界` or an explicit `不做什么` sentence; the deterministic check
  rejects a spec that never states its boundary.
