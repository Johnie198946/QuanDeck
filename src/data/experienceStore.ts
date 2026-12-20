import {
  classifyExperienceIntent,
  equivalentExperienceRule,
  experienceSearchTerms,
} from "./experienceIntent";
import { experienceVersions, readPart, updatePart, writeRollup } from "./experiencePersistence";
export { subscribeExperiences } from "./experiencePersistence";

export type CaptureMode = "instruction" | "selection" | "revision";
type Change = "replace" | "pause" | "resume" | "withdraw";
export interface ExperienceSource {
  id: string;
  title: string;
  kind: "todo" | "note" | "ai" | "task";
  quote?: string;
  noteId?: string;
  projectId?: string;
  taskId?: string;
  answerId?: string;
  receiptSource?: import('./knowledgeNotes').ReceiptClipSource;
  selection?: { quote: string; offset: number; before: string; after: string };
  mode?: CaptureMode;
  author?: "user";
  aggregated?: boolean;
  traceId?: string;
  version?: number;
  originId?: string;
}
type Evidence = { id: string; quote: string };
export interface ExperienceContext {
  title?: string;
  previous?: string;
  selectedExperienceId?: string;
  evidence?: Evidence;
  restricted?: boolean;
  /** A separately reviewed generalisation. Never populated with a raw project quotation. */
  reviewedDeviceSummary?: string;
}
type OutcomeStatus = "success" | "recurrence";
type Observation = {
  target: string;
  taskId: string;
  status: OutcomeStatus;
  evidence: Evidence;
  at: string;
  caseId: string;
};
type PublicOutcome = { caseId: string; status: OutcomeStatus; at: string };
type Op = {
  kind: "save" | Change;
  target: string;
  text?: string;
  restricted?: boolean;
  summary?: string;
};
type Occurrence = {
  id: string;
  key: string;
  signature: string;
  at: string;
  source: ExperienceSource;
  ops: Op[];
  undone?: boolean;
  evidence?: Evidence;
};
type Ledger = { schema: 1; events: Occurrence[]; outcomes: Observation[]; lastSyncDay?: string };
type PublicRule = {
  text: string;
  sources: ExperienceSource[];
  outcomes: PublicOutcome[];
  updatedAt: string;
};
type Rollup = {
  schema: 1;
  sourceVersion: number;
  rows: PublicRule[];
  outcomes: { target: string; outcome: PublicOutcome }[];
};
export interface ExperienceEntry {
  id: string;
  text: string;
  scope: "device" | "project";
  projectId?: string;
  status: "active" | "paused" | "withdrawn";
  sourceOnly?: boolean;
  scene: string;
  quiet: boolean;
  merged: boolean;
  revision: string;
  updatedAt: string;
  sources: ExperienceSource[];
  successStreak: number;
}
type Working = ExperienceEntry & {
  restricted: boolean;
  summary?: string;
  outcomes: PublicOutcome[];
  since?: string;
};
type Intent = ReturnType<typeof classifyExperienceIntent>[number];
export interface ExperienceReceipt {
  changed: boolean;
  receiptId?: string;
  experienceId?: string;
  action?: string;
}
const empty = (): Ledger => ({ schema: 1, events: [], outcomes: [] });
const visiblePart = (projectId?: string) => (projectId ? "p:" + projectId : "device");
const sortRecent = (a: { updatedAt: string }, b: { updatedAt: string }) =>
  b.updatedAt.localeCompare(a.updatedAt);
const clean = (value: string) =>
  value
    .normalize("NFKC")
    .replace(/[\s，。！？、；：“”「」『』.,!?;:]/gu, "")
    .toLowerCase();
const partId = (source: ExperienceSource) =>
  source.originId ? "origin:" + source.originId : JSON.stringify([source.kind, source.id]);
const portableId = (text: string) => "general:" + clean(text);
const equal = (a: string, b: string) => clean(a) === clean(b) || equivalentExperienceRule(a, b);

function sceneFor(text: string) {
  const themes: [string, RegExp][] = [
    ["住宿", /酒店|住宿|订房|客房/],
    ["交通", /换乘|列车|高铁|新干线|航班|航站楼|机票|接驳/],
    ["会议", /会议|散会|例会|开会|纪要/],
    ["报价", /报价|含税|税率|汇率|采购|比价/],
    ["交付", /交付|交稿|发文件|权限|验收|发送文件/],
    ["学习", /模考|复习|论文|学习|考试/],
    ["生活", /买菜|牛奶|家庭|做饭|健身|冰箱/],
  ];
  return themes.find(([, pattern]) => pattern.test(text))?.[0] ?? "通用";
}

// Literal identities, special agreements and actual field values belong to the project.
// A general instruction such as checking a batch number is different from disclosing its value.
function restrictedContext(text: string) {
  return /仅(?:限|供|在|对)|只(?:给|对|在)|仅针对|仅用于|专属于|这个项目|本项目|该项目|本客户|该客户|特定客户|(?:本|这|此次)(?:次|单|笔|份|个订单|家酒店|位客户)|甲方|乙方|特别约定|专用条款/.test(
    text,
  );
}

function privateDetails(text: string) {
  // Reject named organisations/recipients as well as explicit addresses, amounts and identifiers.
  const namedParty =
    /(?:[\p{Script=Han}]{2,}(?:小学|中学|大学|学院|医院|研究院|公司|集团|工厂|景区|园区|客户|项目|品牌|团队))(?:验收|发货|签约|复核|付款|的|专属|专用)|(?:王|陈|林|李|张|刘|赵|周|吴|郑|徐|许|郭|冯|马|黄)[\p{Script=Han}]{1,2}(?:的|签名|电话|订单|个人|邮箱|名下)|[零〇一二三四五六七八九十百千万两]+(?:万元|元整|块钱|号楼|室|号房)/u;
  if (namedParty.test(text)) return true;
  return /[\dA-Za-z@#\/\\《》「」『』“”‘’"'【】=]|(?:仅限|仅供|仅对|只给|只对|仅在|只在|专用于|这个项目|本项目|客户专属|本客户|该客户|这位客户|甲方|乙方|保密|内部专用|专案|代号|地址|住址|密码|密钥|联系人|对接人叫|先生|女士|集团|有限公司|分公司|工作室|科技公司|银行账号)|(?:客户|项目|公司|品牌|门店|供应商)[：:「“]|[\u4e00-\u9fff]{2,}(?:街道|大街|大道|胡同|大厦|小区|产业园)|(?:给|替|发给|交给|寄给|送给|针对|专为|指定给)(?!外部客户|所有客户|客户(?:发|交)|收件人|供应商(?:发|交)|同事(?:发|交)|每位|每个)/u.test(
    text,
  );
}

/** This fallback extracts condition/action slots across professions, before paraphrasing.
 * No source title, original quote, place itinerary, attachment or task ID is rendered. */
function generalAction(text: string) {
  const value = text
    .normalize("NFKC")
    .replace(
      /^[，,\s]*(?:(?:以后|今后|每次|下次|将来|记住|请记住|提醒我|帮我记住|记为经验|记得)[，,：:\s]*)+/u,
      "",
    )
    .replace(/[。！？!?；;]+$/u, "")
    .trim();
  if (privateDetails(value) || /[；;。!?！？]/u.test(value)) return undefined;
  const match =
    /^(?:当|在)?(.{2,30}?)(之前|以后|之后|前|后|时)(?:，|,|：|:|\s)*(?:(?:都要|都|就要|就|需要|要|应该|应|请|先|记得|提醒我|注意)[，,\s]*)*(.{2,42})$/u.exec(
      value,
    );
  if (
    !match ||
    /[赵钱孙李周吴郑王张刘陈林徐许冯马何黄郭][\p{Script=Han}]{1,2}的|[\p{Script=Han}]{2,}(?:路|街|巷|弄)(?:口|边|上|附近|的|店)|(?:员工|成员|老师|经理|负责人|姓名)(?:是|为|叫|为啥|为谁|：|:)/u.test(
      value,
    )
  )
    return undefined;
  const [, condition, time, action] = match;
  if (
    /[，,：:]/u.test(condition + action) ||
    /^(?:它|其|这|那|上述|刚才|原来|昨天|今天|明天|本次|此次|周[一二三四五六日末])/u.test(
      condition,
    ) ||
    /这家|这张|本次|那位|他家|我们公司|(?:是|为|用|叫作|名为)[“「]|(?:编号|单号|价格|金额|地址|电话)(?:是|为|叫|等于|[:：])/u.test(
      action,
    )
  )
    return undefined;
  // Only impersonal action instructions are eligible. A proper noun used as a recipient or a project qualification is not an action.
  const resultVerb =
    /^[\p{Script=Han}](?:好|完|净|干|透|掉|入|出|开|合|稳|平|松|紧|匀|牢|足|齐|正|回|满)[\p{Script=Han}]{2,}/u;
  const fieldAction =
    /^[\p{Script=Han}]{2,10}(?:密度|色差|釉面|黏度|温度|厚度|硬度|比例|库存|库存量|信号|进度|重量|湿度|精度|位置|批号|校样|凭据|误差|顺序|角度|零件|样本)$/u;
  if (
    !resultVerb.test(action) &&
    !fieldAction.test(action) &&
    !/^(?:核对|确认|检查|复核|记录|标注|保存|备份|测试|测量|称量|测定|比较|统一|标记|标清|列出|校准|复查|留出|预留|整理|取样|拍照|清洁|清理|验收|询问|验证|计算|查验|预订|填写|注明|写明|梳理|阅读|对照|试用|准备|佩戴|预热|封存)/u.test(
      action,
    )
  )
    return undefined;
  if (
    /(?:项目|客户|品牌|供应商|厂区|车间|酒店|学校|大学|团队|部门|车站|先生|老师)(?:的|专用)/u.test(
      condition + action,
    )
  )
    return undefined;
  const phase = time === "之前" ? "前" : time === "之后" || time === "以后" ? "后" : time;
  return "在" + condition + phase + "，应" + action + "。";
}

function portableText(entry: Working) {
  if (entry.restricted) return undefined;
  if (entry.summary && !privateDetails(entry.summary)) return entry.summary;
  if (privateDetails(entry.text)) return undefined;
  const raw = clean(entry.text).replace(
    /^(?:记住|以后|今后|每次|下次|请|帮我|记得|提醒我|都|要)+/u,
    "",
  );
  if (
    /新干线/u.test(raw) &&
    /指定席/u.test(raw) &&
    /提前预[订定]|提前订|漏[订定]|忘(?:记|了)?(?:提前)?预?[订定]/u.test(raw) &&
    !/行李|不想|不需要|无需|不要|仅限|专属|只在/u.test(raw)
  )
    return "乘坐新干线且需要指定席时，提前预订指定席。";
  const rules: [RegExp, string][] = [
    [
      /^(?:预订|订|选择|入住|订购)(?:酒店|住宿|房间|房)(?:时|前)?(?:都|要|先|请|记得|确认|查看|检查|核对|一下|我|提醒)*(?:免费取消|退订)(?:的)?(?:截止日期|截止时间|期限|最后时间|截止日)$/u,
      "预订酒店前，核对免费取消的截止时间。",
    ],
    [
      /^(?:比较|核对|查看)(?:酒店|住宿)(?:的)?(?:报价|价格|总价)(?:时|前)?(?:先|要|记得|核对|确认|查看|检查|看)*(?:是否|有无)?(?:含|包含|包括|带)早餐$/u,
      "比较住宿报价时，核对报价是否含早餐。",
    ],
    [
      /^(?:乘坐|搭乘|搭|坐|订|预订)?新干线(?:时)?(?:如果|需要|想坐|想要|要坐|乘坐|想订|要|的)?指定席(?:就|要|请|先|记得|提前|预留|预订|预定|订座|订票|预约|订)+$/u,
      "乘坐新干线且需要指定席时，提前预订指定席。",
    ],
    [
      /^(?:安排|规划|遇到)?跨站换乘(?:时|前)?(?:先|要|记得)?(?:留出|预留|核对|算上|单列)(?:两座车站之间的路程|接驳|站间交通|步行|站间移动|接驳和步行)(?:的)?时间$/u,
      "跨站换乘时，预留站间接驳时间。",
    ],
    [
      /^(?:给外部客户|对外|向外部收件人)(?:发送|发|分享)(?:文件|文档|链接)前(?:先|要|记得)?(?:核对|检查|确认)(?:收件人|对方|外部客户|外部收件人)?(?:的)?(?:链接|访问|共享)?权限$/u,
      "向外部收件人发送文件前，检查链接访问权限。",
    ],
    [
      /^(?:比较|核对)(?:供应商)?报价(?:时|前)?(?:先|要|记得)?(?:核对|检查|确认)(?:金额|价格)?(?:是否)?含税$/u,
      "比较报价前，核对金额是否含税。",
    ],
    [
      /^(?:散会|会议结束)前(?:先|要|记得)?(?:核对|确认)(?:每项待办|待办|行动项)(?:的)?(?:负责人|由谁负责)$/u,
      "散会前，确认每项待办的负责人。",
    ],
  ];
  return rules.find(([expression]) => expression.test(raw))?.[1] ?? generalAction(entry.text);
}

function newEntry(id: string, text: string, at: string, projectId?: string): Working {
  return {
    id,
    text,
    scope: projectId ? "project" : "device",
    projectId,
    status: "active",
    scene: sceneFor(text),
    quiet: false,
    merged: false,
    revision: "",
    updatedAt: at,
    sources: [],
    successStreak: 0,
    restricted: false,
    outcomes: [],
    since: at,
  };
}
function addSource(entry: Working, source: ExperienceSource) {
  if (!entry.sources.some((x) => x.traceId && x.traceId === source.traceId))
    entry.sources.push(source);
}
function applyOutcome(entry: Working) {
  const seen = new Map(entry.outcomes.map((item) => [item.caseId, item]));
  const ordered = [...seen.values()]
    .filter((item) => item.status === "recurrence" || !entry.since || item.at >= entry.since)
    .sort((a, b) => a.at.localeCompare(b.at) || a.caseId.localeCompare(b.caseId));
  let streak = 0;
  for (const item of ordered) streak = item.status === "success" ? streak + 1 : 0;
  entry.successStreak = streak;
  entry.quiet = streak >= 3;
}
function publicEvent(outcome: Observation): PublicOutcome {
  return { caseId: outcome.caseId, at: outcome.at, status: outcome.status };
}

function materialise(ledger: Ledger, projectId?: string, base: Working[] = []): Working[] {
  const byId = new Map(base.map((entry) => [entry.id, structuredClone(entry)]));
  const latest = new Map(ledger.events.map((event) => [event.key, event.id]));
  const liveEvents = ledger.events.filter(
    (event) => !event.undone && latest.get(event.key) === event.id,
  );
  // A refreshed source can appear after an existing manual pause. Create its target before replaying controls.
  for (const event of liveEvents)
    for (const op of event.ops) {
      if (op.kind === "save" && op.text && !byId.has(op.target))
        byId.set(op.target, newEntry(op.target, op.text, event.at, projectId));
    }
  for (const event of liveEvents) {
    for (const op of event.ops) {
      const entry = byId.get(op.target);
      if (!entry) continue;
      if (op.kind === "replace" && op.text) {
        entry.text = op.text;
        entry.scene = sceneFor(op.text);
        entry.summary = undefined;
        entry.since = event.at;
      }
      if (op.kind === "pause") entry.status = "paused";
      if (op.kind === "resume") {
        entry.status = "active";
        entry.since = event.at;
      }
      if (op.kind === "withdraw") entry.status = "withdrawn";
      entry.restricted ||= !!op.restricted;
      if (op.summary) entry.summary = op.summary;
      entry.updatedAt = event.at;
      entry.revision = event.id;
      addSource(entry, { ...event.source, quote: event.source.quote, traceId: event.id });
    }
  }
  for (const o of ledger.outcomes) byId.get(o.target)?.outcomes.push(publicEvent(o));
  for (const entry of byId.values()) applyOutcome(entry);
  return [...byId.values()];
}

async function ledgerFor(part: string) {
  const row = await readPart(part);
  const data: Ledger = row.raw === null ? empty() : JSON.parse(row.raw);
  if (data.schema !== 1 || !Array.isArray(data.events) || !Array.isArray(data.outcomes))
    throw Error("经验存档格式无效");
  return { version: row.version, data };
}

function sharedProjection(data: Ledger, projectId: string, version: number): Rollup {
  const local = materialise(data, projectId),
    rows: PublicRule[] = [];
  for (const entry of local) {
    if (entry.status !== "active") continue;
    const text = portableText(entry);
    if (!text) continue;
    rows.push({
      text,
      updatedAt: entry.updatedAt,
      outcomes: entry.outcomes,
      sources: entry.sources.map((s) => ({
        id: s.traceId!,
        traceId: s.traceId,
        title: "项目经验汇总",
        kind: s.kind,
        mode: s.mode,
        author:
          s.author === "user" ||
          (s.kind === "task" &&
            s.mode === "selection" &&
            /\/user\/[^/]*\/\d+\/[a-f\d]{64}$/iu.test(s.id))
            ? "user"
            : undefined,
        aggregated: true,
      })),
    });
  }
  const owned = new Set(local.map((e) => e.id));
  const outcomes = data.outcomes
    .filter((o) => !owned.has(o.target))
    .map((o) => ({ target: o.target, outcome: publicEvent(o) }));
  return { schema: 1, sourceVersion: version, rows, outcomes };
}

async function rollups(): Promise<{ base: Working[]; outcomes: Rollup["outcomes"] }> {
  const versions = await experienceVersions();
  const snapshots = await Promise.all(
    Object.keys(versions)
      .filter((key) => key.startsWith("s:") && versions["p:" + key.slice(2)])
      .map(async (key) => {
        const row = await readPart(key);
        if (!row.raw) return undefined;
        const value: Rollup = JSON.parse(row.raw);
        const projectId = key.slice(2);
        if (value.sourceVersion === versions["p:" + projectId]) return value;
        // Keep unaffected published rules visible between daily syncs. Immediately remove revoked
        // sources and invalidated evidence, without publishing a new rule ahead of the daily merge.
        const current = await ledgerFor(visiblePart(projectId));
        const live = sharedProjection(current.data, projectId, current.version);
        const rows: PublicRule[] = [];
        for (const published of value.rows) {
          const matching = live.rows.filter((row) => row.text === published.text);
          const activeIds = new Set(
            matching.flatMap((row) => row.sources.map((source) => source.traceId)),
          );
          const sources = published.sources.filter((source) => activeIds.has(source.traceId));
          if (sources.length)
            rows.push({ ...published, sources, outcomes: matching.flatMap((row) => row.outcomes) });
        }
        const publishedCases = new Set(value.outcomes.map((item) => item.outcome.caseId));
        return {
          ...value,
          rows,
          outcomes: live.outcomes.filter((item) => publishedCases.has(item.outcome.caseId)),
        };
      }),
  );
  const entries = new Map<string, Working>(),
    outcomes: Rollup["outcomes"] = [];
  for (const snapshot of snapshots) {
    if (!snapshot) continue;
    for (const row of snapshot.rows) {
      const id = portableId(row.text),
        entry = entries.get(id) ?? newEntry(id, row.text, row.updatedAt);
      for (const source of row.sources) addSource(entry, source);
      entry.outcomes.push(...row.outcomes);
      entry.merged = true;
      entry.updatedAt = [entry.updatedAt, row.updatedAt].sort().pop()!;
      entry.revision = entry.updatedAt;
      entries.set(id, entry);
    }
    outcomes.push(...snapshot.outcomes);
  }
  return { base: [...entries.values()], outcomes };
}

async function deviceEntries() {
  const [imports, own] = await Promise.all([rollups(), ledgerFor("device")]);
  const entries = materialise(own.data, undefined, imports.base);
  for (const { target, outcome } of imports.outcomes)
    entries.find((e) => e.id === target)?.outcomes.push(outcome);
  // A personal rule may predate a related project summary. Display it once with both provenances.
  for (const imported of entries.filter((e) => e.merged)) {
    const personal = entries.find(
      (e) => !e.merged && (equal(e.text, imported.text) || portableText(e) === imported.text),
    );
    if (!personal) continue;
    for (const source of imported.sources) addSource(personal, source);
    if (
      imported.status !== "active" &&
      (personal.status === "active" || imported.updatedAt >= personal.updatedAt)
    )
      personal.status = imported.status;
    personal.outcomes.push(...imported.outcomes);
    personal.merged = true;
    entries.splice(entries.indexOf(imported), 1);
  }
  entries.forEach(applyOutcome);
  return entries;
}

function external(entry: Working): ExperienceEntry {
  const { restricted, summary, outcomes, since, ...rest } = entry;
  return { ...rest, sourceOnly: (rest.scope === "device" && restricted) || undefined };
}
export async function listExperiences({
  projectId,
  includeWithdrawn = false,
}: { projectId?: string; includeWithdrawn?: boolean } = {}): Promise<ExperienceEntry[]> {
  return scopedExperiences(await deviceEntries(), projectId, includeWithdrawn);
}

// A cross-project read shares one device snapshot. Each project still merges rules and
// outcome evidence in isolation, using the same pause and withdrawal rules as its directory.
export async function workspaceExperiences(projectIds: string[], signal: AbortSignal) {
  const [global, versions] = await Promise.all([deviceEntries(), experienceVersions()]);
  const entries = await scopedExperiences(global);
  for (const id of new Set(projectIds)) {
    signal.throwIfAborted();
    if (!versions[visiblePart(id)]) continue;
    const scoped = await scopedExperiences(structuredClone(global), id);
    entries.push(...scoped.filter(e => e.scope === 'project' && e.projectId === id));
  }
  return entries;
}

async function scopedExperiences(global: Working[], projectId?: string, includeWithdrawn = false) {
  if (!projectId)
    return global
      .filter((e) => includeWithdrawn || e.status !== "withdrawn")
      .sort(sortRecent)
      .map(external);
  const { data } = await ledgerFor(visiblePart(projectId));
  const local = materialise(data, projectId),
    combined = [...local];
  for (const item of global) {
    // A combined personal rule retains its original wording. Match the originating
    // project by its published source even when the two texts differ.
    const sharedSources = new Set(item.sources.filter(s => s.aggregated && s.traceId).map(s => s.traceId));
    const same = local.find(e => equal(e.text, item.text) || portableText(e) === item.text ||
      e.sources.some(s => sharedSources.has(s.traceId)));
    if (same) {
      // A device-level manual pause also applies inside its originating project.
      if (item.status !== "active") same.status = item.status;
      for (const source of item.sources)
        if (!same.sources.some((s) => s.traceId === source.traceId)) addSource(same, source);
      same.outcomes.push(...item.outcomes);
      same.merged ||= item.merged;
      applyOutcome(same);
    } else {
      item.outcomes.push(...data.outcomes.filter((o) => o.target === item.id).map(publicEvent));
      applyOutcome(item);
      combined.push(item);
    }
  }
  return combined
    .filter((e) => includeWithdrawn || e.status !== "withdrawn")
    .sort(sortRecent)
    .map(external);
}

function resolveTarget(intent: Intent, entries: ExperienceEntry[]) {
  if (intent.targetId) return entries.find((e) => e.id === intent.targetId);
  const ref = intent.reference?.trim();
  if (!ref || clean(ref).length < 2) return undefined;
  const exact = entries.filter((e) => equal(e.text, ref));
  if (exact.length) return exact.length === 1 ? exact[0] : undefined;
  const needle = clean(ref),
    terms = experienceSearchTerms(ref);
  const matches = entries.filter(
    (e) =>
      clean(e.text).includes(needle) ||
      (terms.length >= 2 && terms.every((t) => experienceSearchTerms(e.text).includes(t))),
  );
  return matches.length === 1 ? matches[0] : undefined;
}

function receipt(part: string, id: string) {
  return JSON.stringify([part, id]);
}
function ensureSource(source: ExperienceSource, text: string) {
  if (
    !source?.id?.trim() ||
    !source.title?.trim() ||
    !["todo", "note", "ai", "task"].includes(source.kind) ||
    !text.trim()
  )
    throw Error("经验缺少原文或来源");
  if (text.length > 24000 || (source.quote?.length ?? 0) > 24000)
    throw Error("请选取较短的经验原文");
}
export async function captureExperience(input: {
  text: string;
  source: ExperienceSource;
  mode: CaptureMode;
  context?: ExperienceContext;
}): Promise<ExperienceReceipt> {
  const { source, mode, context = {} } = input,
    text = input.text.trim();
  ensureSource(source, text);
  if (
    mode === "revision" &&
    (!source.taskId ||
      !source.projectId ||
      !context.evidence?.id.trim() ||
      !context.evidence.quote.trim())
  )
    return { changed: false };
  const intents: Intent[] =
    mode === "instruction" ? classifyExperienceIntent(text, context) : [{ kind: "save", text }];
  let owner = source.projectId,
    storedSource = { ...source, mode, quote: source.quote ?? text };
  const persistent = intents.filter((intent) => intent.kind !== "once");
  if (owner && persistent.length && persistent.every((i) => i.kind === "revise")) {
    const visible = await listExperiences({ projectId: owner, includeWithdrawn: true });
    const targets = persistent.map((intent) => resolveTarget(intent, visible));
    const scopes = new Set(targets.map((target) => target?.scope));
    if (targets.some((target) => !target) || scopes.size !== 1)
      return { changed: false, action: "unresolved" };
    for (const [index, target] of targets.entries()) persistent[index].targetId = target!.id;
    if (scopes.has("device")) {
      if (
        persistent.some((i) => i.change === "replace" && (i.restricted || privateDetails(i.text)))
      )
        return { changed: false, action: "unresolved" };
      // The user addressed an existing device rule from a project. Its control is device-wide;
      // the project quotation and identifiers never enter the device provenance.
      const encoded = new TextEncoder().encode(JSON.stringify([owner, partId(source)]));
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", encoded)), (n) =>
        n.toString(16).padStart(2, "0"),
      ).join("");
      storedSource = {
        id: "control-" + hash,
        kind: source.kind,
        title: "设备经验设置",
        mode,
        quote: "",
        version: source.version,
      };
      owner = undefined;
    }
  }
  const part = visiblePart(owner),
    key = partId(storedSource),
    at = new Date().toISOString(),
    id = crypto.randomUUID();
  const contentSignature =
    owner === source.projectId
      ? text
      : Array.from(
          new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))),
        ).join("-");
  const signature = JSON.stringify([
    mode,
    contentSignature,
    source.version ?? null,
    context.selectedExperienceId ?? null,
    context.evidence?.id ?? null,
  ]);
  const imports = owner ? [] : (await rollups()).base;
  return updatePart<Ledger, ExperienceReceipt>(part, empty, (ledger) => {
    const history = ledger.events.filter((e) => e.key === key);
    const previous = history.at(-1);
    if (previous?.signature === signature)
      return {
        changed: false,
        result: {
          changed: false,
          experienceId: previous.undone ? undefined : previous.ops[0]?.target,
        },
      };
    if (
      source.version !== undefined &&
      history.some((e) => (e.source.version ?? -1) > source.version!)
    )
      return { changed: false, result: { changed: false } };
    const current = materialise(
      { ...ledger, events: ledger.events.filter((e) => e.key !== key) },
      owner,
      imports,
    );
    const ops: Op[] = [];
    let unresolved = false;
    for (const intent of intents) {
      if (intent.kind === "once") continue;
      if (intent.kind === "save") {
        const prior = current.find((e) => e.status !== "withdrawn" && equal(e.text, intent.text));
        const target =
          prior?.id ??
          previous?.ops.find(
            (op) =>
              op.kind === "save" &&
              !current.some((e) => e.id === op.target) &&
              !ops.some((other) => other.target === op.target),
          )?.target ??
          crypto.randomUUID();
        ops.push({
          kind: "save",
          target,
          text: intent.text,
          restricted: !!(
            intent.restricted ||
            context.restricted ||
            restrictedContext(intent.text) ||
            (restrictedContext(text) && intents.length === 1)
          ),
          summary: context.reviewedDeviceSummary?.trim(),
        });
        if (!prior) current.push(newEntry(target, intent.text, at, owner));
      } else {
        const match = resolveTarget(intent, current);
        if (!match || !intent.change) {
          unresolved = true;
          continue;
        }
        ops.push({
          kind: intent.change,
          target: match.id,
          text: intent.change === "replace" ? intent.text : undefined,
          restricted: !!(
            intent.restricted ||
            context.restricted ||
            restrictedContext(intent.text) ||
            (restrictedContext(text) && intents.length === 1)
          ),
        });
      }
    }
    if (!ops.length && (!previous || unresolved))
      return {
        changed: false,
        result: { changed: false, action: unresolved ? "unresolved" : "once" },
      };
    ledger.events.push({
      id,
      key,
      at,
      signature,
      source: storedSource,
      ops,
      evidence: owner === source.projectId ? context.evidence : undefined,
    });
    return {
      changed: true,
      result: {
        changed: !!ops.length,
        experienceId: ops[0]?.target,
        receiptId: ops.length ? receipt(part, id) : undefined,
        action: ops[0]?.kind ?? "once",
      },
    };
  });
}

export async function reviseExperience(input: {
  experienceId: string;
  projectId?: string;
  change: Change;
  text?: string;
  expectedRevision?: string;
}): Promise<ExperienceReceipt> {
  const { experienceId, projectId, change, expectedRevision } = input,
    text = input.text?.trim(),
    part = visiblePart(projectId);
  if (change === "replace" && !text) throw Error("请输入新的经验内容");
  if (
    projectId &&
    !materialise((await ledgerFor(part)).data, projectId).some((e) => e.id === experienceId)
  ) {
    if (change === "replace" && text && privateDetails(text))
      throw Error("含项目专属内容，请在原项目中记录");
    return reviseExperience({ ...input, projectId: undefined });
  }
  const base = projectId ? [] : (await rollups()).base,
    id = crypto.randomUUID(),
    at = new Date().toISOString();
  return updatePart<Ledger, ExperienceReceipt>(part, empty, (ledger) => {
    const entry = materialise(ledger, projectId, base).find((e) => e.id === experienceId);
    if (!entry || (expectedRevision !== undefined && expectedRevision !== entry.revision))
      throw Error("经验已变化，请重新查看");
    if (
      (change === "pause" && entry.status === "paused") ||
      (change === "resume" && entry.status === "active" && !entry.quiet) ||
      (change === "withdraw" && entry.status === "withdrawn") ||
      (change === "replace" && entry.text === text)
    )
      return { changed: false, result: { changed: false } };
    const source: ExperienceSource = {
      id,
      kind: "note",
      title: "经验目录修改",
      projectId,
      quote:
        text ??
        { pause: "暂停提醒", resume: "恢复提醒", withdraw: "撤回经验", replace: "" }[change],
      mode: "instruction",
    };
    ledger.events.push({
      id,
      at,
      key: "edit:" + id,
      signature: id,
      source,
      ops: [{ kind: change, target: experienceId, text }],
    });
    return {
      changed: true,
      result: { changed: true, experienceId, receiptId: receipt(part, id), action: change },
    };
  });
}

export async function undoExperience(receiptId: string): Promise<boolean> {
  let value: unknown;
  try {
    value = JSON.parse(receiptId);
  } catch {
    return false;
  }
  if (
    !Array.isArray(value) ||
    value.length !== 2 ||
    typeof value[0] !== "string" ||
    typeof value[1] !== "string" ||
    (value[0] !== "device" && !value[0].startsWith("p:"))
  )
    return false;
  const [part, id] = value;
  return updatePart(part, empty, (ledger) => {
    const event = ledger.events.find((e) => e.id === id);
    if (
      !event ||
      event.undone ||
      ledger.events.filter((e) => e.key === event.key).at(-1)?.id !== id
    )
      return { changed: false, result: false };
    event.undone = true;
    return { changed: true, result: true };
  });
}

export async function recordExperienceOutcome(input: {
  experienceId: string;
  taskId: string;
  projectId?: string;
  status: OutcomeStatus;
  evidence: Evidence;
  at?: string;
}): Promise<boolean> {
  const { experienceId, taskId, projectId, status, evidence } = input;
  if (
    !taskId.trim() ||
    !evidence?.id?.trim() ||
    !evidence.quote?.trim() ||
    !["success", "recurrence"].includes(status)
  )
    return false;
  const at = input.at ?? new Date().toISOString();
  if (!Number.isFinite(Date.parse(at))) return false;
  if (!(await listExperiences({ projectId })).some((e) => e.id === experienceId)) return false;
  return updatePart(visiblePart(projectId), empty, (ledger) => {
    const previous = ledger.outcomes.find((o) => o.target === experienceId && o.taskId === taskId);
    if (
      previous &&
      ((previous.evidence.id === evidence.id &&
        previous.evidence.quote === evidence.quote &&
        previous.status === status) ||
        Date.parse(previous.at) > Date.parse(at))
    )
      return { changed: false, result: false };
    const event: Observation = {
      target: experienceId,
      taskId,
      status,
      evidence,
      at: new Date(at).toISOString(),
      caseId: previous?.caseId ?? crypto.randomUUID(),
    };
    if (previous) ledger.outcomes[ledger.outcomes.indexOf(previous)] = event;
    else ledger.outcomes.push(event);
    return { changed: true, result: true };
  });
}

/** Accepted revisions can be superseded or invalidated. Retract their evidence only. */
export async function reconcileReviewEvidence(
  projectId: string,
  validEvidenceIds: readonly string[],
) {
  if (!projectId) throw Error("缺少经验所属项目");
  const live = new Set(validEvidenceIds);
  const expired = (e?: Evidence) => !!e?.id.startsWith("accepted-review/") && !live.has(e.id);
  return updatePart(visiblePart(projectId), empty, (ledger) => {
    const events = ledger.events.filter(
      (e) => e.source.mode !== "revision" || !expired(e.evidence),
    );
    const outcomes = ledger.outcomes.filter((o) => !expired(o.evidence));
    const changed =
      events.length !== ledger.events.length || outcomes.length !== ledger.outcomes.length;
    if (changed) {
      ledger.events = events;
      ledger.outcomes = outcomes;
    }
    return { changed, result: changed };
  });
}

export async function syncExperiences({
  force = false,
  now = new Date(),
}: { force?: boolean; now?: Date } = {}) {
  const day = [now.getFullYear(), now.getMonth() + 1, now.getDate()].join("-");
  if (!force && (await ledgerFor("device")).data.lastSyncDay === day) return;
  const versions = await experienceVersions();
  for (const scope of Object.keys(versions).filter((k) => k.startsWith("p:"))) {
    const projectId = scope.slice(2),
      mirror = "s:" + projectId,
      existing = await readPart(mirror);
    if (existing.raw && (JSON.parse(existing.raw) as Rollup).sourceVersion === versions[scope])
      continue;
    const { data, version } = await ledgerFor(scope);
    if (!version) continue;
    if (!(await writeRollup(mirror, existing.version, sharedProjection(data, projectId, version))))
      return;
  }
  await updatePart("device", empty, (data) => {
    const changed = data.lastSyncDay !== day;
    data.lastSyncDay = day;
    return { changed, result: undefined };
  });
}
