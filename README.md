# Workloom（织）

[![npm](https://img.shields.io/npm/v/dsh-workloom?label=npm)](https://www.npmjs.com/package/dsh-workloom)
[![CI](https://github.com/zhengyanxiong/dsh-workloom/actions/workflows/ci.yml/badge.svg)](https://github.com/zhengyanxiong/dsh-workloom/actions/workflows/ci.yml)
[![license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

**Workloom 是 DeepSeek Harness 的多项目工作台插件。** 它把项目、版本、Lock、任务、Git 工作区和原生 Agent 会话组织到同一个界面里，让多个仓库的并行开发不再依赖临时脚本和手工切换目录。

Workloom 复用 DSH 原生的会话、Diff、输入框、模型选择、审批、工具和权限体系；它不替代 DSH，也不修改你的 DSH 安装。

[English](#english) · [更新日志](CHANGELOG.md) · [贡献指南](CONTRIBUTING.md)

## 截图 / Screenshots

| 总览 / Overview | 看板 / Kanban |
| --- | --- |
| <img src="assets/screenshots/overview.png" width="100%" alt="Workloom overview: projects, tasks and sessions"> | <img src="assets/screenshots/kanban.png" width="100%" alt="Workloom kanban board with multi-project tasks"> |
| **任务工作台 / Task workbench** | **主题与设置 / Themes & Settings** |
| <img src="assets/screenshots/task-session.png" width="100%" alt="A native Agent session opened from a Workloom task with Lock and version context"> | <img src="assets/screenshots/settings.png" width="100%" alt="Workloom appearance themes and workspace preferences"> |

> 截图使用本地演示数据；Screenshots use local demo data.


## dev-flow 开发流程

1.0 的主线是 **dev-flow**：把一次开发任务拆成六个可验收阶段——需求 → 设计 → 实现 → 测试 → 验收 → 交付。

- **可复用开发规范**：每个阶段定义目标、做法、输出章节、检查项和项目命令；内置 `builtin-default` 与 `backend-standard`，可复制、绑定项目、按优先级覆盖。
- **阶段轨迹**：每次执行记录 run、会话、产物、检查结果和 gate；重试追加新 run，证据都留在任务里。
- **人工 / 自动 gate**：逐阶段配置人工验收或自动检查；任务创建时冻结规范快照，后续修改不影响进行中的任务。
- **真实测试**：测试阶段可接 Ouroboros，将 run id、断言和失败项写进报告。
- **安全执行**：工作区 Lock + 执行权保证并行任务互不覆盖。

| dev-flow 阶段 / Stage | 开发规范 / Profiles |
| --- | --- |
| <img src="assets/screenshots/dev-flow-task.png" width="100%" alt="Six-stage dev-flow task with the requirement artifact and Lock context"> | <img src="assets/screenshots/dev-flow-profiles.png" width="100%" alt="Dev-flow profiles bound to projects, with stage contracts and checks"> |

开发流程页管理每个预设的六阶段编排、Persona 与 gate：

<img src="assets/screenshots/dev-flow-flow.png" width="100%" alt="Dev-flow preset variants with stage order, personas and gates">

## 平台与扩展 / Platform and extensions

[![Workloom 平台与扩展：业务、应用、数据、技术四视图](assets/workloom-arch-layers.png)](assets/workloom-arch-layers.drawio)

> 可编辑源文件：[assets/workloom-arch-layers.drawio](assets/workloom-arch-layers.drawio)。虚线框是可选举扩展，虚线箭头表示插件注册或视图贡献，实线箭头是业务步骤、加载和运行时调用。

Workloom 管理任务、Lock 和工作区；虚线框中的 `ouro-provider` 是可选扩展，Client 贡献会话页签，Host 注册受控方法。测试报告保存在 Ouroboros，带标记的 run 通过 `external_ref = loom:<taskId>` 与任务关联。隔离验证区展示测试夹具迁移后的设计。

扩展只依赖公开契约 `dsh-workloom/extensions`，接入方式和 Ouroboros 参考实现的状态见下文「扩展接入」。

## 它能做什么

- **多项目管理**：一个工作台管理多个项目，每个项目可以包含多个本地 Git 仓库和业务模块。
- **版本与 Lock**：版本记录每个仓库的分支、标签或提交；生成 Lock 时固定到精确 commit，之后所有任务都基于同一份不可变基线。
- **任务与工作区**：项目拥有可复用的工作区池；任务可以从 Lock 新建 managed / direct / linked 工作区，也可以复用池中已有目录，并支持跨版本显式接管。
- **原生 Agent 会话**：在任务工作区内启动 DSH 原生会话，继续使用原生工具、审批、模型选择和上下文压缩。
- **可选扩展**：业务能力以独立 bundle 接入，不需要改 Workloom；是否启用按任务决定（任务 > 全局 > 默认），禁用或未绑定时给出明确占位，扩展数据仍归扩展自己。
- **会话归档**：任务会话可以归档并默认从 Loom 列表收起；归档运行中的会话前会确认停止它的工作，之后可随时还原。
- **审批提醒**：Loom 会话在等待审批时，标签页标题带计数徽标并发送系统通知；点击通知直接回到该会话。
- **版本工作区复用**：新建/编辑版本时可直接复用其它版本已完成的直接工作区（目录不复制）；开始执行前会校验并补齐工作区所需的仓库映射。
- **原生预览**：Markdown、图片和代码在面板内按原生渲染，Diff 树按目录逐层展开，不再一次性读入全部改动。
- **Diff 与验收**：对照 Lock 查看工作区改动、未跟踪文件、未推送提交，并按任务状态流转。
- **执行权**：同一工作区同时只允许一个 Agent 执行；只有实际占用工作区的 Session 会阻止开始，任务状态本身不会；支持等待、显式接管和释放。
- **审计与用量**：Activity 面板记录项目、版本、任务、Lock、工作区和执行操作；Usage 面板展示 DSH 原生 token 统计。
- **可编辑**：项目、版本、任务创建后可以继续修改；编辑会保留内部 repository/module id，避免旧版本、Lock 和任务失联。

## 安装

从 npm 安装：

```bash
dsh plugin --profile web add dsh-workloom@1.0.0
dsh --profile web
```

Desktop：

```bash
dsh plugin --profile desktop add dsh-workloom@1.0.0
```

然后重启 DSH。Web 端仅刷新浏览器不够，Host 和 Client 都需要重新加载插件。

要求：DeepSeek Harness `>=0.3.0-rc.1 <0.4.0`，Node.js `^24.22.3 || >=26.13.1`。

> 本机如果配置了只读镜像（例如 `registry.npmmirror.com`），镜像可能尚未同步新版本。安装时临时使用官方 registry：
>
> ```bash
> npm_config_registry=https://registry.npmjs.org dsh plugin --profile web add dsh-workloom@1.0.0
> ```

如果 npm 不可用，也可以从 [Releases](https://github.com/zhengyanxiong/dsh-workloom/releases) 下载 `dsh-workloom-<版本>.tgz` 离线安装（就是 npm 上发布的同一个包）：

```bash
dsh plugin --profile web add file:/path/to/dsh-workloom-1.0.0.tgz
```

### 1.0.0 主要变化

- 适配 DeepSeek Harness 0.3.0-rc.1（React 19、Node 24.22.3）
- dev-flow 预设新增后台任务、Web 搜索/抓取、目标（goal）、计划模式（plan）和子代理/工作流
- 工作台：顶部导航顺序、dock 收起提示、设置页整理、大版本升级 DSH 兼容检查
- **发布包只含编译产物**：npm 包与 Release tgz 只包含 `lib/`，不含 `src/`；PR CI 会构建并上传 `dsh-workloom-tarball`

## Capability Layer runtime smoke

`pnpm run smoke` 在全新隔离 Profile 中独立加载 `tests/fixtures/api-testing/plugin.ts`。
生产包不包含模拟 Provider 或专用诊断 Remote。fixture 通过 `registerExtension` 注册，
脚本通过 `loom/extensions` 发现它，在任务上启用后用 `loom/callExtension` 创建、读取假 run，
并验证错误绑定和禁用策略。非 Owner 拒绝和插件卸载由真实 Gateway 集成测试覆盖。

`SMOKE_PORT` 可指定空闲端口；已占用的端口会导致验证退出，不会停止现有服务。
`SMOKE_HOME` 指定临时目录的父目录，每次生成独立子目录和 `host.log`，不复用已有 Profile。

`loom/extensions` 是只读观察入口，同样要求 Owner：返回每个已注册扩展的 `extensionId`、
`defaultEnabled`、是否已激活，以及激活后持有的受控方法与能力。注册只存在于 Host 进程内，
不写入 catalog；受控方法只有在某个可信 Session→Task 策略激活该扩展之后才出现在 `methods` 里。

扩展注册时必须给出 `profileConfig`（Provider 自己的连接配置）；Loom 在注册时用
`validateProfileConfig` 校验一次，配置非法直接拒绝注册。是否启用仍由 Loom 的策略决定：
`task.enabled` 覆盖 `profile.enabled`，两者都缺省时才用 `defaultEnabled`。策略解析时若调用方
不转发 `config`，Loom 使用注册时保存的那份，调用方因此无法改写连接目标。

`loom/callExtension` 是 Owner 派发入口：校验 Session→Task 可信绑定，按 Loom 的可用性决策解析
策略，再调用受控方法。它不接收 `config`，也不接受调用方指定的 `enabled`。扩展载荷用 JSON 字符串跨线传输
（`input` 与返回值 `value`），因为受控方法的输入类型由扩展自己定义；解析失败返回
`extension_input_invalid`，扩展宿主拒绝时返回 `extension_call_failed`。catalog 认可但尚未在
进程内运行的 Session 没有宿主绑定，该入口只在此次调用期间临时绑定并在结束时释放。

真实 provider、凭据和外部 API 请求不属于这项隔离 smoke 验证。

## 基本使用步骤

1. **新建项目**：填写项目名，添加一个或多个本地 Git 仓库；仓库使用绝对路径，工作区相对目录不能重叠。
2. **新建版本**：为每个仓库填写分支、标签或 commit。Workloom 不会自动 fetch，ref 必须已经在本地存在。
3. **生成 Lock**：把版本 ref 解析成精确 commit。如果 Git 无法读取仓库，界面会显示具体路径和 Git 的错误信息。
4. **新建任务**：选择版本、优先级和涉及模块，描述这次要完成的工作。
5. **开始执行**：选择工作区模式（复用池、managed、direct、linked），Workloom 启动原生 Session 并登记执行权。
6. **查看 Diff、验收、清理**：Diff 以本次 Attempt 启动时的 HEAD 为基线；复用前必须提交工作区改动，清理会二次确认。

## 核心概念

| 概念 | 含义 |
| --- | --- |
| Project | 一个业务项目和它包含的本地 Git 仓库、模块 |
| Version | 每个仓库的一组 ref，表示一个待开发版本 |
| Lock | Version ref 解析后的精确 commit 集合，不可变 |
| Task | 在某个 Version 上执行的一项工作 |
| Workspace | 从 Lock 物化出来的工作区，可跨 Session 复用 |
| Attempt | 任务的一轮执行，记录 Session、工作区和状态 |
| Execution | 当前工作区的执行所有权，含 FIFO 等待和交接 |

## 兼容性与限制

- 当前只支持本地 Git 仓库；不支持远程 clone、Git URL 或跨机器工作区。
- Lock 创建时如果本地没有对应 ref，会从默认远端（优先 `origin`）执行一次 `git fetch --no-tags <remote> <ref>`，再解析 `FETCH_HEAD`；失败时保留 Git 错误。
- Git 调用会禁用用户级和系统级配置及 hooks，但会为当前仓库路径显式传入 `safe.directory`，以兼容 Windows 或不同账户下的目录所有者检查。
- `direct` 直接使用真实目录，Loom 只登记和执行，不复制、不移动、不删除；`linked` 由 Loom 创建容器和链接，清理只删除容器，不删除真实仓库；`managed` 由 Loom 创建 worktree 和根目录，清理会删除这两者。
- `linked` 会话会以 DSH `danger-full-access` 运行，因为链接目标位于工作区根目录之外；`managed` 与 `direct` 使用 `workspace-write`。
- 项目技能完全交给 DSH 原生会话技能目录：单仓库直接读取工作区根目录的 `.dsh/skills` / `.agents/skills`；多仓库容器在根目录聚合各仓库的技能条目并随任务启动刷新，Agent 在会话中用原生 `skill` 工具按需加载，Loom 不再维护一套平行的技能浏览/注入 UI。
- Workloom 的执行权只约束 DSH 托管的 Agent 调用；外部编辑器和终端仍可修改工作区文件。
- 终止确认观察的是 Agent 状态，不是所有子进程或外部进程。
- Terminal、测试面板尚未接入原生或外部数据源。
- 当前为早期预览版本，接口和数据格式仍可能变化；升级前请备份 `$DSH_HOME/loom`。

## 扩展接入

Workloom 不内置业务扩展。扩展是一个独立的 DSH bundle，只依赖公开契约 `dsh-workloom/extensions`，不需要改 Workloom 源码。

| 环节 | 入口 | 说明 |
| --- | --- | --- |
| 注册 | `ctx.loom.registerExtension(definition)` | 在 bundle 的 `activate` 里注册，返回的 disposer 交给 `ctx.effect` |
| 定义 | `id`、`defaultEnabled`、`profileConfig`、`validateProfileConfig`、`activate` | `profileConfig` 在注册时校验一次，之后调用方不能改写 |
| 受控方法 | `context.registerControlledApi({ method, parse, handle })` | `handle(input, caller)` 拿得到可信的 `{ sessionId, taskId }` |
| 能力声明 | `context.registerCapability({ kind, ... })` | `kind` 可以是 `api`、`ui`、`tool`、`service`、`projection`、`event`，供 `loom/extensions` 观察 |
| 可用性 | 任务覆盖 > 全局覆盖 > `defaultEnabled` | 调用方不能传 `enabled`，也不能传 `config` |
| 分发 | `loom/callExtension` / Agent 工具 `loom_call_extension` | 先校验 Session→Task 绑定，再按调用时策略解析；未绑定、禁用、入参错误各有错误码 |
| 视图 | Client 注册 `conversation.view` | 任务会话多一个页签；禁用或未绑定显示占位面板 |

- 数据留在扩展侧：Loom 只保存任务、Lock、工作区这些自己的状态，以及指向扩展数据的引用（`external_ref = loom:<taskId>`）。
- 注册只发生在 Host 进程内，不写 catalog；扩展卸载时注册的方法和能力随之释放。
- Agent 侧只有 `loom_call_extension` 一个入口，参数是 `extensionId`、`method`、`input`，返回值按 JSON 传输。

### Ouroboros 集成

![任务会话里的「测试」页签：左侧是本任务的执行记录，右侧是 run 概览与逐条断言](assets/screenshots/tests-tab.png)

`ouro-provider`（独立仓库）是这套契约的参考实现：Client 贡献「测试」页签，Host 把任务上的受控调用转发给 Ouroboros，run 和报告仍保存在 Ouroboros，通过 `external_ref = loom:<taskId>` 与任务关联。它验证了一条完整的可选扩展路径：bundle 注册、profile 配置校验、任务级可用性、Session→Task 绑定、Agent 工具分发和客户端视图贡献。

这个实现**目前尚未开源**，接口稳定后再对外发布；在此之前只用于本仓库的内部联调与验收，不提供公开的安装和配置步骤。发布时会连同 bundle 列表、profile patch 和凭据环境变量一起说明。

隔离验证不依赖它：`pnpm run smoke` 用 `tests/fixtures` 里的最小扩展覆盖注册、绑定和禁用策略，见上文「Capability Layer runtime smoke」。

## 开发

```bash
pnpm install
pnpm run typecheck   # Host / Client / domain 三个程序
pnpm test            # 单元测试
pnpm run build       # tsdown 打包到 lib/
node scripts/stage.mjs <DSH 源码检出目录>   # 把本地产物装进一个 DSH 检出
```

TypeScript 源码在 `src/`，构建产物在 `lib/`，两者都不手工编辑；`lib/` 已在 `.gitignore` 里，不进版本库。`lib/typert.*` 由 Host FaceModel 生成，需要一份包含 `packages/typert/protocol` 的 Harness 检出（用 `DSH_HARNESS` 指定，默认找同级的 `../deepseek-harness`）；`pnpm pack` / `npm pack` 会先 `generate` 再 `build`，生成的安装包只含 `lib/`；细节见 [CONTRIBUTING](CONTRIBUTING.md#generated-artifacts)。

## 贡献

欢迎提交 Issue 和 Pull Request。开始之前请阅读 [CONTRIBUTING](CONTRIBUTING.md)、[行为准则](CODE_OF_CONDUCT.md) 和 [安全策略](SECURITY.md)。

## 许可证

[MIT](LICENSE)

## English

**Workloom is a multi-project workbench for DeepSeek Harness.** It organizes projects, Git-backed versions, immutable Locks, tasks, isolated workspaces and native Agent sessions in one workbench, reusing DSH's native conversation, Diff, composer, model, approval, tool and permission surfaces.

Highlights:

- Multiple projects, repositories and business modules in one workbench.
- A version pins refs per repository; a Lock resolves them to exact commits.
- A project owns a reusable workspace pool; tasks create managed, direct or linked workspaces or reuse an existing one, with explicit cross-version takeover.
- Native DSH Sessions run inside a task workspace with the usual tools and approvals; linked workspaces run with full file access because their links target real repositories outside the container.
- Optional extensions: business capabilities plug in as separate bundles without changing Workloom; availability is decided per Task (task override > profile override > default), disabled or unbound states explain themselves, and extension data stays with the extension.
- Task Sessions can be archived out of every Loom list; archiving a running Session asks before stopping its work, and restore is one click.
- Sessions waiting for an approval badge the tab title and raise a system notification; clicking it opens the blocked Session.
- A new or edited version can reuse a finished direct workspace from another version without copying directories, and round start verifies or extends the workspace repository mappings.
- Native file previews (Markdown, images, code) and a diff tree that reads one directory level at a time.
- Workspace ownership allows one Agent at a time, with waiting, takeover and release.
- Durable audit history and native token usage reporting.
- Projects, versions and tasks remain editable after creation.

### dev-flow

Workloom 1.0 centers on a six-stage dev-flow: Requirement → Design → Implement → Test → Accept → Deliver. Each stage is governed by a reusable development profile (goal, instructions, required output sections, checks and project commands); runs, artifacts and gate decisions stay on the task, and the test stage can execute real cases through Ouroboros. Workspaces and execution rights keep parallel tasks isolated.

### Extensions

Workloom loads extensions through the public `dsh-workloom/extensions` contract: a bundle registers an id, a default availability, a validated profile configuration and controlled APIs, declares the capabilities it provides, and may contribute a client view. Loom resolves availability per Task (task override > profile override > `defaultEnabled`), checks the Session→Task binding on every call, and exposes one Agent tool, `loom_call_extension`. Extension data stays with the extension, and Loom only keeps the reference (`external_ref = loom:<taskId>`).

The Ouroboros integration shown in the four-view diagram is an internal reference implementation and is not published yet; its installation and configuration notes will ship with the release. Optional extensions are drawn with dashed boxes.

Requirements: DSH `>=0.3.0-rc.1 <0.4.0`, Node.js `^24.22.3 || >=26.13.1`.

```bash
dsh plugin --profile web add dsh-workloom@1.0.0
dsh --profile web
```

When the registry is unavailable, install the same package from the tarball
attached to a GitHub Release:

```bash
dsh plugin --profile web add file:/path/to/dsh-workloom-1.0.0.tgz
```

### 1.0.0 highlights

- DeepSeek Harness 0.3.0-rc.1 support (React 19, Node 24.22.3).
- Dev-flow presets gain background jobs, web search/fetch, goals, plan mode and subagent/workflow delegation.
- Workbench refinements: tab order, dock collapse feedback, cleaner settings pages and a major-upgrade DSH compatibility check.
- **The published package is compiled-only**: npm and the Release tarball contain `lib/` only, with no `src/`; PR CI uploads the `dsh-workloom-tarball` artifact.

Development:

```bash
pnpm install
pnpm run typecheck
pnpm test
pnpm run build
pnpm pack
```

`pnpm pack` regenerates the Typert declarations and builds the compiled-only tarball.

Workloom currently supports local Git repositories only and remains an early preview. Lock creation fetches a missing ref from the default remote once, then resolves `FETCH_HEAD`.

## License

[MIT](LICENSE)
