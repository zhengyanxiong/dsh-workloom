# dev-flow：requirement 单阶段垂直闭环 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development
> (recommended) or superpowers:executing-plans to implement this plan task-by-task.
> Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让一个 Loom 任务按 `requirement → 人工 gate → 完成` 的单阶段 flow 跑通：
agent 通过 `loom_call_extension` 提交需求产物、跑结构化 check、请求人工审批；
workloom 状态机裁决 gate、落 catalog、暴露阶段状态；UI 能看 stepper、产物和审批卡；
独立 dsh 实例上完成 Remote 全链路 smoke。

**Architecture:** workloom 负责流程层：task 上新增 `flow`/`flowState`/`artifacts`，
Host 新增阶段状态机与 `stageAction` Remote，扩展契约新增 `gateChecks` 和 Host-owned
产物读写服务。dev-flow 仓库（由 ouro-provider 改造）只提供 preset 和阶段扩展：
requirement 扩展声明 `requirement.submit/list/check` 与 `gateChecks`，preset 负责
persona + skills + 工具组合。扩展在 profile 级挂载，preset 只组合 agent 能力，
避免同一扩展在多次 preset mount 中重复注册。

**Tech Stack:** TypeScript 5.9/6、Cordis、zod 4、React 18、Vitest 4、tsdown/tsup、
pnpm workspace、DSH 0.2.1-rc.2（本地 checkout）。

> **Architecture update (2026-12-07):** The project selected option A — dev-flow
> is built into workloom. The `requirement` stage now lives in
> `src/host/extensions/requirement.ts`, the preset/skill live under
> `presets/` and `skills/`, the Ouroboros test stage and Tests tab live in
> `src/host/extensions/ouroboros/` and `src/client/features/ouroboros/`, and
> the dev-flow monorepo is archived. References below to
> `@loom/ext-requirement` / `@loom/dev-flow-preset` describe the earlier layout
> and are kept as implementation history. The package version stays at 0.3.6
> during this phased work; bump it once all phases are complete.

---

## 0. 本迭代范围

### 交付

- workloom domain：`TaskFlowConfig`、7 个阶段子状态、`StageActivity`、gate history。
- 扩展契约：`gateChecks`、`LoomExtensionInfo.gateChecks`、Host-owned `artifacts` 读写服务。
- catalog：task 的 `flow` / `flowState` / `artifacts` 持久化与迁移兼容。
- 状态机：`pending → running → awaiting_review → passed`，含 reject/retry/fallback/
  takeover/resume；auto gate 的 check 裁决与降级路径先落骨架。
- Remote：`stageAction`（request_review / approve / reject / retry / fallback /
  takeover / resume），随 `snapshot` 暴露 flowState 与 artifacts。
- dev-flow 仓库：`packages/extension-test`（原 ouro-provider 迁入）、
  `packages/extension-requirement`、`packages/preset`。
- UI：`StageStepper`、`StageArtifacts`、`LoomOutcomePanel` 人工 gate 审批、
  TaskForm 的 flow 区块、底部「阶段」pane、侧栏待审批条。
- 隔离 dsh 实例 smoke：`scripts/devflow-smoke.mjs`，独立 `DSH_HOME` + 3091 端口，
  不触碰当前 50929 实例。

### 非目标（后续切片）

- design / code / test / accept / delivery 五个扩展。
- React Flow `FlowEditor` 与 Settings 的 persona/编排完整编辑页。
- `dev-flow-frontend` / `dev-flow-backend` 两个预设变体。
- 人工 gate 超时定时器（本切片先保留 `review_timeout` 的纯转换函数与测试，
  不启动真实定时器）。
- LLM 预算控制与完整错误码矩阵。
- 多阶段 UI 的视觉打磨与悬浮审批入口的完整形态。

---

## 1. 基线与文件地图

### 已确认的现有事实

- 扩展 Host 已完整：`src/api/extensions.ts`、`src/host/extension-host.ts`、
  `src/host/service/extension-dispatch.ts`。
- 原生工具已注册：`src/host/tools.ts` 的 `loom_request_review` /
  `loom_call_extension` / `loom_report_failure` / `loom_request_takeover`。
- task 数据在 `src/host/catalog/schema.ts` 的 `taskSchema`；`TaskRecord` 在
  `src/api/records.ts`。
- Remote 方法在 `src/host/service.ts`，生成物由 `pnpm run generate` 写入 `lib/`；
  `lib/` 不入库。
- 隔离 smoke 参考 `scripts/smoke.mjs`，独立 profile + 端口 + DSH_HOME。
- 当前仓库没有 node_modules；首次执行需要 `pnpm install`。

### 文件地图

**workloom（`workloom/dsh-workloom`）**

| 动作 | 文件 | 职责 |
|---|---|---|
| Create | `src/domain/flow.ts` | flow 类型、gate 解析、纯状态转换、常量 |
| Create | `src/host/catalog/task-flow.ts` | flow/flowState/artifact 的 catalog 读写 |
| Create | `src/host/service/stage-machine.ts` | 阶段状态机编排（Host service） |
| Create | `src/host/service/stage-artifacts.ts` | Host-owned artifact access |
| Create | `src/client/features/devflow/StageStepper.tsx` | 阶段进度 |
| Create | `src/client/features/devflow/StageStepper.module.css` | stepper 样式 |
| Create | `src/client/features/devflow/StageArtifacts.tsx` | 产物溯源 |
| Create | `src/client/features/devflow/StageFlowPane.tsx` | 底部「阶段」pane |
| Create | `tests/flow.spec.ts` | 纯领域转换测试 |
| Create | `tests/stage-machine.spec.ts` | 状态机 + fake store 测试 |
| Create | `tests/stage-artifacts.spec.ts` | 产物幂等/乐观锁测试 |
| Create | `tests/devflow-ui.spec.tsx` | stepper/审批卡组件测试 |
| Create | `scripts/devflow-smoke.mjs` | 独立 dsh 实例 smoke |
| Modify | `src/api/extensions.ts` | `gateChecks`、artifact services、`LoomExtensionInfo` |
| Modify | `src/api/records.ts` | `TaskRecord.flow/flowState/artifacts` |
| Modify | `src/api/core-requests.ts` | `flow` 输入、`StageActionRequest` |
| Modify | `src/domain/task.ts` | 可选 flow 字段（如放在 TaskRecord 则跳过） |
| Modify | `src/host/extension-host.ts` | gateChecks 透出、artifact services 注入 |
| Modify | `src/host/catalog/schema.ts` | 新 schema 字段与校验 |
| Modify | `src/host/catalog.ts` | 聚合新 catalog 方法 |
| Modify | `src/host/catalog/contract.ts` | `Catalog` 接口新方法 |
| Modify | `src/host/catalog/task-crud.ts` | 创建/更新 task 时接收 flow |
| Modify | `src/host/catalog/task-lifecycle.ts` | startAttempt 初始化 flow（或由 service 调 startFlow） |
| Modify | `src/host/service.ts` | 状态机接线、`stageAction`、check 钩子、feedback followup |
| Modify | `src/host/service/requests.ts` | `stageActionRequest` zod |
| Modify | `src/host/service/remote-operations.ts` | `stageAction` 操作体（如走 operations） |
| Modify | `src/host/tools.ts` | `loom_request_review` 回调 `onReview` |
| Modify | `src/host/events.ts` | `LoomAgent.followup` 可选能力 |
| Modify | `src/ports/loom-host.ts` | `stageAction` |
| Modify | `src/platform/dsh/host-adapter.ts` | `ui.remote.loom.stageAction` |
| Modify | `src/client/features/task/LoomTaskWorkbench.tsx` | 嵌入 stepper + 产物卡 |
| Modify | `src/client/features/task/LoomOutcomePanel.tsx` | 人工 gate 审批区 |
| Modify | `src/client/features/task/TaskForm.tsx` | flow 区块 |
| Modify | `src/client/features/forms/drafts.ts` | `TaskMetadataDraft.flow` |
| Modify | `src/client/features/dialogs/LoomFormDialogs.tsx` | flow 透传 |
| Modify | `src/client/shell/LoomBottomPanel.tsx` | 第 8 个「阶段」tab |
| Modify | `src/client/shell/LoomSidebar.tsx` | 待审批聚合条 |
| Modify | `src/client/LoomPanel.tsx` | stageAction 透传、pane 内容 |
| Modify | `src/client/shared/locales.ts` | 新文案 |
| Modify | `src/client/shared/projection.ts` | `pendingApprovalTasks` |
| Modify | `tests/typert-artifacts.spec.ts` | 新 RPC schema 断言 |
| Modify | `package.json` / `CHANGELOG.md` | 版本与变更记录 |

**dev-flow（`ouro-provider/ouro-provider`）**

| 动作 | 文件 | 职责 |
|---|---|---|
| Create | `package.json`（root） | private workspace root |
| Create | `pnpm-workspace.yaml` | `packages/*` |
| Create | `tsconfig.base.json` | 共享 TS 配置 |
| Move | `src/ tests/ locale/ icon.svg/ cordis.patch.yml/ tsup.config.ts tsconfig.json package.json` → `packages/extension-test/` | ouro-provider 迁入 |
| Modify | `packages/extension-test/package.json` | 改名 `@loom/ext-test`，更新 link 与 peer |
| Modify | `packages/extension-test/tsup.config.ts` | banner id 改 `@loom/ext-test` |
| Modify | `packages/extension-test/cordis.patch.yml` | name 改 `@loom/ext-test` |
| Create | `packages/extension-requirement/` | 需求阶段扩展 |
| Create | `packages/preset/` | `@loom/dev-flow-preset` + skills |
| Create | `packages/preset/skills/requirement-author/SKILL.md` | 阶段规范 |
| Create | `packages/preset/presets/dev-flow-standard.patch.yml` | preset 声明 |
| Create | `packages/preset/cordis.patch.yml` | 扩展的 profile 级挂载 |
| Create | `packages/extension-requirement/tests/contract.spec.ts` | submit/list/check/gateChecks |

---

## 2. 冻结契约（实现前先对齐）

### 2.1 Flow domain types

`src/domain/flow.ts`：

```ts
/** Pure dev-flow vocabulary shared by catalog, Host and client. */

export type StageStatus =
  | 'pending' | 'running' | 'awaiting_review' | 'passed' | 'failed' | 'skipped' | 'paused'

export type GateKind = 'auto' | 'human'
export type CompletionBasis = 'user' | 'auto'
export type StageActor = 'user' | 'agent' | 'machine'
export type StageHistoryKind =
  | 'gate_request' | 'gate_approve' | 'gate_fail' | 'gate_reject'
  | 'stage_enter' | 'stage_retry'

export interface GateCheck { readonly id: string; readonly label: string }
export interface GateSpec {
  readonly kind: GateKind
  readonly checks?: readonly GateCheck[]
}
export interface StageRef {
  readonly extensionId: string
  readonly gate?: GateSpec
}
export interface TaskFlowConfig {
  readonly presetId: string
  readonly stages: readonly StageRef[]
}
export interface StageFailure {
  readonly id: string
  readonly severity: 'error' | 'warn'
  readonly file?: string
  readonly message: string
}
export interface CheckResult {
  readonly ok: boolean
  readonly failures: readonly StageFailure[]
}
export interface GateState {
  readonly kind: GateKind
  readonly status: 'pending' | 'passed' | 'failed'
  readonly checks: readonly GateCheck[]
}
export interface StageRecord {
  readonly extensionId: string
  readonly status: StageStatus
  readonly activity?: string
  readonly failures?: readonly StageFailure[]
  readonly feedback?: string
  readonly gate?: GateState
  readonly completionBasis?: CompletionBasis
  readonly enteredAt?: string
  readonly updatedAt?: string
}
export interface StageHistoryEntry {
  readonly at: string
  readonly kind: StageHistoryKind
  readonly from: StageStatus
  readonly to: StageStatus
  readonly by: StageActor
  readonly note?: string
}
export interface TaskFlowState {
  readonly current: number
  readonly stages: readonly StageRecord[]
  readonly history: readonly StageHistoryEntry[]
}
export interface StageArtifact {
  readonly id: string
  readonly stageId: string
  readonly content: string
  readonly at: string
  readonly updatedAt: string
  readonly by: 'agent' | 'human' | 'machine'
  readonly externalRef: string
}

export const STAGE_ARTIFACT_MAX_CHARS = 65536
export const STAGE_FEEDBACK_MAX_CHARS = 2000
export const STAGE_HISTORY_LIMIT = 20

export function initialFlowState(flow: TaskFlowConfig): TaskFlowState
/** Enter the first pending stage; idempotent when a stage is already active. */
export function startFlowState(flow: TaskFlowConfig, state: TaskFlowState): TaskFlowState
export function resolveGate(flow: TaskFlowConfig, index: number, extensionChecks: readonly GateCheck[]): GateSpec
export function requestReview(flow: TaskFlowConfig, state: TaskFlowState, by: StageActor, note?: string): TaskFlowState
/** Auto gate passed: running → passed with completionBasis auto, then enter the next stage. */
export function completeStage(flow: TaskFlowConfig, state: TaskFlowState, by: StageActor): TaskFlowState
/** Human gate passed: awaiting_review → passed with completionBasis user, then enter the next stage. */
export function approveStage(flow: TaskFlowConfig, state: TaskFlowState, by: StageActor): TaskFlowState
export function rejectStage(flow: TaskFlowConfig, state: TaskFlowState, feedback: string, by: StageActor): TaskFlowState
export function failStage(flow: TaskFlowConfig, state: TaskFlowState, failures: readonly StageFailure[], by: StageActor): TaskFlowState
export function retryStage(flow: TaskFlowConfig, state: TaskFlowState, by: StageActor): TaskFlowState
export function fallbackStage(flow: TaskFlowConfig, state: TaskFlowState, by: StageActor): TaskFlowState
export function pauseStage(flow: TaskFlowConfig, state: TaskFlowState, by: StageActor): TaskFlowState
export function resumeStage(flow: TaskFlowConfig, state: TaskFlowState, by: StageActor): TaskFlowState
export function stageActivity(flow: TaskFlowConfig, state: TaskFlowState): StageActivity
export interface StageActivity {
  readonly stage: string
  readonly status: StageStatus
  readonly activity: string
  readonly gate?: { readonly kind: GateKind; readonly status: 'pending' | 'passed' | 'failed' }
}
```

> 为什么 history 增加 `gate_request`：设计书列的四种 kind 没有「进入待审批」事件，
> 但审批时间线需要它；这是对设计书枚举的显式扩展，写进 CHANGELOG。

### 2.2 Extension contract

`src/api/extensions.ts` 新增：

```ts
import type { GateCheck, StageArtifact } from '../domain/flow.ts'

export interface LoomArtifactWriteInput {
  readonly content: string
  readonly expectedUpdatedAt?: string
}
export interface LoomArtifactWriteOutput {
  readonly id: string
  readonly externalRef: string
  readonly updatedAt: string
}
/** Host-owned artifact access scoped to one extension call. */
export interface LoomArtifactAccess {
  write(input: LoomArtifactWriteInput): Promise<LoomArtifactWriteOutput>
  list(input?: { readonly stageId?: string }): Promise<readonly StageArtifact[]>
  read(input: { readonly id: string }): Promise<StageArtifact | undefined>
}
export interface LoomExtensionCallServices {
  readonly artifacts: LoomArtifactAccess
}
export interface ControlledApiDefinition<Input, Output> {
  readonly method: string
  readonly parse: (input: unknown) => Input
  readonly handle: (
    input: Input,
    caller: LoomExtensionCaller,
    services: LoomExtensionCallServices,
  ) => Output | Promise<Output>
}
export interface LoomExtensionDefinition<ProviderConfig> {
  readonly id: LoomExtensionId
  readonly defaultEnabled: boolean
  /** Static, code-owned approval checklist; never LLM-generated. */
  readonly gateChecks?: readonly GateCheck[]
  readonly profileConfig: ProviderConfig
  readonly validateProfileConfig: (value: unknown) => ProviderConfig
  readonly activate: (context: LoomExtensionContext<ProviderConfig>) => LoomExtensionActivation
}
export interface LoomExtensionInfo {
  readonly extensionId: LoomExtensionId
  readonly defaultEnabled: boolean
  readonly gateChecks: readonly GateCheck[]
  readonly activated: boolean
  readonly methods: readonly string[]
  readonly capabilities: readonly ExtensionCapability[]
}
export interface LoomExtensionPorts {
  /** Host-owned artifact store; the extension never reads catalog directly. */
  readonly artifacts: {
    access(input: {
      readonly extensionId: LoomExtensionId
      readonly caller: LoomExtensionCaller
    }): LoomArtifactAccess
  }
}
export interface LoomExtensionHostOptions {
  readonly logger?: LoomExtensionLogger | undefined
  readonly ports?: LoomExtensionPorts | undefined
}
```

`LoomExtensionHost` 本身不变；`register` 保留 definition 的 `gateChecks`，
`listExtensions()` 返回 `gateChecks: definition.gateChecks ?? []`，
`callControlledApi` 在调用 `entry.invoke` 时传入 `services`。

### 2.3 Wire types

`src/api/core-requests.ts`：

```ts
import type { GateSpec } from '../domain/flow.ts'

export interface TaskFlowInput {
  readonly presetId?: string
  readonly stages: readonly {
    readonly extensionId: string
    readonly gate?: GateSpec
  }[]
}
export interface CreateTaskRequest {
  // ...existing fields
  readonly flow?: TaskFlowInput
}
export interface UpdateTaskRequest {
  // ...existing fields
  readonly flow?: TaskFlowInput
}
export type StageActionKind =
  | 'request_review' | 'approve' | 'reject' | 'retry' | 'fallback' | 'takeover' | 'resume'
export interface StageActionRequest {
  readonly taskId: string
  readonly action: StageActionKind
  /** Required when action is reject. */
  readonly feedback?: string
  readonly basis?: string
}
```

`LoomHostPort` 新增：

```ts
stageAction(request: StageActionRequest): Promise<RemoteResult<TaskRecord>>
```

`host-adapter.ts`：

```ts
stageAction: (request: StageActionRequest) =>
  notified(ui.remote.loom.stageAction(request), 'notice.stageMoved'),
```

### 2.4 单阶段转换表

| 当前 | 事件 | 下一 | 触发 |
|---|---|---|---|
| `pending` | `stage_enter` | `running` | 状态机（startAttempt） |
| `running` | `submit` | `running` | agent（幂等） |
| `running` | `complete`（auto gate） | `passed` / `failed` | 状态机调 check |
| `running` | `request_review` | `awaiting_review` | agent / owner |
| `awaiting_review` | `approve` | `passed` | 人 |
| `awaiting_review` | `reject(feedback)` | `running` | 人 |
| `awaiting_review` | `review_timeout` | `running`（fallback） | 状态机（本切片只留纯函数） |
| `failed` | `retry` | `running` | agent / 人 |
| `failed` | `takeover` | `paused` | 人 |
| `paused` | `resume` | `running` | 人 |
| `failed` | `fallback` | `pending`（当前）/ `running`（上一阶段） | 人 |

`passed` 是阶段终态：`approveStage` 自动把下一阶段置 `running`；最后一阶段通过时
task 转 `completed`（`completionBasis: 'user'`）。

### 2.5 gate 解析

```ts
resolveGate(flow, index, extensionChecks) =
  flow.stages[index].gate?.checks !== undefined
    ? { ...flow.stages[index].gate, checks: flow.stages[index].gate.checks }
    : { kind: flow.stages[index].gate?.kind ?? 'human', checks: extensionChecks }
```

- `kind: 'auto'`：`check` 返回 `ok: true` → `passed`；`ok: false` → `failed` + failures。
- `kind: 'human'`：`loom_request_review` 或 owner 的 `request_review` → `awaiting_review`。
- `check` 抛错/超时：状态机把 gate 降级为人工（`gate.kind = 'human'`），
  阶段转 `awaiting_review`，`history` 记 `gate_request` + 降级原因。
- 扩展未启用/缺失：`skipped`，即时视为 `passed`。

### 2.6 产物规则

- `submit` 文本产物存 catalog 的 `TaskRecord.artifacts`，`externalRef = loom:<taskId>/<stageId>`。
- 扩展执行产物（run/report）仍存扩展侧；catalog 只存引用。
- `write` 幂等：相同 `content` 已存在时返回同一 `id`，不追加。
- 乐观锁：`expectedUpdatedAt` 必须等于该 stage 最新产物的 `updatedAt`，
  否则抛 `LoomExtensionError('revision-conflict', ...)`。
- `content` 由 Host 截断到 `STAGE_ARTIFACT_MAX_CHARS`；扩展的 `parse` 也校验同一上限。

### 2.7 驳回反馈回流

- `reject` 必须带非空 `feedback`（Remote zod superRefine）。
- 状态机写 `stage.feedback` 与 `history`（`gate_reject`），task 转 `running`。
- Host 找到该 task 最近一次 attempt 的最后一个 session，调用
  `LoomAgent.followup(userMessage)`，把「驳回意见 + 未完成检查项」送进会话；
  没有 live Agent 时只存 feedback，UI 可见，不报错。
- `followup` 消息内容固定格式：

```text
当前阶段「需求」被驳回，请根据以下反馈继续修改并重新提交：
<feedback>

未完成检查项：
- <label>（<id>）
```

---

## 3. 任务列表

### Task 0：基线、依赖与隔离验证骨架

**Files:**
- Create: `scripts/devflow-smoke.mjs`
- Modify: `package.json`（仅在需要时加脚本）

- [ ] **Step 1: 安装并跑通基线**

```bash
cd /Users/zhengyanxiong/Work/workspace/dsh-extention/workloom/dsh-workloom
pnpm install
DSH_HARNESS=/Users/zhengyanxiong/Work/workspace/dsh-extention/dsh-harness/deepseek-harness pnpm run typecheck
pnpm test
```

Expected: typecheck 通过，现有测试全绿。若 `pnpm install` 网络失败，记录失败命令与原因，
不要跳过基线段。

- [ ] **Step 2: 建立独立 smoke 脚本骨架**

`scripts/devflow-smoke.mjs` 先只做「启动隔离实例并打印 token URL」：

```js
/**
 * Start an isolated DSH profile for dev-flow verification.
 *
 * Never touches the user's 50929/3080/3099 instances: a fresh DSH_HOME,
 * a dedicated profile and port 3091 are used for every run.
 */
import { execFile, spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { mkdtemp, mkdir, writeFile, symlink } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const workspace = resolve(root, '../..')
const harness = process.env.DSH_HARNESS ?? resolve(workspace, 'dsh-harness/deepseek-harness')
const devflow = process.env.DEVFLOW_REPO ?? resolve(workspace, 'ouro-provider/ouro-provider')
const port = Number(process.env.DEVFLOW_SMOKE_PORT ?? 3091)
const profile = 'devflow-smoke'

async function assertPortFree() {
  await new Promise((resolvePromise, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => server.close(resolvePromise))
  })
}

async function prepareProfile(smokeHome) {
  const profileDir = join(smokeHome, 'profiles', profile)
  await mkdir(join(profileDir, 'node_modules'), { recursive: true })
  await writeFile(join(profileDir, 'package.json'), JSON.stringify({
    name: 'dsh-profile-devflow-smoke',
    private: true,
    dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', 'dsh-workloom', '@loom/dev-flow-preset'] } },
  }))
  await writeFile(join(profileDir, 'cordis.yml'), '[]\n')
  await writeFile(join(profileDir, 'cordis.patch.yml'), '[]\n')
  return profileDir
}

async function startServer(smokeHome) {
  const child = spawn(process.execPath, [
    '--import', 'tsx/esm', 'apps/cli/src/bin.ts',
    '--profile', profile, '--port', String(port), '--no-open',
  ], {
    cwd: harness,
    env: { ...process.env, DSH_HOME: smokeHome, DSH_PROFILE: profile },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  const onData = (chunk) => { output += String(chunk) }
  child.stdout.on('data', onData)
  child.stderr.on('data', onData)
  const deadline = Date.now() + 90_000
  while (Date.now() < deadline) {
    const match = /http:\/\/127\.0\.0\.1:\d+\/\?token=[A-Za-z0-9_-]+/u.exec(output)
    if (match !== null) return { child, url: match[0] }
    if (child.exitCode !== null) throw new Error(`server exited ${String(child.exitCode)}\n${output.slice(-2000)}`)
    await new Promise(resolvePromise => setTimeout(resolvePromise, 200))
  }
  child.kill('SIGTERM')
  throw new Error(`server did not print a token within 90s\n${output.slice(-4000)}`)
}

await assertPortFree()
const smokeHome = await mkdtemp(join(root, '.smoke-devflow-'))
const profileDir = await prepareProfile(smokeHome)
// Later tasks fill the symlinks and the Remote assertions.
void profileDir
const { child, url } = await startServer(smokeHome)
console.log(`devflow smoke URL: ${url}`)
child.kill('SIGTERM')
```

- [ ] **Step 3: 运行骨架**

```bash
cd /Users/zhengyanxiong/Work/workspace/dsh-extention/workloom/dsh-workloom
DSH_HARNESS=/Users/zhengyanxiong/Work/workspace/dsh-extention/dsh-harness/deepseek-harness \
  node scripts/devflow-smoke.mjs
```

Expected: 打印 `devflow smoke URL: http://127.0.0.1:3091/?token=...`，退出后端口释放。
此步骤不修改 50929 实例。

- [ ] **Step 4: Commit**

```bash
git add scripts/devflow-smoke.mjs
git commit -m "test(workloom): add the isolated dev-flow smoke harness"
```

**Acceptance**
- [ ] `pnpm run typecheck`、`pnpm test` 通过。
- [ ] smoke 脚本在 3091 启动独立实例并打印 URL。
- [ ] 50929 实例无影响。

---

### Task 1：Flow domain 与纯转换

**Files:**
- Create: `src/domain/flow.ts`
- Create: `tests/flow.spec.ts`

- [ ] **Step 1: 写失败测试**

`tests/flow.spec.ts`：

```ts
import { describe, expect, it } from 'vitest'
import {
  approveStage, completeStage, fallbackStage, initialFlowState, pauseStage, rejectStage,
  requestReview, resolveGate, resumeStage, retryStage, failStage, startFlowState,
  type TaskFlowConfig,
} from '../src/domain/flow.ts'

const flow: TaskFlowConfig = {
  presetId: 'dev-flow-standard',
  stages: [{ extensionId: 'requirement', gate: { kind: 'human' } }],
}

describe('flow domain', () => {
  it('creates every stage pending, then enters the first one', () => {
    const pending = initialFlowState(flow)
    expect(pending.current).toBe(0)
    expect(pending.stages[0]?.status).toBe('pending')
    const started = startFlowState(flow, pending)
    expect(started.stages[0]?.status).toBe('running')
    expect(started.stages[0]?.gate).toEqual({ kind: 'human', status: 'pending', checks: [] })
    expect(startFlowState(flow, started)).toEqual(started)
  })

  it('moves running to awaiting_review and back', () => {
    const review = requestReview(flow, startFlowState(flow, initialFlowState(flow)), 'agent')
    expect(review.stages[0]?.status).toBe('awaiting_review')
    const rejected = rejectStage(flow, review, '边界不清', 'user')
    expect(rejected.stages[0]?.status).toBe('running')
    expect(rejected.stages[0]?.feedback).toBe('边界不清')
    expect(rejected.history.at(-1)?.kind).toBe('gate_reject')
  })

  it('approves the last stage with completionBasis user', () => {
    const review = requestReview(flow, startFlowState(flow, initialFlowState(flow)), 'agent')
    const approved = approveStage(flow, review, 'user')
    expect(approved.stages[0]?.status).toBe('passed')
    expect(approved.stages[0]?.completionBasis).toBe('user')
    expect(approved.history.at(-1)?.kind).toBe('gate_approve')
  })

  it('completes an auto gate with completionBasis auto', () => {
    const started = startFlowState(flow, initialFlowState(flow))
    const completed = completeStage(flow, started, 'machine')
    expect(completed.stages[0]?.status).toBe('passed')
    expect(completed.stages[0]?.completionBasis).toBe('auto')
    expect(completed.history.at(-1)?.kind).toBe('gate_approve')
  })

  it('rejects blank feedback', () => {
    const review = requestReview(flow, startFlowState(flow, initialFlowState(flow)), 'agent')
    expect(() => rejectStage(flow, review, '   ', 'user')).toThrow(/feedback/u)
  })

  it('supports retry, takeover and resume', () => {
    const review = requestReview(flow, startFlowState(flow, initialFlowState(flow)), 'agent')
    const failed = failStage(flow, review, [{ id: 'e1', severity: 'error', message: 'bad' }], 'machine')
    expect(failed.stages[0]?.status).toBe('failed')
    const retried = retryStage(flow, failed, 'user')
    expect(retried.stages[0]?.status).toBe('running')
    const paused = pauseStage(flow, failed, 'user')
    expect(paused.stages[0]?.status).toBe('paused')
    expect(resumeStage(flow, paused, 'user').stages[0]?.status).toBe('running')
  })

  it('falls back to the previous stage', () => {
    const twoStages: TaskFlowConfig = {
      presetId: 'dev-flow-standard',
      stages: [{ extensionId: 'requirement' }, { extensionId: 'design' }],
    }
    const approvedFirst = approveStage(twoStages, requestReview(twoStages, startFlowState(twoStages, initialFlowState(twoStages)), 'agent'), 'user')
    expect(approvedFirst.stages[1]?.status).toBe('running')
    const fellBack = fallbackStage(twoStages, approvedFirst, 'user')
    expect(fellBack.stages[1]?.status).toBe('pending')
    expect(fellBack.stages[0]?.status).toBe('running')
  })

  it('lets flow checks override extension checks', () => {
    const override: TaskFlowConfig = {
      presetId: 'dev-flow-standard',
      stages: [{ extensionId: 'requirement', gate: { kind: 'human', checks: [{ id: 'x', label: 'X' }] } }],
    }
    expect(resolveGate(override, 0, [{ id: 'y', label: 'Y' }]).checks).toEqual([{ id: 'x', label: 'X' }])
    expect(resolveGate(flow, 0, [{ id: 'y', label: 'Y' }]).checks).toEqual([{ id: 'y', label: 'Y' }])
  })
})
```

- [ ] **Step 2: 运行，确认失败**

```bash
pnpm exec vitest run tests/flow.spec.ts
```

Expected: FAIL，`src/domain/flow.ts` 不存在。

- [ ] **Step 3: 实现 `src/domain/flow.ts`**

按 §2.1 的类型与函数实现。关键点：

```ts
const EMPTY_CHECKS: readonly GateCheck[] = []

function requireStage(flow: TaskFlowConfig, index: number): StageRef {
  const stage = flow.stages[index]
  if (stage === undefined) throw new Error('flow stage is missing at index ' + String(index))
  return stage
}

function appendHistory(
  state: TaskFlowState,
  entry: StageHistoryEntry,
): TaskFlowState {
  return { ...state, history: [...state.history, entry].slice(-STAGE_HISTORY_LIMIT) }
}

function patchStage(
  state: TaskFlowState,
  index: number,
  patch: Partial<StageRecord>,
  at: string,
): TaskFlowState {
  const current = state.stages[index]
  if (current === undefined) throw new Error('stage record is missing at index ' + String(index))
  const stages = state.stages.map((stage, offset) =>
    offset === index ? { ...stage, ...patch, updatedAt: at } : stage,
  )
  return { ...state, stages }
}

function nowIso(): string { return new Date().toISOString() }
```

`initialFlowState` / `startFlowState`：

```ts
export function initialFlowState(flow: TaskFlowConfig): TaskFlowState {
  if (flow.stages.length === 0) throw new Error('flow needs at least one stage')
  const stages = flow.stages.map((stage) => ({
    extensionId: stage.extensionId,
    status: 'pending' as const,
    ...(stage.gate === undefined ? {} : {
      gate: {
        kind: stage.gate.kind,
        status: 'pending' as const,
        checks: stage.gate.checks ?? EMPTY_CHECKS,
      },
    }),
  }))
  return { current: 0, stages, history: [] }
}

export function startFlowState(flow: TaskFlowConfig, state: TaskFlowState): TaskFlowState {
  const active = state.stages.some(stage => stage.status !== 'pending' && stage.status !== 'skipped')
  if (active) return state
  const at = nowIso()
  const next = patchStage(state, 0, {
    status: 'running',
    enteredAt: at,
    activity: '执行中',
  }, at)
  return appendHistory(next, {
    at, kind: 'stage_enter', from: 'pending', to: 'running', by: 'machine',
  })
}
```

`requestReview`：

```ts
export function requestReview(
  flow: TaskFlowConfig,
  state: TaskFlowState,
  by: StageActor,
  note?: string,
): TaskFlowState {
  const index = state.current
  const record = state.stages[index]
  const stage = requireStage(flow, index)
  if (record?.status !== 'running') throw new Error('only a running stage can request review')
  const at = nowIso()
  const kind = stage.gate?.kind ?? 'human'
  const checks = stage.gate?.checks ?? record.gate?.checks ?? EMPTY_CHECKS
  const next = patchStage(state, index, {
    status: 'awaiting_review',
    gate: { kind, status: 'pending', checks },
    activity: '等待人工审批',
  }, at)
  return appendHistory(next, {
    at, kind: 'gate_request', from: 'running', to: 'awaiting_review', by,
    ...(note === undefined ? {} : { note }),
  })
}
```

`approveStage`：

```ts
export function approveStage(flow: TaskFlowConfig, state: TaskFlowState, by: StageActor): TaskFlowState {
  const index = state.current
  const record = state.stages[index]
  if (record?.status !== 'awaiting_review') throw new Error('only an awaiting_review stage can be approved')
  const at = nowIso()
  const gate = record.gate ?? { kind: 'human' as const, status: 'pending' as const, checks: EMPTY_CHECKS }
  let next = patchStage(state, index, {
    status: 'passed',
    gate: { ...gate, status: 'passed' },
    completionBasis: by === 'user' ? 'user' : 'auto',
    activity: '已通过',
  }, at)
  next = appendHistory(next, {
    at, kind: 'gate_approve', from: 'awaiting_review', to: 'passed', by,
  })
  const following = index + 1
  if (following < flow.stages.length) {
    next = patchStage({ ...next, current: following }, following, {
      status: 'running',
      enteredAt: at,
      activity: '执行中',
    }, at)
    next = appendHistory(next, {
      at, kind: 'stage_enter', from: 'pending', to: 'running', by: 'machine',
    })
  }
  return next
}
```

`completeStage`（auto gate）：

```ts
export function completeStage(flow: TaskFlowConfig, state: TaskFlowState, by: StageActor): TaskFlowState {
  const index = state.current
  const record = state.stages[index]
  if (record?.status !== 'running') throw new Error('only a running stage can complete')
  const at = nowIso()
  const gate = record.gate ?? { kind: 'auto' as const, status: 'pending' as const, checks: EMPTY_CHECKS }
  let next = patchStage(state, index, {
    status: 'passed',
    gate: { ...gate, status: 'passed' },
    completionBasis: 'auto',
    activity: '自动门禁通过',
  }, at)
  next = appendHistory(next, {
    at, kind: 'gate_approve', from: 'running', to: 'passed', by,
  })
  const following = index + 1
  if (following < flow.stages.length) {
    next = patchStage({ ...next, current: following }, following, {
      status: 'running', enteredAt: at, activity: '执行中',
    }, at)
    next = appendHistory(next, {
      at, kind: 'stage_enter', from: 'pending', to: 'running', by: 'machine',
    })
  }
  return next
}
```

`rejectStage`、`failStage`、`retryStage`、`fallbackStage`、`pauseStage`、`resumeStage`、
`stageActivity` 按转换表实现；`rejectStage` 对空白 feedback 抛 `Error('feedback is required')`。
`fallbackStage` 在当前 index 为 0 时只把当前阶段重置为 `running`（没有上一阶段可退）。

- [ ] **Step 4: 运行测试**

```bash
pnpm exec vitest run tests/flow.spec.ts
```

Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add src/domain/flow.ts tests/flow.spec.ts
git commit -m "feat(workloom): add the dev-flow stage domain model"
```

**Acceptance**
- [ ] 7 个子状态和转换表都有测试覆盖。
- [ ] `resolveGate` 的覆盖/默认两条路径都有测试。
- [ ] domain 不导入 React/Node/DSH 运行时。

---

### Task 2：扩展契约的 gateChecks 与 Host-owned artifacts

**Files:**
- Modify: `src/api/extensions.ts`
- Modify: `src/host/extension-host.ts`
- Create: `src/host/service/stage-artifacts.ts`
- Modify: `tests/contracts/extension-host.spec.ts`
- Create: `tests/stage-artifacts.spec.ts`

- [ ] **Step 1: 写契约测试**

在 `tests/contracts/extension-host.spec.ts` 增加：

```ts
it('exposes declared gateChecks before activation', () => {
  const host = createLoomExtensionHost()
  host.register({
    id: brandString<LoomExtensionId>('requirement'),
    defaultEnabled: true,
    gateChecks: [{ id: 'verifiable', label: '需求可验证' }],
    profileConfig: {},
    validateProfileConfig: () => ({}),
    activate: () => ({ dispose() {} }),
  })
  expect(host.listExtensions()[0]?.gateChecks).toEqual([
    { id: 'verifiable', label: '需求可验证' },
  ])
})

it('passes artifact services into a controlled API handler', async () => {
  const writes: unknown[] = []
  const host = createLoomExtensionHost({
    ports: {
      artifacts: {
        access: () => ({
          write: async (input) => {
            writes.push(input)
            return { id: 'artifact-1', externalRef: 'loom:t/s', updatedAt: '2026-12-07T00:00:00.000Z' }
          },
          list: async () => [],
          read: async () => undefined,
        }),
      },
    },
  })
  host.register({
    id: brandString<LoomExtensionId>('requirement'),
    defaultEnabled: true,
    profileConfig: {},
    validateProfileConfig: () => ({}),
    activate: (context) => {
      const dispose = context.registerControlledApi({
        method: 'requirement.submit',
        parse: (input) => input as { content: string },
        handle: async (input, _caller, services) => services.artifacts.write(input),
      })
      return { dispose }
    },
  })
  const sessionId = brandString<LoomSessionId>('session-1')
  const taskId = brandString<LoomTaskId>('task-1')
  host.bindSession({ sessionId, taskId })
  await host.callExtension({
    sessionId, taskId,
    extensionId: brandString<LoomExtensionId>('requirement'),
    method: 'requirement.submit',
    input: { content: 'spec' },
    enabled: true,
  })
  expect(writes).toEqual([{ content: 'spec' }])
})
```

- [ ] **Step 2: 运行，确认失败**

```bash
pnpm exec vitest run tests/contracts/extension-host.spec.ts
```

Expected: FAIL，`gateChecks`/`ports` 未定义。

- [ ] **Step 3: 修改 `src/api/extensions.ts`**

按 §2.2 增加 `GateCheck` 导入、`LoomArtifactAccess`、`LoomExtensionCallServices`、
`LoomExtensionPorts`、`LoomExtensionHostOptions.ports`、`LoomExtensionDefinition.gateChecks`、
`LoomExtensionInfo.gateChecks`、`ControlledApiDefinition.handle` 第三参。

- [ ] **Step 4: 修改 `src/host/extension-host.ts`**

- `ApiEntry.invoke` 签名改为 `(input, caller, services) => Promise<unknown>`。
- `toApiEntry` 接收 `ports`，在 `invoke` 内构造：
  ```ts
  const services: LoomExtensionCallServices = {
    artifacts: ports?.artifacts.access({ extensionId, caller }) ?? NULL_ARTIFACTS,
  }
  ```
- `createLoomExtensionHost` 从 `options.ports` 取 `ports`。
- `listExtensions()` 加 `gateChecks: definition.gateChecks ?? []`。
- `callControlledApi` 调 `entry.invoke(input.input, caller, services)`。
- 更新 `tests/contracts/extension-host.spec.ts:239` 的 `LoomExtensionInfo` 字面量，
  补 `gateChecks: []`。

- [ ] **Step 5: 写 artifact access 的单元测试（fake store）**

`tests/stage-artifacts.spec.ts` 使用内存 fake store，先不依赖 catalog：

```ts
import { expect, it } from 'vitest'
import { createStageArtifactAccess, type StageArtifactStore } from '../src/host/service/stage-artifacts.ts'

function fakeStore(): StageArtifactStore & { items: StageArtifact[] } {
  const items: StageArtifact[] = []
  return {
    items,
    list: async () => [...items],
    add: async (input) => {
      const artifact = { ...input, id: `a${items.length + 1}`, at: input.updatedAt }
      items.push(artifact)
      return artifact
    },
  }
}

it('deduplicates identical content and enforces the optimistic lock', async () => {
  const store = fakeStore()
  const access = createStageArtifactAccess({ store, stageId: 'requirement', externalRef: 'loom:task-1/requirement' })
  const first = await access.write({ content: 'spec' })
  const again = await access.write({ content: 'spec' })
  expect(again.id).toBe(first.id)
  await expect(access.write({ content: 'v2', expectedUpdatedAt: '1999-01-01T00:00:00.000Z' }))
    .rejects.toThrow(/revision-conflict/u)
})
```

- [ ] **Step 6: 实现 `src/host/service/stage-artifacts.ts`**

```ts
import { LoomExtensionError, type LoomArtifactAccess } from '../../api/extensions.ts'
import type { StageArtifact } from '../../domain/flow.ts'
import { STAGE_ARTIFACT_MAX_CHARS } from '../../domain/flow.ts'

/** Narrow persistence port; the catalog implementation arrives with Task 3. */
export interface StageArtifactStore {
  list(): Promise<readonly StageArtifact[]>
  add(input: Omit<StageArtifact, 'id'>): Promise<StageArtifact>
}
export interface StageArtifactRuntime {
  readonly store: StageArtifactStore
  readonly stageId: string
  readonly externalRef: string
}
export function createStageArtifactAccess(runtime: StageArtifactRuntime): LoomArtifactAccess
```

实现 `write`：
- `content = input.content.slice(0, STAGE_ARTIFACT_MAX_CHARS)`；
- `const items = await runtime.store.list()`；
- 找该 stage 最新 artifact；若 `content` 相同 → 返回已有；
- 若 `expectedUpdatedAt` 提供且不等于最新 `updatedAt` → 抛 `new LoomExtensionError('revision-conflict', ...)`；
- 调 `runtime.store.add({ stageId, content, at, updatedAt: at, by: 'agent', externalRef })`；
- 返回 `{ id, externalRef, updatedAt }`。

`list` / `read` 直接读 `runtime.store`，`list` 可按 `stageId` 过滤。

- [ ] **Step 7: 运行测试与 typecheck**

```bash
pnpm exec vitest run tests/contracts/extension-host.spec.ts tests/stage-artifacts.spec.ts
pnpm run typecheck
```

Expected: PASS。真实 catalog store 的接线放到 Task 6（`StageArtifactStore` 适配
`catalog.snapshot()` / `catalog.addStageArtifact()`）。

- [ ] **Step 8: Commit**

```bash
git add src/api/extensions.ts src/host/extension-host.ts src/host/service/stage-artifacts.ts tests
git commit -m "feat(workloom): expose extension gate checks and host-owned artifacts"
```

**Acceptance**
- [ ] `gateChecks` 在未激活时可见。
- [ ] controlled API 能拿到 `services.artifacts`。
- [ ] 产物写入幂等、乐观锁冲突有结构化错误。

---

### Task 3：catalog 持久化 flow / flowState / artifacts

**Files:**
- Modify: `src/api/records.ts`
- Modify: `src/domain/task.ts`
- Modify: `src/host/catalog/schema.ts`
- Modify: `src/host/catalog/contract.ts`
- Modify: `src/host/catalog.ts`
- Modify: `src/host/catalog/task-crud.ts`
- Create: `src/host/catalog/task-flow.ts`
- Create: `tests/catalog-flow.spec.ts`

- [ ] **Step 1: 写失败测试**

`tests/catalog-flow.spec.ts`（使用临时目录创建 catalog，模式参考 `tests/catalog.spec.ts`）：

```ts
it('persists flow, flowState and artifacts on the task record', async () => {
  const { catalog, taskId } = await createFlowCatalog()
  const started = await catalog.startFlow(taskId)
  expect(started.flowState?.stages[0]?.status).toBe('running')
  const task = await catalog.applyStageState(taskId, {
    flowState: started.flowState!,
    actor: 'agent',
    targetStatus: 'review',
    audit: 'task.review-requested',
  })
  expect(task.flow?.stages[0]?.extensionId).toBe('requirement')
  expect(task.flowState?.stages[0]?.status).toBe('running')
  expect(task.status).toBe('review')
  const artifact = await catalog.addStageArtifact(taskId, {
    stageId: 'requirement',
    content: 'spec',
    by: 'agent',
    externalRef: `loom:${taskId}/requirement`,
  })
  expect(artifact.id).toBeTruthy()
  expect(catalog.snapshot().tasks[0]?.artifacts?.[0]?.content).toBe('spec')
})

it('rejects a flow whose stages are empty', async () => {
  const { catalog } = await createFlowCatalog()
  await expect(catalog.createTask(versionId, 'task', { flow: { presetId: 'x', stages: [] } }))
    .rejects.toThrow(/flow/u)
})
```

- [ ] **Step 2: 运行，确认失败**

```bash
pnpm exec vitest run tests/catalog-flow.spec.ts
```

Expected: FAIL，字段/方法不存在。

- [ ] **Step 3: 扩展 `src/api/records.ts`**

```ts
import type { StageArtifact, TaskFlowConfig, TaskFlowState } from '../domain/flow.ts'

export interface TaskRecord extends Task {
  // ...existing fields
  /** Declared dev-flow stages; absent keeps the legacy task lifecycle. */
  flow?: TaskFlowConfig | undefined
  /** Runtime stage state aligned with `flow.stages`; absent when no flow ran. */
  flowState?: TaskFlowState | undefined
  /** Host-owned stage artifacts, newest last; bounded by the catalog. */
  artifacts?: readonly StageArtifact[] | undefined
}
```

- [ ] **Step 4: 扩展 `src/host/catalog/schema.ts`**

新增 zod schema：

```ts
const gateCheckSchema = z.strictObject({ id: text, label: text })
const gateSpecSchema = z.strictObject({
  kind: z.enum(['auto', 'human']),
  checks: z.array(gateCheckSchema).max(20).optional(),
})
const stageRefSchema = z.strictObject({
  extensionId: z.string().min(1).max(120),
  gate: gateSpecSchema.optional(),
})
export const taskFlowConfigSchema = z.strictObject({
  presetId: z.string().max(200),
  stages: z.array(stageRefSchema).min(1).max(20),
})
const stageFailureSchema = z.strictObject({
  id: text,
  severity: z.enum(['error', 'warn']),
  file: z.string().max(4096).optional(),
  message: z.string().max(2000),
})
const gateStateSchema = z.strictObject({
  kind: z.enum(['auto', 'human']),
  status: z.enum(['pending', 'passed', 'failed']),
  checks: z.array(gateCheckSchema).max(20),
})
const stageRecordSchema = z.strictObject({
  extensionId: z.string().min(1).max(120),
  status: z.enum(['pending', 'running', 'awaiting_review', 'passed', 'failed', 'skipped', 'paused']),
  activity: z.string().max(200).optional(),
  failures: z.array(stageFailureSchema).max(50).optional(),
  feedback: z.string().max(2000).optional(),
  gate: gateStateSchema.optional(),
  completionBasis: z.enum(['user', 'auto']).optional(),
  enteredAt: isoTimestamp.optional(),
  updatedAt: isoTimestamp.optional(),
})
const stageHistorySchema = z.strictObject({
  at: isoTimestamp,
  kind: z.enum(['gate_request', 'gate_approve', 'gate_fail', 'gate_reject', 'stage_enter', 'stage_retry']),
  from: z.enum(['pending', 'running', 'awaiting_review', 'passed', 'failed', 'skipped', 'paused']),
  to: z.enum(['pending', 'running', 'awaiting_review', 'passed', 'failed', 'skipped', 'paused']),
  by: z.enum(['user', 'agent', 'machine']),
  note: z.string().max(2000).optional(),
})
export const taskFlowStateSchema = z.strictObject({
  current: z.number().int().nonnegative(),
  stages: z.array(stageRecordSchema).min(1).max(20),
  history: z.array(stageHistorySchema).max(20),
})
const stageArtifactSchema = z.strictObject({
  id: text,
  stageId: z.string().min(1).max(120),
  content: z.string().max(65536),
  at: isoTimestamp,
  updatedAt: isoTimestamp,
  by: z.enum(['agent', 'human', 'machine']),
  externalRef: z.string().max(500),
})
```

在 `taskSchema` 增加可选字段：

```ts
const taskSchema = z.strictObject({
  // ...existing
  flow: taskFlowConfigSchema.optional(),
  flowState: taskFlowStateSchema.optional(),
  artifacts: z.array(stageArtifactSchema).max(20).optional(),
})
```

在 `parseCatalog`/admission 中增加一致性校验：若 `flowState` 存在，长度必须等于
`flow.stages.length`，且 `flowState.current < flow.stages.length`。

- [ ] **Step 5: 扩展 `TaskRecord` 的创建/更新**

`CreateTaskOptions` 增加：

```ts
readonly flow?: TaskFlowConfig | undefined
```

`createTask` 中：

```ts
const flow = options.flow
if (flow !== undefined) {
  if (flow.stages.length === 0) throw new CatalogError('invalid_task')
  if (new Set(flow.stages.map(stage => stage.extensionId)).size !== flow.stages.length) {
    throw new CatalogError('invalid_task')
  }
}
const record: TaskRecord = {
  ...pendingTask(...),
  ...(flow === undefined ? {} : { flow, flowState: initialFlowState(flow) }),
  // ...
}
```

`updateTask` 只在 `task.attempts.length === 0` 时允许改 flow；否则抛 `invalid_task`。

- [ ] **Step 6: 新增 `src/host/catalog/task-flow.ts`**

```ts
export interface TaskFlowRuntime {
  transaction<T>(operation: (draft: CatalogSnapshot) => Promise<T> | T): Promise<T>
  recordAudit(draft: CatalogSnapshot, event: AuditEvent, actor: AuditEntry['actor'], fields?: Omit<AuditEntry, 'id' | 'at' | 'event' | 'actor'>): void
}

export function applyStageState(runtime, taskId, input: {
  flowState: TaskFlowState
  targetStatus?: TaskStatus
  actor: 'human' | 'agent'
  audit: AuditEvent
  detail?: string
}): Promise<TaskRecord>

export function startFlow(runtime, taskId): Promise<TaskRecord>
export function addStageArtifact(runtime, taskId, input: Omit<StageArtifact, 'id' | 'at' | 'updatedAt'>): Promise<StageArtifact>
```

`applyStageState`：
- `taskIn(draft, taskId)`；
- 校验 `task.flow` 存在且 `flowState` 与新状态长度一致；
- 若 `targetStatus` 且不同于当前状态，调 `transitionTaskState(task, targetStatus, actor)`；
- 写 `{ ...task, flowState, updatedAt: nowIso() }`；
- `recordAudit`。

`addStageArtifact`：
- 读 task；找同 stage 同 content 的最新 artifact；相同则返回；
- `id = randomUUID()`，`at = updatedAt = nowIso()`；
- 追加并保留最近 20 条；写回。

- [ ] **Step 7: 接进 `Catalog` 接口与聚合**

`src/host/catalog/contract.ts` 增加：

```ts
startFlow(taskId: TaskRecord['id']): Promise<TaskRecord>
applyStageState(taskId: TaskRecord['id'], input: {
  flowState: TaskFlowState
  targetStatus?: TaskStatus
  actor: 'human' | 'agent'
  audit: AuditEvent
  detail?: string
}): Promise<TaskRecord>
addStageArtifact(taskId: TaskRecord['id'], input: Omit<StageArtifact, 'id' | 'at' | 'updatedAt'>): Promise<StageArtifact>
```

`src/host/catalog.ts` 创建 `taskFlow` runtime 并挂到 `api`。

- [ ] **Step 8: 测试与 typecheck**

```bash
pnpm exec vitest run tests/catalog-flow.spec.ts tests/catalog.spec.ts
pnpm run typecheck
```

Expected: PASS。

- [ ] **Step 9: Commit**

```bash
git add src/api/records.ts src/domain/task.ts src/host/catalog src/host/catalog.ts tests/catalog-flow.spec.ts
git commit -m "feat(workloom): persist dev-flow stage state and artifacts"
```

**Acceptance**
- [ ] 旧 catalog（无 flow 字段）仍能加载。
- [ ] flow/flowState/artifacts 随 snapshot 暴露。
- [ ] 空 stages、重复 extensionId、旧 task 改 flow 都被拒绝。

---

### Task 4：Remote `stageAction` 与客户端 port

**Files:**
- Modify: `src/api/core-requests.ts`
- Modify: `src/host/service/requests.ts`
- Modify: `src/host/service.ts`
- Modify: `src/ports/loom-host.ts`
- Modify: `src/platform/dsh/host-adapter.ts`
- Modify: `tests/typert-artifacts.spec.ts`
- Create: `tests/stage-action-request.spec.ts`

- [ ] **Step 1: 写 wire 测试**

`tests/stage-action-request.spec.ts`：

```ts
import { expect, it } from 'vitest'
import { stageActionRequest } from '../src/host/service/requests.ts'

it('requires feedback for reject', () => {
  expect(() => stageActionRequest.parse({ taskId: 't1', action: 'reject' })).toThrow(/feedback/u)
})

it('rejects unknown actions and fields', () => {
  expect(() => stageActionRequest.parse({ taskId: 't1', action: 'explode' })).toThrow()
  expect(() => stageActionRequest.parse({ taskId: 't1', action: 'approve', extra: true })).toThrow()
})

it('admits approve and request_review', () => {
  expect(stageActionRequest.parse({ taskId: 't1', action: 'approve' })).toEqual({ taskId: 't1', action: 'approve' })
})
```

- [ ] **Step 2: 运行，确认失败**

```bash
pnpm exec vitest run tests/stage-action-request.spec.ts
```

- [ ] **Step 3: 增加 `stageActionRequest` 与 task flow schema**

`src/host/service/requests.ts`：

```ts
export const taskFlowInput = z.strictObject({
  presetId: z.string().max(200).optional(),
  stages: z.array(z.strictObject({
    extensionId: nonempty,
    gate: z.strictObject({
      kind: z.enum(['auto', 'human']),
      checks: z.array(z.strictObject({ id: nonempty, label: nonempty })).max(20).optional(),
    }).optional(),
  })).min(1).max(20),
})
```

并在 `taskRequest` / `updateTaskRequest` 增加 `flow: taskFlowInput.optional()`。
`RemoteOperations.createTask` / `updateTask` 透传：

```ts
...(parsed.flow === undefined ? {} : {
  flow: {
    presetId: parsed.flow.presetId ?? parsed.agentPreset ?? '',
    stages: parsed.flow.stages,
  },
}),
```

`stageActionRequest`：

```ts
export const stageActionRequest = z.strictObject({
  taskId: z.string().min(1).max(200),
  action: z.enum(['request_review', 'approve', 'reject', 'retry', 'fallback', 'takeover', 'resume']),
  feedback: z.string().max(2000).optional(),
  basis: z.string().max(2000).optional(),
}).superRefine((value, ctx) => {
  if (value.action === 'reject' && (value.feedback === undefined || value.feedback.trim() === '')) {
    ctx.addIssue({ code: 'custom', path: ['feedback'], message: 'feedback is required for reject' })
  }
})
```

- [ ] **Step 4: 增加 `StageActionRequest` wire 类型**

按 §2.3 修改 `src/api/core-requests.ts`。

- [ ] **Step 5: 增加 Remote 方法**

`src/host/service.ts`：

```ts
@Remote
async stageAction(request: StageActionRequest): Promise<TaskRecord> {
  if (this.ctx.invocation?.peer.principal.kind !== 'owner') throw serviceError('owner_required')
  if (this.closed) throw serviceError('loom_disposed')
  stageActionRequest.parse(request)
  // Replaced by the stage machine in Task 6; the wire and Typert surface stay stable.
  throw serviceError('stage_action_unavailable')
}
```

Task 6 会把最后一行替换为 `return this.stageMachine.action(parsed)`。

- [ ] **Step 6: 增加 port 与 adapter**

`src/ports/loom-host.ts` 加 `stageAction`；`host-adapter.ts` 加：

```ts
stageAction: (request: StageActionRequest) =>
  notified(ui.remote.loom.stageAction(request), 'notice.stageMoved'),
```

- [ ] **Step 7: 生成 Typert 并补断言**

```bash
DSH_HARNESS=/Users/zhengyanxiong/Work/workspace/dsh-extention/dsh-harness/deepseek-harness pnpm run generate
```

`tests/typert-artifacts.spec.ts` 增加：

```ts
it('keeps the dev-flow task fields in generated schemas', () => {
  for (const name of ['typert.host.js', 'typert.remote-client.js']) {
    const source = artifact(name)
    for (const field of ['flow', 'flowState', 'artifacts', 'gateChecks']) {
      expect(source, `${name}: ${field}`).toContain(`'${field}'`)
    }
    expect(source).toContain("stageAction")
  }
})
```

- [ ] **Step 8: 运行**

```bash
pnpm exec vitest run tests/stage-action-request.spec.ts tests/typert-artifacts.spec.ts
pnpm run typecheck
```

Expected: PASS。

- [ ] **Step 9: Commit**

```bash
git add src/api/core-requests.ts src/host/service/requests.ts src/host/service.ts src/ports/loom-host.ts src/platform/dsh/host-adapter.ts tests
git commit -m "feat(workloom): add the stage action remote contract"
```

**Acceptance**
- [ ] `reject` 缺 feedback 被拒绝。
- [ ] 未知 action/字段被拒绝。
- [ ] Typert 生成物保留 flow/flowState/artifacts/gateChecks/stageAction。

---

### Task 5：阶段状态机（纯编排 + fake store）

**Files:**
- Create: `src/host/service/stage-machine.ts`
- Create: `tests/stage-machine.spec.ts`

- [ ] **Step 1: 定义 store 接口并写失败测试**

`src/host/service/stage-machine.ts` 先写接口：

```ts
import type { TaskRecord } from '../../api/records.ts'
import type { TaskStatus } from '../../domain/task.ts'
import type {
  GateCheck, StageArtifact, StageHistoryEntry, TaskFlowState,
} from '../../domain/flow.ts'
import type { StageActionRequest } from '../../api/core-requests.ts'

export interface StageMachineStore {
  readTask(taskId: string): Promise<TaskRecord | undefined>
  updateFlow(taskId: string, input: {
    flowState: TaskFlowState
    targetStatus?: TaskStatus
    actor: 'human' | 'agent'
    audit: 'task.review-requested' | 'task.transitioned'
    detail?: string
  }): Promise<TaskRecord>
  extensionChecks(extensionId: string): Promise<readonly GateCheck[]>
  latestArtifact(taskId: string, stageId: string): Promise<StageArtifact | undefined>
}
export interface StageMachineFollowup {
  (sessionId: string, text: string): void
}
export class StageMachine {
  constructor(
    private readonly store: StageMachineStore,
    private readonly followup: StageMachineFollowup,
  ) {}
  // start / onExtensionResult / onCheckFailure / onReviewRequested / action
}
```

`tests/stage-machine.spec.ts`：

```ts
import { describe, expect, it, vi } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import { StageMachine, type StageMachineStore } from '../src/host/service/stage-machine.ts'
import { initialFlowState, startFlowState, type TaskFlowConfig } from '../src/domain/flow.ts'
import type { TaskRecord } from '../src/api/records.ts'

const flow: TaskFlowConfig = {
  presetId: 'dev-flow-standard',
  stages: [{ extensionId: 'requirement', gate: { kind: 'human' } }],
}

function fakeStore(): StageMachineStore & { task: TaskRecord } {
  const task: TaskRecord = {
    id: brandString<TaskRecord['id']>('task-1'),
    versionId: brandString<TaskRecord['versionId']>('version-1'),
    status: 'running',
    attempts: [],
    title: 'task',
    flow,
    flowState: startFlowState(flow, initialFlowState(flow)),
  }
  return {
    task,
    readTask: async () => task,
    updateFlow: async (_id, input) => {
      Object.assign(task, { flowState: input.flowState, ...(input.targetStatus === undefined ? {} : { status: input.targetStatus }) })
      return task
    },
    extensionChecks: async () => [{ id: 'verifiable', label: '需求可验证' }],
    latestArtifact: async () => ({
      id: 'a1', stageId: 'requirement', content: 'spec', at: '2026-12-07T00:00:00.000Z',
      updatedAt: '2026-12-07T00:00:00.000Z', by: 'agent', externalRef: 'loom:task-1/requirement',
    }),
  }
}

describe('stage machine', () => {
  it('moves a human gate to awaiting_review with extension checks', async () => {
    const store = fakeStore()
    const machine = new StageMachine(store, vi.fn())
    const task = await machine.onReviewRequested({ taskId: 'task-1', sessionId: 's1' })
    expect(task.flowState?.stages[0]?.status).toBe('awaiting_review')
    expect(task.flowState?.stages[0]?.gate?.checks).toEqual([{ id: 'verifiable', label: '需求可验证' }])
  })

  it('approves and completes the last stage', async () => {
    const store = fakeStore()
    const machine = new StageMachine(store, vi.fn())
    const reviewing = await machine.onReviewRequested({ taskId: 'task-1', sessionId: 's1' })
    const approved = await machine.action({ taskId: 'task-1', action: 'approve' })
    expect(approved.status).toBe('completed')
    expect(approved.flowState?.stages[0]?.completionBasis).toBe('user')
  })

  it('rejects and sends feedback to the bound session', async () => {
    const store = fakeStore()
    const followup = vi.fn()
    const machine = new StageMachine(store, followup)
    await machine.onReviewRequested({ taskId: 'task-1', sessionId: 's1' })
    const rejected = await machine.action({ taskId: 'task-1', action: 'reject', feedback: '边界不清' })
    expect(rejected.status).toBe('running')
    expect(rejected.flowState?.stages[0]?.feedback).toBe('边界不清')
    expect(followup).toHaveBeenCalledWith('s1', expect.stringContaining('边界不清'))
  })

  it('degrades a failed check to a human gate', async () => {
    const store = fakeStore()
    const machine = new StageMachine(store, vi.fn())
    const task = await machine.onCheckFailure({ taskId: 'task-1', extensionId: 'requirement', message: 'timeout' })
    expect(task.flowState?.stages[0]?.status).toBe('awaiting_review')
    expect(task.flowState?.stages[0]?.gate?.kind).toBe('human')
  })
})
```

- [ ] **Step 2: 运行，确认失败**

```bash
pnpm exec vitest run tests/stage-machine.spec.ts
```

- [ ] **Step 3: 实现 `StageMachine`**

关键方法：

```ts
async start(taskId: string): Promise<TaskRecord | undefined> {
  const task = await this.store.readTask(taskId)
  if (task?.flow === undefined || task.flowState === undefined) return task
  if (task.flowState.stages[0]?.status !== 'pending') return task
  const flowState = startFlowState(task.flow, task.flowState)
  return this.store.updateFlow(taskId, { flowState, actor: 'agent', audit: 'task.transitioned' })
}

async onReviewRequested(input: { taskId: string; sessionId: string }): Promise<TaskRecord> {
  const task = await this.requireFlow(input.taskId)
  const index = task.flowState.current
  const stage = task.flow?.stages[index]
  if (task.flow === undefined || task.flowState === undefined || stage === undefined) throw new Error('task has no flow')
  const checks = await this.store.extensionChecks(stage.extensionId)
  const gate = resolveGate(task.flow, index, checks)
  if (gate.kind !== 'human') throw new Error('this stage uses an auto gate')
  const flowState = requestReview(task.flow, task.flowState, 'agent')
  return this.store.updateFlow(input.taskId, {
    flowState, targetStatus: 'review', actor: 'agent', audit: 'task.review-requested',
  })
}

async action(request: StageActionRequest): Promise<TaskRecord> {
  const task = await this.requireFlow(request.taskId)
  if (task.flow === undefined || task.flowState === undefined) throw new Error('task has no flow')
  const current = task.flowState.stages[task.flowState.current]
  if (current === undefined) throw new Error('task has no current stage')
  switch (request.action) {
    case 'request_review':
      return this.onReviewRequested({ taskId: request.taskId, sessionId: latestSessionId(task) })
    case 'approve': {
      const flowState = approveStage(task.flow, task.flowState, 'user')
      const last = task.flowState.current === task.flow.stages.length - 1
      return this.store.updateFlow(request.taskId, {
        flowState, ...(last ? { targetStatus: 'completed' as const } : { targetStatus: 'running' as const }),
        actor: 'human', audit: 'task.transitioned',
      })
    }
    case 'reject': {
      if (request.feedback === undefined || request.feedback.trim() === '') throw new Error('feedback is required')
      const flowState = rejectStage(task.flow, task.flowState, request.feedback.trim(), 'user')
      const updated = await this.store.updateFlow(request.taskId, {
        flowState, targetStatus: 'running', actor: 'human', audit: 'task.transitioned',
      })
      const sessionId = latestSessionId(updated)
      if (sessionId !== undefined) this.followup(sessionId, feedbackText(current.extensionId, request.feedback.trim(), current.gate?.checks ?? []))
      return updated
    }
    case 'retry': return this.store.updateFlow(request.taskId, { flowState: retryStage(task.flow, task.flowState, 'user'), actor: 'human', audit: 'task.transitioned' })
    case 'fallback': return this.store.updateFlow(request.taskId, { flowState: fallbackStage(task.flow, task.flowState, 'user'), actor: 'human', audit: 'task.transitioned' })
    case 'takeover': return this.store.updateFlow(request.taskId, { flowState: pauseStage(task.flow, task.flowState, 'user'), actor: 'human', audit: 'task.transitioned' })
    case 'resume': return this.store.updateFlow(request.taskId, { flowState: resumeStage(task.flow, task.flowState, 'user'), actor: 'human', audit: 'task.transitioned' })
  }
}
```

`onCheckFailure`：把 gate 降级为人工，阶段转 `awaiting_review`，`activity` 写明降级原因。

- [ ] **Step 4: 运行测试**

```bash
pnpm exec vitest run tests/stage-machine.spec.ts
```

Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add src/host/service/stage-machine.ts tests/stage-machine.spec.ts
git commit -m "feat(workloom): add the dev-flow stage machine"
```

**Acceptance**
- [ ] 状态机不依赖 DSH 运行时，仅依赖 store 接口。
- [ ] human gate、approve、reject+feedback、check 降级均有测试。
- [ ] reject 时 followup 内容包含 feedback 与未完成检查项。

---

### Task 6：状态机接入 LoomService、工具与 feedback

**Files:**
- Modify: `src/host/service.ts`
- Modify: `src/host/tools.ts`
- Modify: `src/host/events.ts`
- Modify: `src/host/service/agent-tools.ts`
- Modify: `src/host/service.ts` 的 `callExtension`/`startAttempt`
- Create: `tests/stage-wiring.spec.ts`

- [ ] **Step 1: 扩展 `LoomAgent` 类型**

`src/host/events.ts`：

```ts
export interface LoomUserMessage {
  readonly id: Branded<'MessageId'>
  readonly role: 'user'
  readonly source: { readonly kind: 'user' }
  readonly content: readonly { readonly type: 'text'; readonly text: string }[]
}

export interface LoomAgent {
  // ...existing
  followup?(input: LoomUserMessage): void
}
```

- [ ] **Step 2: 在 `LoomService` 构造 `StageMachine`**

```ts
this.stageMachine = new StageMachine({
  readTask: async taskId => (await this.catalog).snapshot().tasks.find(task => task.id === taskId),
  updateFlow: async (taskId, input) => (await this.catalog).applyStageState(taskId, input),
  extensionChecks: async extensionId =>
    this.extensionHost.listExtensions().find(info => info.extensionId === extensionId)?.gateChecks ?? [],
  latestArtifact: async (taskId, stageId) => {
    const task = (await this.catalog).snapshot().tasks.find(candidate => candidate.id === taskId)
    return task?.artifacts?.filter(artifact => artifact.stageId === stageId).at(-1)
  },
}, (sessionId, text) => {
  const agent = (this.ctx.get('agents') as LoomAgentRegistry | undefined)?.get(brandString<Branded<'SessionId'>>(sessionId))
  agent?.followup?.({
    id: brandString<Branded<'MessageId'>>(randomUUID()),
    role: 'user',
    source: { kind: 'user' },
    content: [{ type: 'text', text }],
  })
})
```

> `LoomUserMessage` 是 `UserMessage` 的结构子集，直接构造即可；不要用 `as` 规避类型。

同时给 `createLoomExtensionHost` 传入真实的 artifact port：

```ts
this.extensionHost = createLoomExtensionHost({
  logger,
  ports: {
    artifacts: {
      access: input => createStageArtifactAccess({
        store: {
          list: async () => {
            const task = (await this.catalog).snapshot().tasks.find(candidate => candidate.id === input.caller.taskId)
            return task?.artifacts ?? []
          },
          add: async artifact => (await this.catalog).addStageArtifact(input.caller.taskId, {
            stageId: artifact.stageId,
            content: artifact.content,
            by: artifact.by,
            externalRef: artifact.externalRef,
          }),
        },
        stageId: String(input.extensionId),
        externalRef: `loom:${input.caller.taskId}/${String(input.extensionId)}`,
      }),
    },
  },
})
```

- [ ] **Step 3: 替换 Task 4 的临时 `stageAction`**

```ts
@Remote
async stageAction(request: StageActionRequest): Promise<TaskRecord> {
  if (this.ctx.invocation?.peer.principal.kind !== 'owner') throw serviceError('owner_required')
  if (this.closed) throw serviceError('loom_disposed')
  return this.stageMachine.action(stageActionRequest.parse(request))
}
```

- [ ] **Step 4: 在 `createTask` / `startAttempt` 初始化 flow**

- `LoomService.createTask` 透传 `request.flow` 到 `operations.createTask`；
  `RemoteOperations.createTask` 解析 flow 并作为 `CreateTaskOptions.flow` 传给 catalog。
- `LoomService.startAttempt` 在成功后调用 `await this.stageMachine.start(request.taskId)`。
- `TaskForm`/smoke 传 flow；未传 flow 的任务保持旧生命周期。

- [ ] **Step 5: 在扩展调用后通知状态机**

在 `LoomService.callExtension` 的 `dispatchExtension` 成功后：

```ts
await this.stageMachine.onExtensionResult({
  taskId: request.taskId,
  extensionId: request.extensionId,
  method: request.method,
  result: value,
})
```

在 `service.ts` 传给 `registerAgentTools` 的 `callExtension` 回调里做同样处理：
`dispatchExtensionForSession` 成功后，用
`this.versionContext.findSessionBinding(brandString<Branded<'SessionId'>>(request.sessionId))?.taskId`
解析 taskId，再调用 `stageMachine.onExtensionResult`。
在 catch 分支中，若 `method.endsWith('.check')`：

```ts
await this.stageMachine.onCheckFailure({
  taskId: request.taskId,
  extensionId: request.extensionId,
  message: error instanceof Error ? error.message : 'check failed',
})
```

`onExtensionResult` 的逻辑：
- `method.endsWith('.submit')`：不做状态变更（产物已落）。
- `method.endsWith('.check')`：
  - 当前阶段 extensionId 匹配；
  - 校验 `result` 为 `CheckResult`（ok boolean + failures array）；
  - gate 为 auto：`ok` → `completeStage`（completionBasis auto）并推进；`!ok` → `failStage`；
  - gate 为 human：只把 failures 写入 stage，不改状态。

- [ ] **Step 6: 接入 `loom_request_review` 回调**

`registerLoomAgentTools` 增加可选参数 `onReview?: (input: { sessionId, taskId, basis? }) => void`；
在 `loom_request_review` 的 `report` 成功后调用。`LoomService` 传入：

```ts
onReview: input => { void this.stageMachine.onReviewRequested(input) }
```

- [ ] **Step 7: 测试**

`tests/stage-wiring.spec.ts` 使用真实 catalog + fake extension host：
- 创建带 flow 的 task，startAttempt 后 stage 0 running；
- 调 `requirement.submit` 写产物；
- 调 `requirement.check` 后 stage 保持 running；
- 模拟 `loom_request_review` 回调 → awaiting_review；
- `stageAction approve` → completed。

- [ ] **Step 8: 运行**

```bash
pnpm exec vitest run tests/stage-wiring.spec.ts
pnpm run typecheck
```

- [ ] **Step 9: Commit**

```bash
git add src/host/service.ts src/host/tools.ts src/host/events.ts src/host/service/agent-tools.ts tests/stage-wiring.spec.ts
git commit -m "feat(workloom): wire the stage machine into the host and tools"
```

**Acceptance**
- [ ] 带 flow 的任务在 startAttempt 后自动进入第一阶段。
- [ ] `check` 失败/抛错降级人工 gate，不卡死。
- [ ] `loom_request_review` 进入 awaiting_review。
- [ ] reject 的 feedback 进入会话（有 live Agent 时）。

---

### Task 7：catalog flow 方法补齐与集成测试

**Files:**
- Modify: `src/host/catalog/task-flow.ts`
- Modify: `src/host/catalog/contract.ts`
- Modify: `src/host/catalog.ts`
- Modify: `tests/catalog-flow.spec.ts`

- [ ] **Step 1: 补 `startFlow` 的幂等测试**

`startFlow(runtime, taskId)`：
- 读 task；无 flow/flowState → 原样返回；
- 若 `flowState.stages[0].status !== 'pending'` → 原样返回（幂等）；
- `flowState = startFlowState(flow, task.flowState)`；
- 写回，audit `attempt.started` 或 `task.transitioned`。

- [ ] **Step 2: 补齐一致性校验**

在 `applyStageState` 中校验：
- `input.flowState.stages.length === task.flow.stages.length`；
- 每个 stage 的 `extensionId` 与 flow 对齐；
- `input.flowState.current < flow.stages.length`；
- 否则抛 `CatalogError('invalid_task')`。

- [ ] **Step 3: 集成测试**

在 `tests/catalog-flow.spec.ts` 增加：
- `startFlow` 幂等；
- 非法 flowState 被拒绝；
- 产物超过 20 条时丢最旧；
- `content` 被截断到 65536。

- [ ] **Step 4: 运行**

```bash
pnpm exec vitest run tests/catalog-flow.spec.ts
```

- [ ] **Step 5: Commit**

```bash
git add src/host/catalog/task-flow.ts src/host/catalog/contract.ts src/host/catalog.ts tests/catalog-flow.spec.ts
git commit -m "feat(workloom): harden flow persistence invariants"
```

**Acceptance**
- [ ] flowState 与 flow.stages 永远对齐。
- [ ] startFlow 幂等。
- [ ] 产物数量与长度有上限。

---

### Task 8：dev-flow monorepo 改造（ouro-provider 迁入）

**Files:**
- Create: root `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`
- Move: existing ouro-provider files → `packages/extension-test/`
- Modify: `packages/extension-test/package.json`, `tsup.config.ts`, `cordis.patch.yml`, `tsconfig.json`

- [ ] **Step 1: 建目录并移动**

```bash
cd /Users/zhengyanxiong/Work/workspace/dsh-extention/ouro-provider/ouro-provider
mkdir -p packages/extension-test
git mv src tests locale icon.svg cordis.patch.yml tsup.config.ts tsconfig.json package.json packages/extension-test/
git rm pnpm-lock.yaml
```

- [ ] **Step 2: 新建 root workspace 文件**

`package.json`：

```json
{
  "name": "dev-flow",
  "private": true,
  "type": "module",
  "packageManager": "pnpm@11.28.5",
  "scripts": {
    "typecheck": "pnpm -r typecheck",
    "test": "pnpm -r test",
    "build": "pnpm -r build"
  }
}
```

`pnpm-workspace.yaml`：

```yaml
packages:
  - 'packages/*'
```

`tsconfig.base.json`：

```json
{
  "compilerOptions": {
    "target": "ES2024",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true,
    "noUnusedLocals": true,
    "noUnusedParameters": true,
    "noEmit": true,
    "allowImportingTsExtensions": true,
    "skipLibCheck": true,
    "types": ["node"]
  }
}
```

- [ ] **Step 3: 改 `packages/extension-test/package.json`**

- `name: "@loom/ext-test"`；
- peer `dsh-workloom: ">=0.4.0 <0.5.0"`；
- devDependency `dsh-workloom: "link:../../../../workloom/dsh-workloom"`；
- `dsh.client.inject` 里 `"dsh-workloom"` 保持不变；
- `tsconfig.json` 改为 `"extends": "../../tsconfig.base.json"`，删除重复的 compilerOptions。

- [ ] **Step 4: 改 banner 与 patch**

`tsup.config.ts` 的 banner id 改 `@loom/ext-test`；
`cordis.patch.yml` 的 `name` 改 `@loom/ext-test`，扩展 id `ouroboros-provider` 不变。

- [ ] **Step 5: 安装并跑通**

```bash
cd /Users/zhengyanxiong/Work/workspace/dsh-extention/ouro-provider/ouro-provider
pnpm install
pnpm run typecheck
pnpm test
pnpm run build
```

Expected: 原 ouro-provider 测试全绿，`packages/extension-test/lib` 生成。

- [ ] **Step 6: Commit**

```bash
git add -A
git commit -m "build(devflow): turn ouro-provider into the dev-flow monorepo"
```

**Acceptance**
- [ ] 仓库根是 private workspace root，`packages/*` 可独立发版。
- [ ] `@loom/ext-test` 保留原扩展 id 与测试。
- [ ] `pnpm -r` 命令可用。

---

### Task 9：`@loom/ext-requirement` 扩展

**Files:**
- Create: `packages/extension-requirement/package.json`
- Create: `packages/extension-requirement/tsconfig.json`
- Create: `packages/extension-requirement/tsup.config.ts`
- Create: `packages/extension-requirement/cordis.patch.yml`
- Create: `packages/extension-requirement/src/index.ts`
- Create: `packages/extension-requirement/src/parse.ts`
- Create: `packages/extension-requirement/tests/contract.spec.ts`

- [ ] **Step 1: 包骨架**

`package.json`：

```json
{
  "name": "@loom/ext-requirement",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "main": "lib/index.js",
  "types": "lib/index.d.ts",
  "files": ["lib", "cordis.patch.yml"],
  "dsh": { "bundle": { "patch": "./cordis.patch.yml" } },
  "scripts": {
    "build": "tsup",
    "typecheck": "tsc -p tsconfig.json",
    "test": "vitest run"
  },
  "peerDependencies": {
    "@deepseek-ai/cordis": ">=4.0.5",
    "@deepseek-ai/dsh-brand": ">=0.2.1-rc.2 <0.3.0",
    "dsh-workloom": ">=0.4.0 <0.5.0"
  },
  "devDependencies": {
    "@deepseek-ai/cordis": "^4.0.5",
    "@deepseek-ai/dsh-brand": "0.2.1-rc.2",
    "dsh-workloom": "link:../../../../workloom/dsh-workloom",
    "@types/node": "^22.20.1",
    "tsup": "^8.5.0",
    "typescript": "^5.9.3",
    "vitest": "^4.1.12"
  }
}
```

`tsup.config.ts` 参考 extension-test，只打 Host（无 client）。
`cordis.patch.yml`：

```yaml
- insert:
    - id: dev-flow-requirement
      name: '@loom/ext-requirement'
```

`tsconfig.json` extends `../../tsconfig.base.json`。

- [ ] **Step 2: 写契约测试**

`tests/contract.spec.ts` 使用 fake `LoomExtensionContext` 捕获注册的 API 与 gateChecks：

```ts
import { brandString } from '@deepseek-ai/dsh-brand'
import type { LoomExtensionId } from 'dsh-workloom/extensions'

it('declares the requirement gate checks and three controlled APIs', () => {
  const registered: string[] = []
  const definition = createRequirementExtension()
  expect(definition.gateChecks?.map(check => check.id)).toEqual(['verifiable', 'scope', 'acceptance'])
  definition.activate({
    extensionId: brandString<LoomExtensionId>('requirement'),
    config: {},
    registerCapability: () => () => {},
    registerControlledApi: (api) => { registered.push(api.method); return () => {} },
  })
  expect(registered).toEqual(['requirement.submit', 'requirement.list', 'requirement.check'])
})
```

- [ ] **Step 3: 实现 `src/index.ts`**

- `createRequirementExtension(): LoomExtensionDefinition<Record<string, never>>`；
- `gateChecks` 三条：`verifiable` / `scope` / `acceptance`；
- `requirement.submit`：`parse` 校验 `content` 非空、≤ 65536，`expectedUpdatedAt` 可选；
  `handle` 调 `services.artifacts.write(input)` 并返回 `{ id, externalRef, updatedAt }`；
- `requirement.list`：`services.artifacts.list()`；
- `requirement.check`：读最新产物；空内容 → failure `empty`；否则做确定性规则检查：
  - 含 `## 验收标准` 或 `验收标准`；
  - 含 `## 边界` 或 `不做什么`；
  - 否则返回对应 failures；
- `apply(ctx)`：`ctx.loom.registerExtension(createRequirementExtension())`。

- [ ] **Step 4: 测试与 typecheck**

```bash
cd /Users/zhengyanxiong/Work/workspace/dsh-extention/ouro-provider/ouro-provider
pnpm --filter @loom/ext-requirement run typecheck
pnpm --filter @loom/ext-requirement test
pnpm --filter @loom/ext-requirement run build
```

Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add packages/extension-requirement
git commit -m "feat(devflow): add the requirement stage extension"
```

**Acceptance**
- [ ] 扩展声明 3 条 gateChecks 与 3 个受控 API。
- [ ] submit 走 Host artifacts，不在扩展内写 catalog。
- [ ] check 返回结构化 failures，空产物必失败。

---

### Task 10：`@loom/dev-flow-preset` 与 requirement-author skill

**Files:**
- Create: `packages/preset/package.json`
- Create: `packages/preset/cordis.patch.yml`
- Create: `packages/preset/presets/dev-flow-standard.patch.yml`
- Create: `packages/preset/skills/requirement-author/SKILL.md`
- Create: `packages/preset/tests/load.spec.ts`

- [ ] **Step 1: 包骨架**

`package.json`：

```json
{
  "name": "@loom/dev-flow-preset",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "files": ["cordis.patch.yml", "presets/*.patch.yml", "skills/**"],
  "dsh": {
    "bundle": {
      "patch": ["./cordis.patch.yml", "./presets/dev-flow-standard.patch.yml"]
    }
  },
  "dependencies": {
    "@loom/ext-requirement": "workspace:*"
  }
}
```

`cordis.patch.yml` 只挂扩展（profile 级）：

```yaml
- insert:
    - id: dev-flow-requirement
      name: '@loom/ext-requirement'
```

`presets/dev-flow-standard.patch.yml`：

```yaml
- insert:
    - id: preset-dev-flow-standard
      name: '@deepseek-ai/dsh-agent-preset'
      config:
        id: dev-flow-standard
        name: dev-flow 标准流程
        description: 需求 → 人工审批；后续阶段逐步开放。
        order: 10
        plugins:
          - id: persona
            name: '@deepseek-ai/dsh-persona'
            config:
              prefix: |
                You are a software development agent running one Loom dev-flow stage at a time.
                Follow the stage skill. Submit every artifact through loom_call_extension,
                run the stage check, and request human review at human gates.
          - id: agent-instructions
            name: '@deepseek-ai/dsh-agent-instructions'
            config:
              maxBytes: 65536
          - id: time-context
            name: '@deepseek-ai/dsh-time-context'
          - id: tool-fs
            name: '@deepseek-ai/dsh-tool-fs'
          - id: tool-fs-search
            name: '@deepseek-ai/dsh-tool-fs-search'
          - id: tool-bash
            name: '@deepseek-ai/dsh-tool-bash'
            disabled: !!js process.platform === 'win32'
          - id: tool-pwsh
            name: '@deepseek-ai/dsh-tool-pwsh'
            disabled: !!js process.platform !== 'win32'
          - id: skill-filesystem
            name: '@deepseek-ai/dsh-skill-filesystem'
            config:
              customSkillDirs:
                - !!js process.getBuiltinModule('node:path').join(process.getBuiltinModule('node:path').dirname(process.getBuiltinModule('node:module').createRequire(baseUrl).resolve('@loom/dev-flow-preset/package.json')), 'skills')
          - id: tool-skill
            name: '@deepseek-ai/dsh-tool-skill'
          - id: tool-todo
            name: '@deepseek-ai/dsh-tool-todo'
          - id: tool-ask-user
            name: '@deepseek-ai/dsh-tool-ask-user'
          - id: present
            name: '@deepseek-ai/dsh-tool-present'
```

> 注意：扩展是 host/profile 级挂载（`cordis.patch.yml`），不放进 preset 的
> `plugins`，避免每次 preset mount 重复 `registerExtension` 触发
> `duplicate_contribution`。这是对设计书示意 YAML 的明确修正，写进 CHANGELOG。

- [ ] **Step 2: 写 skill**

`skills/requirement-author/SKILL.md`：

```markdown
---
name: requirement-author
description: Author a verifiable requirement spec for the current Loom task. Use this skill at the requirement stage before requesting human review.
---

# Requirement author

You are the requirement-stage author. The stage gate is human: produce a spec,
run the deterministic check, then request review.

## Workflow

1. Read the task brief and repository context. Clarify only user-owned ambiguity.
2. Write the spec as Markdown with these sections:
   - `## 背景`
   - `## 目标`
   - `## 边界`（明确不做什么）
   - `## 验收标准`（逐条可核对）
3. Submit through the controlled API:

   ```json
   {
     "extensionId": "requirement",
     "method": "requirement.submit",
     "input": { "content": "<full spec markdown>" }
   }
   ```

4. Run `requirement.check` with the same payload shape as submit. Address every
   `failures[]` entry and submit again.
5. Call `loom_request_review` with a short summary, completed/notDone/risks and
   any real testResults. A human decides the gate.
6. If the review is rejected, read the feedback delivered to this session,
   update the spec, resubmit and request review again.

## Rules

- Never fabricate approvals; only a human can approve.
- Do not summarize the artifact for the reviewer; the UI shows the submitted text.
- Keep the spec within 65536 characters.
```

- [ ] **Step 3: 加载测试**

`tests/load.spec.ts` 读取 YAML 并断言：
- `dev-flow-standard` 的 `config.plugins` 含 `persona`、`skill-filesystem`、`tool-skill`；
- 不含 `@loom/ext-requirement`（扩展是 host 级）；
- `skills/requirement-author/SKILL.md` 存在且 frontmatter `name` 正确。

使用 `yaml` 包（devDependency `yaml` 或 `js-yaml`）。若不想加依赖，用
`node:fs` + 正则断言关键行。为降低依赖，测试用正则：

```ts
const preset = readFileSync(new URL('../presets/dev-flow-standard.patch.yml', import.meta.url), 'utf8')
expect(preset).toContain("id: dev-flow-standard")
expect(preset).toContain("id: skill-filesystem")
expect(preset).not.toContain('@loom/ext-requirement')
```

- [ ] **Step 4: 测试**

```bash
pnpm --filter @loom/dev-flow-preset test
```

- [ ] **Step 5: Commit**

```bash
git add packages/preset
git commit -m "feat(devflow): add the dev-flow preset and requirement skill"
```

**Acceptance**
- [ ] preset 可在 registry 中加载为 `dev-flow-standard`。
- [ ] skill 可通过 `skill` 工具加载，名字为 `requirement-author`。
- [ ] 扩展在 profile 级只注册一次。

---

### Task 11：UI stepper 与产物溯源

**Files:**
- Create: `src/client/features/devflow/StageStepper.tsx`
- Create: `src/client/features/devflow/StageStepper.module.css`
- Create: `src/client/features/devflow/StageArtifacts.tsx`
- Modify: `src/client/features/task/LoomTaskWorkbench.tsx`
- Modify: `src/client/shared/locales.ts`
- Create: `tests/devflow-ui.spec.tsx`

- [ ] **Step 1: 组件测试**

```tsx
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import { StageStepper } from '../src/client/features/devflow/StageStepper.tsx'
import { initialFlowState, startFlowState } from '../src/domain/flow.ts'
import type { TaskRecord } from '../src/api/records.ts'

it('marks the current stage and gate state', () => {
  const flow = { presetId: 'dev-flow-standard', stages: [{ extensionId: 'requirement', gate: { kind: 'human' as const } }] }
  const task: TaskRecord = {
    id: brandString<TaskRecord['id']>('t1'),
    versionId: brandString<TaskRecord['versionId']>('v1'),
    title: 't',
    status: 'running',
    attempts: [],
    flow,
    flowState: startFlowState(flow, initialFlowState(flow)),
    artifacts: [],
  }
  const html = renderToStaticMarkup(<StageStepper t={(key) => key} task={task} />)
  expect(html).toContain('stage.requirement')
  expect(html).toContain('stage.gate.human')
})
```

- [ ] **Step 2: 实现 `StageStepper.tsx`**

- 读取 `task.flow` / `task.flowState`；
- 每个 stage 渲染 `data-status`、阶段名（`stage.<extensionId>`）、gate 标签；
- 空 flow 返回 `null`；
- 使用 CSS token，不硬编码颜色。

- [ ] **Step 3: 实现 `StageArtifacts.tsx`**

- 按 stage 分组 `task.artifacts`；
- `<details>` 展开显示 `<pre>{content}</pre>` 和 `externalRef`；
- 空时显示 `stage.artifactsEmpty`。

- [ ] **Step 4: 嵌入 workbench**

`LoomTaskWorkbench.tsx` 在 `<header>` 后、`<div className={classes.scroll}>` 前：

```tsx
<div className={classes.stageStrip}>
  <StageStepper t={t} task={task} />
</div>
```

在 Stage 03 之前加「流程」卡片：

```tsx
<Stage index="03" title={t('workbench.flowArtifacts')} hint={t('workbench.flowArtifactsHint')}>
  <StageArtifacts t={t} task={task} />
</Stage>
```

原 03/04 的编号顺延（03→04、04→05）。

- [ ] **Step 5: 加 locale**

`src/client/shared/locales.ts` 增加 `zh` 与 `en` 两组的键：
`stage.requirement`、`stage.design`、`stage.code`、`stage.test`、`stage.accept`、
`stage.delivery`、`stage.gate.human`、`stage.gate.auto`、`stage.status.*`、
`stage.artifactsEmpty`、`workbench.flowArtifacts`、`workbench.flowArtifactsHint`。

- [ ] **Step 6: 测试与构建**

```bash
pnpm exec vitest run tests/devflow-ui.spec.tsx
pnpm run typecheck
pnpm run build
```

- [ ] **Step 7: Commit**

```bash
git add src/client/features/devflow src/client/features/task/LoomTaskWorkbench.tsx src/client/shared/locales.ts tests/devflow-ui.spec.tsx
git commit -m "feat(workloom): show dev-flow stages and artifacts"
```

**Acceptance**
- [ ] 有 flow 的任务显示 stepper 与产物卡。
- [ ] 无 flow 的任务不显示新增区域。
- [ ] 组件测试通过。

---

### Task 12：人工 gate 审批面板

**Files:**
- Modify: `src/client/features/task/LoomOutcomePanel.tsx`
- Modify: `src/client/features/task/LoomTaskWorkbench.tsx`
- Modify: `src/client/features/task/LoomExecution.tsx`（如需要动作类型）
- Modify: `src/client/LoomPanel.tsx`（stageAction 透传）
- Modify: `src/client/shared/locales.ts`
- Modify: `tests/devflow-ui.spec.tsx`

- [ ] **Step 1: 扩展动作类型**

`LoomOutcomeActions`：

```ts
export interface LoomOutcomeActions {
  transitionTask(request: TransitionTaskRequest): Promise<RemoteResult<TaskRecord>>
  stageAction(request: StageActionRequest): Promise<RemoteResult<TaskRecord>>
  onChanged(): void
}
```

- [ ] **Step 2: 识别 flow 审批态**

在 `LoomOutcomePanel` 顶部：

```ts
const flowStage = task.flowState === undefined
  ? undefined
  : task.flowState.stages[task.flowState.current]
const gateReview = flowStage?.status === 'awaiting_review'
```

- [ ] **Step 3: 渲染审批卡**

当 `gateReview`：
- 标题：`stage.reviewTitle`；
- 依据：`flowStage.gate.checks` 编号列表（只读，不可勾选）；
- 产物：最新 artifact 的 `<pre>` 原文；
- 意见：`<textarea>`，驳回必填；
- 按钮：`approve` / `reject`；
- 错误：`role="alert"`。

```tsx
const [stageFeedback, setStageFeedback] = useState('')
const [stageError, setStageError] = useState<string>()
async function decideStage(action: 'approve' | 'reject'): Promise<void> {
  if (action === 'reject' && stageFeedback.trim() === '') {
    setStageError(t('stage.feedbackRequired'))
    return
  }
  setStageError(undefined)
  const result = await actions.stageAction({
    taskId: task.id,
    action,
    ...(action === 'reject' ? { feedback: stageFeedback.trim() } : {}),
  })
  if (!result.ok) { setStageError(result.error.message); return }
  setStageFeedback('')
  actions.onChanged()
}
```

- [ ] **Step 4: 失败态与交付态**

- `flowStage.status === 'failed'`：展示 `failures` 列表 + `retry` / `fallback` / `takeover` 按钮；
- `flowStage.status === 'paused'`：展示 `resume`；
- `flowStage.status === 'passed'`：展示 `completionBasis`；
- 保留原有非 flow 任务的 outcome/decision 逻辑。

- [ ] **Step 5: 透传 stageAction**

`LoomPanel` 从 props 接收 `stageAction`，传给 `LoomRouteContent` →
`LoomTaskWorkbench` → `LoomOutcomePanel`。`LoomTaskWorkbenchProps.actions` 扩为
`ExecutionActions & LoomOutcomeActions` 的交集，或在 `LoomOutcomePanelProps` 单独传。

- [ ] **Step 6: 测试**

在 `tests/devflow-ui.spec.tsx` 增加：
- awaiting_review 时显示 gateChecks 编号与产物原文；
- 驳回空意见显示错误且不发请求；
- approve 调 `stageAction({action:'approve'})`。

- [ ] **Step 7: 运行**

```bash
pnpm exec vitest run tests/devflow-ui.spec.tsx
pnpm run typecheck
```

- [ ] **Step 8: Commit**

```bash
git add src/client/features/task src/client/LoomPanel.tsx src/client/shared/locales.ts tests/devflow-ui.spec.tsx
git commit -m "feat(workloom): add the human gate review panel"
```

**Acceptance**
- [ ] 审批卡同时呈现 gateChecks、产物原文、批准/驳回+意见。
- [ ] 驳回空意见被前端拦截；后端仍有 superRefine。
- [ ] 非 flow 任务的验收逻辑不回归。

---

### Task 13：TaskForm flow 区块

**Files:**
- Modify: `src/client/features/task/TaskForm.tsx`
- Modify: `src/client/features/forms/drafts.ts`
- Modify: `src/client/features/dialogs/LoomFormDialogs.tsx`
- Modify: `src/client/shared/locales.ts`
- Modify: `tests/devflow-ui.spec.tsx`

- [ ] **Step 1: 扩展 draft**

`TaskMetadataDraft` 增加：

```ts
readonly flow?: TaskFlowInput
```

`taskRequest` 增加 `...(metadata?.flow === undefined ? {} : { flow: metadata.flow })`。

- [ ] **Step 2: 表单状态**

`TaskForm`：
- `const [flowEnabled, setFlowEnabled] = useState(task?.flow !== undefined)`
- `const [stages, setStages] = useState<readonly StageDraft[]>(task?.flow?.stages ?? [])`
- `const [preset, setPreset] = useState(task?.agentPreset ?? '')`
- 当 `preset` 以 `dev-flow-` 开头且 `stages` 为空时，默认 `[{ extensionId: 'requirement', gate: { kind: 'human' } }]`。

- [ ] **Step 3: 渲染 flow 区块**

在任务内容/范围区块之后：

```tsx
<section aria-label={t('task.flow')}>
  <Switch checked={flowEnabled} onChange={setFlowEnabled} label={t('task.flow')} />
  {flowEnabled && <>
    {stages.map((stage, index) => <div key={`${stage.extensionId}:${index}`}>
      <SelectField
        label={t('task.flowStage')}
        value={stage.extensionId}
        options={STAGE_IDS.map(id => ({ value: id, label: t(`stage.${id}`) }))}
        onChange={value => setStages(current => current.map((item, offset) => offset === index ? { ...item, extensionId: value } : item))}
      />
      <LoomSegmented
        ariaLabel={t('task.flowGate')}
        value={stage.gate?.kind ?? 'human'}
        options={[{ value: 'human', label: t('stage.gate.human') }, { value: 'auto', label: t('stage.gate.auto') }]}
        onChange={value => setStages(current => current.map((item, offset) => offset === index ? { ...item, gate: { kind: value === 'auto' ? 'auto' : 'human' } } : item))}
      />
      <Button variant="ghost" size="sm" onClick={() => setStages(current => current.filter((_, offset) => offset !== index))}>{t('task.flowRemoveStage')}</Button>
    </div>)}
    <Button variant="outline" size="sm" onClick={() => setStages(current => [...current, { extensionId: 'design', gate: { kind: 'human' } }])}>{t('task.flowAddStage')}</Button>
  </>}
</section>
```

- [ ] **Step 4: 提交时传 flow**

```ts
const flow = flowEnabled && stages.length > 0
  ? { ...(preset.trim() === '' ? {} : { presetId: preset.trim() }), stages }
  : undefined
const request = taskRequest(version, title, { description, priority, moduleIds, agentPreset: preset, ...(flow === undefined ? {} : { flow }) }, workspaceId)
```

- [ ] **Step 5: 测试**

- 选择 dev-flow preset + 开启 flow → 请求包含 `flow.stages[0].extensionId === 'requirement'`；
- 关闭 flow → 请求不含 flow；
- 删除所有 stage → 提交被拦截（或自动关闭 flow）。

- [ ] **Step 6: 运行**

```bash
pnpm exec vitest run tests/devflow-ui.spec.tsx
pnpm run typecheck
```

- [ ] **Step 7: Commit**

```bash
git add src/client/features/task/TaskForm.tsx src/client/features/forms/drafts.ts src/client/features/dialogs/LoomFormDialogs.tsx src/client/shared/locales.ts tests/devflow-ui.spec.tsx
git commit -m "feat(workloom): let tasks declare a dev-flow stage list"
```

**Acceptance**
- [ ] 创建/编辑任务可声明阶段列表与 gate 类型。
- [ ] 非 dev-flow 任务保持原表单。
- [ ] 无 stage 时不能提交 flow。

---

### Task 14：底部「阶段」pane 与侧栏待审批条

**Files:**
- Modify: `src/client/shell/LoomBottomPanel.tsx`
- Modify: `src/client/LoomPanel.tsx`
- Create: `src/client/features/devflow/StageFlowPane.tsx`
- Modify: `src/client/shell/LoomSidebar.tsx`
- Modify: `src/client/shared/projection.ts`
- Modify: `src/client/shared/locales.ts`
- Modify: `tests/devflow-ui.spec.tsx`

- [ ] **Step 1: 增加 pane 类型**

`LoomBottomPanel.tsx`：

```ts
export type LoomBottomPane = 'diff' | 'sessions' | 'run' | 'runtime' | 'graph' | 'audit' | 'costs' | 'stage'
```

`PANES` 增加 `{ id: 'stage', key: 'bottom.stage' }`；
`LoomBottomPanelProps` 增加 `stageContent?: ReactNode`；
body 渲染 `{pane === 'stage' && stageContent}`。

- [ ] **Step 2: 实现 `StageFlowPane.tsx`**

- 显示当前阶段、状态、activity；
- gate 状态（待审批/通过/拦截/降级）；
- 简单流转图：每个 stage 一个节点 + `→` 连接，当前节点高亮；
- history 时间线（最近 20 条）；
- 无 flow 时显示 `stage.noFlow`。

- [ ] **Step 3: 接入 LoomPanel**

```tsx
<TLoomBottomPanel
  // ...
  stageContent={<StageFlowPane t={t} task={detailTask} />}
/>
```

- [ ] **Step 4: 侧栏待审批**

`src/client/shared/projection.ts` 增加：

```ts
export function pendingApprovalTasks(snapshot: CatalogSnapshot): readonly TaskRecord[] {
  return snapshot.tasks.filter(task => {
    const stage = task.flowState === undefined ? undefined : task.flowState.stages[task.flowState.current]
    return stage?.status === 'awaiting_review'
  })
}
```

`LoomSidebar` 顶部增加一段：

```tsx
{pending.length > 0 && <section aria-label={t('side.pendingApprovals')}>
  <SidebarSectionToggle label={t('side.pendingApprovals')} count={String(pending.length)} open={!collapsedSections.has('approvals')} onToggle={() => onToggleSection('approvals')} />
  {!collapsedSections.has('approvals') && pending.map(task => <button key={task.id} type="button" onClick={() => onTask(task)}>…</button>)}
</section>}
```

`SectionId` 增加 `'approvals'`，`collapsedSections` 类型同步。

- [ ] **Step 5: 测试**

- `pendingApprovalTasks` 只返回 awaiting_review；
- 点击待审批行调用 `onTask`；
- 底部 pane 渲染 `stage` tab 并显示当前阶段。

- [ ] **Step 6: 运行**

```bash
pnpm exec vitest run tests/devflow-ui.spec.tsx
pnpm run typecheck
pnpm run build
```

- [ ] **Step 7: Commit**

```bash
git add src/client/features/devflow/StageFlowPane.tsx src/client/shell src/client/LoomPanel.tsx src/client/shared/projection.ts src/client/shared/locales.ts tests/devflow-ui.spec.tsx
git commit -m "feat(workloom): add the stage pane and pending approvals sidebar"
```

**Acceptance**
- [ ] 底部面板出现第 8 个「阶段」tab。
- [ ] 侧栏能看到待审批任务并跳转。
- [ ] pane 显示 activity/gate/history。

---

### Task 15：隔离 dsh 实例全链路 smoke

**Files:**
- Modify: `scripts/devflow-smoke.mjs`
- Create: `tests/fixtures/devflow-profile/`（如需要）

- [ ] **Step 1: 补齐 profile 安装**

在 `prepareProfile` 中：

```js
const stagedWorkloom = join(root, 'dist-local')
const devflowPackages = join(devflow, 'packages')
await symlink(stagedWorkloom, join(profileDir, 'node_modules', 'dsh-workloom'), 'dir')
await symlink(join(devflowPackages, 'extension-requirement'), join(profileDir, 'node_modules', '@loom', 'ext-requirement'), 'dir')
await symlink(join(devflowPackages, 'preset'), join(profileDir, 'node_modules', '@loom', 'dev-flow-preset'), 'dir')
```

> 若 `@loom` scope 目录不存在，先 `mkdir`。

- [ ] **Step 2: 构建顺序**

```js
await run('pnpm', ['run', 'generate'])
await run('pnpm', ['run', 'build'])
await run(process.execPath, ['scripts/stage.mjs', harness, join(root, 'dist-local')], false)
await run('pnpm', ['--dir', devflow, 'install'])
await run('pnpm', ['--dir', devflow, 'run', 'build'])
```

- [ ] **Step 3: Remote 全链路断言**

复用 `scripts/smoke.mjs` 的 `remoteCall` helper，新增：

```js
const task = await call('createTask', {
  versionId: version.id,
  workspaceId: workspace.id,
  title: 'dev-flow smoke',
  agentPreset: 'dev-flow-standard',
  flow: { presetId: 'dev-flow-standard', stages: [{ extensionId: 'requirement', gate: { kind: 'human' } }] },
})
await call('startAttempt', { taskId: task.id, workspaceId: workspace.id })
await call('attachSession', { taskId: task.id, sessionId: 'devflow-smoke-session' })
const extensions = await call('extensions', {})
const requirement = extensions.find(entry => entry.extensionId === 'requirement')
if (requirement?.gateChecks.length !== 3) throw new Error('requirement gateChecks missing')
const submit = JSON.parse((await call('callExtension', { request: {
  sessionId: 'devflow-smoke-session', taskId: task.id, extensionId: 'requirement',
  method: 'requirement.submit', input: JSON.stringify({ content: '## 边界\n不做 X\n\n## 验收标准\n- A 通过' }),
} })).value)
const check = JSON.parse((await call('callExtension', { request: {
  sessionId: 'devflow-smoke-session', taskId: task.id, extensionId: 'requirement',
  method: 'requirement.check', input: JSON.stringify({ content: '## 边界\n不做 X\n\n## 验收标准\n- A 通过' }),
} })).value)
if (check.ok !== true) throw new Error('requirement check should pass')
await call('stageAction', { request: { taskId: task.id, action: 'request_review' } })
const approved = await call('stageAction', { request: { taskId: task.id, action: 'approve' } })
if (approved.status !== 'completed') throw new Error('approve should complete the task')
```

再建第二个 task，走 `request_review` → `reject { feedback }`，断言：
- `status === 'running'`；
- `flowState.stages[0].status === 'running'`；
- `flowState.stages[0].feedback === '边界不清'`。

- [ ] **Step 4: 浏览器检查（有 Chrome 时）**

- 打开 URL，点击 Workloom，打开任务详情；
- 断言 stepper 文本与审批卡按钮出现；
- 无 Chrome 时打印 `browser: skipped`，不失败。

- [ ] **Step 5: 运行**

```bash
cd /Users/zhengyanxiong/Work/workspace/dsh-extention/workloom/dsh-workloom
DSH_HARNESS=/Users/zhengyanxiong/Work/workspace/dsh-extention/dsh-harness/deepseek-harness \
DEVFLOW_REPO=/Users/zhengyanxiong/Work/workspace/dsh-extention/ouro-provider/ouro-provider \
  node scripts/devflow-smoke.mjs
```

Expected: `devflow smoke passed`，进程退出后 3091 释放，50929 不受影响。

- [ ] **Step 6: Commit**

```bash
git add scripts/devflow-smoke.mjs
git commit -m "test(workloom): exercise the dev-flow loop on an isolated instance"
```

**Acceptance**
- [ ] 独立实例加载 workloom + preset + requirement 扩展。
- [ ] submit/check/request_review/approve 全链路通过。
- [ ] reject + feedback 回到 running。
- [ ] 不触碰 50929。

---

### Task 16：文档、版本与最终验证

**Files:**
- Modify: `CHANGELOG.md`
- Modify: `package.json`（版本 0.4.0）
- Create/Modify: `docs/dev-flow.md`（可选，落地说明）
- Modify: `packages/extension-test/package.json`（peer 范围）
- Modify: `packages/preset/README.md`（如需要）

- [ ] **Step 1: 版本与 peer**

- workloom `version: "0.4.0"`；
- `@loom/ext-test` peer `dsh-workloom: ">=0.4.0 <0.5.0"`；
- `@loom/ext-requirement` 同样；
- CHANGELOG 记录：flow 字段、状态机、stageAction、gateChecks、产物 API、
  `gate_request` history 扩展、扩展 host 级挂载的修正。

- [ ] **Step 2: 最终检查**

```bash
cd /Users/zhengyanxiong/Work/workspace/dsh-extention/workloom/dsh-workloom
DSH_HARNESS=/Users/zhengyanxiong/Work/workspace/dsh-extention/dsh-harness/deepseek-harness pnpm run generate
pnpm run typecheck
pnpm test
pnpm run build
DSH_HARNESS=/Users/zhengyanxiong/Work/workspace/dsh-extention/dsh-harness/deepseek-harness \
DEVFLOW_REPO=/Users/zhengyanxiong/Work/workspace/dsh-extention/ouro-provider/ouro-provider \
  node scripts/devflow-smoke.mjs

cd /Users/zhengyanxiong/Work/workspace/dsh-extention/ouro-provider/ouro-provider
pnpm install
pnpm run typecheck
pnpm test
pnpm run build
```

- [ ] **Step 3: Commit**

```bash
cd /Users/zhengyanxiong/Work/workspace/dsh-extention/workloom/dsh-workloom
git add CHANGELOG.md package.json
git commit -m "docs(workloom): record the dev-flow requirement slice"
cd /Users/zhengyanxiong/Work/workspace/dsh-extention/ouro-provider/ouro-provider
git add -A
git commit -m "docs(devflow): record the requirement vertical slice"
```

**Acceptance**
- [ ] 两个仓库 typecheck/test/build 全绿。
- [ ] 隔离 smoke 全绿。
- [ ] 版本与 CHANGELOG 一致。

---

## 4. 检查点

### Checkpoint A（Task 1–4 后）
- [ ] flow domain 测试通过。
- [ ] 扩展契约含 gateChecks/artifacts。
- [ ] catalog 可持久化 flow/flowState/artifacts。
- [ ] stageAction Remote 生成物包含新字段。
- [ ] `pnpm run typecheck` 通过（workloom）。

### Checkpoint B（Task 5–7 后）
- [ ] 状态机全路径测试通过。
- [ ] 带 flow 的任务 startAttempt 后进入第一阶段。
- [ ] check 失败降级人工 gate。
- [ ] reject feedback 进入会话。
- [ ] catalog 不变量测试通过。

### Checkpoint C（Task 8–10 后）
- [ ] dev-flow monorepo 的 `pnpm -r typecheck/test/build` 通过。
- [ ] `@loom/ext-requirement` 契约测试通过。
- [ ] preset 加载测试通过。

### Checkpoint D（Task 11–14 后）
- [ ] 任务详情显示 stepper/产物/审批卡。
- [ ] 创建任务可声明 flow。
- [ ] 底部「阶段」pane 与侧栏待审批可用。
- [ ] `pnpm run typecheck/build` 通过。

### Checkpoint E（Task 15–16 后）
- [ ] 隔离 dsh 实例 smoke 全绿。
- [ ] 50929 实例未受影响。
- [ ] 文档与版本完成。

---

## 5. 隔离实例验证（明确不碰 50929）

- **路径**：`scripts/devflow-smoke.mjs`。
- **DSH_HOME**：`mkdtemp` 到 workloom 仓库下的临时目录（例如 `.smoke-devflow-*`）。
- **profile**：`devflow-smoke`。
- **端口**：`3091`（可用 `DEVFLOW_SMOKE_PORT` 覆盖）。
- **bundle**：`@deepseek-ai/dsh-base`、`@deepseek-ai/dsh-web-app`、`dsh-workloom`、
  `@loom/dev-flow-preset`。
- **node_modules**：`dsh-workloom` → `dist-local`，`@loom/ext-requirement` /
  `@loom/dev-flow-preset` → dev-flow 包目录。
- **清理**：结束时 `SIGTERM`，500ms 后 `SIGKILL`；不删除用户 profile。
- **注意**：当前 50929 实例是本会话 GUI，任何命令都不得以它为 target。

---

## 6. 风险与缓解

| 风险 | 影响 | 缓解 |
|---|---|---|
| `pnpm install` 网络失败 | 无法 typecheck/test | 先跑 `pnpm install`，失败时记录确切错误；不跳过 |
| 扩展 host 级 vs preset 级挂载 | 重复注册 `duplicate_contribution` | 扩展固定在 profile 级 patch；preset 不列 extension |
| Typert 生成物丢字段 | RPC 静默丢 flow/artifacts | 在 `tests/typert-artifacts.spec.ts` 断言新字段 |
| `TaskRecord` 扩展破坏旧 catalog | 老数据加载失败 | 全部字段 optional；旧 catalog 测试保留 |
| 人工 gate 反馈无法进入会话 | 驳回后 agent 不知道 | `followup` 有 live Agent 时发送；无 Agent 时 UI 展示 feedback |
| 单阶段 fallback 无上一阶段 | 语义歧义 | 当前 index 为 0 时只重置当前阶段为 running |
| 浏览器 smoke 依赖 Chrome | CI 不稳定 | Chrome 不可用时 skip，只保留 Remote 断言 |
| workloom 版本 bump 破坏 extension-test peer | 安装告警 | 同步更新 peer 范围 |

---

## 7. 后续切片（不在本计划）

1. design / code / test / accept / delivery 五个扩展，每个复用 Task 9 模板。
2. auto gate 完整路径：`requirement.check` 之外的 code/test/delivery check。
3. 人工 gate 超时定时器与 `review_timeout` fallback。
4. React Flow `FlowEditor` + Settings 编排 tab。
5. persona 编辑 tab + `dsh-config-editor.edit()` 落地。
6. `dev-flow-frontend` / `dev-flow-backend` 变体。
7. 多 surface（page / side / floating）与常驻审批卡。
8. 阶段产物跨阶段检索。

---

## 8. 执行顺序总结

```text
Task 0  基线 + 隔离 smoke 骨架
Task 1  flow domain
Task 2  扩展契约 gateChecks/artifacts
Task 3  catalog flow/artifacts
Task 4  stageAction Remote
Task 5  状态机纯编排
Task 6  状态机接线 + tools + feedback
Task 7  catalog 不变量
Task 8  dev-flow monorepo
Task 9  ext-requirement
Task 10 dev-flow-preset + skill
Task 11 stepper + artifacts UI
Task 12 人工 gate 审批面板
Task 13 TaskForm flow
Task 14 底部 pane + 侧栏待审批
Task 15 隔离实例全链路 smoke
Task 16 文档/版本/最终验证
```

每完成 2–3 个任务跑一次 checkpoint，避免大范围返工。
