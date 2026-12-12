# Dev-flow v2 设计：Catalog · Round · Router

> **已被取代。** 本文保留作历史记录。当前设计见
> [dev-flow-project-profile-design.md](dev-flow-project-profile-design.md)：
> 项目规范库、StagePolicy、StageRun，不引入 Round / Router / Catalog。

状态：**历史设计稿，未实现**。本文只描述目标架构与迁移路径，不改变当前 0.3.6 行为。

## 1. 背景与目标

当前 v1 已经把六阶段、阶段手册、扩展受控 API、产物和 Ouroboros 能力跑通，但存在四个结构性问题：

1. 阶段、标签、顺序、默认 flow 在 Host、Client、preset、手册里重复硬编码。
2. `design/code/test/accept/delivery` 共用一套章节校验，没有阶段自己的真实证据采集。
3. gateChecks 属于扩展静态列表，无法表达同一阶段的不同重量级。
4. Task 只有一份 flow/flowState，任务完成后继续工作只能重新开任务或直接让模型自由编辑。

v2 的目标：

- **单一事实源**：StageCatalog 驱动 UI、流程、检查、手册和模板。
- **阶段可分化**：同一阶段用 Profile 表达 full / bugfix / quickfix 等不同契约。
- **流程可路由**：规则优先，JEV 可选，模型只处理不确定情况。
- **任务可延续**：Task 拥有多个 Round，任务完成后可以在同一 Task 下开始新一轮。
- **执行可观察**：长检查走 DSH 后台任务，有超时、日志和降级。

## 2. 核心概念与关系

```text
Preset（人设）
  └─ 绑定多个 FlowTemplate，并指定默认模板

Task（工作项，长期存在）
  └─ Round 1..N（一次 Flow 执行）
       ├─ Flow 快照（模板 + profile + gate + checks）
       ├─ FlowState
       ├─ Attempts
       ├─ Artifacts
       ├─ Sessions（参与者与执行者）
       └─ Routing 决策

Session（持续对话）
  └─ 关联 Task，查看某个 Round，拥有角色
```

基数：

- Task 1 ─ N Round
- Round 1 ─ N Attempt
- Attempt 1 ─ N Session
- Round 1 ─ N Session（参与者）
- 同一时刻每个 Task 只有一个 active Round
- 同一时刻每个 Round 只有一个 executor Session

关键约束：

- **Round 属于 Task，不属于 Session。**
- 切换 Session 不改变 Round。
- 新 Round 只在当前 Round 结束后、出现新工作时创建。
- 普通对话、追问、审批不创建 Round。
- Round 1..N 的 flowState 和 artifacts 相互独立，旧 Round 只读保留。

## 3. 数据模型

### 3.1 StageCatalog

```ts
interface StageCatalog {
  revision: string
  stages: StageDefinition[]
  templates: FlowTemplate[]
  routing: RoutingPolicy
  presetBindings: PresetFlowBinding[]
}
```

### 3.2 StageDefinition / StageProfile

```ts
interface StageDefinition {
  id: string                    // requirement
  labelKey: string              // stage.requirement
  descriptionKey?: string
  order: number
  extensionId: string           // loom_call_extension 的 extensionId
  defaultProfileId: string
  profiles: StageProfile[]
}

interface StageProfile {
  id: string                    // full / bugfix / quickfix / regression
  labelKey: string
  descriptionKey?: string
  outputs: StageOutput[]
  gateChecks: GateCheck[]
  playbook: StagePlaybook
  check: {
    handler: string             // sections / requirement / workspace-diff / lint-test / ouroboros / acceptance / ci
    mode: 'inline' | 'job'
    timeoutMs: number
    config?: Record<string, unknown>
  }
}

interface StageOutput {
  id: string
  label: string
  required: boolean
  description: string
}
```

`gateChecks` 只属于 Profile。`LoomExtensionInfo` 不再包含 `gateChecks`。

### 3.3 FlowTemplate

```ts
interface FlowTemplate {
  id: string                    // feature-full / bugfix-lite / quickfix
  name: string
  description: string
  revision: string
  stages: Array<{
    stageId: string
    profileId: string
    gate: 'auto' | 'human'
  }>
}
```

### 3.4 Preset 与 Flow 绑定

```ts
interface PresetFlowBinding {
  presetId: string
  allowedTemplateIds: string[]
  defaultTemplateId: string
}
```

Preset 仍然负责人设。Flow 绑定是 Loom 侧配置，不写进 DSH preset 的未知字段。

模板编辑语义：

- FlowTemplate 是共享实体，Preset 只引用 id。
- 模板带 revision；编辑产生新 revision。
- 已有 Task 保存解析快照，不受后续模板编辑影响。
- 编辑共享模板会影响引用它的所有 Preset；UI 要提示引用数量。
- 只给某个 Preset 定制时，复制为新模板，并更新该 Preset 的 allowed/default。
- 不建议让每个 Preset 内嵌一份不可复用的 Flow。

### 3.5 Task / Round

```ts
interface TaskRecord {
  id: string
  title: string
  description: string
  status: 'pending' | 'running' | 'completed' | 'failed'
  agentPreset?: string

  currentRoundId?: string
  activeExecutorSessionId?: string
  rounds: TaskRound[]
}

interface TaskRound {
  id: string
  index: number                 // 1, 2, 3...
  status: 'pending' | 'running' | 'completed' | 'failed' | 'cancelled'

  flow: TaskFlowConfig          // 解析后的快照
  flowState: TaskFlowState
  attempts: TaskAttempt[]
  artifacts: StageArtifact[]

  sessionIds: string[]
  executorSessionId?: string

  routing?: FlowDecision
  catalogRevision: string

  createdAt: string
  completedAt?: string
}

interface TaskFlowConfig {
  templateId: string
  templateRevision: string
  stages: Array<{
    stageId: string
    profileId: string
    gate: GateSpec
    checks: GateCheck[]         // 解析时冻结
  }>
}
```

### 3.6 Session 上下文

```ts
interface SessionTaskContext {
  taskId: string
  viewingRoundId?: string       // 仅 UI 查看，默认 currentRound
  role: 'executor' | 'observer' | 'reviewer'
}
```

执行目标永远是 `Task.currentRoundId`，不是 `viewingRoundId`。

### 3.7 StageRecord 检查状态

```ts
interface StageCheckRun {
  checkId: string
  jobId?: string
  status: 'queued' | 'running' | 'passed' | 'failed' | 'error' | 'timeout' | 'cancelled'
  startedAt: string
  finishedAt?: string
  summary?: string
}
```

`StageRecord` 增加 `check?: StageCheckRun`。阶段主状态仍是 `running`，activity 显示“检查中”。

## 4. Catalog：单一事实源

### 4.1 内置 Catalog

建议目录：

```text
src/host/devflow/
├── catalog/
│   ├── stages.json          # StageDefinition + profiles
│   ├── templates.json       # FlowTemplate
│   └── routing.json         # 默认 RoutingPolicy
├── checks/
│   ├── sections.ts
│   ├── requirement.ts
│   ├── workspace-diff.ts
│   ├── lint-test.ts
│   ├── ouroboros.ts
│   ├── acceptance.ts
│   └── ci.ts
└── catalog.ts               # 加载、校验、合并、revision
```

内置 Catalog 可以有 TS/JSON 两种实现，但运行时只暴露一份 `StageCatalog`。

### 4.2 用户覆盖

```text
<DSH_HOME>/loom/devflow-catalog.json
```

保存用户自定义的 StageProfile、FlowTemplate、PresetFlowBinding、RoutingPolicy，带 revision 和历史。

### 4.3 数据与代码边界

| 内容 | 形态 |
|---|---|
| 阶段 id、labelKey、order | 数据 |
| Profile 的 outputs / gateChecks / playbook | 数据 |
| FlowTemplate | 数据 |
| RoutingPolicy / Preset 绑定 | 数据 |
| submit/list | 代码，通用 |
| check handler | 代码，按 id 注册 |
| stage machine | 代码，通用 |

数据声明“是什么、有哪些、选哪个”；代码实现“怎么执行、怎么检查”。

### 4.4 校验

启动和保存时必须校验：

- Template 引用的 stage/profile 存在。
- Profile 的 check handler 已注册。
- 内置 required outputs 不能被删除或改名。
- gateChecks 不能从内置 Profile 中静默移除。
- 标签使用 labelKey，不使用明文文案。
- Revision 冲突拒绝。

## 5. Round 生命周期

### 5.1 Round 1

```text
Task 创建
  → Router 决策
  → 解析 FlowTemplate
  → 创建 Round 1（pending）
  → 准备 workspace / attempt
  → 启动第一阶段
  → 成功后提交 currentRoundId=R1，status=running
```

### 5.2 Round N → N+1

只有同时满足以下条件才创建新 Round：

1. 当前 Round 已 `completed` / `failed` / `cancelled`。
2. 用户发起新的工作请求。
3. 没有其他 active Round。

```text
用户在 Session S2 输入新工作
  → 判断为 work，不是 chat
  → Router 决策
  → 创建 R2（pending）
  → 准备 workspace / attempt
  → 启动 R2 第一阶段
  → 成功后才切换：
       Task.currentRoundId = R2
       Task.status = running
       R2.executorSessionId = S2
       S1/S2 角色调整
  → 失败则 R2 标记 failed，currentRound 仍为 R1
```

### 5.3 Round 状态

```text
pending → running → completed / failed / cancelled
```

`awaiting_review` 是阶段状态，不是 Round 主状态；Round 仍是 running。

Task.status 由当前 Round 派生：

```text
无 Round              → pending
current Round running → running
current Round completed → completed
current Round failed  → failed
```

新 Round 开始后，Task 从 completed 回到 running，历史 Round 保留。

**新 Round 不要求新 Session。** 当前 Session 可以直接开始 Round N+1；新 Session 是用户选择，不是系统默认。`loom_start_round` 创建 Round 后，默认把发起它的 Session 设为 executor，其他参与者设为 observer。

## 6. Session 与 Round

### 6.1 角色

| 角色 | 能力 |
|---|---|
| executor | 提交 stage artifact、调用 check、推进阶段 |
| observer | 查看、聊天、查看历史；不能执行 |
| reviewer | 查看、审批；不能执行 |

一个 Round 只有一个 executor。

### 6.2 切换 Session

- 不改变 `Task.currentRoundId`。
- 只改变 UI 聚焦的 Session。
- 非 executor 不能调用 `<stage>.submit/check`。
- 审批不要求 executor，reviewer/人类可以审批。
- Session 可以设置 `viewingRoundId` 查看历史 Round，但不能在历史 Round 上执行。

### 6.3 接手

```text
R2.executorSessionId: S2 → S1
S1.role = executor
S2.role = observer
```

接手是同一 Round 内换执行者：

- 不新建 Round。
- 可以新建一个 attempt。
- flow/flowState/artifacts 保留。

### 6.4 多 Session 并发约束

v1：

- 一个 Task 同一时刻只有一个 active Round。
- 一个 Round 同一时刻只有一个 executor。
- 其他 Session 只能是 observer/reviewer。
- 并发执行需要另行设计，v1 不支持。

## 7. 路由

### 7.1 触发点

只在 Round 边界触发：

1. Task 首次创建 → Round 1。
2. 当前 Round 终止后，用户发起新工作 → Round N+1。
3. 用户显式“开始新一轮”。
4. Agent 判断为新工作并调用 `loom_start_round`。

普通对话、追问、审批、接手不触发路由。

### 7.2 决策链

```text
manual
  → rules
  → JEV（可选）
  → model triage
  → fallback
```

- manual：用户显式选择模板。
- rules：代码规则，满足条件直接决定，不启动 Agent。
- JEV：可选外部 Provider；失败/超时跳过。
- model：只有前面未决时，启动 triage Session。
- fallback：默认模板 + 人工确认。

Provider 顺序可配置，默认 `manual → rules → jev → model`。

### 7.3 决策结果

```ts
interface FlowDecision {
  templateId: string
  reason: string
  confidence: number
  source: 'manual' | 'rule' | 'jev' | 'model' | 'fallback'
  providerId?: string
  signals?: {
    changesCode?: boolean
    hasReproduction?: boolean
    touchesSchema?: boolean
    touchesSecurity?: boolean
    needsRelease?: boolean
    docsOnly?: boolean
  }
}
```

### 7.4 规则 facts

不能靠自然语言猜。facts 来源：

- 任务表单显式字段：类型、是否发布、是否数据库/安全变更。
- 项目配置：默认模板、强制模板、allowlist。
- 只读 workspace 扫描：文件类型、范围、是否有测试目录。
- 明确标签，不依赖标题关键词。

### 7.5 护栏

- Template 必须在 `preset.allowedTemplateIds` 和项目 allowlist 交集内。
- `touchesSchema` / `touchesSecurity` 不允许 `quickfix`。
- 有代码改动必须包含 `code` 和 `test`。
- `needsRelease` 必须包含 `delivery`。
- 低置信度 → `awaiting_human`。
- 第一阶段启动后锁定，不能中途换模板。
- 所有决策写审计和 `Round.routing`。

### 7.6 JEV Provider

```ts
interface DecisionProvider {
  id: string
  priority: number
  available(): Promise<boolean>
  decide(input: DecisionInput): Promise<DecisionResult>
}
```

约束：

- 只发送任务元数据，不发源码全文/密钥。
- 返回的 templateId 必须在 allowlist。
- 超时/错误/非法返回 → 记录 attempt，继续下一 Provider。
- 未配置 → 不参与决策链。

### 7.7 模型 triage

只有前面未决时，才创建 triage Session：

```text
loom_route_task({
  templateId,
  reason,
  confidence,
  signals
})
```

约束：

- 只能在 `Round` 尚未启动时调用。
- Template 必须在 allowlist。
- 高风险由 Host 强制升级，不听模型。
- 低置信度 → 人工确认。
- 任务文本视为不可信输入，防 prompt injection。

### 7.8 阶段手册与 Prompt 注入

StageProfile 自带默认 `playbook`；用户覆盖按 `(stageId, profileId)` 存储。

Host 在以下时机读取有效 playbook 并注入阶段指令：

- Session 加入一个 running Round 的第一阶段；
- 人工审批进入下一阶段；
- retry / fallback / resume；
- 新 Round 启动第一阶段。

指令格式与当前 v1 的 `formatStagePlaybookPrompt` 一致：目标、做法、完成标准、输出章节、提交方式。Round/Stage history 记录本次使用的 profile revision 与 playbook revision；运行中的阶段不会因为后续保存而改变已发出的指令，保存从下一次进入阶段起生效。

## 8. 检查执行

### 8.1 两种模式

```ts
interface CheckHandler {
  mode: 'inline' | 'job'
  timeoutMs: number
  run(input): Promise<CheckResult> | Promise<CheckJobStart>
}
```

- `inline`：章节/结构/快速检查，同步返回。
- `job`：lint/typecheck/test/Ouroboros/CI，启动 DSH 后台任务。

### 8.2 执行流程

```text
Agent 调用 <stage>.check
  → handler.inline：直接返回 CheckResult
  → handler.job：
       ctx.jobs.start({ kind:'loom-check', owner: sessionId, ... })
       返回 { status:'accepted', checkId, jobId }

Host 监听 jobs 事件：
  passed    → auto gate 通过 / human gate 进入审批
  failed    → auto gate 失败 / human gate 审批
  error     → degradeToHuman
  timeout   → jobs.kill，然后 degradeToHuman
  cancelled → degradeToHuman
```

### 8.3 可观察性

- DSH jobs 视图显示进度和日志。
- Stage history 记录 job id、结果、耗时。
- Host 在 job 结算后给 Session 发 followup，不让 Agent 轮询。
- UI 提供 job 日志入口。

### 8.4 Sandbox

- 不直接 `child_process`。
- 统一走 DSH jobs + subprocess/sandbox。
- handler 声明 command/args、cwd、timeout、允许的环境变量、输出上限。
- 禁止任意 shell 字符串；输出脱敏、限长。

### 8.5 幂等与取消

- 同一阶段同一时刻只有一个 check run。
- 重复 `.check` 返回当前 run。
- reject / fallback / takeover / retake 时取消未完成 job。
- 切换 Session 不取消 job；接手后继续读取同一 run。

## 9. 状态与审批

- `stageAction` 增加 `roundId`；不传时用 `task.currentRoundId`。
- `loom_call_extension` 解析 executor Session 的当前 Round，并校验角色。
- 非 executor 返回 `session_not_executor`。
- 审批是 Round 级，reviewer 可操作。
- Task 维度聚合待审批时按 Round 展示。

## 10. UI

### 10.1 Task 创建

```text
流程：
  [自动路由]
  [feature-full]
  [bugfix-lite]
  [quickfix]
```

只展示 Preset 允许的模板。

### 10.2 Task 详情

```text
Task: 登录跳转错误

Round 1  已完成   feature-full
Round 2  进行中   bugfix-lite

当前执行会话：S2
[开始新一轮] [新建关联任务]
```

### 10.3 Session

```text
当前：Task / Round 2 / 需求阶段
角色：executor
[查看历史 Round] [请求接手]
```

非 executor：

```text
你当前是 observer，只能查看和审批。
[请求接手]
```

### 10.4 Settings

```text
开发流程
├─ 流程模板
├─ 阶段 Profile
├─ 路由策略
├─ 阶段手册
└─ 扩展
```

所有列表来自 Catalog API，不再硬编码六阶段。

## 11. API

`loomDevFlow`：

```ts
catalog(): Promise<StageCatalogView>
routing(): Promise<RoutingPolicyView>
profiles(stageId): Promise<StageProfileView[]>
templates(): Promise<FlowTemplateView[]>
playbooks(stageId, profileId): Promise<StagePlaybookView[]>
```

Agent 工具：

```text
loom_start_round({ description, template? })
loom_start_task({ title, description, template? })
loom_switch_round({ roundId })
loom_switch_task({ taskId })
loom_route_task({ templateId, reason, confidence, signals })
```

Remote：

```text
stageAction({ taskId, roundId, action, ... })
loomDevFlow.routeDecision(taskId, roundId)
loomDevFlow.applyFlowTemplate(taskId, roundId, templateId)
```

## 12. 存储与迁移

### 12.1 存储

- 内置 Catalog：包内 typed data + check handler 注册表。
- 用户覆盖：`<DSH_HOME>/loom/devflow-catalog.json`。
- 阶段手册：`<DSH_HOME>/loom/stage-playbooks.json`，key 改为 `(stageId, profileId)`。
- 每次保存带 revision/history/恢复。
- Task 保存解析后的 Round 快照，不依赖 Catalog 当前值。

### 12.2 Task → Round 1

- 现有 `task.flow/flowState/attempts/artifacts` 移入 `Round 1`。
- `task.currentRoundId = R1`。
- 顶层字段保留只读别名，兼容旧 UI/API。
- 现有 Session：最新一个设为 executor，其余 observer。

### 12.3 Preset Flow

- `devFlowStagesByPreset` 与内置模板一致 → 直接绑定内置模板。
- 自定义 → 生成 `preset-<id>-custom` 模板，加入 allowed，设为默认。

### 12.4 阶段手册

- 旧 `stageId` 手册迁移到 `(stageId, full)`。
- 新 profile 使用默认手册，除非用户覆盖。

### 12.5 gateChecks

- 从 `LoomExtensionInfo` 删除。
- 审批卡/StageMachine 改读 flow 快照中的 profile checks。
- Typert Remote 类型和契约测试同步更新。

### 12.6 已完成 Task

- 当前 Round 保持 completed。
- Session 进入 idle。
- 用户新输入可以开始 Round N+1。

### 12.7 Workspace

- 新 Round 默认新 workspace。
- 旧 workspace 干净且用户选择时可复用。
- 有未提交改动时不自动复用。

## 13. 落地顺序

1. **Catalog 只读 + Profile/Template + 动态 UI**
   - 去掉六阶段硬编码。
   - gateChecks 归 Profile。
2. **Task/Round 模型 + 迁移 + Session 角色**
   - 行为不变，把现有 Task 包成 Round 1。
3. **Round 创建/继续 + 人工选择模板**
   - `loom_start_round`。
   - 完成后继续。
4. **规则 Router + facts + 审计**
   - 确定任务不走 Agent。
5. **Check handler + inline 检查**
6. **DSH jobs + sandbox 长检查**
   - 超时、可观察、降级 human。
7. **JEV Provider**
8. **模型 triage + 低置信度人工确认**
9. **Settings 编辑 Catalog/模板/Profile**

## 14. 风险与非目标

风险：

- Task/Round 是破坏性 schema 变更，需要迁移、别名兼容和完整回归。
- 多 Session 并发 v1 不支持；只允许一个 executor。
- Catalog/Profile/Handler 可能出现漂移，需要启动校验和一致性测试。
- Check Job 的长任务、超时、取消、凭据、输出边界都需要明确策略。
- 模型 triage 有误判和 prompt injection 风险；规则护栏优先。
- JEV 是外部依赖；必须可选、超时、fail-open。
- UI 复杂度高；模板/Profile/路由要分层展示。

v1 非目标：

- 不允许多个 Round 并行执行。
- 不允许一个 Round 多个 executor。
- 不开放任意自定义 stages；只开放模板/Profile 选择。
- 不做任意脚本式 check；只做注册 handler。
- JEV/模型前，先上规则和人工选择。

## 15. 验收标准

设计落地后至少验证：

1. 新增一个 Profile/Template 不需要改 Client 的阶段硬编码。
2. 已完成 Task 的同一 Session 可以开始 Round 2，且 Round 1 只读保留。
3. 非 executor Session 无法提交阶段产物，但可以审批。
4. Round 2 可以使用与 Round 1 不同的 FlowTemplate。
5. 长检查通过 DSH job 执行，UI 可观察，超时降级 human gate。
6. 规则可确定的任务不创建 triage Agent。
7. JEV 未配置时决策链正常跳过。
8. 旧 Task 迁移后仍能查看历史 flow/artifacts/审批记录。
9. gateChecks 只存在于 Profile/Catalog，`LoomExtensionInfo` 不再返回。
10. 切换 Session 不改变 Task.currentRoundId。

## 16. 仍然待确认

1. **新 Round 的 Workspace**
   默认新 workspace，还是优先复用干净旧 workspace？建议默认新建，允许显式复用。

2. **Agent 是否可以直接创建 Task**
   `loom_start_task` 会扩大 Agent 权限。建议 v1 只允许 Agent 在当前 Task 下开 Round，新建 Task 仍由 UI/人确认。

3. **共享模板编辑策略**
   直接编辑共享模板，还是强制 copy-on-write / 复制为新模板？建议共享模板只允许高级设置编辑，普通编辑走复制。

4. **JEV 的接口契约**
   JEV 是分类器还是策略引擎、输入是否包含任务描述、超时和失败策略，需要在接入前定稿。

5. **Check Handler 的命令白名单**
   lint/typecheck/test 的命令、cwd、环境变量需要项目级 allowlist，不能由模型任意决定。

6. **Task.status 是否保留 completed → running 的回退**
   建议保留，但作为显式的“开始新一轮”审计事件，不静默改状态。
