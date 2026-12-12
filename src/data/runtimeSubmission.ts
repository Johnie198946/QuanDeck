import {lookupInstructions} from './publicResearch';
import { criterionEvidenceRequirements } from './evidencePreflight';
import { plainTaskWriting, visualTaskWriting } from './responseStyle';
import { parseHandoffContent } from './taskHandoff';
/** The constrained CLI fallback channel. Plain assistant prose is never a command. */
export const RUNTIME_SUBMISSION_VERSION = 'quandeck.runtime.v1' as const;
export interface RuntimeSubmissionBinding {
  projectId: string; taskId: string; workItemId?: string; runId: string; contextPackageId: string;
  taskVersion: number; specRevision: number; claimEpoch: number;
}
export interface RuntimeSubmissionEnvelope {
  schemaVersion: typeof RUNTIME_SUBMISSION_VERSION;
  idempotencyKey: string;
  binding: RuntimeSubmissionBinding;
  kind: 'result' | 'checkpoint' | 'plan_proposal' | 'blocker';
  payload: Record<string, unknown>;
}
export type RuntimeSubmissionRead = { envelope: RuntimeSubmissionEnvelope; converter: 'tagged-json-v1' } | { error: string } | null;
const incompleteSubmission = 'SCHEMA_INVALID：需要一个完整的独立提交消息';
const plain = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const exactKeys = (value: Record<string, unknown>, keys: string[]) => Object.keys(value).every(key => keys.includes(key));
function bounded(value: unknown, depth = 0): boolean {
  if (depth > 16) return false;
  if (Array.isArray(value)) return value.length <= 100 && value.every(item => bounded(item, depth + 1));
  if (plain(value)) return Object.keys(value).length <= 32 && Object.entries(value).every(([key, item]) => !['__proto__', 'prototype', 'constructor'].includes(key) && bounded(item, depth + 1));
  return value === null || ['string', 'number', 'boolean'].includes(typeof value);
}
/** Require one standalone tagged message. A complete blocker can omit only the closing tag. */
export function readRuntimeSubmission(text: string): RuntimeSubmissionRead {
  const openingTag = '<quandeck-submission>';
  const trimmed = text.trim();
  if (!trimmed.startsWith(openingTag)) {
    return /(?:^|\r?\n)\s*<quandeck-submission>/.test(trimmed) ? { error: incompleteSubmission } : null;
  }
  if (new TextEncoder().encode(text).byteLength > 131072) return { error: 'PAYLOAD_TOO_LARGE：结构化提交超过 128 KiB' };
  const match = /^\s*<quandeck-submission>\s*([\s\S]*?)\s*<\/quandeck-submission>\s*$/.exec(text);
  const incomplete = { error: incompleteSubmission };
  let value: unknown;
  try { value = JSON.parse(match ? match[1] : trimmed.slice(openingTag.length)); }
  catch { return match ? { error: 'SCHEMA_INVALID：提交不是有效 JSON' } : incomplete; }
  if (!match && (!plain(value) || value.kind !== 'blocker')) return incomplete;
  if (!plain(value) || !bounded(value) || !exactKeys(value, ['schemaVersion', 'idempotencyKey', 'binding', 'kind', 'payload'])) return { error: 'SCHEMA_INVALID：提交字段或嵌套结构无效' };
  if (value.schemaVersion !== RUNTIME_SUBMISSION_VERSION) return { error: 'UNSUPPORTED_SCHEMA_VERSION：不支持的提交协议版本' };
  const binding = value.binding;
  if (typeof value.idempotencyKey !== 'string' || !/^[a-zA-Z0-9_:.\-]{1,160}$/.test(value.idempotencyKey) || !plain(binding) || !exactKeys(binding, ['projectId','taskId','workItemId','runId','contextPackageId','taskVersion','specRevision','claimEpoch']) || !['projectId','taskId','runId','contextPackageId'].every(key => typeof binding[key] === 'string' && (binding[key] as string).length > 0 && (binding[key] as string).length <= 240) || binding.workItemId !== undefined && (typeof binding.workItemId !== 'string' || !binding.workItemId || binding.workItemId.length > 240) || !['taskVersion','specRevision','claimEpoch'].every(key => Number.isSafeInteger(binding[key]) && Number(binding[key]) >= 1) || !['result','checkpoint','plan_proposal','blocker'].includes(String(value.kind)) || !plain(value.payload)) return { error: 'SCHEMA_INVALID：提交身份、守卫或类型无效' };
  if (value.payload.handoff !== undefined) {
    if (value.kind !== 'result') return { error: 'SCHEMA_INVALID：交接内容只能随候选成果录入' };
    try { parseHandoffContent(value.payload.handoff); }
    catch (error) { return { error: 'HANDOFF_INVALID：' + (error instanceof Error ? error.message : '交接内容无效') }; }
  }
  return { envelope: value as unknown as RuntimeSubmissionEnvelope, converter: 'tagged-json-v1' };
}

export function sameSubmissionBinding(expected: RuntimeSubmissionBinding, received: RuntimeSubmissionBinding): boolean {
  return expected.workItemId === received.workItemId &&
    (Object.keys(expected) as (keyof RuntimeSubmissionBinding)[]).every(key => expected[key] === received[key]);
}

export function runtimeBlockerReason(
  issue?: { code: string; message: string },
  reply?: string,
  binding?: RuntimeSubmissionBinding,
): string | undefined {
  if (issue?.code === 'AGENT_BLOCKED') return issue.message;
  if (issue?.code !== 'SCHEMA_INVALID' || issue.message !== incompleteSubmission || !reply || !binding || reply.trimEnd().endsWith('</quandeck-submission>')) return;
  const read = readRuntimeSubmission(reply);
  if (!read || !('envelope' in read) || read.envelope.kind !== 'blocker' || !sameSubmissionBinding(binding, read.envelope.binding)) return;
  const { payload } = read.envelope;
  if (Object.keys(payload).length === 1 && typeof payload.reason === 'string' && payload.reason.trim() && payload.reason.length <= 2000) return payload.reason;
}
export function submissionInstructions(binding: RuntimeSubmissionBinding, spec?:{goal:string;criteria:string[]}, installRequired = false): string {
  const required = spec ? criterionEvidenceRequirements(spec).filter(row => row.roles.length) : [];
  return [
    '提交协议 quandeck.runtime.v1：每次提交用独立整条消息，从 <quandeck-submission> 开始，以 </quandeck-submission> 结束。标签内只放一个完整 JSON 对象，标签外不要加文字或 Markdown 代码围栏。候选成果仍需用户验收。',
    `固定绑定（必须原样回显）：${JSON.stringify(binding)}`,
    '<quandeck-submission>{"schemaVersion":"quandeck.runtime.v1","idempotencyKey":"为这次逻辑提交选择唯一 ASCII 键，重试沿用","binding":上述固定绑定,"kind":"result","payload":{"title":"成果标题","body":"完整候选成果正文","sourceIds":[],"unresolved":[],"nextSteps":[]}}</quandeck-submission>',
    'kind=checkpoint 时 payload 为 {"completed":[],"remaining":[],"note":"恢复提示"}，执行笔记任务时如发现重叠，可以附加本次分工说明中的 overlap 字段。剩余工作依赖对方交回成果时，设置 overlap.waitForResult=true，系统会关联成果并唤醒本会话；kind=blocker 时为 {"reason":"说明缺少的文件、资料或权限，以及继续需要什么"}；kind=plan_proposal 时为 {"tasks":[{"key":"建议内唯一局部键","title":"标题","goal":"目标","criteria":["验收项"],"owner":"me 或 agent","dependsOn":[]}]}。',
    ...(spec && /航班|机票|票价|地点|行程|景点|路线|旅行|导览|照片/.test([spec.goal,...spec.criteria].join(' ')) ? [lookupInstructions] : []),
    '缺项和阻塞说明用日常用语写具体哪一部分还不能用、你查过什么、下一步由谁做。用户需要操作时写明点击什么；不要将任务编号、协议字段、报错堆栈写进这些说明。',
    '交接说明写在 result 的 payload.handoff 内，顶层只允许 schemaVersion、idempotencyKey、binding、kind 和 payload。payload.handoff 示例：{"summary":"简要结论","completed":[],"decisions":[],"remaining":[],"nextSteps":[]}。查到的现状和依据放 completed，采取的设计或建议放 decisions（保留建议身份）。remaining 写本任务缺口，nextSteps 写后续交接。若有交付文件，可在 handoff.files 逐件填写 {reference,category,purpose,description,handoff}，reference 须用本次成果附件 ID 或文件链接地址。只记录实际发生的事实，用户习惯与要求以用户原话为据。系统登记交接及验收状态。',
    '当前是任务执行阶段：按已确认范围直接完成当前这项任务，不输出 quandeck-conclusion 或重复确认表。如果任务已有子任务，只处理本次分配的部分；仅在本次上下文明示可引用的子成果齐备后汇总（可以是此自动计划内获准引用的候选成果；候选不代表人工验收）。公开进展用简短 checkpoint 列出已完成与剩余工作。',
    ...(installRequired ? ['用户要求更新本机 QuanDeck 客户端。请实际构建和安装，在任务目录的 .quandeck/client-build 保存同一次构建的独立 Resources/app 内容，含 package.json、main.mjs、preload.cjs、workdeck-core.mjs、dist/ 和 runtime/。使用构建输出，避免复制已安装应用或将其链接到此目录。桌面端会回读已安装应用并逐文件核对构建，两者一致后再提交。需要本机权限时使用原有授权流程。'] : []),
    ...(required.length ? [
      '这项任务需要逐条验收配图。按以下验收项索引和角色提交真实画面：'+JSON.stringify(required),
      'result.payload.criterionEvidence 是数组，每张配图填写 {criterionIndex:验收项索引,role:"before"或"after"或"result",path:"本次任务目录内的相对路径.png",observation:"画面中能看到什么变化"}。开始改动前先保存需要的 before，完成后在同一场景截取 after。每个角色都给对应的真实截图；不要将一张概览图复用于不同前后状态。先逐项对照图片和要求，不符就继续修改。截图保存在任务目录内，客户端会独立回读文件并看图核对。'
    ] : []),
    plainTaskWriting,
    visualTaskWriting,
    '给出游览顺序、分日行程或从某处出发的安排时，每一天或每个备选方案单独附一张路线卡，将起点、全部途经点和终点按顺序列全，返回同一家酒店也保留为最后一站。将卡放在当日行程说明旁。使用实际地点全名。涉及实际地点与路线规划时，在正文附 quandeck-route 围栏代码块，内容为 JSON：{"version":1,"title":"路线","stops":[{"id":"a","label":"城市＋具体起点","kind":"station"},{"id":"b","label":"城市＋具体终点","kind":"place"}],"legs":[{"from":"a","to":"b","mode":"walking"}]}。将示例替换为本次实际地点和交通方式 walking/driving/transit/bicycling。能核实才提供 lat、lon 或 placeId，否则只给带城市的地点名称。QuanDeck 会在 Google 地图中查询并展示实际路线，未查证时不要声称已查到耗时、营业时间或具体道路。有可核对的运营方班次时，在对应 leg 追加 timetable 数组，每次乘车写 line、board、alight、departure、arrival（含当地日期与时区的 ISO 时间）和该班次的 https 来源。只有来源明确适用于出行日期才填写。',
    '如需交付多方案拍照行程图，交付可独立打开的完整 SVG。按每条路线的原站序画连续、有箭头的线路，并将站名和编号贴近对应线上的节点；可选地点另列。插画取自已确认的相关地点，图片作为 data URI 嵌入。缺少经纬度时标注“游览顺序示意”。SVG 根设 data-quandeck-preview="photo-itinerary-v1"，在文档开头的根下直接放 <metadata id="quandeck-photo-itinerary">，内容用 XML 字符转义写入 JSON {title,subject,note,routes:[{key:"A",title,stops:["站点一","站点二"]}],optionalLabel,optional:[]}。这里的占位词全部换成本次实际资料；各组 key 为不重复的大写字母，optionalLabel、note、subject 可为空字符串。将实际线路、地点与名称画在 SVG 的可见内容中，用户直接打开附件也应能看到完整行程图。',
    'result 的 title 是短成果名，body 第一段是一句结论，然后就地放视觉证据。实际截图用 Markdown ![用户要看的变化](<项目内实际图片路径>)，原文件另用普通链接。数值比较可用 quandeck-chart 代码块（JSON 对象含 title、type: bar 或 line、labels、series:[{label,values}]）；步骤示意可用 quandeck-flow 代码块（JSON 对象含 version:1、nodes:[{id,label,kind:"step"}]、edges:[{from,to}]}）。一张能说清即可；纯问答或授权回执可以只给一句话。',
    '交付实际文件时，在 body 正文中为每份文件提供 Markdown 本地链接：[文件名](项目内相对路径)，带空格的路径用 <路径> 包围。先确认文件已写入当前项目目录，再声明对应交付槽完成；不能只列文件名或以不存在的路径代替交付。正文同时说明用途和核对结果，便于在成果地图预览、读取规范正文和追溯来源。',
    '当上下文给出交付槽时，result payload 添加 deliverySlotIds:[实际完成的槽ID]；带 contract 的交付件必须逐件提供 deliveryItems:[{slotId,contractRevision,body}]（text）或 {slotId,contractRevision,path,name?}（file；path 为已经写入的实际项目文件路径；已有登记附件也可用 attachmentId 代替 path）。每件有独立正文或已登记附件，不能自行填 hash、verified、验收状态；附件字节由系统核验；未完成的槽保留空位，不宣称验收。unresolved 仅记录阻止本次交付或后续依赖执行的实际缺口；可选改进放 nextSteps，候选仍待人工核对本身不是缺口。交付槽未补齐或 unresolved 非空时只保存部分进展，不会启动后续依赖。sourceIds 只可引用本次上下文中已登记的资料 ID。所有成果、下一步和规划都只是候选；不允许提交 status、accepted、reviewer、用户确认、实际用量或权限字段。源 Agent 报告额度不足或中断时保留 checkpoint；QuanDeck 不设置 Token 上限。',
  ].join('\n');
}
