export interface ExperienceIntentContext {
  title?: string;
  previous?: string;
  selectedExperienceId?: string;
}

export interface ExperienceIntent {
  kind: "save" | "once" | "revise";
  text: string;
  reference?: string;
  targetId?: string;
  change?: "replace" | "pause" | "resume" | "withdraw";
  restricted?: boolean;
}

const onceScope =
  /(?:这|本|此次|这一)(?:次|回|单|份|批|轮|场|周|个月|几份|个订单)|今天|今日|明早|明晚|明天|今晚|下周[一二三四五六日天]|下一场|周[一二三四五六日天](?:以[后前]|[上下]午)|到点|this (?:time|batch|week)|today|tomorrow/i;
const habit =
  /以后|今后|往后|从(?:现在|今天|今|这周)起|每次|每回|每逢|次次|凡是|只要|遇到.{1,30}(?:就|都)|碰到.{1,30}(?:就|都)|只(?:在|对|给).{1,35}(?:才|时|提醒)|(?:给|对).{1,16}才|一律|默认|惯例|原则|常规(?:步骤|流程|做法|清单)|习惯|通常我会|我通常|照例|别再漏|always|whenever|every time|by default|from now on/i;
const saveRequest =
  /(?:记|存|留|收)(?:成|作|为|进|入|一条|下.{0,3}当)(?:我的)?经验|帮我记住|[加列写放收]进?(?:到|入)?.{0,9}(?:常用清单|常规清单|检查清单|注意事项|我的流程)|留着.{0,8}(?:下回|以后)|(?:我也?|这条我?)(?:采纳|采用|也照做|也想这么做)|下回也用|remember (?:this|to)|save (?:this|as a rule)/i;
const consult =
  /是不是|(?:我想知道|我想了解|想问|让我知道|请问).{0,12}(?:是否|该不该|怎么|如何)|是否(?:都)?要|(?:为什么|為什麼)|有.{0,4}(?:功能|必要)吗|假如|假设|举例|举个例|(?:要|需要|可以|必须).{0,38}[吗嘛][？?。！!]?$/;
const delegation =
  /(?:能不能|能否|可不可以|可以|麻烦|请).{0,12}(?:帮我|提醒我|替我)|(?:帮我|提醒我|替我).{0,48}(?:好吗|好不好|行吗|可以吗)/;
const reported =
  /(?:同事|主管|导师|别人|对方|客户|他|她|助手|AI|系统|客服|酒店)(?:原话是|说|写[着道]|建议|要求|认为)|(?:原话|原文|举例|例如|假设)(?:是|为|[：:])|抄到|放进纪要|记在进展/i;
const oldRule =
  /(?:之前|刚才|刚记|原来|原先|以前|上次|原有|现有|已有|已存).{0,32}(?:那条|这条|规则|经验|提醒|默认|惯例|偏好)|(?:那条|这条|那项|该条|该项)(?:规则|经验|提醒|惯例|偏好)|(?:原来|原先).{1,40}(?:改成|换成|提前到|延后到)|刚(?:才)?(?:存|记)(?:下|过)?的/;
const previousRule = /经验|规则|惯例|偏好|常规|默认|存(?:过|下|了)|记(?:过|下|了)|提醒条目/;
const ignoreSave =
  /(?:不用|别|不要|不必|无需|不需要|不想)(?:再|帮我)?(?:把.{0,20})?(?:记住|记这条|记下来|[记存留]为经验|[记存]入经验)|(?:以后|今后|下次|后面|下周).{0,3}(?:照旧|照常|还是按原来)|不(?:必|需要)?改(?:规则|原来的)?$/;
const correction =
  /(?:等下|等等|不对|我说错了|我说的是|更正一下|准确地?说|其实只[指是说])[,，：:\s]*/g;
const referenceOnly =
  /^(?:(?:这个|这条|那条|这句|这段|这个办法|选中的这句|第[一二三四五六七八九\d]+条).{0,9})?(?:帮我)?(?:记住|记为经验|存为经验|留作经验|留着|保存|采纳|采用)[了吧。！!]?$/;
const anchorless =
  /(?:都|就)?(?:照|按)(?:这个|那个|刚才|上面|前面|这条|那条|第.{1,3}条).{0,10}(?:做|办|用)|(?:都|照|就)?(?:这样|这么|那样)(?:做|办|用)?|这条我也?(?:采纳|采用)|我也想这么做/;
const restrictedScope =
  /(?:本|该|这个|这位|这家|这次的|当前|此|特定|指定|某个|某位).{0,8}(?:项目|客户|团队|公司|账户)|(?:仅限|专属|项目专用|保密|仅内部|禁止外传)|(?:客户|项目)「[^」]+」/;
const quoted = /[「『“"]([^」』”"\n]+)[」』”"]/g;

const traditionalForms: Record<string, string> = {
  後: "后",
  訂: "订",
  飯: "饭",
  記: "记",
  費: "费",
  幾: "几",
  點: "点",
  時: "时",
  間: "间",
  規: "规",
  經: "经",
  驗: "验",
  這: "这",
  個: "个",
  條: "条",
  為: "为",
  則: "则",
  選: "选",
  請: "请",
  從: "从",
  習: "习",
  慣: "惯",
  複: "复",
  檢: "检",
  查: "查",
  核: "核",
  對: "对",
  說: "说",
  問: "问",
  嗎: "吗",
  會: "会",
  裡: "里",
  過: "过",
  讓: "让",
  僅: "仅",
  銷: "销",
  暫: "暂",
  開: "开",
  關: "关",
  於: "于",
};
const foldForRecognition = (s: string) => s.replace(/[㐀-鿿]/g, (c) => traditionalForms[c] || c);

const tidy = (s: string) => s.trim().replace(/^[\s，,：:；;]+|[\s，,。；;！!]+$/g, "");
const once = (text: string): ExperienceIntent => ({ kind: "once", text });
const stripQuotes = (text: string) => tidy(text).replace(/^[「『“"]|[」』”"]$/g, "");
const captions = (s: string) => [...s.matchAll(quoted)].map((m) => m[1]);
const protectedQuotes = /「[^」]*」|『[^』]*』|“[^”]*”|"[^"]*"/g;

function splitInstructions(text: string): string[] {
  const quotes: string[] = [];
  const masked = text.replace(protectedQuotes, (s) => "\u0001" + (quotes.push(s) - 1) + "\u0002");
  return masked
    .split(
      /[；;。！？!?\n]+(?=\s*\S)|[，,]\s*(?=(?:但|不过|而)?(?:以后|今后|往后|这次|这单|这回|后面照旧|下次照旧|下周照旧|我也(?:采纳|想这么做)))/,
    )
    .map((s) => tidy(s.replace(/\u0001(\d+)\u0002/g, (_, i) => quotes[Number(i)])))
    .filter(Boolean);
}

function referredAction(text: string, previous: string): string | undefined {
  const n = text.match(/第([一二三四五六七八九]|\d+)条/);
  const numbered = [
    ...previous.matchAll(
      /(?:^|[\n；;。])\s*(?:第([一二三四五六七八九\d]+)条[：:、]?|([一二三四五六七八九\d]+)[.、）)])\s*([^\n；;。]+)/g,
    ),
  ];
  if (n && numbered.length) {
    const number = (v: string) => Number(v) || "一二三四五六七八九".indexOf(v) + 1;
    return numbered.find((v) => number(v[1] || v[2]) === number(n[1]))?.[3]?.trim();
  }
  if (n || numbered.length > 1) return;
  const quotes = captions(previous);
  if (quotes.length) return quotes.length === 1 ? tidy(quotes[0]) : undefined;
  const options = splitInstructions(previous);
  if (
    options.length !== 1 ||
    /或者|还是.{1,25}还是|以及|同时|还要|还需|既.{1,25}又|[、；;]/.test(previous)
  )
    return;
  return tidy(options[0]);
}

function cleanReference(s: string): string {
  return stripQuotes(
    s
      .replace(
        /^(?:(?:请|麻烦|帮我|请把|把|将|恢复|重新启用|暂停|停用|撤回|删除|撤销|删掉|之前|原来的?|原先的?|刚才|那条|这条|之前停掉的|停掉的|的)+)/,
        "",
      )
      .replace(
        /(?:的)?(?:那条|这条)?(?:的)?(?:经验|提醒|规则|惯例|偏好)?(?:先停一停|暂停|停了|恢复吧?|撤回|删掉)?[吧了，,\s]*$/,
        "",
      ),
  );
}

function revision(text: string, ctx: ExperienceIntentContext): ExperienceIntent | undefined {
  const selected = ctx.selectedExperienceId;
  const previous = ctx.previous?.trim() || "";
  const explicit =
    oldRule.test(text) ||
    /(?:这条|那条).{0,6}(?:先停|暂停|恢复|撤回|删掉)/.test(text) ||
    /(?:撤销|撤回|删掉).{0,8}(?:记的|这条经验|那条经验)/.test(text);
  const prior =
    /(?:刚才|之前|原来|这条|那条|默认(?:改|换))/.test(text) && previousRule.test(previous);
  const replacing = text.match(
    /(?:改成|改为|改一下[，,：:]?|换成|调整为|收窄到|扩大到|提前到|延后到|改到|更换为)\s*(.+)$/,
  );
  const persistentStop =
    /(?:以后|今后|往后|别再|不要再|不用再).{0,10}(?:提醒|提示)/.test(text) &&
    /(?:别再|不再|不用再?|不要再|别.{0,3}提醒)/.test(text);
  const scopeChange = text.match(/(?:只在|只对|仅限|仅在|只限|不再适用|也包括|例外是).+$/);
  const wrappedOld = captions(text)[0];
  const aboutRule =
    selected ||
    explicit ||
    prior ||
    persistentStop ||
    (wrappedOld && /提醒|经验|规则/.test(wrappedOld));
  if (
    !aboutRule ||
    (/(?:刚才|刚记)(?:的)?那条/.test(text) &&
      previous &&
      !selected &&
      !previousRule.test(previous)) ||
    (onceScope.test(text) && !explicit && !selected && !/(?:从|自)(?:这周|今天)起/.test(text))
  )
    return;
  let change: ExperienceIntent["change"];
  if (/撤回|撤销|删掉|删除/.test(text)) change = "withdraw";
  else if (/恢复|重新启用|按原来提醒/.test(text)) change = "resume";
  else if (/暂停|停用|先停|停了|先不提醒/.test(text) || persistentStop) change = "pause";
  else if (replacing || scopeChange || (explicit && /以后/.test(text))) change = "replace";
  if (!change) return;
  let ref =
    wrappedOld ||
    cleanReference(replacing ? text.slice(0, replacing.index) : text.split(/[，,]/)[0]);
  if (persistentStop) ref = tidy(text.replace(/^.*?(?:提醒|提示)(?:我)?/, "").replace(/了$/, ""));
  if (/^(?:刚记的?|刚才|先|那条|这条|的|提醒|把)?$/.test(ref)) ref = "";
  if (prior && (!ref || /默认(?:改|换)/.test(text))) ref = cleanReference(previous);
  let result = text;
  if (change === "replace") {
    let replacement = stripQuotes(
      replacing?.[1] || scopeChange?.[0] || text.slice(text.lastIndexOf("以后") + 2),
    );
    if (!replacement) return;
    const complete = selected && previous ? previous : ref;
    if (wrappedOld && complete.includes(wrappedOld) && complete !== wrappedOld)
      replacement = complete.replace(wrappedOld, replacement);
    else if (replacing && /^(?:提前到|延后到)/.test(replacing[0]) && /[前后时]/.test(complete))
      replacement += complete.replace(/^.*?[前后时]/, "");
    else if (scopeChange && complete && !replacement.includes(complete))
      replacement = complete + "，" + replacement;
    result = replacement;
  }
  return {
    kind: "revise",
    change,
    text: result,
    ...(ref ? { reference: ref } : {}),
    ...(selected ? { targetId: selected } : {}),
    ...(restrictedScope.test(text + " " + previous) ? { restricted: true } : {}),
  };
}

function classifyPart(text: string, ctx: ExperienceIntentContext): ExperienceIntent {
  const previous = ctx.previous || "";
  if (/^(?:这次|这单|这回|这周|今天).{0,7}(?:别|不用|不想|暂停|先停)/.test(text)) return once(text);
  const direct = saveRequest.test(text) || /(?:我也想这么做|我也照做)/.test(text);
  const contextHabit =
    /(?:我的|个人|常用|常备).{0,10}(?:流程|清单|步骤)|(?:每次|常规|惯例|可复用|长期|以后).{0,32}(?:清单|流程|留意|习惯)|(?:个人|我的).{0,8}(?:原则|惯例|常规清单)/.test(
      (ctx.title || "") + " " + previous,
    );
  const current = text.replace(
    /(?:周[一二三四五六日天]|\d+(?:点|号|日|月|年)|[一二三四五六七八九十]+点|付款|结束|发出)以后/g,
    "指定时间后",
  );
  if (ignoreSave.test(text) || (/(?:取笑|取消笑)/.test(text) && /免费/.test(text)))
    return once(text);
  if (
    (reported.test(text) &&
      !/我(?:也)?(?:采纳|采用|想这么做)|这句.{0,9}(?:留作|存为)经验/.test(text)) ||
    /以前(?:我)?(?:一向|习惯)|原先(?:我)?习惯|过去(?:我)?习惯/.test(text)
  )
    return once(text);
  if ((consult.test(text) || /[?？]\s*$/.test(text)) && !delegation.test(text)) return once(text);
  if (/(?:不想|不用|不要|别|不要再)(?:把|将).{0,20}(?:改成|改为|换成|撤回|暂停|存为)/.test(text))
    return once(text);
  const edit = revision(text, ctx);
  if (edit) return edit;
  if (
    !direct &&
    onceScope.test(current) &&
    !/(?:从|自)(?:现在|这周|今天|今)起|每次|每回/.test(current)
  )
    return once(text);
  // A named next occasion belongs to that occasion, even without an exact calendar date.
  if (/^(?:下次|下回|下一次)/.test(text) && !contextHabit && !habit.test(current) && !direct)
    return once(text);
  // A general condition/action pair can define a routine without the word “以后”.
  const procedure =
    /^[^，,。；;]{2,42}(?:前|时|之前|的时候)[，,]\s*(?:请|都|务必|记得|一定|先)/.test(text) &&
    !/这(?:个|家|张|场|份)|刚才|本场|眼下/.test(text);
  const practice =
    habit.test(current) || direct || procedure || (contextHabit && !reported.test(text));
  if (!practice || /^(?:已经|已(?:经|完成|确认)|上次|据说|假如|举例|例如|比如)/.test(text))
    return once(text);
  let rule = text;
  const referred =
    /都按这个来|像这次一样|(?:提醒我|替我留意)(?:这个|这条)[。！!]?$/.test(text) ||
    anchorless.test(text) ||
    referenceOnly.test(text) ||
    /^(?:以后|往后)(?:每次|都)?提醒我[了吧]?$/.test(text);
  if (referred) {
    const resolved = referredAction(text, previous);
    if (!resolved) return once(text);
    rule = resolved;
  } else if (
    /提前[一二三四五六七八九十几半\d]+(?:天|日|周|小时|分钟)提醒我/.test(text) &&
    !/(?:截止|开始|结束|抵达|完成|交付)[^，,。]{0,10}提前/.test(text)
  ) {
    // A relative reminder has no usable meaning without exactly one reference event.
    if (!previous || /以及|或者|[、和与；;]|同时/.test(previous)) return once(text);
    const subject = previous.match(
      /(?:[\p{Script=Han}a-z\d]{1,12})(?:截止(?:日期|时间|时刻|日)?|开始时间|结束时间|抵达时间|交付日)/iu,
    );
    if (!subject) return once(text);
    rule = text.replace(/提前(?=[一二三四五六七八九十几半\d])/, subject[0] + "前");
  } else if (direct && /[：:]/.test(text) && saveRequest.test(text.split(/[：:]/)[0])) {
    rule = tidy(text.slice(text.search(/[：:]/) + 1));
  }
  if (!rule || !experienceSearchTerms(rule).length) return once(text);
  return {
    kind: "save",
    text: rule,
    ...(restrictedScope.test(rule + " " + text) ? { restricted: true } : {}),
  };
}

/** Only user-authored instructions enter here; selection and evidence-based reviews have separate provenance. */
export function classifyExperienceIntent(
  text: string,
  context: ExperienceIntentContext = {},
): ExperienceIntent[] {
  const corrections = [...text.matchAll(correction)];
  const last = corrections[corrections.length - 1];
  if (last && last.index !== undefined) text = text.slice(last.index + last[0].length);
  const parts = splitInstructions(text);
  // Keep the old subject with the new value in “原来的 A，以后 B”.
  for (let i = 1; i < parts.length; i++) {
    if (
      oldRule.test(parts[i - 1]) &&
      !/(?:改成|换成|提前到|延后到|撤回|暂停|恢复)/.test(parts[i - 1]) &&
      /^(?:以后|今后)/.test(parts[i])
    ) {
      parts.splice(i - 1, 2, parts[i - 1] + "，" + parts[i]);
      i--;
    }
  }
  const result: ExperienceIntent[] = [];
  let previous = context.previous;
  for (const part of parts) {
    // A quoted rule followed by an independent adoption needs both speaker turns.
    const folded = foldForRecognition(part);
    const intent = classifyPart(folded, { ...context, previous });
    if (intent.text === folded) intent.text = part;
    if (
      intent.kind === "once" &&
      ignoreSave.test(part) &&
      /(?:这条|该条|刚才)/.test(part) &&
      result[result.length - 1]?.kind === "save"
    )
      result.pop();
    if (
      !(
        intent.kind === "save" &&
        result.some((r) => r.kind === "save" && equivalentExperienceRule(r.text, intent.text))
      )
    )
      result.push(intent);
    previous = intent.kind === "save" ? intent.text : part;
  }
  return result;
}

// Segmenter's word boundaries preserve the offset of a visible, editable source span.
// Vocabulary bridges add equivalent terms to retrieval; intent classification is independent of them.
type Word = { segment: string; index: number; isWordLike?: boolean };
type WordSegmenter = { segment(input: string): Iterable<Word> };
const Segmenter = (
  Intl as typeof Intl & {
    Segmenter?: new (locale: string, options: { granularity: "word" }) => WordSegmenter;
  }
).Segmenter;
const wordSegmenter = Segmenter && new Segmenter("zh", { granularity: "word" });
const stopWords = new Set(
  "以后 今后 往后 每次 每回 提醒 提示 经验 记得 记住 希望 之前 刚才 原来 刚刚 时候 以后 目前 此次 本次 这次 项目 任务 事项 自己 这个 那个 这条 那条 需要 应该 帮忙 麻烦 一起 一下 一次 准备 能否 计划 尽量 全部 一律 按照 确认 检查 核实 核对 处理 完成 默认 通常 已经 情况 建议 可以 是否 进行 用于 适用 相关 提前 下次 后续 本人 常规 总是 如何 什么 然后 after before when the for and with check please always review".split(
    " ",
  ),
);
const termBridges: readonly (readonly string[])[] = [
  [
    "预订住宿",
    "预订酒店",
    "预订宾馆",
    "预定酒店",
    "订酒店",
    "定酒店",
    "订宾馆",
    "订住宿",
    "订房",
    "預訂飯店",
    "訂房",
    "订民宿",
  ],
  ["住宿", "酒店", "宾馆", "飯店", "旅馆"],
  ["免费取消", "免费退订", "免费退", "无损退订", "免取消费", "不收取消费", "free cancellation"],
  ["截止日期", "截止时间", "截止日", "最后期限", "期限", "最晚日期", "deadline"],
  ["核对", "核实", "检查", "查验"],
  ["散会", "会议结束", "会后"],
  ["收件人", "收信人"],
  ["文件", "文档"],
  ["外发", "对外发送", "发给外部", "对外", "外部"],
  ["内部", "对内"],
  ["元数据", "metadata"],
  ["负责人", "责任人"],
  ["跨站换乘", "不同车站换乘", "换车站", "换站", "跨站"],
  ["早餐", "早饭"],
  ["退款", "退回卡上"],
];
const boundedPhrase = (source: string, token: string, offset: number) => {
  if (!/^[a-z\d]/i.test(token)) return true;
  return (
    !/[a-z\d_]/i.test(source[offset - 1] || "") &&
    !/[a-z\d_]/i.test(source[offset + token.length] || "")
  );
};

interface Term {
  key: string;
  word: string;
  start: number;
}
// Drafts are compared with many rules in succession. Reuse immutable word spans in
// memory, with separate bounds on entries, total spans, and any one cached passage.
const wordCache = new Map<string, Term[]>();
let cachedSpanCount = 0;
function textTerms(raw: string): Term[] {
  const cached = wordCache.get(raw);
  if (cached) return cached;
  const lower = foldForRecognition(raw).toLowerCase();
  const spans: Term[] = [];
  for (const family of termBridges) {
    for (const form of family) {
      let start = lower.indexOf(form);
      while (start >= 0) {
        if (boundedPhrase(lower, form, start) && !stopWords.has(family[0]))
          spans.push({ key: family[0], word: raw.slice(start, start + form.length), start });
        start = lower.indexOf(form, start + form.length);
      }
    }
  }
  const words =
    wordSegmenter?.segment(foldForRecognition(raw)) ??
    [...raw.matchAll(/[\p{Script=Han}]{2,}|[\p{L}\d]+/gu)].map((m) => ({
      segment: m[0],
      index: m.index!,
      isWordLike: true,
    }));
  for (const { segment, index, isWordLike } of words) {
    const key = segment.toLowerCase();
    if (isWordLike && key.length >= 2 && !stopWords.has(key) && !/^\d+$/.test(key))
      spans.push({ key, word: raw.slice(index, index + segment.length), start: index });
  }
  if (raw.length <= 24000 && spans.length <= 5000) {
    wordCache.set(raw, spans);
    cachedSpanCount += spans.length;
    while (wordCache.size > 256 || cachedSpanCount > 16000) {
      const oldest = wordCache.entries().next().value;
      if (!oldest) break;
      wordCache.delete(oldest[0]);
      cachedSpanCount -= oldest[1].length;
    }
  }
  return spans;
}

export function experienceSearchTerms(text: string): string[] {
  return [...new Set(textTerms(text).map((term) => term.key))];
}

function equivalentKey(text: string): string {
  const normalized = foldForRecognition(text.normalize("NFKC"))
    .toLowerCase()
    .replace(/^(?:帮我记住|记为经验|存为经验|以后|今后|往后|每次|每回|麻烦|请)+/g, "")
    .replace(/(?:记得|请)?(?:提醒我|帮我)|请(?=先|检查|核对)|[\p{P}\p{Z}\s]/gu, "");
  // Keep negation, timing, quantities, ownership, and subject intact during deduplication.
  return normalized
    .replace(/预订住宿|预定酒店|预订酒店|订住宿|订饭店/g, "订酒店")
    .replace(/核实|查验|检查/g, "核对")
    .replace(/免费退订/g, "免费取消")
    .replace(/截止日期|最后期限/g, "截止日");
}

export function equivalentExperienceRule(a: string, b: string): boolean {
  const key = equivalentKey(a);
  return !!key && key === equivalentKey(b);
}

function conditions(rule: string): { trigger: string; action: string } {
  const cleaned = foldForRecognition(rule).replace(
    /^(?:以后|今后|往后|每次|每回|凡是|只要|当|只在|仅在)+/,
    "",
  );
  const clause = cleaned.match(
    /^(.{1,65}?)(?:之前|之后|以前|前|后|时|的时候|就|[，,：:])\s*[，,：:]?\s*(.+)$/,
  );
  return clause ? { trigger: clause[1], action: clause[2] } : { trigger: "", action: cleaned };
}

const completed =
  /已(?:经|核|查|验|确认|处理|完成|检查|填写|注明|复核|登记|补|标)|确认过|查过|看过|检查过|核对过|核过|处理好|已办|完成了|已经落实|\b(?:verified|completed|checked)\b/i;
const pending =
  /已(?:经)?[^。；，,]{0,12}(?:询问|在问|咨询|正在|申请|等待)|还没|尚未|尚待|待(?:核|查|确认|回复)|没(?:有)?(?:查|看|确认|核)|未(?:能|经|查|核|确认|完成)|没找到|未找到|无法确认|没法确认|仍需|仍未/;
const irrelevant =
  /不(?:再)?(?:需要|适用)|不用(?:再)?(?:查|看|核|提醒|确认|检查)|无需|先别提醒|这(?:次|单)别提醒|不适用于/;
const counterTerms: readonly [RegExp, RegExp][] = [
  [
    /免费取消|免费退|取消费|免费退订|无损退/,
    /不可退|不支持免费取消|无法免费取消|non-refundable|(?:订单|那笔|预订|订单已)?已经取消|退款到账|押金.{0,8}(?:退|到账)|退房时间|几点退房|到店付款/i,
  ],
  [/对外|外部|外发/, /内部(?:流转|传阅|培训|使用|评审)|仅供内部|只在内部|对内/],
  [/内部|对内/, /对外|外部|外发/],
];
const exclusiveFocus = /只(?:看|想|问|处理|关注)|仅(?:看|关注|处理)/;

function overlapping(spans: Term[], keys: Set<string>): Term[] {
  return spans.filter((span) => keys.has(span.key));
}

function evidenceFor(
  action: string,
  actionKeys: Set<string>,
  triggerKeys: Set<string>,
  body: string,
): boolean {
  const objectTerms = textTerms(action).filter((term) => !triggerKeys.has(term.key));
  // The attribute at the end distinguishes e.g. confirming a link from confirming its permissions.
  const last = objectTerms.sort(
    (a, b) => b.start + b.word.length - (a.start + a.word.length) || b.word.length - a.word.length,
  )[0];
  const attribute = /截止(?:日期|时间|日)|最后期限|最晚.+(?:点|日|天)/.test(action)
    ? "截止日期"
    : last?.key;

  return body.split(/[。；;！？!?\n]/).some((sentence) => {
    // A different checked item in the same note cannot complete the rule's action.
    for (const clause of sentence.split(/[，,]|但是|不过|然而|而且|同时|并且/)) {
      if (pending.test(clause)) continue;
      const matches = overlapping(textTerms(clause), actionKeys);
      if (!matches.length) continue;
      const hasSubject = matches.some((term) => !triggerKeys.has(term.key));
      if (
        hasSubject &&
        (!attribute || matches.some((term) => term.key === attribute)) &&
        (completed.test(clause) || irrelevant.test(clause))
      )
        return true;
    }
    return false;
  });
}

// A saved passage may be a useful index entry without telling the user to do anything.
// A scene assigned by the library never turns such a label into an instruction.
function hasActionableAdvice(rule: string): boolean {
  const text = foldForRecognition(tidy(rule));
  if (text.length <= 2) return false;
  if (
    /[^，,。]{1,40}(?:之前|之后|前|后|的时候|时(?!间|刻|限|区|段|长|效|机))[，,：: ]*(?:都|先|再|应|要)?[\p{L}\d]{2,}/u.test(
      text,
    )
  )
    return true;
  return (
    /(?:先|应当|需要|务必|必须|应先|尽量|别忘|不要|避免|优先|总是|一律|默认|记得|请|保持|比较|核对|核实|核验|检查|复核|确认|复查|标记|复测|留存|保存|记录|登记|附上|标明|保留|注明|选择|发送|提交|填写|计算|统一|提醒|复盘|验证|补齐|问清|查清|验收)[\p{L}\d]/u.test(
      text,
    ) ||
    /\b(?:before|after|when|always|verify|check|record|include|avoid|prefer|use|compare|confirm)\s+\w/i.test(
      text,
    )
  );
}

function matchPassage(
  text: string,
  entry: string | { text: string; scene?: string },
  context: { title?: string; body?: string } = {},
): { anchor: string; start: number } | undefined {
  const rule = typeof entry === "string" ? entry : entry.text;
  if (!text.trim() || !hasActionableAdvice(rule)) return;
  const scene =
    typeof entry === "string" || /^(?:全部|通用|其他|未分类)$/.test(entry.scene || "")
      ? ""
      : entry.scene || "";
  const { trigger, action } = conditions(rule);
  const triggerKeys = new Set(experienceSearchTerms(trigger));
  const actionKeys = new Set(experienceSearchTerms(action));
  const bodySpans = textTerms(text);
  const bodyAndTitle = [context.title, text, context.body].filter(Boolean).join(" ");
  const contextKeys = new Set(experienceSearchTerms(bodyAndTitle));
  const triggerMatches = overlapping(bodySpans, triggerKeys);
  const actionMatches = overlapping(bodySpans, actionKeys);
  if (
    counterTerms.some(([condition, against]) => condition.test(rule) && against.test(bodyAndTitle))
  )
    return;
  if (evidenceFor(action, actionKeys, triggerKeys, bodyAndTitle)) return;
  const focus = bodyAndTitle.match(/(?:只(?:看|想|问|处理|关注)|仅(?:看|关注|处理))([^。；;\n]+)/);
  if (
    focus &&
    exclusiveFocus.test(bodyAndTitle) &&
    !overlapping(textTerms(focus[1]), actionKeys).length
  )
    return;
  const transfer = /换站|跨站|换车站|两站.{0,6}接驳/.test(rule);
  const stationPair = transfer && stationTransfer(text);
  const triggerInContext = !!stationPair || [...triggerKeys].some((t) => contextKeys.has(t));
  const specificConditions =
    trigger.match(/(?:对外|外部|外发|对内|内部|本项目|这位客户|该客户)/g) || [];
  // In an explicit conditional, shared nouns alone are insufficient (high vs low pressure, etc.).
  if (/^(?:以后|今后|每次|往后|凡是)*(?:只在|仅在|只要|仅当|如果|只对)/.test(rule)) {
    const qualifiers = [...(wordSegmenter?.segment(trigger) || [])].filter(
      (w) => w.isWordLike && w.segment.length > 1 && !stopWords.has(w.segment),
    );
    if (qualifiers.some((w) => !experienceSearchTerms(w.segment).some((t) => contextKeys.has(t))))
      return;
  }
  if (
    specificConditions.some((term) => !experienceSearchTerms(term).some((t) => contextKeys.has(t)))
  )
    return;
  if (triggerKeys.size && !triggerInContext && !actionMatches.some((t) => t.word.length >= 3))
    return;
  const sceneMatches = overlapping(bodySpans, new Set(experienceSearchTerms(scene)));
  if (!triggerKeys.size && !actionMatches.length && !sceneMatches.length) return;
  const candidates = [
    ...triggerMatches,
    ...actionMatches,
    ...(!triggerKeys.size ? sceneMatches : []),
  ];
  if (stationPair) return stationPair;
  const best = candidates.sort((a, b) => b.word.length - a.word.length || a.start - b.start)[0];
  if (best) return { anchor: best.word, start: best.start };
}

function stationTransfer(text: string): { anchor: string; start: number } | undefined {
  const pair = text.match(
    /([\p{Script=Han}A-Za-z]{1,14}站)\s*(?:转到|换到|前往|换乘至|到|至|→|➡)\s*([\p{Script=Han}A-Za-z]{1,14}站)/u,
  );
  if (!pair || pair.index === undefined) return;
  const departure = pair[1].replace(/^.*(?:从|第一段|第二段|第三段)/, "");
  if (!departure || departure === pair[2]) return;
  return {
    anchor: pair[0].slice(pair[1].length - departure.length),
    start: pair.index + pair[1].length - departure.length,
  };
}

/** Split only at real scope changes. A follow-up sentence can close the preceding decision. */
export function matchExperienceHint(
  text: string,
  entry: string | { text: string; scene?: string },
  context: { title?: string; body?: string } = {},
): { anchor: string; start: number } | undefined {
  const rule = typeof entry === "string" ? entry : entry.text;
  if (!text.trim() || !hasActionableAdvice(rule)) return;
  const { trigger, action } = conditions(rule);
  const triggerKeys = new Set(experienceSearchTerms(trigger));
  const actionKeys = new Set(experienceSearchTerms(action));
  const transfer = /换站|跨站|换车站|两站.{0,6}接驳/.test(rule);

  const mentionsTrigger = (part: string) =>
    overlapping(textTerms(part), triggerKeys).length > 0 || !!(transfer && stationTransfer(part));
  const excluded = (part: string) =>
    counterTerms.some(([when, no]) => when.test(rule) && no.test(part)) ||
    (transfer &&
      /同站(?:出发|换乘|中转)|直达|(?:不用|无需|不必|不需要)换(?:车)?站|(?:只|仅)(?:订|看)酒店/.test(
        part,
      ) &&
      !/(?:改[成为]|改[为成]了?|现在要)(?:跨站|换站)/.test(part));
  const reserved = (part: string) =>
    transfer &&
    /接驳|两站间|换站/.test(part) &&
    !pending.test(part) &&
    /(?:已(?:经)?(?:单列|安排|预留|留出|计入|列入|补入)|(?:预留|留出)了?\s*[\d一二三四五六七八九十半]+\s*(?:小时|分钟))/.test(
      part,
    );
  const decided = (part: string) =>
    excluded(part) || reserved(part) || evidenceFor(action, actionKeys, triggerKeys, part);

  // The title is a fallback. It must not resurrect a badge already settled in a concrete passage.
  if (
    context.body &&
    (decided(context.body) ||
      mentionsTrigger(context.body) ||
      (overlapping(textTerms(context.body), actionKeys).length && pending.test(context.body)))
  )
    return;

  const groups: { start: number; end: number; hasTrigger: boolean; route?: string }[] = [];
  const clauses = [...text.matchAll(/[^。；;！？!?\n]+/g)];
  for (const clause of clauses) {
    let start = clause.index!;
    // Two legs can also be distinct in the same sentence (“…, 另一段…”).
    for (const part of clause[0].split(
      /(?<=[，,])(?=(?:另一|新增|接下来(?:另)?一|第[一二三四五六七八九十\d]+(?:段|天|项|笔|批)))/,
    )) {
      const previous = groups[groups.length - 1],
        triggerHere = mentionsTrigger(part);
      const other = /^\s*(?:另|新增|第[一二三四五六七八九十\d]+(?:段|天|项|笔|批))/.test(part);
      const route = transfer ? stationTransfer(part)?.anchor : undefined;
      const isDifferentRoute = route && previous?.route && route !== previous.route;
      if (
        !previous ||
        isDifferentRoute ||
        (other && decided(part)) ||
        (triggerHere && (!previous.hasTrigger || other || !decided(part)))
      ) {
        groups.push({ start, end: start + part.length, hasTrigger: triggerHere, route });
      } else {
        previous.end = start + part.length;
        previous.hasTrigger ||= triggerHere;
        previous.route ||= route;
      }
      start += part.length;
    }
  }
  let concrete = false;
  for (const group of groups) {
    const part = text.slice(group.start, group.end);
    if (decided(part)) {
      concrete = true;
      continue;
    }
    if (group.hasTrigger || overlapping(textTerms(part), actionKeys).length) concrete = true;
    const hit = matchPassage(part, entry, { title: context.title });
    if (hit) return { anchor: hit.anchor, start: group.start + hit.start };
  }
  if (!concrete && transfer) {
    const broad = text.match(
      /(?:安排|规划|计划|准备|整理|起草|排).{0,14}?(?:行程|出行计划|交通方案)/,
    );
    if (broad && broad.index !== undefined) return { anchor: broad[0], start: broad.index };
  }
}
