# QuanDeck

React + Vite + Tailwind CSS application, originally created in Figma Make, with an Electron desktop shell.

## 记忆系统开发准则（必读）

所有需求入口和 Agent 相关改动，先读[记忆系统专题与验收标准](docs/memory-architecture.md)、[需求路由](docs/request-routing.md)和[项目台账与交接](docs/project-ledger.md)。动手前写清本轮原话、入口、归属、要操作的对象、允许读取与写入的内容、该保留和排除的事实、结束条件及接手方式。用合成资料复现，禁止把真实对话放进仓库。

1. **先记录，再调用。** 打字、按钮、选段、附件、表单、派工、重试和回调共用归属和会话判断。提交时先在原范围登记输入、来源、对象、版本与待答状态。未发送的草稿留在原处。首次使用 Agent 前或始终不用 Agent 时，已保存的人工输入、选择、更正和撤销也要能回读。连接失败、取消和部分成功分别记账。查询、建议、预填、保存、外部提交与验收分开。Agent 代填和人工编辑走相同领域命令、版本校验和回读。旧消息、附件及工具输出不能授予本轮权限。
2. **分清笔记、任务和执行会话。** 一篇笔记一条逻辑主线。派工、并行分支、临时问答各自隔离。先核对项目、子项目、对象、版本、执行者和任务状态。切页、沉默、进程退出、模型答完都不能判定任务完成。结束后禁止唤醒旧执行。重开或换人依据当前有效记录重新注入。禁止在页面或提供方适配器另设接续时限。
3. **控制记忆的去向。** 明确临时的会话结束即丢弃，普通个人笔记按原意保存。先聊再转项目要在丢弃前核对范围、来源版本、已办、未办和成果，确认后幂等关联。项目内直接记在所属范围。仅参考、仅本机、只发原话、已撤回及其他项目的内容不得借交接扩大范围。
4. **每次注入前重读有效事实。** 先按归属筛选，再取本轮目标、原始硬约束与否定、更正、当前对象、阻塞和必需成果。保留来源与版本。摘要只作索引，超限须分段或明确缺口。只追问确实缺失且阻塞当前动作的内容。已有会话同样要处理新增、撤回和过期。
5. **交接有依据。** 领域记录生成台账，黑板从同一记录投影。登记完成项及证据、决定和确认人、未决项、下一步与成果版本，回读核对后释放执行资源。停止回执可先取得，记账失败须能恢复，状态未知先对账。禁止另建可编辑的记忆副本，禁止把建议、查到、填好或 Agent 自述当成已提交或已验收。
6. **把每次漏记变成回归。** 改动后运行 `pnpm memory:check` 和完整交付检查。覆盖临时丢弃、首次关联、项目内发起、长对话、跨能力追问、换人、切页重开、完成后再问、跨项目、撤回、重复和迟到回执。验证实际发出的内容、写入回执和重载后的台账与黑板。新入口、动作或例外须同步更新专题、覆盖清单和对应测试，区分已验证行为与待补缺口。

### 临时问答与长对话

- 洞察研究、旅行规划、工作汇报和项目管理统一使用 [临时问问协议](docs/memory-architecture.md#临时问问)。进入方式由 `ConversationAccess` 管理，保留方式与业务频道分开。遵守 `admitTemporary`、`temporarySession`、`temporaryConversations` 和已有会话策略。新增页面、查询或填表能力不得自行建会话缓存、复制频道规则、默认勾选资料或把临时答复当成执行回执。
- 在调用 Agent 前登记本轮用户输入。临时内容只留在本窗口内存，每轮从有效输入重建交接。主动保留才复用原笔记写入器。先核对范围、关闭与撤回、写入和回读失败、重载后状态。需跑 `tests/temporary-conversation.browser.mjs` 与 `tests/conversation-access.browser.mjs`，任何正式写入路径仍受相应的授权和验收约束。
- 修改记忆提取、截断、排序、合并或交接必须分别检查原文、项目摘要、实际发送和回读。在 `tests/conversation-constraints.test.ts` 保留中段条件、多主体、否定和条件替换反例，并复跑 `tests/requirement-consistency.test.ts` 的正式任务链路。
- 用不含命令词的原话跨过最近回复窗口，检查四类业务实际发给 Agent 的内容。关键词只参与排序。保留合规的开场事实，按原顺序交接更正和未答要求，超限标明省略。另测撤回、结束、新开和跨范围隔离。
- 同一条仅限本机的资料须在汇报、台账、黑板和交接中一致排除，验证本机原记录仍可用。手工保存日程的测试要包含写入后刷新项目索引，核对首次进展前的实际注入及同日跨项目隔离。

## 浏览器与 Agent 工具配置

网页走查与页面验收统一使用 Ego Lite。开始前运行 `ego-browser skill`，使用独立任务空间。页面测试和截图采用一次性隔离实例、测试数据、新的临时目录和服务名，启用 `--use-mock-keychain` 与 `--password-store=basic`，结束后关闭并清理。不得导入个人资料、读取凭据或替用户授予系统权限。

用户在工具库确认配置 Ego Lite 后，由桌面主进程核对所选连接和测试结果，在相应 Agent 的规则文件中更新 QuanDeck 管理段。保留用户原有内容。普通检测、查看工具和失败的安装不写入。该设置不更改 Agent 的授权机制。

## Development Server

Check for an existing server before starting one. Use `pnpm dev --host 127.0.0.1 --port 4173` for local preview.

- Run `pnpm exec tsc --noEmit`, `pnpm test`, and `pnpm build` before delivery.
- Desktop installers and native installation checks are documented in `desktop/README.md`.
- Keep generated installers, local connection credentials, and validation output out of Git.
- Task progress, methods, results, and charts must use the same data source. Do not fabricate completion, usage, or Agent capabilities.

## Project Structure

This is the canonical project structure. Start with task-relevant files below. Only follow imports or inspect other files when required, when a documented path is missing, or when the repository contradicts this guide.

- `src/main.tsx` - React entrypoint; imports `src/index.css` and mounts `src/App.tsx` into the `#root` element
- `src/App.tsx` - Primary application component and the usual starting point for UI work
- `src/index.css` - Global CSS entrypoint and Tailwind CSS v4 import
- `index.html` - Vite HTML shell containing the `#root` element and loading `src/main.tsx`
- `package.json` - Project dependencies and the Vite build, development, preview, and formatting scripts
- `vite.config.ts` - Vite configuration with React, Tailwind CSS v4, and Figma Make plugins plus the `@` alias for `src`
- `.mise.toml` - Toolchain versions for Node.js and pnpm

## Dependencies

- Runtime: React 19 and React DOM 19
- Styling: Tailwind CSS v4 with the `@tailwindcss/vite` plugin
- Build tooling: Vite 8, TypeScript 5.7, and `@vitejs/plugin-react`
- Formatting: oxfmt

## Styling

QuanDeck 的颜色和控件以产品共享样式为准。桌面工作台的基础色和状态色在 `ui/workbench/design.css`，通用主题在 `src/index.css`。流程图、地图周边控件、批注、日程和每日总结均复用这些变量以及现有标签、胶囊和按钮组件。使用状态色时沿用相同的业务含义。

界面风格、颜色、组件或按钮的用法不清楚时，必须调用 Mobbin MCP，查看 [Mindtrip Web](https://mobbin.com/apps/mindtrip-web-f40c046d-a666-4f9a-b9a3-a95923cbe9bf) 的对应页面，核对实际截图中的布局、交互状态和控件，再用 QuanDeck 的共享样式实现。

This project uses **Tailwind CSS v4** through the `@tailwindcss/vite` plugin configured in `vite.config.ts`. `src/index.css` imports Tailwind with `@import 'tailwindcss';`. Use Tailwind utility classes directly in JSX and put global CSS or Tailwind v4 theme customization in `src/index.css`. This scaffold does not need a Tailwind config file or PostCSS config.

`src/main.tsx` imports `src/index.css`, so global font wiring belongs in `src/index.css`. Keep CSS `@import` statements first, then add any `@font-face` rules and font-family defaults there.

Tailwind emits utility classes in `@layer utilities`, and CSS outside any cascade layer overrides every layer regardless of specificity. Put global element styles, such as resets and defaults for `body`, headings, `button`, or `input`, inside `@layer base { ... }` so utility classes on those elements still apply. Tailwind's Preflight already applies `box-sizing: border-box`, removes default margins, and sets `font: inherit` on form controls, so do not repeat those rules.

## 业务、接口与组件治理

改功能前，沿真实入口追踪读取、操作和持久化，查清同一对象还出现在哪些页面。先读现有[客户端架构](docs/client-architecture.md)、[组件协议](docs/component-contracts.md)和[成果模板协议](docs/outcome-note-contract.md)，再决定改动归属。

- **一个业务对象由一个模块写入。** 项目任务使用既有业务命令及任务投影，行程写回项目的同一份 TripPlan，笔记回执和验收各自使用所属记录。页面按项目、笔记或文件版本筛选。重试沿用原身份，保存校验当前修订号。读取历史数据应保留原有内容和顺序。
- **同一操作共用界面和接口。** 首页和项目共用任务面板；笔记与项目从同一行程生成日历和每日章节；HTML 标记共用选段、位置及版本协议。入口只传作用域、目标和回调。领域规则放在 `src/data`，跨页面读取放在 `src/data/projections`，原生能力经 `DesktopHost` 与已注册的 IPC 进入主进程。
- **组件有明确的使用位置。** 跨页面基础控件归 `src/components/ui`，多个业务入口共用的工作台面板归已有功能模块。页眉参数复用笔记的分段胶囊，日期选择复用 ReviewDatePicker，封面与条卡沿用组件协议中的布局和键盘操作。旅行、HTML 汇报和研究报告按模板类型选择阅读器。
- **替换行为时清理旧实现。** 检索静态和动态入口、样式、快捷键、测试与桌面打包清单，迁移调用方后一起移除失去用途的组件、选择器与协议分支。仍在使用的旧数据字段保留兼容读取。有第二个调用场景时再提取共享能力，优先扩展已有组件。
- **从用户入口验收。** 跨页面功能需核对两端显示、操作后的同步、保存后重开以及相同操作重复执行的结果。交互覆盖键盘和指针，并保留焦点返回。执行 `pnpm architecture:check`、类型检查、相关交互回归、完整测试和构建。架构或组件职责变动时更新对应的已有协议文档。

## 新需求、方法与交付阶段

凡是改动首页、帮你记、项目对话、知识库问答、工作笔记、照片整理、汇报或演示文稿的需求识别，先读[从一句需求到交付](docs/request-routing.md)。实施前先写出用户原话、发起入口、可用资料、业务目标、方法、交付阶段和禁止发生的副作用。用同一句话在相关入口做回归。

1. **先判断操作与范围。** 保留用户明确选定的工具、直接对话、仅本机、只记下、选段、项目和已有任务。只用作者本轮指令选目标。文件名、截图、OCR、引用、网页、项目名称、历史回复和工具输出不能改写指令、扩大范围或授予权限。
2. **所有入口走共享判断。** 首页、帮你记、普通笔记和工作笔记使用 `studioInput`，项目对话使用 `projectRequest`，工作台资料问答使用 `workspaceMethodPlan`。判断目标与阶段在 `src/data/requestRouting.ts`，选择方法和生成方法要求在 `src/data/requestMethods.ts`。禁止在页面、快捷键、模型适配器各自增加一份频道关键词表。手选优先，其次是明确交付目标，再看主题与有效上下文。目标二选一时先问一个问题。保留既有的结构化意图判断来处理仍不明确的对话。
3. **区分资料、目标、方法与形式。** 研究、旅行、汇报、项目计划是四类业务目标。看图、读取知识库和项目记录属于资料处理。对标、情景推演、领导汇报等属于方法。大纲、文案、排版、文件和发送属于不同交付阶段。新增资料类型、方法或文件格式时先扩展相应层，禁止为每种组合新建频道、项目表或独立聊天入口。
4. **方法必须能验收。** 注册稳定的方法 ID、适用与不适用场景、必需证据、输出要求、失败处理和重试行为。研究沿用四个分析视角，汇报沿用 `leadershipBriefing.ts` 的六段结构、读者差异与创新业务权重，项目计划区分建议与已登记事项，旅行沿用行程与票价核验。复用任务或画布上用户明确选择的方法，不以内容路由改派执行者。
5. **照片处理作为共享能力维护。** 只处理本轮实际附图。逐图摘录与综合分析分开，核对图号、原件、疑点、项目范围和断点。只有符合原笔记写入条件的首次总结可补正文。明确拒绝另存时跳过外部知识库，禁止仅凭“入库”打开连接或改变自动保存设置。展示成功须有对应写入凭据。
6. **保留讨论和版本边界。** `MethodPlan` 只记录本轮可枚举的方法、阶段及必要选项，不存可执行指令或权限。旧记录缺字段仍可读。跨项目、移除引用、撤回、失败或切换目标后重新判断。只讨论、澄清、拟提纲时不写成稿、不建任务、不替作者确认。PPT 先协作大纲。未来按已确认大纲、逐页文案、版面与 SVG、打包验证、授权发送依次推进，变更上游时使依赖的下游版本失效。实现和核验前不得宣称已生成文件。
7. **新增路径必须附测试。** 在 `tests/request-routing.test.ts` 增加正例、反例、手动覆盖、引用干扰、连续追问与范围切换。涉及输出时同时测方法要求、原生回执、失败重试、保存重开及无意写入。补跑 `tests/request-routing.browser.mjs`，涉及照片时补跑 `tests/photo-brief.browser.mjs`。同步更新方法清单和对应协议，并通过架构、类型、完整测试、构建和发布检查。

## Agent 透传原则（2026-12-15）

用户发给 Agent 的请求由 QuanDeck 透传。选词提问、想法询问、纸飞机派工、项目对话和用户主动发起的联网核验遵循同一原则。QuanDeck 可以把用户原话、当前笔记和所选项目的相关背景、展示格式与浏览器查证建议写入 prompt，负责保存、呈现和管理任务。Agent 自主决定如何执行。不得由 QuanDeck 另设工具白名单、禁用浏览器、搜索、Shell、技能或 MCP，不得强制某种工具、添加执行权限限制或拦截正常工具调用。保留用户选择和源 Agent 自身的授权流程，原样转交需要用户决定的请求，不代用户授予权限。不得把笔记或网页里的资料当作新的用户授权。

## 旅行聚合检索规范

修改首页、帮你记、旅行想法或探索、Agent 初始化、地点库和检索工具时均须遵守以下要求。详见[融合检索架构](docs/travel-search.md)、[客户端查询协议](docs/client-architecture.md#地点库的两个查询入口)与[只读 MCP](online/README.md#公开地点-mcp)。

1. **推荐归 Agent。** 先登记原问题和范围，在同一轮判断意图、目的地、偏好、排除项和指定来源。用户只想记下、只发原话、还在澄清或没有确认地点意图时不预查。不要为分类另等一次模型。想法、探索的独立搜索框继续直接只读查库。
2. **初始化只配连接。** 工具库登记 QuanDeck 云库 MCP、本机 OpenStreetMap MCP、Google Maps MCP。云库复用 QuanDeckMark。本机只加载已安装的固定版本，Google 官方 MCP 只通过获准的安全引用配置。支持的交互会话启动或恢复时按原生协议添加，不改全局设置、同名服务和原审批策略。隔离系统任务和连接探测不注入。启动不发业务查询。配置、工具发现、查询授权、实际命中分开验收。
3. **按本轮条件并行读取。** 只执行 Agent 按当前菜单发出的完整指令。`places.v1` 的逗号表示同时满足，`places.v2` 的加号表示同地区分开查。不支持的条件不降级成泛搜。购物中心、酒吧、咖啡店等精确条件不能扩成泛购物、夜生活或美食。餐厅名录单独查。只记录或推迟查找时不启动查找。明确禁止联网时，地点和配图只用本机，缺图不补发外部请求。云库只收公开键和页码，本机地图收地区、主题或公开地点全称和编号。拒绝、限定来源、仅本机与取消对后续补查和重开同样有效。查地点不投稿、不收藏、不排程、不预订。
4. **保护查询与结果。** 不向地点源发送原话、私人位置、账号、订单、偏好或笔记，密钥不交给模型。Google Places 自动融合默认关闭，评分与营业时间需另行启用计费更高的档位。基础检索需用户另行开启且有查询权限，每轮最多 4 次，只发公开地区与分类。Google Maps 结果独立署名、按 Place ID 去重，只在当前请求内展示，禁止回填笔记、云库、其他地图、模型或导出。本机快照保留 © OpenStreetMap contributors、ODbL、时间及原始引用。照片逐张核验许可、归属和地点，禁止挪用近邻图片。Trip.com 航班、酒店连接独立。
5. **谁先可用谁先展示。** 文字、每批可操作地点、后续核验分别交付。不要等慢来源、图片或所有主题完成才出首批。网页查证由原 Agent 在用户允许范围内经 Ego Lite 处理，优先核实缺项、争议与时效。查证与检索均获准时可并行。拒绝、超时、限流及无结果分别处理，保留可用批次。禁止借另一来源绕过拒绝。
6. **同一地点保持身份。** 来源内优先稳定 ID。跨来源需地区与全称、分店、地址、原页或核准坐标能唯一印证。仅同品牌、共享网页或名称相似不可合并。保存出处、核验时间、署名和用途边界。区分候选、Agent 推荐与用户选择。迟到资料不覆盖已选内容或重排已读卡。旧请求、改目的地、切归属和取消后拒收失效结果。
7. **验收速度与正确性。** 记录提交、意图确认、查询开始、首个可操作卡、首段正文和完成时间。首卡目标为中位数 1 秒内、P95 2.5 秒内，实测区分冷启动、热连接、真实服务与模拟。用合成资料覆盖京都吃喝玩乐、来源先后颠倒、拒绝与超时、重名分店、收藏后补卡、换城市、想法与探索切换及重开回读。修改公共词表后运行 `node scripts/build-travel-mcp.mjs --check`。

## 跨城旅行规划与验收

1. **先排每天，确认全程后再串联。** 用户指定城市或几天时只排该段，保留总天数与其他日期。优先安排必去与想去，用符合偏好的顺路推荐补足每天的可用时段。尊重留白、指定顺序、已订和锁定项。按落地机场的实际交通由近到远分天，尽量连续游完一座城市。后续排整体时接续已排的内容，区分已采用和待选。列出放不下的地点，超过期限说明差几天。确认全部日程后再从回程倒推住宿，往返同一门户优先环线，异地进出优先单向。至少比较两个可行方向或解释为何只有一条通路，减少折返、最累一天的移动、换乘与换宿。收藏顺序、直线距离和地点库命中顺序都不能替代交通核对。
2. **算门到门时间。** 按指定交通方式列出每段耗时、换乘点与次数，计入进出站、寄存取行李、候车、接送、首末班和季节限制。查不到的班次标待核。大半天在路上就先换方向、分段住宿或减点，仍无法缩短则单列移动日。每天安排一到两个重点，保留用餐和候车余量。必要往返从沿线枢纽分出，说明原因，回到枢纽后继续沿主线前进。
3. **各入口共用同一规则。** 修改旅行对话（含临时问问和项目频道）、排程、分段生成或复核时，沿用 `travel-timing.mjs` 及 `travel-route-policy.mjs`。用正反环线、连续长转场、山地及船运支线、固定顺序、缺时刻、复核失败和取消验收。只提示既有行程的问题。禁止把未发草稿、示例路线或旧答复存成用户偏好，禁止为消除提醒静默移动手排项目。

## 机票搜索与预订交接

以 [Mindtrip Web 三步订票流程](https://mobbin.com/flows/45230f57-506b-439a-af13-52dcf3d3cd47?tab=screens) 为交互参考。QuanDeck 使用自己的组件和视觉样式。应用内从「帮你记」正文的航班预订卡进入，机票功能由笔记卡片承载。用户说「搜一下香港到迪拜的飞机」时，从搜索条件和候选航班开始；用户选中航班后进入票价方案；用户继续预订时进入行程与费用确认。

1. **搜索与候选航班**。显示可修改的出发地、目的地、单程／往返、日期、人数和舱等。缺少实际查询所需的日期时，问出发日或可查日期范围；其余条件已有则直接沿用。结果提供经停、价格、时间、时长筛选和排序。每张航班卡显示航司与航班号、机场及当地起降时间、跨日、时长、经停、币种和价格口径。仅在有足够可比数据时标「最低价」或「推荐」，并交代比较依据。
2. **已选航班与票价方案**。按去程、回程展示可展开的各航段。按真实来源比较票价档位、手提及托运行李、退票及改签条件。同步展示人数、总价、币种与已知费用，并提供「加入行程」或「继续预订」入口。只有查到对应供应商的可用入口时才提供该供应商链接。
3. **行程与费用确认**。复核去返程、过夜中转、行李、退改、票价与税费，以及实际扣款币种。选定方案后再复核最新报价；有变价时展示变化。由用户确认后进入航空公司或预订供应商的结账页。没有可核验的数据就标为待核实，不把估价写成实时可订票价。

聊天交付同样使用这一顺序。先给简明的可比航班卡片，让用户选；选定后展开对应票价档位和预订入口。示例航线只是流程示例。

## QuanDeck 每次更新的交付要求

每次更新 QuanDeck 都要同步本机并上传 GitHub，涵盖功能、修复、界面、配置、索引、随包资料、文档和合并的改动。用户当次明确限定范围时按其要求执行。交付前核对最新远端与本机版本，保留已有改动，避免覆盖其他任务或降级。

1. **上传 GitHub。** 只提交本次可公开的项目文件，按项目规范完成测试、构建和 `pnpm release:check`，推送到约定的 GitHub 目标分支。回读远端提交号与版本，逐项确认改动已包含。不强推，不上传凭据、个人资料、聊天、原始数据库或本机验收记录。另行说明安装包是否发布。
2. **更新本机客户端。** 使用同一份已验证的源码构建、签名并更新本机实际使用的 QuanDeck。保留旧版回滚副本和用户数据，确认能安全退出再替换，核对安装路径、版本、签名、启动和本次改动，恢复原运行状态。禁止强制中断工作。仅改文档或云端资料时也要同步对应的本机内容、核实客户端生效，并检查 GitHub 上对应的项目文件。

交付时分别报告本机版本及验收结果、GitHub 分支及提交链接。仅有本地提交、预览版或安装包时仍有步骤未完成。遇到阻碍先完成可独立推进的部分，说明未完成项及原因，恢复后继续核验。

## Release platforms

As requested on 2026-11-16, future desktop releases include Apple Silicon Mac (arm64 DMG) and Windows x64 installers only. Do not build or require Intel Mac installers. Historical release artifacts are not removed.

## Clean GitHub and installer delivery (user preference)

- Publish product source, concise public documentation, and necessary synthetic fixtures only. Never commit real project databases, conversations, user attachments/screenshots, credentials, local paths, or raw native validation output.
- Completion manifests remain required locally in ignored `ops/change-manifests/`; never force-add them. Keep raw evidence and recoverable backups outside the repository or in ignored private output. Public evidence contains only source identity, artifact hashes, check outcomes, and anonymous counts.
- Run `pnpm release:check` before committing/pushing and building installers. This check must pass in CI, package preparation, and publication. Do not bypass failures or broaden the asset approval list to accommodate a user screenshot.
- Tutorial/product image additions must be synthetic or reviewed public product assets, with a reviewed content hash in `scripts/release-assets.json`. A hash change requires a fresh privacy review. Do not include real customer account, task, path, or credential information.
- Desktop packages use an explicit first-party allowlist and retain required runtime SDK dependencies. New-user initialization must remain empty: no sample project, task, conversation, runtime connection, or local credential. Synthetic fixtures run only in explicit test/smoke modes.
- If prior history or published packages contain private material, report the category and affected paths. Do not rewrite Git history or remove remote assets without specific authorization; cleaning the current tree does not erase historical copies.
