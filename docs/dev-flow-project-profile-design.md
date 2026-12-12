# Dev-flow 项目规范与阶段执行设计

状态：**已实现（0.3.6 开发分支，P0 范围）**。实现与设计的偏差见第 0 节。

本文取代此前 `dev-flow-v2-design.md` 中 Catalog / Round / Router 的复杂方案，只解决当前真正的问题：

- 每个项目有自己的开发规范、代码风格和阶段要求。
- 不同人写的需求格式不同，需求阶段需要归一化，并输出能支撑设计和开发的结果。
- 设计阶段需要影响分析、决策记录和测试策略。
- 代码阶段需要项目代码风格、命令和验证证据。
- 测试阶段需要从需求/设计推导冒烟和边界用例，并通过 Ouroboros 真实执行。
- 一个阶段可能执行多次，每次执行都要可观察。
- 项目规范可以被其他项目复用。

---

## 0. 实现状态

| 设计项 | 实现位置 | 状态 |
|---|---|---|
| DevProfile / StagePolicy / binding 类型 | `src/api/dev-profile.ts` | 完成 |
| 内置规范与 backend-standard | `src/host/extensions/stage-policy-defaults.ts`、`backend-standard-profile.ts` | 完成 |
| 合并 / 冲突解析 | `src/shared/dev-policy.ts` | 完成 |
| 规范库 Repository | `src/host/service/dev-profile-store.ts`（接口 `dev-profile-repository.ts`） | 完成 |
| 规范库 / 绑定 Remote | `src/host/dev-profile-service.ts`（`loomDevProfiles`） | 完成 |
| 规范库 / 绑定 UI | `src/client/features/settings/LoomDevProfiles*.tsx` | 完成 |
| Task.devPolicy 快照 | 任务创建时由 `RemoteOperations.createTask` 解析并写入 catalog | 完成 |
| 阶段 prompt 注入与预算 | `src/shared/dev-profile-prompt.ts`、`src/host/service/stage-instruction.ts` | 完成 |
| 策略驱动检查 | `stage-extension.ts`、`section-evidence.ts` | 完成 |
| StageRun | `src/domain/stage-run.ts`、`stage-machine.ts` | 完成 |
| 移除 `LoomExtensionInfo.gateChecks` | `src/api/extensions.ts` | 完成 |
| 旧阶段手册迁移 | `migrateLegacy()` 导入为 `legacy-custom` | 完成 |
| SQLite Repository | 仅保留接口与关系型文件结构 | 未实现（P1） |
| code 阶段执行真实命令 | 通过 `ctx.shell` 沙箱同步执行 `commands.lint/typecheck/test`，带超时与 human 降级 | 完成（同步版） |
| test 阶段校验真实 run | 读取报告章节的 run id，查询 Ouroboros 并要求 `passed` | 完成 |
| 长检查后台 job 化 | 当前同步阻塞 ACP 调用，最长约 300s | 未实现（P1） |

实现偏差：

1. **存储位置**：规范存在 `<DSH_HOME>/loom/dev-profiles.json`，不再放进 catalog JSON。
   `catalog.ts` 已接近文件行数上限，而现有 `stage-playbooks.json` 也采用同目录独立文件；
   关系型结构已按 SQLite 目标表设计。
2. **快速失败**：绑定和解析是同步文件仓库；SQLite 版本若为同步驱动可直接替换实现。
3. **冲突人工值**：`manualValue` 仅支持文本和布尔；章节 / 检查项冲突通过“采用哪一侧”解决，
   不在 UI 内自由编辑结构。
4. **项目覆盖 UI**：支持目标、做法两个字段；章节、检查项、命令等覆盖已通过数据模型和
   Remote 支持，编辑界面留到后续版本。
5. **StageRun 存储**：存放在 `task.flowState.stages[].runs`，随 catalog 持久化；
   每个阶段保留最近 10 次。没有新增独立 `stageRuns` Remote，任务快照即读取入口。
6. **Task 快照时机**：在任务创建时解析并冻结；旧任务在首次进入阶段时按当前绑定解析，
   不再回写。
7. **检查执行模型**：code/test 的真实证据在 `*.check` 内同步执行，命令超时 120s、
   总预算 300s；基础设施不可用抛 `evidence_unavailable` 并由阶段机降级 human。
   设计中的“长任务交给 DSH 后台 job、返回 job id 再结算”尚未实现。

---

## 1. 范围与非目标

### 范围

- 项目规范库（可复用）
- 项目与规范的绑定
- 阶段策略：需求、设计、代码、测试、验收、交付
- 阶段 prompt 注入
- 阶段检查使用同一份规范
- StageRun：阶段多次执行的历史与可观测性
- Ouroboros 真实测试接入
- catalog 存储，以及后续 SQLite 迁移的 repository 抽象

### 非目标

- 不引入 Round。
- 不引入 FlowTemplate / Router / JEV / 模型决策。
- 不做多 executor Session。
- 不做任意自定义阶段。
- 不做权限模型；当前任何用户都可以编辑规范。

---

## 2. 当前代码基线

### 2.1 项目

- `src/domain/project.ts`：`ProjectConfig` 目前只有 `name / sources / modules / subProjects / agentPreset`。
- `src/api/records.ts`：`ProjectRecord { id, config }`。
- 项目本身没有开发规范字段，也没有“规范复用”概念。

### 2.2 Flow 与 Task

- `src/domain/flow-types.ts`：
  - `TaskFlowConfig { presetId, stages }`
  - `StageRecord { extensionId, status, gate, failures, feedback, ... }`
  - `TaskFlowState { current, stages, history }`
  - `StageArtifact { id, stageId, content, ... }`
- `src/api/records.ts`：
  - `TaskRecord.flow?`
  - `TaskRecord.flowState?`
  - `TaskRecord.artifacts?`

当前阶段没有“一次执行”的实体，只有阶段状态和阶段历史。

### 2.3 阶段机

- `src/host/service/stage-machine.ts`：
  - `StageMachineStore.extensionChecks(extensionId)` 从扩展读取 gateChecks。
  - `stagePlaybook?(extensionId)` 从全局阶段手册读取 playbook。
  - `start / action / onReviewRequested / onExtensionResult` 执行阶段转换。
- `src/host/service/stage-runtime.ts`：
  - `extensionChecks` 从 `LoomExtensionInfo.gateChecks` 取。
  - `stagePlaybook` 从全局 playbook store 取。
  - Session 加入 running 阶段时注入 playbook。

### 2.4 阶段扩展

- `src/host/extensions/builtin.ts` 注册 requirement + 五个 stage + Ouroboros。
- `src/host/extensions/requirement.ts`：独立 requirement 检查。
- `src/host/extensions/stages.ts`：design/code/test/accept/delivery 的静态 spec。
- `src/host/extensions/stage-extension.ts`：
  - `StageExtensionSpec { id, gateChecks, sections }`
  - 生成 `<stage>.submit/list/check`
  - `check` 只校验静态 `sections` 的标题和 evidence 正则。
- `extension-host.ts` 把 `definition.gateChecks` 写进 `LoomExtensionInfo`。

### 2.5 阶段手册

- `src/api/stage-playbook.ts`：`StagePlaybook { extensionId, goal, instructions, doneCriteria, outputs }`。
- `src/host/extensions/stage-playbook-defaults.ts`：
  - `BUILTIN_STAGE_PLAYBOOKS[stage] = { playbook, gateChecks }`。
- `src/host/service/stage-playbook-store.ts`：
  - 全局 `$DSH_HOME/loom/stage-playbooks.json`
  - 按 stageId 存覆盖
  - revision/history/reset/restore
- `src/host/devflow-config-service.ts`：`loomDevFlow` Remote。
- Client：
  - `LoomDevFlowSection` / `LoomDevFlowVariantDetail`
  - `LoomStagePlaybookEditor`
  - `TaskFlowFields`

### 2.6 当前能力与缺口

已有：

- 六阶段 flow、gate、artifact、approval、retry/reject/fallback。
- 全局阶段手册。
- 阶段 prompt 注入。
- 通用章节检查。
- Ouroboros extension 和测试能力。

缺口：

- 规范是全局的，不是项目级、不可复用。
- 需求分析没有固定输出契约，无法保证“支撑设计/开发”。
- 设计没有项目级影响分析/决策清单。
- 代码阶段没有项目命令/风格引用。
- 测试阶段只校验文本，不强制真实 Ouroboros run。
- gateChecks 属于扩展静态列表，不能按项目变化。
- 一个阶段执行多次时，只有阶段历史，没有每次 run 的完整上下文。

---

## 3. 设计原则

1. **Preset 与项目规范解耦**
   Preset 负责人设和工具；项目规范负责工程标准和阶段契约。

2. **规范按阶段绑定，不绑定 Flow 顺序**
   Flow 决定走哪些 stageId；项目规范按 stageId 提供 StagePolicy。

3. **单一事实源**
   阶段 prompt、输出章节、检查项、命令、Ouroboros 配置都来自同一份 ResolvedDevPolicy。

4. **项目可复用规范**
   DevProfile 是独立实体，项目通过 binding 引用，不内嵌复制。

5. **Task 保存解析快照**
   规范后续修改不影响已创建任务。

6. **每次阶段执行生成 StageRun**
   阶段可重复执行，但不需要 Round。

7. **检查器读取同一份规范**
   不再维护扩展静态 sections 与全局 playbook 两套章节定义。

---

## 4. 领域模型

### 4.1 DevProfile

```ts
interface DevProfile {
  id: string
  name: string
  description: string

  scope: 'builtin' | 'shared' | 'project'
  ownerProjectId?: string

  revision: string
  stages: Record<StageId, StagePolicy>

  createdAt: string
  updatedAt: string
}
```

- `builtin`：随包发布，只读。
- `shared`：可被多个项目引用。
- `project`：某个项目私有。
- 当前没有权限模型，任何用户都可以创建/编辑；用 revision、历史、使用项目数提示降低误改风险。

### 4.2 StagePolicy

复用当前 `StagePlaybook` 和 `BuiltinStagePlaybook` 的形状，再补项目字段：

```ts
interface StagePolicy {
  /** 当前阶段手册：goal / instructions / doneCriteria / outputs */
  playbook: StagePlaybook

  /** 项目级审批/检查项；取代扩展静态 gateChecks */
  checks: readonly GateCheck[]

  /** 这个阶段开始前需要读取的上一阶段内容 */
  requiredInputs: readonly string[]

  /** 项目命令，code/test 使用 */
  commands?: {
    lint?: string
    typecheck?: string
    test?: string
    smoke?: string
  }

  /** test 阶段专用：Ouroboros 自动选择环境与用例前缀 */
  ouroboros?: {
    /** 旧字段，兼容读取；Settings 不再要求填写 */
    envId?: string
    /** 旧字段，兼容读取；Settings 不再要求填写 */
    casePrefix?: string
    requireRealRun: boolean
  }

  /** 指向仓库已有规范，避免重复维护 */
  references: readonly string[]

  /** 示例，帮助 Agent 理解项目风格 */
  examples: readonly string[]

  /** 该阶段最近修改时间，冲突检测的默认时间 */
  updatedAt: string

  /** 可选：按规则种类记录更精确的修改时间；缺失时回退到 updatedAt */
  ruleUpdatedAt?: Partial<Record<
    'goal' | 'instructions' | 'outputs' | 'doneCriteria' | 'checks'
    | 'commands' | 'ouroboros' | 'requiredInputs' | 'references' | 'examples',
    string
  >>
}
```

说明：

- `playbook.outputs` 就是该阶段的必需输出章节。
- `playbook.doneCriteria` 是提示词里的完成标准。
- `checks` 是审批卡/门禁使用的结构化检查项。
- `requiredInputs` 明确“需求输出支撑设计”这类跨阶段约束。
- 项目代码风格优先引用 `AGENTS.md`、lint 配置、架构文档，不重复抄写。

### 4.2.1 章节检查与 evidence

当前 `StageExtensionSpec.sections` 除了 `heading`，还有可选的 `evidence` 正则。迁移时：

- `playbook.outputs[].label` 作为章节标题。
- `playbook.outputs[].description` 作为写作说明，不参与正则。
- 内置 stage 的 evidence 规则保留在代码注册表 `sectionEvidence[stageId][outputId]`，不放进用户可编辑 JSON。
- 项目自定义输出章节默认只做标题校验；需要 evidence 时由代码新增注册项。
- 这样避免用户在项目规范里写任意正则，同时保留现有内置检查强度。

### 4.2.2 Preset 不绑定规范

`TaskFlowConfig.presetId` 仍然表示 Agent 的 dev-flow preset 变体；它不是项目规范。

```text
Preset = 人设 / 工具组合 / 语气
DevProfile = 项目工程规范 / 阶段契约
```

两者在阶段 prompt 中组合，但项目规范不由 preset 携带。切换 preset 不改变项目规范；修改项目规范不要求改 preset。任何 preset 推荐规范只能作为默认建议，项目 binding 优先。

### 4.2.3 与现有阶段手册的关系

当前“阶段手册”是一个单阶段片段：goal / instructions / doneCriteria / outputs。
新的 `StagePolicy` 是“阶段手册 + 项目检查项 + 项目命令 + 输入约束”的集合。

它们不是两个并行功能，而是同一类内容的不同作用域：

```text
阶段手册 = 单阶段片段
项目规范 = 多阶段集合，包含每个阶段的 StagePolicy
```

目标状态只保留一个可编辑源：

1. `BUILTIN_STAGE_PLAYBOOKS` 作为内置 DevProfile 的种子，只读。
2. 现有 `stage-playbooks.json` 的用户覆盖迁移为 shared profile `legacy-custom`，并绑定到依赖它的现有项目。
3. 旧的“阶段手册”编辑器不再作为独立入口；阶段策略编辑迁入“开发规范”。
4. 阶段 prompt 只注入一次：优先使用 `Task.devPolicy` 的 StagePolicy，不再额外注入全局 stage playbook。

迁移期间如果两套数据同时存在：

- 项目规范的 StagePolicy 优先；
- 全局 stage playbook 不参与 prompt 注入；
- Settings 显示“已迁移到开发规范”的提示；
- 旧编辑器只读，避免继续产生第二份事实源。

### 4.3 ProjectDevBinding

```ts
interface ProjectDevBinding {
  projectId: string
  profileRefs: Array<{
    profileId: string
    revision?: string
  }>
  overrides?: Partial<Record<StageId, Partial<StagePolicy>>>

  /** 用户对“更宽 scope 更新”冲突的显式选择 */
  conflictResolutions?: readonly PolicyConflictResolution[]

  revision: string
  updatedAt: string
}

interface PolicyConflictResolution {
  stageId: string
  ruleKind: 'field' | 'output' | 'check' | 'command' | 'input' | 'reference' | 'example' | 'doneCriterion' | 'ouroboros'
  ruleId?: string
  choice: 'specific' | 'broader' | 'manual'
  specificRevision?: string
  broaderRevision?: string
  manualValue?: unknown
  resolvedAt: string
}
```

### 4.3.1 合并与冲突决策

层顺序：

```text
builtin（scope 0）
  → shared profiles（scope 1）
  → project profile（scope 2）
  → project overrides（scope 3）
```

scope 数值越大，规则越具体，优先级越高。

时间戳粒度：

- v1 使用 `StagePolicy.updatedAt` 作为阶段默认时间。
- 如果编辑了某类规则，记录 `ruleUpdatedAt[kind]`。
- outputs/checks 的 item 级时间在 v1 先复用 `ruleUpdatedAt.outputs/checks`；后续再细到 item。
- 冲突条目记录实际使用的 `updatedAt`，便于 UI 展示“谁更新”。

规则粒度：

- `playbook.goal` / `playbook.instructions`：字段
- `playbook.outputs`：按 output id
- `playbook.doneCriteria`：按文本值
- `checks`：按 check id
- `commands`：按命令 key
- `requiredInputs` / `references` / `examples`：按文本值
- `ouroboros`：按字段

决策算法：

```text
对每个 stage 的每条规则：
  1. 收集所有定义了该规则的层，记录 value / scope / updatedAt / revision
  2. 最高 scope 的层是“更具体规则”
  3. 在该 scope 内：
       updatedAt 最新的胜出
       时间相同则 binding 顺序靠后的胜出
  4. 检查所有更低 scope 的层：
       如果存在 updatedAt 比“更具体规则”更新的层
         → 产生冲突，不自动选
   5. 没有冲突 → 采用更具体规则
```

含义：

- 项目 override 比共享规范具体，通常项目 override 优先。
- 同一个 scope 内，修改时间最新的优先。
- **更宽 scope 比更具体规则更新时，不自动覆盖，也不自动忽略，交给用户决策。**
- 冲突只针对同一条规则；共享规范新增一条项目没有的规则，不构成冲突。
- 用户解决冲突后写入 `conflictResolutions`，并按当时的 revision 固定；规范 revision 再次变化时重新检测。

示例：

```text
shared backend-standard:
  requirement.outputs.goal = 旧版本
  updatedAt = 12-10

project override:
  requirement.outputs.goal = 新版本
  updatedAt = 12-12
→ 项目 override 更新，直接采用项目 override
```

```text
shared backend-standard:
  requirement.outputs.goal = 新版本
  updatedAt = 12-12

project override:
  requirement.outputs.goal = 旧版本
  updatedAt = 12-10
→ 更宽 scope 更新，产生冲突，让用户选择
```

### 4.3.2 合并的默认追加规则

- `outputs` / `checks` 按 id 合并：新增项追加，同 id 参与冲突决策。
- `commands` 按 key 合并：项目只覆盖 `test` 时保留 `lint`。
- `requiredInputs` / `references` / `examples` / `doneCriteria` 追加去重。
- `ouroboros` 按字段覆盖。
- v1 不支持隐式删除；需要删除时使用显式 `replace` 或复制新 profile。
- 不做任意深合并。

### 4.4 ResolvedDevPolicy

```ts
interface PolicyConflict {
  stageId: string
  ruleKind: PolicyConflictResolution['ruleKind']
  ruleId?: string
  specific: {
    profileId: string
    revision: string
    updatedAt: string
    value: unknown
  }
  broader: Array<{
    profileId: string
    revision: string
    updatedAt: string
    value: unknown
  }>
}

interface ResolvedDevPolicy {
  projectId: string
  stages: Record<StageId, StagePolicy>
  sources: Array<{ profileId: string; revision: string }>
  conflicts: readonly PolicyConflict[]
  status: 'resolved' | 'conflicted'
  revision: string
}
```

如果 `status = 'conflicted'`：

- 不生成可直接执行的阶段策略；
- 项目设置显示冲突卡；
- 新建 Task 时阻止启动，要求先解决；
- 旧 Task 的快照不受影响。

Task 创建时保存快照：

```ts
interface TaskRecord {
  // 现有
  flow?: TaskFlowConfig
  flowState?: TaskFlowState
  artifacts?: readonly StageArtifact[]

  /** 本次任务使用的项目规范快照 */
  devPolicy?: ResolvedDevPolicy
}
```

### 4.5 StageRun

当前 `StageRecord` 只有状态和 gate，没有“第几次执行”。新增：

```ts
interface StageRun {
  id: string
  taskId: string
  stageId: string
  iteration: number

  status: 'running' | 'awaiting_review' | 'passed' | 'failed' | 'cancelled'

  sessionId?: string
  attemptId?: string

  devPolicyRevision: string
  profileSources: Array<{ profileId: string; revision: string }>

  artifactIds: string[]
  check?: {
    status: 'queued' | 'running' | 'passed' | 'failed' | 'error' | 'timeout'
    jobId?: string
    summary?: string
  }

  startedAt: string
  finishedAt?: string
}
```

`StageRecord` 扩展：

```ts
interface StageRecord {
  // 现有字段
  currentRunId?: string
  runs?: readonly StageRun[]
}
```

`StageArtifact` 可选增加：

```ts
interface StageArtifact {
  // 现有字段
  runId?: string
}
```

这样：

- retry → 新 StageRun
- reject → 新 StageRun
- fallback → 新 StageRun
- 自动 check 失败后重做 → 新 StageRun
- 旧 run 的产物、会话、检查结果只读保留

---

## 5. 项目规范内容

项目规范按 stageId 组织。下面是一个可复用的 `backend-standard` 示例。

### 5.1 requirement

目标：把不同人写的需求归一化成可设计、可开发的输入。

```yaml
requirement:
  requiredInputs: []
  playbook:
    goal: 把任意格式的需求归一化成可验证、可设计的需求边界
    instructions: |
      1. 先复述背景和要解决的问题。
      2. 把用户描述改写成目标，不要混入实现方案。
      3. 列出用户场景和不做什么。
      4. 给出可逐条核对的验收标准。
      5. 不确定的地方写成显式假设或待确认问题。
      6. 检查输出是否足以支撑设计阶段。
    doneCriteria:
      - 验收标准可逐条验证
      - 待确认问题已解决或显式标记
      - 输出能直接支撑设计
    outputs:
      - 背景与问题
      - 目标
      - 用户场景
      - 范围与不做
      - 验收标准
      - 假设
      - 待确认问题
      - 设计就绪检查
  checks:
    - 需求可验证
    - 边界明确
    - 验收标准逐条可核对
    - 设计就绪检查完成
  references:
    - AGENTS.md
  examples:
    - .loom/examples/requirement-brief.md
```

检查器直接使用 `playbook.outputs` 校验章节，不再使用 `requirement-parse` 里硬编码的章节列表。

### 5.2 design

```yaml
design:
  requiredInputs:
    - 需求简报
    - 项目架构说明
  playbook:
    goal: 把需求转成可执行的技术方案与决策记录
    instructions: |
      基于需求简报做影响分析。
      至少给出两个备选方案并说明取舍。
      每个关键决策写清背景、选择、理由和风险。
      给出测试策略，指导测试阶段。
    doneCriteria:
      - 影响点覆盖模块/接口/数据/兼容性/安全/性能
      - 有明确决策，不只是列方案
      - 测试策略能指导测试阶段
    outputs:
      - 影响点
      - 方案与备选
      - 决策
      - 接口与数据流
      - 风险与回滚
      - 测试策略
  checks:
    - 影响分析完整
    - 决策有理由
    - 测试策略可执行
  references:
    - AGENTS.md
    - docs/architecture.md
```

### 5.3 code

```yaml
code:
  requiredInputs:
    - 设计文档
    - 需求验收标准
  playbook:
    goal: 按项目规范完成最小、可验证的代码改动
    instructions: |
      遵循项目代码风格和目录约定。
      只改任务范围内的文件。
      新增或更新聚焦测试。
      运行项目规定的 lint/typecheck/test。
    doneCriteria:
      - 改动范围与任务一致
      - 有聚焦测试
      - 验证命令和结果真实
    outputs:
      - 改动
      - 关键决策
      - 测试
      - 验证
      - 影响
  checks:
    - 改动文件与任务范围一致
    - 有新增/更新测试
    - lint/typecheck/test 结果
    - 无无关改动
  commands:
    lint: pnpm lint
    typecheck: pnpm typecheck
    test: pnpm test
  references:
    - AGENTS.md
    - TYPESCRIPT.md
```

### 5.4 test

```yaml
test:
  requiredInputs:
    - 需求验收标准
    - 设计测试策略
    - 代码改动说明
  playbook:
    goal: 用冒烟和边界用例验证本次交付
    instructions: |
      从验收标准提取主路径，生成冒烟用例。
      从设计影响点生成边界/异常用例：空值、上限、权限、失败路径。
      通过 Ouroboros 创建/执行用例，附真实 run id 或报告链接。
      失败项要给出结论或修复说明。
    doneCriteria:
      - 冒烟覆盖主路径
      - 边界覆盖异常/空值/上限/权限
      - run/report 可打开
      - 失败项有结论
    outputs:
      - 测试计划
      - 冒烟用例
      - 边界用例
      - 执行结果
      - 报告
      - 失败项
  checks:
    - 已生成冒烟用例
    - 已生成边界用例
    - 已执行真实 Ouroboros run
    - 报告可核对
  ouroboros:
    requireRealRun: true
```

### 5.5 accept / delivery

```yaml
accept:
  requiredInputs:
    - 验收标准
    - 测试报告
  playbook:
    goal: 逐条确认验收标准并给出结论
    outputs:
      - 验收矩阵
      - 证据
      - 阻塞
      - 结论

delivery:
  requiredInputs:
    - 验收结论
    - CI/构建结果
  playbook:
    goal: 形成可发布、可回滚的交付说明
    outputs:
      - 交付物
      - 发布
      - CI
      - 部署
      - 回滚
      - 后续
```

---

## 6. 规范维护

### 6.1 规范库

Settings → 开发规范库：

- 列表：名称、scope、revision、使用项目数、更新时间
- 新建：空白规范或从内置复制
- 复制：共享规范 → 项目私有规范
- 编辑：按阶段 tab 编辑
- 删除：被引用时警告，要求先解除绑定或确认
- 历史：revision 列表，恢复
- 预览：查看某项目解析后的 ResolvedDevPolicy

### 6.2 规范编辑器

复用当前 `LoomStagePlaybookEditor` 的结构，扩展为阶段策略编辑器：

- 阶段目标
- 做法
- 完成标准
- 输出章节（label/description/required）
- 检查项（GateCheck）
- 必需输入
- 命令
- Ouroboros 配置
- references / examples
- 指令预览

### 6.3 项目绑定

项目设置 → 开发规范：

- 选择多个 profile，按优先级排序
- 每个阶段可覆盖字段
- 显示解析后的最终策略
- 保存 binding revision
- 新项目默认绑定内置规范

冲突卡：

```text
规范冲突：requirement.outputs.goal
更具体：project override（12-10）
更宽范围：backend-standard（12-12，较新）

[保留项目覆盖] [采用共享最新] [手工合并]
```

- 未解决冲突时项目显示“规范待确认”；
- 新 Task 创建被阻止；
- 解决后写入 `conflictResolutions`；
- 规范 revision 变化后重新检测。

### 6.4 无权限模型

当前不做权限：

- 所有用户可编辑所有规范。
- 共享规范被编辑时提示“被 N 个项目使用”。
- 想隔离就“复制为新规范”。
- 删除被引用规范时提示并阻止直接删除。
- revision/history 用于恢复。

---

## 7. 运行时接入

### 7.1 Task 创建

```text
ProjectDevBinding
  → resolve
  → 无冲突：ResolvedDevPolicy
  → 写入 Task.devPolicy 快照
  → 有冲突：阻止创建，要求用户先解决
```

没有 binding 时使用内置默认规范。

### 7.2 阶段进入

```text
stageId -> Task.devPolicy.stages[stageId]
```

阶段 prompt 组合：

```text
Preset persona
  + StagePolicy.playbook
  + StagePolicy.requiredInputs
  + StagePolicy.commands
  + StagePolicy.references
  + StagePolicy.examples
  + Task description
  + 上一阶段产物摘要
  + 提交方式
```

注入时机：

- Session 加入 running 阶段
- 审批进入下一阶段
- retry / fallback / resume
- 阶段新 Run 开始

### 7.2.1 上下文预算

项目规范和阶段手册叠加会迅速占用上下文。v1 必须遵守：

**只注入当前阶段的 StagePolicy，不注入整份项目规范。**

默认预算：

| 内容 | 预算 |
|---|---|
| 阶段目标 | ≤ 200 字 |
| 做法 guidance | ≤ 4,000 字 |
| 完成标准 | ≤ 10 条，单条 ≤ 200 字 |
| 输出章节 | ≤ 8 个，label + description ≤ 300 字/个 |
| 项目命令 | ≤ 4 条 |
| references | ≤ 8 个路径 |
| examples | ≤ 1 个路径，不注入全文 |
| requiredInputs 摘要 | ≤ 1,000 字 |
| 上一阶段产物摘要 | ≤ 1,000 字 |
| 单阶段 prompt 总预算 | ≤ 12,000 字（约 6k tokens），可配置 |

注入规则：

1. **references 只给路径**，不把 `AGENTS.md`/架构文档全文塞进 prompt；Agent 需要时用 fs/skill 读取。
2. **examples 只给路径**，最多附一段很短的节选。
3. **requiredInputs 只给产物摘要和获取方式**；完整产物通过 `<stage>.list` 按需读取。
4. **上一阶段只给摘要**，不复制完整 artifact。
5. **commands 只给命令名和值**，不注入历史输出；历史输出由 job/artifact 查看。
6. **超预算先裁 references/examples，再裁 requiredInputs 摘要，再裁 instructions；目标、必需输出标题、命令不裁。**
7. 规范编辑页显示“预计 prompt 大小”，超预算时警告。
8. Host 在注入前做硬截断，并把截断情况写入 StageRun 的 `contextBudget`。

### 7.2.2 防止双份注入

阶段 prompt 只能有一条 playbook 来源：

```text
Task.devPolicy.stages[stageId].playbook
```

禁止：

```text
Task.devPolicy 的 playbook
  + 全局 stage-playbooks.json 的 playbook
  + 旧 BUILTIN_STAGE_PLAYBOOKS 的 playbook
```

三者只能通过解析/迁移合成一份 ResolvedDevPolicy，然后注入一次。

### 7.3 检查

当前：

```text
StageMachineStore.extensionChecks(extensionId)
  → LoomExtensionInfo.gateChecks
```

目标：

```text
StageMachineStore.stagePolicy(taskId, stageId)
  → Task.devPolicy.stages[stageId].checks
```

- 删除 `LoomExtensionInfo.gateChecks`。
- `StageExtensionSpec.gateChecks` / `sections` 不再作为规范来源。
- `<stage>.check` 从 Task.devPolicy 读取 `playbook.outputs`，执行章节校验。
- `requirement` 的定制检查改为读取 policy.outputs，而不是硬编码章节。
- 审批卡读 flow 快照里的 checks。

### 7.4 StageRun

创建：

- 阶段 start
- retry
- reject 后重做
- fallback
- 自动 check 失败后新执行

记录：

- devPolicyRevision
- profileSources
- sessionId / attemptId
- artifactIds
- check/job
- startedAt/finishedAt

阶段状态机不需要大改，只在 StageRecord 上增加 runs/currentRunId。

### 7.5 Ouroboros

test 阶段：

```text
需求验收标准 + 设计测试策略
  → 生成冒烟用例
  → 生成边界用例
  → 调用 Ouroboros 创建/执行
  → 附 run id / report
  → check 校验真实 run/report
```

- `requireRealRun: true` 时，不允许只写文本。
- Ouroboros 不可用 → 降级 human gate，说明原因。
- 失败项需要结论/修复说明。

### 7.6 代码阶段

- v1 校验 Agent 提交的命令和结果。
- 后续接 DSH jobs + sandbox 执行 `commands.lint/typecheck/test`。
- 超时/失败降级 human gate。

---

## 8. 存储

### 8.1 Catalog 现在

```ts
interface Catalog {
  // 现有
  devProfiles: DevProfile[]
  devProjectBindings: ProjectDevBinding[]
  devProfileRevisions: DevProfileRevision[]
}
```

不把规范塞进 `ProjectConfig`，避免项目记录过大；项目通过 binding 关联。

### 8.2 Repository 抽象

```ts
interface DevProfileRepository {
  list(): Promise<DevProfileView[]>
  get(id: string, revision?: string): Promise<DevProfile | undefined>
  save(profile: DevProfile, expectedRevision: string): Promise<DevProfileResult>
  remove(id: string, expectedRevision: string): Promise<void>
  listRevisions(id: string): Promise<DevProfileRevision[]>

  getBinding(projectId: string): Promise<ProjectDevBinding | undefined>
  saveBinding(binding: ProjectDevBinding, expectedRevision: string): Promise<ProjectDevBinding>
  resolve(projectId: string): Promise<ResolvedDevPolicy>
}
```

v1 用 catalog JSON；后续 SQLite 只替换实现。

### 8.3 SQLite 目标表

```sql
dev_profiles(
  id, name, description, scope, owner_project_id,
  revision, created_at, updated_at
)

dev_profile_stages(
  profile_id, revision, stage_id,
  playbook_json, checks_json, required_inputs_json,
  commands_json, ouroboros_json,
  references_json, examples_json
)

dev_profile_bindings(
  project_id, revision,
  profile_id, priority, pinned_revision
)

dev_profile_binding_overrides(
  project_id, stage_id, snapshot_json
)

dev_profile_conflict_resolutions(
  project_id, stage_id, rule_kind, rule_id,
  choice, specific_revision, broader_revision,
  manual_value_json, resolved_at
)

dev_profile_revisions(
  profile_id, revision, snapshot_json, saved_at
)
```

### 8.4 迁移

- 当前 `BUILTIN_STAGE_PLAYBOOKS` 转成内置 DevProfile。
- 当前 `stage-playbooks.json` 的用户覆盖：
  - 迁移成 shared profile `legacy-custom`。
  - 现有项目如果依赖这些覆盖，绑定到 `legacy-custom`。
  - 新项目默认使用内置规范。
- 现有 Task：
  - 创建 `Task.devPolicy` 快照，使用当前全局 playbook + gateChecks。
  - 可选：为当前阶段补一个 synthetic StageRun。
- 现有 `LoomExtensionInfo.gateChecks` 删除，UI 和测试同步改。
- 现有 `StageExtensionSpec.sections` 删除，检查改为 policy.outputs。
- SQLite 后续迁移，Task 快照不受影响。

---

## 9. API

新增 `loomDevProfiles` Remote（避免 `loomDevFlow` 继续膨胀）：

```ts
profiles(): Promise<DevProfileView[]>
profile(id: string): Promise<DevProfileView>
saveProfile(request): Promise<DevProfileResult>
deleteProfile(request): Promise<void>
profileRevisions(id: string): Promise<DevProfileRevision[]>
restoreProfile(request): Promise<DevProfileResult>

binding(projectId: string): Promise<ProjectDevBindingView>
saveBinding(request): Promise<ProjectDevBindingView>
resolve(projectId: string): Promise<ResolvedDevPolicy>
```

StageRun 读取：

```ts
stageRuns(taskId: string, stageId: string): Promise<StageRun[]>
```

Agent 工具不需要新增；阶段 prompt 由 Host 自动注入。

---

## 10. UI

### 10.1 规范库

```text
设置 → 开发规范
  backend-standard   shared   被 3 个项目使用   revision 12
  frontend-standard shared   被 2 个项目使用   revision 8
  project-x-custom   project  项目私有
  [新建] [复制] [导入]
```

### 10.2 规范编辑

```text
backend-standard
[需求] [设计] [代码] [测试] [验收] [交付]

阶段目标
做法
完成标准
输出章节
检查项
必需输入
命令
Ouroboros
References / Examples
[指令预览] [保存]
```

### 10.3 项目绑定

```text
项目 workloom
开发规范
  backend-standard (primary)
  team-common (base)
  [添加规范] [调整顺序]

解析预览：
  需求 → ...
  设计 → ...
  代码 → ...
```

### 10.4 任务

- Stage 卡显示当前 Run 和 iteration。
- 阶段历史展开每次 run：
  - session
  - artifact
  - check/job
  - Ouroboros run/report
  - devPolicy revision
  - 耗时/token
- 任务详情显示本次使用的规范来源。

---

## 11. 落地顺序

1. **DevProfile / StagePolicy / Repository**
   - catalog JSON
   - 内置规范由 `BUILTIN_STAGE_PLAYBOOKS` 生成
2. **规范库 UI**
   - 列表/创建/复制/编辑/revision/使用项目数
3. **项目绑定 + resolve + 预览**
4. **Task.devPolicy 快照 + 阶段 prompt 注入**
5. **策略驱动检查**
   - playbook.outputs 取代静态 sections
   - checks 取代扩展 gateChecks
6. **StageRun + 可观测 UI**
7. **test 阶段接 Ouroboros 真实 run/report**
8. **code 阶段接 DSH jobs + sandbox**
9. **SQLite Repository**

---

## 12. 验收标准

1. 可以创建 `backend-standard`，绑定到项目 A 和项目 B。
2. 修改共享规范时提示使用项目数；复制后修改不影响原项目。
3. 项目 A 的需求阶段使用自己的输出章节，项目 B 使用另一套。
4. Task 创建后修改项目规范，不影响已创建 Task。
5. 需求阶段输出缺失时，check 使用项目规范章节报错。
6. 需求阶段的输出能被设计阶段作为 `requiredInputs` 引用。
7. 同一阶段执行多次时，每次有独立 StageRun、产物、检查和会话。
8. 测试阶段要求真实 Ouroboros run/report；不可用时降级 human。
9. `LoomExtensionInfo` 不再返回 gateChecks。
10. SQLite 实现替换 catalog JSON 后，UI/任务行为不变。
11. 项目 override 比共享规范新时，自动采用项目 override。
12. 共享规范比项目 override 新时，产生冲突并阻止自动解析，等待用户选择。
13. 同一 scope 两条规则冲突时，按 updatedAt 最新优先；时间相同按 binding 顺序。
14. 阶段 prompt 不重复注入全局 stage playbook 和项目 StagePolicy。
15. 超预算的规范在编辑页警告，并在注入时按优先级裁剪，StageRun 记录预算信息。

---

## 13. 风险

- 当前全局阶段手册与项目规范并存会造成两套编辑入口；迁移时必须明确旧手册只读或自动转规范。
- 静态 sections 删除会影响所有阶段检查，需要完整回归。
- StageRun 会增加状态和 UI 复杂度，但比 Round 小。
- 共享规范被误改；需要 revision、历史、使用项目数提示。
- Ouroboros 不可用/不稳定，需要降级 human。
- 代码阶段真实执行命令涉及 sandbox/凭据/超时，放在后续阶段。
- SQLite 迁移要保持 repository 接口稳定，避免 UI 感知存储变化。

---

## 14. 待确认

1. **冲突粒度**
   v1 先按规则粒度检测（field / output id / check id / command key）。是否需要再细到字段内部？

2. **Revision 策略**
   项目 binding 默认跟最新 revision，Task 保存解析快照。是否需要在项目级 pin 住某个 revision？

3. **共享规范编辑**
   当前不做权限，任何用户可编辑 shared profile。是否需要在 UI 上强制“编辑共享规范前先复制”？

4. **Ouroboros 强制程度**
   `requireRealRun` 默认 true，还是项目可选？建议默认 true，Ouroboros 不可用时降级 human 并说明。

5. **旧任务 StageRun 回填**
   是否为迁移后的现有阶段补一条 synthetic StageRun，还是只从新执行开始记录？

6. **SQLite 时间点**
   先跑通 catalog JSON + repository，再做 SQLite 切换。是否接受这个顺序？
