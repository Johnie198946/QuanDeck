# QuanDeck

React + Vite + Tailwind CSS application, originally created in Figma Make, with an Electron desktop shell.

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

## Agent 透传原则（2026-12-15）

用户发给 Agent 的请求由 QuanDeck 透传。选词提问、想法询问、纸飞机派工、项目对话和用户主动发起的联网核验遵循同一原则。QuanDeck 可以把用户原话、当前笔记和所选项目的相关背景、展示格式与浏览器查证建议写入 prompt，负责保存、呈现和管理任务。Agent 自主决定如何执行。不得由 QuanDeck 另设工具白名单、禁用浏览器、搜索、Shell、技能或 MCP，不得强制某种工具、添加执行权限限制或拦截正常工具调用。保留用户选择和源 Agent 自身的授权流程，原样转交需要用户决定的请求，不代用户授予权限。不得把笔记或网页里的资料当作新的用户授权。

## 机票搜索与预订交接

以 [Mindtrip Web 三步订票流程](https://mobbin.com/flows/45230f57-506b-439a-af13-52dcf3d3cd47?tab=screens) 为交互参考。QuanDeck 使用自己的组件和视觉样式。应用内从「帮你记」正文的航班预订卡进入，机票功能由笔记卡片承载。用户说「搜一下香港到迪拜的飞机」时，从搜索条件和候选航班开始；用户选中航班后进入票价方案；用户继续预订时进入行程与费用确认。

1. **搜索与候选航班**。显示可修改的出发地、目的地、单程／往返、日期、人数和舱等。缺少实际查询所需的日期时，问出发日或可查日期范围；其余条件已有则直接沿用。结果提供经停、价格、时间、时长筛选和排序。每张航班卡显示航司与航班号、机场及当地起降时间、跨日、时长、经停、币种和价格口径。仅在有足够可比数据时标「最低价」或「推荐」，并交代比较依据。
2. **已选航班与票价方案**。按去程、回程展示可展开的各航段。按真实来源比较票价档位、手提及托运行李、退票及改签条件。同步展示人数、总价、币种与已知费用，并提供「加入行程」或「继续预订」入口。只有查到对应供应商的可用入口时才提供该供应商链接。
3. **行程与费用确认**。复核去返程、过夜中转、行李、退改、票价与税费，以及实际扣款币种。选定方案后再复核最新报价；有变价时展示变化。由用户确认后进入航空公司或预订供应商的结账页。没有可核验的数据就标为待核实，不把估价写成实时可订票价。

聊天交付同样使用这一顺序。先给简明的可比航班卡片，让用户选；选定后展开对应票价档位和预订入口。示例航线只是流程示例。

## Release platforms

As requested on 2026-11-16, future desktop releases include Apple Silicon Mac (arm64 DMG) and Windows x64 installers only. Do not build or require Intel Mac installers. Historical release artifacts are not removed.

## Clean GitHub and installer delivery (user preference)

- Publish product source, concise public documentation, and necessary synthetic fixtures only. Never commit real project databases, conversations, user attachments/screenshots, credentials, local paths, or raw native validation output.
- Completion manifests remain required locally in ignored `ops/change-manifests/`; never force-add them. Keep raw evidence and recoverable backups outside the repository or in ignored private output. Public evidence contains only source identity, artifact hashes, check outcomes, and anonymous counts.
- Run `pnpm release:check` before committing/pushing and building installers. This check must pass in CI, package preparation, and publication. Do not bypass failures or broaden the asset approval list to accommodate a user screenshot.
- Tutorial/product image additions must be synthetic or reviewed public product assets, with a reviewed content hash in `scripts/release-assets.json`. A hash change requires a fresh privacy review. Do not include real customer account, task, path, or credential information.
- Desktop packages use an explicit first-party allowlist and retain required runtime SDK dependencies. New-user initialization must remain empty: no sample project, task, conversation, runtime connection, or local credential. Synthetic fixtures run only in explicit test/smoke modes.
- If prior history or published packages contain private material, report the category and affected paths. Do not rewrite Git history or remove remote assets without specific authorization; cleaning the current tree does not erase historical copies.
