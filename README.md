# QuanDeck

**QuanDeck 是一款本地优先的 AI 桌面工作台，支持 macOS 和 Windows。**

选中笔记里的一段话，交给 Codex、Claude Code、DeepSeek Harness 等 Agent 处理。你可以让它们分工、互相复核，再把有用的几段摘回原文。下次打开项目，从任务台账就能看到上次定了什么、还有什么没做。

[下载桌面版](https://github.com/Johnie198946/QuanDeck/releases/latest) · [快速上手](#快速上手) · [互动手册与游戏](#互动手册与游戏) · [连接 Agent](docs/local-agent-setup.md) · [旅行手册](docs/travel-workspace.md) · [本地开发](#本地开发)

[![QuanDeck 首页展示日程、项目任务和最近使用的项目](docs/images/workbench-current.png)](docs/images/workbench-current.png)

## 从一个问题开始

| 你想做什么 | 在 QuanDeck 里怎么做 |
| --- | --- |
| 研究一个问题 | 把文章、链接或图片放进笔记，选中有疑问的段落继续问。把有依据的观点提炼成卡片，在[灵感画布](docs/06-INSPIRATION.md)上连出思路。 |
| 规划旅行 | 在地图上看沿途地点，收藏想去的地方，再把它们拖到出行当天。改动行程后，可以在[旅行手册](docs/travel-workspace.md)里核对路线、时间、费用和资料来源。 |
| 准备工作汇报 | 选取本期项目进展，补上白板照片或会议笔记。告诉 Agent 谁来听、需要做什么决定，先讨论大纲，再逐段核实数据和出处。[汇报与资料处理](docs/request-routing.md) |
| 管理项目 | 在周历上选起止日期，设优先级和里程碑。把任务拆给不同的 Agent，查看分工和汇总，验收后再完成任务。[项目台账与交接](docs/project-ledger.md) |

## 快速上手

以一次周末旅行为例，你可以在首页写下这句话。

> 周五从东京出发，坐火车去山里拍雪，两晚住同一家旅馆。请比较两条路线，附上查询回程末班车的链接。

1. **先记下来。** 点首页输入框右侧的下拉箭头，选「记下」保存原话。只写笔记、整理画布、排任务时可以离线使用，无需配置 Agent。
2. **接着讨论。** 点左下角头像，进入「Agent 管理 → 配置 Agent」，测试连接后保存。回到笔记，补充具体日期，选「一起梳理」。也可以选中一句话单独提问。[配置教程](docs/local-agent-setup.md) · [选段提问](docs/selected-question-contract.md)
3. **把决定变成任务。** 在「帮你记」选中待核实的那段话，点纸飞机，选择项目和执行者。已连接多位执行者时，可选「并行分工」，让一位查交通，另一位查住宿，再核对汇总和各自的依据。[笔记派工](docs/note-agent-workspace.md)
4. **核对后再用。** 在原笔记展开回复，用「选段加回笔记」勾选要保留的内容。把想去的地点排进行程，出发前再查时刻和余票。收藏地点或加入行程不会下单。

只想先问几句，可以在侧栏点「临时问问」（Mac 用 ⌘⇧J，Windows 用 Ctrl+Shift+J）。关闭后，QuanDeck 会丢弃这次临时问答。想留到下次继续用，可以在关闭前保存为个人笔记，或确认后转入项目。[临时问答与保存范围](docs/memory-architecture.md#临时问问)

## 下载安装

从 [GitHub 最新正式版](https://github.com/Johnie198946/QuanDeck/releases/latest) 的 Assets 下载对应安装包。该页提供版本说明和 SHA-256 校验文件。

| 平台 | 安装包 | 安装方式 |
| --- | --- | --- |
| macOS Apple Silicon | 文件名以 `-mac-arm64.dmg` 结尾 | 打开 DMG，将 QuanDeck 拖到「应用程序」。 |
| Windows x64 | 文件名以 `-win-x64-Setup.exe` 结尾 | 运行 Setup，按向导选择安装范围与目录。 |

[安装与卸载说明](desktop/README.md) · [历史版本](https://github.com/Johnie198946/QuanDeck/releases)

macOS 安装包使用 ad-hoc 签名，Windows 安装包尚未使用 Authenticode 签名。

## 互动手册与游戏

下载后完整解压，用浏览器打开对应的 HTML。两款游戏都可以离线玩，无需安装 QuanDeck。

| 风屿来信 · QuanDeck 互动手册 | 潮待町·四封信 |
| --- | --- |
| [![风屿来信的海岛与灯塔，标题页可选开始旅程或轻量练习](docs/images/windward.jpg)](docs/images/windward.jpg) | [![潮待町的旧照相馆，樱花树下的小路通向海边](docs/images/shiomachi.jpg)](docs/images/shiomachi.jpg) |
| **[下载离线教学包 · 15 MB](https://github.com/Johnie198946/QuanDeck/releases/download/interactive-20261231/QuanDeck-Windward-offline.zip)**，打开 `index.html`。 | **[下载离线散步包 · 38 MB](https://github.com/Johnie198946/QuanDeck/releases/download/interactive-20261231/Shiomachi-offline.zip)**，打开 `潮待町.html`。 |
| 风暴过后，邮船能否如期出航？接下 8 个灯塔委托，练习派工、核对记录和写周报。按 **R** 走到海风驿站，按 **E** 和岚姨交谈。只想练操作可选「轻量练习」。 | 在旧照相馆翻开第一封信。搭电车进山泡汤，坐渡船去海边看日落。按 **M** 选目的地，按 **E** 互动。也可以打开「旅途手记」，从照片直接走进场景。 |

《风屿来信》以 **v0.34.313** 为教学参考，使用虚构项目，不调用真实 Agent。同目录的 `QuanDeck操作手册.html` 可搜索 87 条操作和排错说明。新版入口见[快速上手](#快速上手)。

《潮待町》是独立的非商业作品，需要浏览器支持 WebGL 2 和硬件加速。请将三个 HTML 放在同一目录，保留原文件名。

**潮待町作品下载**　[短片《风过小站》](https://github.com/Johnie198946/QuanDeck/releases/download/interactive-20261231/Shiomachi-film.mp4) · [720p 轻量版](https://github.com/Johnie198946/QuanDeck/releases/download/interactive-20261231/Shiomachi-film-720p.mp4) · [WAV 原声](https://github.com/Johnie198946/QuanDeck/releases/download/interactive-20261231/Shiomachi-Wind-at-the-Station.wav) · [7 个场景模型](https://github.com/Johnie198946/QuanDeck/releases/download/interactive-20261231/Shiomachi-scenes.zip) · [工程与主角原模](https://github.com/Johnie198946/QuanDeck/releases/download/interactive-20261231/Shiomachi-source.zip)

[两部作品的玩法与文件说明](https://github.com/Johnie198946/QuanDeck/releases/tag/interactive-20261231) · [SHA-256 校验清单](https://github.com/Johnie198946/QuanDeck/releases/download/interactive-20261231/SHA256SUMS.txt)

## 界面预览

| 并行分工 | 选段加回笔记 |
| --- | --- |
| [![三位 Agent 分别负责交付、复核和成本评估](docs/images/parallel-team.png)](docs/images/parallel-team.png) | [![在社区开放日笔记中选择两份任务结果](docs/images/note-excerpts.png)](docs/images/note-excerpts.png) |
| 选 2 到 4 位 Agent，点头像调整分工，拖到中间指定汇总人。[并行任务说明](desktop/README.md#让多个-agent-一起完成任务) | 在「批注与任务」里展开回复。同一项目有多份结果时，可以多选，再逐段勾选要加入正文的内容。 |

工作台截图使用虚构项目和模拟回复，点击图片可查看大图。

## 数据与协作

- **本机保存。** 桌面版把笔记、项目、日程和附件保存在本机，无需自己部署服务器。联网查询和 Agent 会使用各自的连接。只想发送当前输入时，可在支持的入口选「直接对话（只发原话）」。[数据保护与恢复](docs/security-and-sync.md)
- **接续工作。** 在「项目记忆」查看任务台账和协作黑板，核对已确认的决定、阻塞和下一步。切换执行者前可预览交接内容。上一位执行者停止后，新执行者再接手。[连接与交接](docs/agent-reliability-prd.md)
- **人工验收。** Agent 回复后，你可以继续追问、要求补做或核对交付文件。并行任务可展开「查看分工与过程」，确认一条回复和验收整项任务是两个动作。[项目与成果](docs/projects-and-outputs.md)

<details>
<summary>项目归档、共同决定与附件</summary>

归档的项目能从「已归档项目」恢复。删除项目会在确认后清除该项目的本机记录，工作目录原文件和其他项目保留。操作前请核对项目名称并备份需要保留的资料。[项目管理与记忆规则](docs/project-lifecycle-memory-v0.17.md)

多项任务共用一个决定时，例如两段行程都要确定同一晚的住宿，可以在项目里打开「共同决定」，核对日期和同行人，关联任务并记录选择理由。决定变更后，先核对引用旧选择的成果。

每个任务最多可附 20 个文件，每个文件不超过 25 MB。可在任务或子任务详情中增删和下载附件。需要迁移整个工作区时，在「数据管理」中另存恢复密钥并备份工作区。两者请分开保管。

</details>

<details>
<summary>Agent 连接与代码项目</summary>

QuanDeck 可连接 Codex、Claude Code、DeepSeek Harness 等工具。各工具的登录、调用方式和可用操作有差异，参见[本地 Agent 配置](docs/local-agent-setup.md)和[连接接口](src/integration/README.md)。在设置里保存不同的命名连接后，派发时可选择执行者。

把项目连接到 Git 仓库根目录后，受管的写入任务在各自的分支和工作树里执行。开始前请先把任务需要的源码改动保存为本地提交。重试会回到该任务的工作树。

</details>

## 本地开发

[客户端架构与模块协议](docs/client-architecture.md)说明数据归属、桌面与 HTTP 边界、界面组件和成果笔记模板。

本地开发使用 Node.js 22.15+ 与 pnpm 10。

```sh
pnpm install --frozen-lockfile
pnpm dev --host 127.0.0.1 --port 4173
```

如需在网页预览中连接本地 Agent，可在另一终端运行 `pnpm bridge`，再在设置中填入本地地址和终端显示的配对码。接入独立业务后端时，复制 `.env.example` 为 `.env.local` 并设置 `VITE_WORKDECK_API`。桌面版内置连接服务。

首次运行完整测试前，按[桌面版开发说明](desktop/README.md)安装桌面依赖。

```sh
pnpm exec tsc --noEmit
pnpm test
pnpm build
pnpm release:check
```

## 构建安装包

```sh
pnpm desktop:setup
pnpm desktop:mac
pnpm desktop:windows
```

桌面构建和原生安装验证流程见 [桌面版说明](desktop/README.md)。安装包由 GitHub Actions 在对应操作系统构建。

## 源码与接口

| 路径 | 内容 |
| --- | --- |
| `src/components/results` | 成果册、任务地图、方法与结果详情 |
| `src/components/projects` | 项目选择、新建与设置 |
| `src/components/outputs` | 人工成果编辑、草稿与附件 |
| `src/data` | 任务模型、搜索、统计、时间线与数据源 |
| `src/integration` | Agent 连接与回源契约 |
| `scripts/agent-bridge.mjs` / `scripts/runtime` | 真实工具检测、连接、运行与会话发现 |
| `desktop/app/local-store.mjs` | 本地磁盘数据与附件 |
| `src/data/runtimeDataSource.ts` | 执行事件到任务、结论、成果和时间线的映射 |
| `desktop` | Electron 桌面应用与安装包 |
| `docs` | 产品设计和后端接入说明 |

- [成果整合、来源追溯与任务记忆](docs/result-integration-prd.md)
- [项目记忆设计与实现](docs/project-memory-design.md)
- [产品边界简报](docs/product-boundary-report.md)
- [连接检测、异常提醒与备用接管](docs/agent-reliability-prd.md)
- [后端交接](docs/backend-handoff.md)
- [项目与人工成果](docs/projects-and-outputs.md)
- [搜索与执行汇总](docs/search-activity-contract.md)
- [执行事件与全天时间线](docs/timeline-adapter-contract.md)
- [Agent 连接接口](src/integration/README.md)

QuanDeck 的前端起步于 Figma Make。第三方工具名称及标识属于各自权利人。

### 界面致谢

联网搜索、行内状态、提示输入和流式回复的部分交互改编自 [Rare UI](https://rareui.com)。© 2026 Swami Malode。[许可与署名要求](src/components/ui/ai/RARE-UI-LICENSE.txt)
