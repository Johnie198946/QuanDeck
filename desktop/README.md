# QuanDeck 桌面安装包

桌面版内置前端和本地 Agent 连接服务，不依赖用户另行运行开发服务器。连接服务只监听回环地址，每次启动生成新的配对凭证。

## 安装

- **Mac Apple Silicon**。打开发布页里的 arm64 DMG，把 QuanDeck 拖到「应用程序」。
- **Windows x64**。运行发布页里的 `QuanDeck-<版本>-win-x64-Setup.exe`。向导显示 QuanDeck 标识和产品说明，可选择当前用户或所有用户以及安装位置。所有用户安装可能要求管理员权限。

QuanDeck 把笔记、规划和任务交付放在一个本地工作台里。「帮你记」整理笔记和附件，「帮你想」用画布拆解想法和方法，「帮你管」跟踪任务、交付和验收。笔记、画布和任务支持离线编辑，联网查询和 Agent 执行需要连接相应服务。

### Windows 卸载

安装目录内包含 `Uninstall QuanDeck.exe`。双击它并按向导操作，也可从 Windows「设置 → 应用 → 已安装的应用 → QuanDeck」进入。卸载会移除程序及其快捷方式，并保留本机笔记、任务、项目和附件。重新安装后可继续使用原有数据。

首次启动显示“先建一个项目”，没有预置项目、任务或 Agent。新建项目后即可记录任务、拆分子任务、保存方法和人工成果；使用 Agent 时再到右上角头像中的设置添加配置。

## 本地数据

项目、任务、方法、会话、成果和日程由桌面主进程保存在用户数据目录的 `workspace` 中，各项目分别保存。Agent 设置全应用共享；运行 transport 和源会话仍绑定具体项目及目录，以免会话重复。配置、用量、公开回复和真实附件均写入本机磁盘，SQLite 原子写入并保护不可变协作历史，旧 JSON 迁移时保留原件与恢复副本，附件每个上限 25 MB。首次升级读取旧版真实项目和配置，旧版 IndexedDB 附件仍可下载。浏览器开发预览使用自己的本地存储。

右上角头像 → 数据 → 导出全部项目，可下载项目 JSON。附件需从任务或成果中分别下载，JSON 不包含附件文件内容。数据设置中的工作台备份会保存 SQLite、附件和 SHA-256 清单，详见[协作实现说明](../docs/collaboration-design/implementation.md)。应用升级继续使用已有本机数据；首次启动检查专门使用全新的临时用户目录，不会清空正常使用的数据。

当前构建没有 Developer ID 公证或 Windows Authenticode 证书。本机 Mac 构建会选用已有的 Apple Development 或 Developer ID 签名，Windows 安装程序未签名；首次打开时操作系统可能要求额外确认。正式商用分发需要发布者自己的签名证书及公证凭据。

本机替换请直接安装 `node desktop/package.mjs --mac --arch=arm64 --unpacked` 已签名的应用，安装时保留该签名。已有多个签名身份时可用 `QUANDECK_MAC_SIGNING_IDENTITY` 指定证书。构建会核对新包是否满足已安装版本的持久签名要求。CI 可显式指定发布身份，缺少证书的 CI 产物使用 ad-hoc 签名。

## 连接本地 Agent

打开头像 → Agent → 添加，应用级保存工具、CLI 程序和模型。新建项目时只选择文件目录；每次新执行读取同一应用配置，正在运行的会话保留原连接身份。DeepSeek Harness 自动使用源 SDK 默认配置，无需填写 Provider 或 Model ID；Node 脚本可额外指定 Node 程序。桌面内部自动配对，无需手填本地端口或配对码。Codex 会显示所选程序来源和版本。测试时会试发一条简短消息。核对回复、实际型号和可能的替代说明后保存，已保存的连接也可再次测试。

macOS 可以自动检测随应用安装的兼容 Codex。若手动填写程序路径，则使用指定的程序。网络反复重连时，已配置系统代理的用户可在此连接选择「跟随 macOS 系统代理」。在「帮你记」的「自动」菜单选择「直接对话（只发原话）」可以只发送本轮文字。回复后的「整理过程」可查看本窗口最近的发送内容。

Codex、Claude Code 和 DeepSeek Harness 的执行通过官方协议／SDK 进行。沟通、权限和子会话在独立源执行窗口打开；主页面汇总公开回执和结论，不保存模型私有思考过程。关闭主窗口后仍可通过系统菜单栏／托盘查看；退出应用会停止本次进程，重启后恢复为暂停，由用户决定是否继续。配置截图与各工具限制见 [教程](../docs/local-agent-setup.md)。

设置 → 数据 → 清理旧安装包，仅匹配下载目录中低于当前版本的 QuanDeck DMG／EXE，不删除用户数据或其他应用。

## 0.34.126 更新

待办进展、笔记选词和项目任务可保存经验。笔记库的「经验」页支持按场景和来源查找，相关建议随正文角标显示。

## 0.34.125 更新

修复「帮你记」选段提问偶尔不显示的问题。从正文中间选到文末时，跨过表格也可以打开「就这段提问」。

## 0.34.124 更新

「帮你管」任务直接传递所选 Agent 的回复和授权请求，追问发往原会话。QuanDeck 停止为任务自动派发、预验收和返工，历史成果仍可查看。

## 0.34.123 更新

「帮你记」的选段问答现在显示等待、思考中和流式回答。思考时可以展开查看本轮输入；连接中断时保留已收到的内容。回答保存后可以查看生成用时并复制完整回答。开启「减少动态效果」时，正文按完整段落更新。

## 0.34.122 更新

「帮你记」把选段问题和公开链接原样交给当前 Agent。Codex 或 Claude 使用自己的网页工具打开资料链接。追问沿用原 Agent，引用仓库时可继续核对源码文件。访问结果以 Agent 实际读到的资料为准。

本版继续提供 Apple Silicon DMG 与 Windows x64 安装向导。macOS 菜单栏可快速新建笔记，两端的封面上传均使用系统文件选择器。[当前界面截图](../README.md#界面预览)

## 0.19.0 更新

任务页按实际交付和验收显示摘要、详情及下一步。验收后的经验可以按前置任务复用并记录反馈。[设计与验收口径](../docs/task-closeout-v0.19.md)。

## 0.18.0 更新

项目记忆分为简报、任务交接、方向与规范、复盘经验。新任务接收完整适用要求与必要前置，不再重复读取全项目业务正文；可选资料按范围与预算取用。经验需引用有效验收来源，由用户确认，来源变化后自动标为需复核。日志不进入记忆，投影按业务内容变化更新。详见[记忆实现规范](../docs/project-memory-design.md)与[验证边界](../docs/project-memory-validation-v0.18.md)。

## 0.17.0 更新

“删除项目”直接清除所选项目的本机数据，后端只确认一次并自动收尾目标执行；其它项目、共享 Agent 配置和项目目录原文件保留。归档是独立可选项，可在项目列表的“已归档项目”恢复。项目记忆仅呈现背景、已定结论、任务总结及交接，不把执行流水、回执或用量交给新会话。源码与安装包均执行清洁门禁，首次启动为空项目、无个人配置。详见[项目生命周期与记忆规则](../docs/project-lifecycle-memory-v0.17.md)。

## 0.16.0 更新

Agent 配置由所有项目共享，头像和项目内打开同一设置；新执行读取最新配置，旧运行保持原连接。项目设置不再提供逐项目修复。桌面业务库按项目存储，更新不再向所有窗口推送完整快照，启动不再复制整个项目库到浏览器存储。迁移保留历史；详见[共享配置与项目记忆](../docs/shared-config-project-memory-v0.16.md)。

## 0.15.0 更新

项目增量读取、连续刷新合并和单项目持久化减少整库重复处理。Agent 配置在应用内持久复用，新项目只选择文件目录。方向页直接投影已登记任务流程，AI 可提供结构化流程节点和连线，由后端校验、程序排版绘制；支持放大和等价文字阅读。详见[实现与性能说明](../docs/performance-setup-flow-v0.15.md)。

## 0.14.0 更新

项目与任务分别展示自己的成果地图。多件交付由后端逐件检查正文、文件、契约版本和验收；每个项目最终输出由系统建立整合任务，前置贡献满足后按已授权流程自动生成候选。交付清单支持有影响预览的版本变更；正式发布保留不可变内容与附件，规范产出在验收后自动维护 Spec 草案。详见[完整实现方案](../docs/delivery-contract-v0.14.md)。

## 0.13.0 更新

任务成果提交与固定格式总结、交接记录在同一后端事务保存，AI只提供内容。任务详情可查看记忆与前后接手关系，已验收的有效来源可直接创建新的交接任务；新任务使用新源会话，派发时再次核对固定来源。台帐与黑板由同一事实生成，已发布规范与历史交接均不可静默改写。详细设计见[后端交接约束](../docs/enforced-task-handoff-prd.md)，原生验收结果以本次 completion manifest 为准。

## 0.12.0 更新

授权卡保留源 Agent 提供的单次、源会话、命令或域名规则，区分权限包的本轮/会话响应；新任务仍以源端实际授权策略为准。任务进展显示方向、执行、交付与验收的证据轨迹、当前动作与待补齐事项。项目规范使用既有整合台帐的不可变发布版本，下游固定引用，后续修订显示受影响任务。已采纳方向不再重复列为等待回复，讨论成功打开后关闭交接窗口。原生全流程与新增范围修复的验收状态以本次完成记录和 Release verification.json 为准。

## 0.11.1 修复

修复真实使用发现的大窗口方向页压缩、新任务粘贴截图缺失、原始需求直接作为长标题、并发上限阻塞讨论与拆解、子任务等待授权被隐藏、用户明确执行指令仍停留讨论、增量讨论丢失已声明输出结构。升级保留原始需求与不可变历史；交付槽修复追加新版本。旧任务标题通过配置的 Agent 后台归纳，失败保留原文且不覆盖手动改名。

实际 Agent 闭环验证与隔离安装检查分别记录，不以测试夹具证明全部业务可用。

## 0.11.0 更新

项目和任务方向提供大纲与正文；一次确认可开启按依赖自动执行。成果按预先声明的交付地图自动归位，缺失项保持空位，候选不会冒充人工认可。详细规则见[自动交付设计](../docs/goal-delivery-v0.11.md)。安装验证新增项目方向、持久化交付槽、候选/空位及详情阅读检查，使用隔离人工样例，不连接外部 AI。

## 0.7.4 更新

- 支持配置本机 Hermes ACP，验证通过后可派发、续聊、接收实际用量并作为同项目的派发前备用。外部会话发现及权限转发尚未接入。
- 分开本机连接检查和实际模型试发，可为 Codex 指定模型。Codex 网络重试会合并同一轮的重复提醒。
- 修复规划结论被包裹时的显示及多轮讨论提前关闭的问题。只见线项目的 Codex、Hermes 和人工成果回收、合并及导出已在本机验证。

## 0.7.2 更新

保留 0.7.0 的成果整合，以及后台待办分拣、项目记忆、协作记录和工作区备份，新增独立命名的自定义 Agent 配置、执行前连接检查、运行异常提醒与备用 Agent 接管。

连接配置中可以设置有序备用名单。默认先询问；明确开启后，仅在任务尚未发送时自动尝试备用。执行中转交需预览并确认，原进程停止后创建新执行，保留原用量与公开成果。模型和额度没有真实查询结果时保持待确认，不用程序握手冒充模型可用。连续三分钟未收到进展只提示关注，等回复或等权限不误报。

异常从右上角铃铛查看，桌面提醒可在设置中关闭。更完整的配置和接管步骤见 [本地 Agent 教程](../docs/local-agent-setup.md#7-自定义连接与备用-agent)。

## 构建

后续版本只支持 Apple Silicon Mac 和 Windows x64，不再构建或发布 Intel Mac 安装包。历史 Release 保持原样。

需要 Node.js 22.15+、pnpm 10；macOS 包需要在 Mac 上构建。打包工具安装在 `desktop/node_modules`，官方 Agent SDK 的生产依赖安装在 `desktop/app/node_modules`。构建先打包主进程业务核心，再复制前端和真实执行适配器；测试夹具不会进入安装包。

```sh
pnpm install --frozen-lockfile
ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm ci --prefix desktop --no-audit --no-fund
npm ci --prefix desktop/app --omit=optional --ignore-scripts --no-audit --no-fund
pnpm build
node desktop/package.mjs --mac --arch=arm64
node desktop/package.mjs --win --arch=x64
```

PowerShell 安装依赖时先运行 `$env:ELECTRON_SKIP_BINARY_DOWNLOAD='1'`，再执行 `npm ci --prefix desktop --no-audit --no-fund`。

安装包保存在 `output/installers/`，SHA-256 与版本记录在 `output/installer-manifest-*.json`。`output/desktop/` 是中间产物，不作为安装包分发。`--unpacked` 只生成中间产物；不传平台参数时默认构建 Mac arm64 与 Windows x64。

可通过 `QUANDECK_ELECTRON_CACHE` 指定已校验的 Electron ZIP 缓存目录；未配置时从官方下载运行时。固定 Electron 45.3.2、electron-builder 26.18.0。macOS 可以生成不含本机原生扩展的 Windows NSIS 安装程序，Windows 安装验证仍需在 Windows 中运行。

## 安装验证

```sh
node desktop/check-mac-install.mjs
```

Mac 检查会验证 DMG、Applications 链接、包签名和版本，将应用拷贝到临时安装目录，检查页面渲染、首次启动空态与本地连接服务认证，最后移除临时安装。支持传入另一个 DMG 路径。

Windows 检查仅用于一次性的 CI 虚拟机，避免改变已有安装的注册信息：

```powershell
./desktop/check-windows-install.ps1
```

它依次执行静默安装、启动检查、静默卸载与用户数据保留检查。检查结果分别写入 `output/mac-install-check-*.json`、`output/windows-install-check.json`。启动检查使用独立的数据目录，验证没有项目、Agent 身份和 Agent 连接配置，结果记录 `cleanStartup: true`；随后验证人工任务从上下文、候选提交到验收完成的闭环与数据库防篡改；检查不登录用户的 Agent，也不派发外部 AI 任务。

## 自动构建

[desktop-installers.yml](../.github/workflows/desktop-installers.yml) 在 `main` / `codex/**` 推送、标签推送、面向 `main` 的 PR 或手动触发时运行：

- macOS 15 Apple Silicon：生成并安装验证 arm64 DMG。
- Windows：生成 NSIS 安装向导并执行原生安装、启动及卸载检查。

每项先运行应用测试、TypeScript 校验和前端构建。工作流上传安装包、哈希清单与验证记录作为 Actions artifacts，不自动发布 Release。只有成功运行对应平台检查后，才能声称该平台安装已验证。

[publish-installers.yml](../.github/workflows/publish-installers.yml) 通过手动触发发布原始构建产物：核对源码 SHA、包哈希和Apple Silicon 和 Windows x64 两种原生安装记录；0.4.0 起还要求通过 `cleanStartup`。发布不会把新增发布流程的提交误作为安装包源码版本。

参考：[electron-builder 多平台构建](https://www.electron.build/v26/docs/features/multi-platform-build/)、[NSIS](https://www.electron.build/v26/docs/nsis/)、[DMG](https://www.electron.build/v26/docs/dmg/)、[GitHub 托管运行器](https://docs.github.com/en/actions/reference/runners/github-hosted-runners)。

### 任务附件

创建任务或打开任务/子任务详情可上传资料，每项最多 20 个附件、每个不超过 25 MB。派发前将父任务和当前子任务的附件复制到绑定工作目录的 `.quandeck/attachments/<projectId>/<fileId>/`，Agent 接收可读取的绝对路径。准备期间若附件或连接改变，本次派发会取消并提示重试。移除附件解除当前任务关联，保留已保存文件和已派发副本，避免破坏历史会话；工作台备份包含这些文件。浏览器预览可本机保存与下载，没有文件交付能力的执行服务会拒绝带附件派发。
