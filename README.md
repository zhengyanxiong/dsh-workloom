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
| <img src="https://raw.githubusercontent.com/zhengyanxiong/dsh-workloom/main/assets/screenshots/overview.png" width="100%" alt="Workloom overview: projects, tasks and sessions"> | <img src="https://raw.githubusercontent.com/zhengyanxiong/dsh-workloom/main/assets/screenshots/kanban.png" width="100%" alt="Workloom kanban board with multi-project tasks"> |
| **任务工作台 / Task workbench** | **主题与设置 / Themes & Settings** |
| <img src="https://raw.githubusercontent.com/zhengyanxiong/dsh-workloom/main/assets/screenshots/task-session.png" width="100%" alt="A native Agent session opened from a Workloom task with Lock and version context"> | <img src="https://raw.githubusercontent.com/zhengyanxiong/dsh-workloom/main/assets/screenshots/settings.png" width="100%" alt="Workloom appearance themes and workspace preferences"> |

> 截图使用演示项目 “Nimbus Storefront” 和 “Orbit Console”；Screenshots use the demo projects “Nimbus Storefront” and “Orbit Console”.
>
> ## 目标架构 / Target Architecture
>
> Workloom 的目标是把 DSH 原生运行时、项目任务和可插拔开发能力织成一个统一工作台。DSH Profile 负责加载独立 bundle，Loom Host 负责注册、授权和管理扩展；新增的 API Testing、开发流程 Agent 和未来 MCP 能力都先进入 Capability Layer，再按 Task policy 投影到 Prompt、Tool、Projection、API 和 UI。
>
> <a href="assets/architecture.html"><img src="assets/architecture.svg" width="100%" alt="Workloom target architecture: DSH bundles load into Cordis, Loom orchestrates capabilities, and Task policies connect extensions to Sessions and Agents"></a>
>
> [打开完整 HTML 架构图 / Open the full HTML diagram](assets/architecture.html)
>
> 图中标注了当前实现、目标架构和未来 Workflow Layer。`Capability Layer` 是当前扩展设计的重点；Workflow Layer 只作为后续流程编排的预留，不代表当前已经实现。

## 平台与扩展 / Platform and extensions

[打开四视图架构图（draw.io，可编辑）](assets/workloom-arch-layers.drawio)。Workloom 管理任务、Lock 和工作区；虚线框中的 `ouro-provider` 是可选扩展，Client 贡献会话页签，Host 注册受控方法。测试报告保存在 Ouroboros，带标记的 run 通过 `external_ref = loom:<taskId>` 与任务关联。隔离验证区展示测试夹具迁移后的设计。

[Editable architecture diagram](assets/workloom-arch-layers.drawio): dashed boxes denote optional extensions. Workloom owns task state; Ouroboros owns runs and reports.

## 它能做什么

- **多项目管理**：一个工作台管理多个项目，每个项目可以包含多个本地 Git 仓库和业务模块。
- **版本与 Lock**：版本记录每个仓库的分支、标签或提交；生成 Lock 时固定到精确 commit，之后所有任务都基于同一份不可变基线。
- **任务与工作区**：项目拥有可复用的工作区池；任务可以从 Lock 新建 managed / direct / linked 工作区，也可以复用池中已有目录，并支持跨版本显式接管。
- **原生 Agent 会话**：在任务工作区内启动 DSH 原生会话，继续使用原生工具、审批、模型选择和上下文压缩。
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
dsh plugin --profile web add dsh-workloom@0.3.6
dsh --profile web
```

Desktop：

```bash
dsh plugin --profile desktop add dsh-workloom@0.3.6
```

然后重启 DSH。Web 端仅刷新浏览器不够，Host 和 Client 都需要重新加载插件。

要求：DeepSeek Harness `>=0.2.1-rc.2 <0.3.0`，Node.js `>=22.19`。

> 本机如果配置了只读镜像（例如 `registry.npmmirror.com`），镜像可能尚未同步新版本。安装时临时使用官方 registry：
>
> ```bash
> npm_config_registry=https://registry.npmjs.org dsh plugin --profile web add dsh-workloom@0.3.6
> ```

如果 npm 不可用，也可以从 [Releases](https://github.com/zhengyanxiong/dsh-workloom/releases) 下载 `dsh-workloom-<版本>.tgz` 离线安装（就是 npm 上发布的同一个包）：

```bash
dsh plugin --profile web add file:/path/to/dsh-workloom-0.3.6.tgz
```

## Capability Layer runtime smoke

Workloom 的 `api-testing` Extension 默认关闭；它只会在 Task policy 显式启用后暴露受控的
`create-run` / `get-run` API。fake provider 不访问网络：`autoComplete: false` 返回
`queued`，`autoComplete: true` 返回 `passed`。诊断 Remote 还要求 Session 已在 Loom
catalog 中通过 Task attempt 建立 trusted binding。

在开发 checkout 中运行完整验证（使用隔离 Loom Profile 和端口 `3090`）：

```bash
pnpm run typecheck
pnpm test
pnpm run build
pnpm run smoke
```

`pnpm run smoke` 会启动独立 Profile，用真实 Loom Remote 创建 Project、Version、Lock、
Task、Workspace 和 Attempt，并用 `attachSession` 关联两个测试 Session ID，不预置 catalog。
脚本调用 `loom/extensionSmoke`，断言 `create/get` 状态、run ID 一致性、Task mismatch 拒绝，
并从 Host 日志验证两次激活、注销和 Session 解绑。日志写入 `.smoke-3090.log`；脚本结束时
会停止隔离 Host。不要把诊断 Remote 当作业务 API 使用。

当前 Web Runtime 只签发 Owner Peer。`extensionSmoke` 对非 Owner 返回 `owner_required` 的
行为由 Host Gateway 集成测试覆盖，不算作 `3090` HTTP 验证；HTTP `401` 仅代表未认证。

`loom/extensions` 是只读观察入口，同样要求 Owner：返回每个已注册扩展的 `extensionId`、
`defaultEnabled`、是否已激活，以及激活后持有的受控方法与能力。注册只存在于 Host 进程内，
不写入 catalog；受控方法只有在某个可信 Session→Task 策略激活该扩展之后才出现在 `methods` 里。

扩展注册时必须给出 `profileConfig`（Provider 自己的连接配置）；Loom 在注册时用
`validateProfileConfig` 校验一次，配置非法直接拒绝注册。是否启用仍由 Loom 的策略决定：
`task.enabled` 覆盖 `profile.enabled`，两者都缺省时才用 `defaultEnabled`。策略解析时若调用方
不转发 `config`，Loom 使用注册时保存的那份，调用方因此无法改写连接目标。

`loom/callExtension` 是 Owner 派发入口：校验 Session→Task 可信绑定，按 Loom 的可用性决策解析
策略，再调用受控方法。它不接收 `config`，只接受可选 `enabled`。扩展载荷用 JSON 字符串跨线传输
（`input` 与返回值 `value`），因为受控方法的输入类型由扩展自己定义；解析失败返回
`extension_input_invalid`，扩展宿主拒绝时返回 `extension_call_failed`。catalog 认可但尚未在
进程内运行的 Session 没有宿主绑定，该入口只在此次调用期间临时绑定并在结束时释放。

这条 smoke 验证的是 Loom Extension 接线和受控 API 生命周期，不是真实外部 API 服务：当前
`api-testing` 由 `apiTestingExtension` 加载 `createFakeApiTestingProvider()`，provider 只在
Host 进程内运行且不访问网络。真实 provider、凭据和外部 API 请求不属于当前实现。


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

## 开发

```bash
pnpm install
pnpm run typecheck   # Host / Client / domain 三个程序
pnpm test            # 单元测试
pnpm run build       # tsdown 打包到 lib/
node scripts/stage.mjs <DSH 源码检出目录>   # 把本地产物装进一个 DSH 检出
```

TypeScript 源码在 `src/`，构建产物在 `lib/`，不要手工编辑 `lib/`。其中 `lib/typert.*` 由 Host FaceModel 生成并随仓库提交（生成器需要 DSH 源码检出才能分析工作区，见 [CONTRIBUTING](CONTRIBUTING.md#generated-artifacts)）。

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
- Task Sessions can be archived out of every Loom list; archiving a running Session asks before stopping its work, and restore is one click.
- Sessions waiting for an approval badge the tab title and raise a system notification; clicking it opens the blocked Session.
- A new or edited version can reuse a finished direct workspace from another version without copying directories, and round start verifies or extends the workspace repository mappings.
- Native file previews (Markdown, images, code) and a diff tree that reads one directory level at a time.
- Workspace ownership allows one Agent at a time, with waiting, takeover and release.
- Durable audit history and native token usage reporting.
- Projects, versions and tasks remain editable after creation.

Requirements: DSH `>=0.2.1-rc.2 <0.3.0`, Node.js `>=22.19`.

```bash
dsh plugin --profile web add dsh-workloom@0.3.6
dsh --profile web
```

When the registry is unavailable, install the same package from the tarball
attached to a GitHub Release:

```bash
dsh plugin --profile web add file:/path/to/dsh-workloom-0.3.6.tgz
```

Development:

```bash
pnpm install
pnpm run typecheck
pnpm test
pnpm run build
```

Workloom currently supports local Git repositories only and remains an early preview. Lock creation fetches a missing ref from the default remote once, then resolves `FETCH_HEAD`.

## License

[MIT](LICENSE)
