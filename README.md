# QuanDeck

QuanDeck 是一个桌面工作台，把笔记、灵感、Agent 任务和成果连在一起。你可以从随手记下的一句话开始，整理成可执行的思路，再把结果带回原笔记。

## 产品理念

- **人定义目标，Agent 负责执行。** 你选定要解决的问题、参考资料和 Agent。Agent 判断需要哪些工具，负责搜索、分析或执行。QuanDeck 把要求和上下文交给 Agent，再把真实回执带回原处。
- **从原文出发，成果回到原处。** 笔记里的选段、想法和任务都有出处。追问和更正按轮次留在批注中，便于回看当时掌握了什么、后来确认了什么。
- **用结论推进下一步。** 一条想法可以接到另一条想法，也可以派成任务。把采用的结论交给下一步，交付时由你核对来源和结果。
- **工作记录保存在本机。** 笔记、画布和任务支持离线编辑。需要联网的 Agent 或网页查询使用各自的连接。

![QuanDeck 首页，左侧是日程，右侧是任务管理](docs/images/workbench-current.png)

## 下载安装

从 [GitHub 最新正式版](https://github.com/Johnie198946/QuanDeck/releases/latest) 的 Assets 下载对应安装包。该页提供版本说明和 SHA-256 校验文件。

| 平台 | 安装包 | 安装方式 |
| --- | --- | --- |
| macOS Apple Silicon | 文件名以 `-mac-arm64.dmg` 结尾 | 打开 DMG，将 QuanDeck 拖到「应用程序」。 |
| Windows x64 | 文件名以 `-win-x64-Setup.exe` 结尾 | 运行 Setup，按向导选择安装范围与目录。 |

[安装与卸载说明](desktop/README.md) · [历史版本](https://github.com/Johnie198946/QuanDeck/releases)

macOS 安装包使用 ad-hoc 签名，Windows 安装包尚未使用 Authenticode 签名。

## 界面预览

| 帮你记 · 选段问答 | 帮你想 · 画布与模板 |
| --- | --- |
| 给 Agent 附上资料链接，在原选段下继续讨论。 | 把想法拆成可以连线、复用的步骤。 |
| [![选段问答和源码来源](docs/images/note-link-question-current.png)](docs/images/note-link-question-current.png) | [![灵感画布和内置模板](docs/images/ideas-current.png)](docs/images/ideas-current.png) |

| 项目管理 · 项目总览 |
| --- |
| 先看下一步、负责人和期限。点逾期提示查原因，点文件夹进项目。 |
| [![项目文件夹和进度](docs/images/manage-current.png)](docs/images/manage-current.png) |

截图取自新版界面，使用演示数据。

## 快速上手

1. **安装并连接 Agent。** 从上方下载安装包。打开「设置 → Agent」，选择你已安装的 Agent，按提示登录并测试连接。只做记录时可以直接开始写笔记。[Agent 配置教程](docs/local-agent-setup.md)
2. **帮你记。** 新建笔记写下资料、灵感或要做的事。选中文字后点「就这段提问」或纸飞机派发任务。打开右侧「批注」，展开一组问答查看原问题和每轮回复。采纳的内容可插入正文。[笔记与选词提问](docs/selected-question-contract.md)
3. **帮你想。** 在笔记里放两张想法卡，从卡片四边的连接点拖到下一张。在批注里设为结论后，后续卡片可引用该结论。打开「帮你想」可以整理思路、沉淀可复用的方法。[灵感画布使用说明](docs/06-INSPIRATION.md)
4. **项目管理。** 点击「帮你管」进入项目管理。只填名称就能新建项目。用「项目总览」查进度和风险，去「我的今天」选出今天要做的事，或在「任务看板」跨项目推进任务。打开一个项目后，可拆任务、排时间、分派给 Agent，在「资料与成果」查看交付。[项目和成果说明](docs/projects-and-outputs.md)

把笔记里的内容收藏到项目，或让 Agent 完成项目任务，桌面端会自动更新成果笔记。点击「帮你管」，打开对应项目，在「资料与成果」里选「成果笔记」或「行程攻略」。旅行项目可在总表浏览每天的吃住行玩，点目录里的 Day 查看分时路线、图文、费用与预约入口。日期未定时先看已有线索、攻略缺项和建议。确定出发日后，打开旁边的「日历」查看每天的安排。交通、游玩、餐饮、住宿分别用蓝、绿、橙、紫标记。散步、游览、换乘和用餐各占一个时间段。资料里没写的时间由 Agent 估算，日历标为「预估」。点击可查看当天攻略并调整时间。点「找航班」填写机场和日期，已连接的 Agent 会根据你的条件查询并返回结果。[成果笔记与旅行攻略](docs/outcome-note-contract.md)

例如，写下一条「找适合周末写生的场地」，选段追问开放条件，把确认的候选设为结论，再派发「核实预约时段」给 Agent。先前的候选、追问和任务回执都能沿原笔记查看。

## 项目管理与数据

“删除项目”会在一次原生确认后清除该项目的本机数据。“归档项目”是独立可选项，可从项目列表的“已归档项目”恢复。共享 Agent 配置、其他项目和用户工作目录原文件不随目标项目删除。详见[项目管理与记忆规则](docs/project-lifecycle-memory-v0.17.md)。

创建任务时可上传附件，也可在任务或子任务详情中补充、下载和移除。每个任务最多 20 个附件，每个文件不超过 25 MB；新派发的 Agent 会收到对应文件。待安排和任务列表的标题最多显示两行，智能输入会归纳短标题；已有长标题可点击“AI 精简标题”，完整原文仍保留。

任务与子任务拥有固定图标：项目内形状不重复，主任务与所有后代共用任务族颜色。100 种基础形状与 8 套配色覆盖任务、成果、日程和搜索，超过 100 项自动扩展；改名、排序、归档和重启保留身份。参见 [任务图标规则](docs/task-icons.md) 与 [100 种图标预览](docs/images/task-icons.png)。

“总览”可切换项目与任务维度：项目进度、待处理状态、成果贡献，以及单个项目的任务状态和日程。顶部切换项目，右上角头像打开设置与本地 Agent 配置。

桌面版的项目、方法、任务、会话、连接配置和附件由本地进程写入磁盘，不需要部署服务器。桌面版使用 SQLite 事务保存当前状态与不可变历史索引；附件单文件不超过 25 MB。升级时读取旧版真实项目，旧演示数据不会导入。网页版开发预览仍使用浏览器本地存储。设置中可导出项目 JSON、下载成果附件和清理旧安装包。

Codex 使用 App Server，Claude Code 使用官方 Agent SDK，DeepSeek Harness 使用官方 `dsh sdk` 协议：支持真实派发、进度、Token、末轮回复、子 Agent、权限处理及暂停/续聊。桌面版自动配对本地服务；在设置中选择 CLI 程序和项目目录即可测试连接，DSH 的模型与账号沿用源工具的 SDK 配置，无需在工作台填写 Provider 或 Model ID。测试连接会在后台完成一次 hello 收发，界面只显示是否连通；已保存的 Agent 可重新测试。具体步骤见 [带截图的配置教程](docs/local-agent-setup.md)。

“查看源会话”直接打开源 Agent，任务方法汇总结论。Codex 与 Claude Code 打开原会话；DSH 打开自己的界面，当前 SDK 无法精确定位时会提示。分析采用后可以继续拆成任务；每轮结束不会自动把任务标为完成，成果验收时检查人工和 Agent 子任务，归档保留历史而不代表验收通过。重启恢复记录到暂停，用户继续后才发起下一轮。

本地 Agent 可以保存多个独立命名配置。任务派发前检查连接，运行异常和长时间无进展从右上角铃铛查看；程序握手不能证明模型或余额可用。配置有序备用并明确启用后，只有任务尚未发送时可自动换用；执行中需要预览并确认交接，原进程停止后创建新执行，保留原成果、用量和来源。后台输入分析、项目摘要与成果 AI 复核的失败仍在各自页面显示，不自动换用另一个账户。

每日安排跨项目显示任务、计划和真实投入；新待办插在首行。原生日程、菜单栏/托盘、任务和成果都读取同一份本地业务状态。各工具的实测覆盖和仍待验证项见 [PRD 验收矩阵](docs/PRD-LOCAL-RUNTIME-ACCEPTANCE.md)。

## 多个任务需要一起决定一件事时

在「项目管理」打开项目，从概览或相关任务查看「共同决定」。两段行程都涉及京都住宿时，点「核对范围」，填上同行旅客和具体入住日期。两边可以继续调查，分别提交备选方案。选定酒店时记录理由，关联任务会引用这个选择。更换酒店后，先核对引用旧选择的成果再交付。也可以用「关联任务」手动建立共同决定。

把项目连接到 Git 仓库根目录后，受管的写入任务在自己的分支和工作树中执行。开始新任务前，请先把需要带入的源码修改保存为本地提交。重试会回到原任务的工作树。功能任务交付改动和验证结果，发布任务统一核对最新基线与版本。

## 本地开发

[客户端架构与模块协议](docs/client-architecture.md)说明数据归属、桌面与 HTTP 边界、界面组件和成果笔记模板。

使用 Node 22.15+ 与 pnpm 10：

```sh
pnpm install --frozen-lockfile
pnpm dev --host 127.0.0.1 --port 4173
```

可选：另一个终端运行 `pnpm bridge`，在设置中填入本地地址与终端显示的配对码。配置业务后端时复制 `.env.example` 为 `.env.local` 并设置 `VITE_WORKDECK_API`；这些是网页版集成选项；安装桌面版无需另行部署，应用内置业务核心与本地连接服务。

```sh
pnpm exec tsc --noEmit
pnpm test
pnpm build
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

本项目基于用户提供的 Figma Make 前端持续开发。第三方工具名称及标识属于各自权利人。

### 界面致谢

联网搜索、行内状态、提示输入和流式回复的部分交互改编自 [Rare UI](https://rareui.com)。© 2026 Swami Malode。[许可与署名要求](src/components/ui/ai/RARE-UI-LICENSE.txt)
