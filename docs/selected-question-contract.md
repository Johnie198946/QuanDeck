# 选词提问、项目对话与派工

## 用户操作与持久化

| 操作入口 | 取用的内容 | 回写位置 |
| --- | --- | --- |
| 帮你记正文、想法块、回执选区提问 | 选中文字和本轮问题。回执使用所选的回执原文，另存来源任务与回执编号。图片选区发送前重查笔记版本和原始图片。 | 原笔记的 `expansions`，保留原选区、引用来源和追问父记录 |
| 帮你管项目分析、用户消息及助手回答选区提问 | 已保存的当前项目对话轮次、引用段落、选中的任务及附带资料。旅行模式另读该项目的已保存行程。 | 项目分析笔记的 `projectAnalysisChat`，以轮次与尝试编号关联增量和回答 |
| 从笔记或项目分析选段生成任务 | 原笔记编号、行号、原文锚点和来源键。回执来源另含项目、任务、回执和选段偏移。 | 目标项目的任务与来源记录，均经 `createTaskWithAttachments` 认领 |

## 前后端接口

`src/integration/assistantQuestions.ts` 定义桌面桥的两个调用。笔记提问携带笔记编号、选区、问题和可选的项目、Agent、父回答、版本。项目对话只发送项目编号、请求编号及修订意图，主进程从当前项目的分析笔记查找该次工作中的轮次。提问编辑器共用 `desktop/app/question-limits.json` 中的输入上限，按 UTF-16 代码单元计数。项目问答的系统补充上下文可以长于手动输入。

两个入口按需用同一个 `readQuestionProject` 取得 `savedProjectDiscussion` 的台账与黑板。笔记只有显式关联项目时读取它。项目原生会话初次打开或恢复时才补齐资料，再按会话所属 Agent 过滤历史。编辑器选区明确附带的链接可开启该入口支持的查阅模式。

`desktop/app/assistant-protocol.mjs` 生成 `runtime.assist` 的请求信封并核对结果。核验项包括请求、项目、Agent 连接、工具、来源会话及其上下文和工具策略。问答类型决定可接受的恢复模式。项目支持恢复已关闭会话，旧版笔记追问支持回放既有问答。普通笔记在关闭后仍可收到回答。可取消请求由发起窗口与请求编号共同标识。回复只有核验通过才交回各自的持久化入口。浏览器项目助手仍有设备模型与本地资料路径。

## 派工及兼容

`src/data/noteTaskSource.ts` 的 `dispatchSourceKey` 是新登记的笔记与项目分析入口使用的共同来源键生成规则。整行、选段、回答与回执沿用既有指纹，历史登记继续通过 `matchesNoteTaskSource` 核对，重复文字按来源及位置区分。项目分析可批量生成任务并返回部分成功的编号。笔记可设置工作目录、Agent、排期和执行方式，经 `sendNoteDispatch` 认领后调用 `dispatchProjectTask`。重试前核对认领模式及已有执行的受理或停止状态。

回归覆盖见 `desktop/assistant-protocol.test.mjs`、`desktop/knowledge-source.test.mjs`、`desktop/note-project-research.test.mjs`、`scripts/runtime/system-assistance.test.mjs` 和 `tests/note-work-sharing.test.ts`。
