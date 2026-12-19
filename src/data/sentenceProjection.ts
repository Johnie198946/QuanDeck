import type { TemplateId } from './sentenceTemplates';

type Fields = Record<string, string>;
export type CardRow = {
  label?: string;
  value?: string;
  unit?: string;
  title?: string;
  action?: string;
  original?: string;
  checked?: string;
  date?: string;
};
export type Projection = { id: TemplateId; fields: Fields; steps: CardRow[] };

// Project only details present in the sentence. Keep relative dates relative,
// never infer a booking, a year, or exchange rates from a partial instruction.
const dateRx =
  /(?<![\d.])(?:(20\d{2})\s*[年./-]\s*)?(\d{1,2})\s*(?:月|[/-]|\.(?=\d{1,2}(?:日|号)))\s*(\d{1,2})(?![\d.%万千元折倍分秒])(?:\s*[日号])?/gu;
const partsRx = /凌晨|早上|早晨|清晨|上午|中午|午后|下午|傍晚|晚上|夜间|夜里|深夜/g;
const atRx = /(?<![\d:])(?:[01]?\d|2[0-3])[:：][0-5]\d(?!\d)|(?:[01]?\d|2[0-3])\s*点(?:半|[0-5]?\d分?)?/g;
const flightRx = /(?<![A-Z0-9])((?:[A-Z][A-Z0-9]|\d[A-Z])\s?\d{1,4})(?![\dA-Z]|\s*(?:年|万|元|日元|人|笔|项|个|份|次|件|美元))/i;
const words = (s: string) =>
  s
    .replace(/[Ａ-Ｚａ-ｚ０-９％]/g, (c) => c.normalize('NFKC'))
    .replace(/[ \t\r]+/g, ' ')
    .trim();
const trim = (s: string) =>
  String(s ?? '')
    .trim()
    .replace(/^[\s:：，,；;、。·]+|[:：。；;，,、\s]+$/g, '');
const split = (s: string) =>
  s
    .split(/[。；;，,\n]+/)
    .map(trim)
    .filter(Boolean);

function dates(t: string) {
  return Array.from(t.matchAll(dateRx)).flatMap((m) => {
    const year = Number(m[1] || 2000),
      month = Number(m[2]),
      day = Number(m[3]);
    if (!month || month > 12 || !day || day > new Date(Date.UTC(year, month, 0)).getUTCDate()) return [];
    const date = [m[1] || '', month, day].join('-');
    return [{ raw: m[0], date, label: (m[1] ? m[1] + ' 年 ' : '') + month + ' 月 ' + day + ' 日', offset: m.index! }];
  });
}
function when(t: string) {
  const hit = dates(t)[0],
    period = t.match(partsRx)?.[0] || '',
    hours = t.match(atRx) || [];
  const relative = t.match(/今天|明天|后天|昨天|(?:下|本|这)?周[一二三四五六日天末]/)?.[0] || '';
  return {
    date: hit?.date || '',
    dateText: hit?.label || relative,
    raw: hit?.raw || relative,
    period,
    hours,
    time: [period, hours[0]].filter(Boolean).join(' '),
  };
}
const compareRx =
  /(-?\d+(?:\.\d+)?)\s*(小时|分钟|秒钟?|天|元|万元|日元|人次|人|次|笔|项|个|%|分|家|件|单|倍|周|份|公里)?\s*(?:分别为|[，, ]*(?:现在|现为|目前|新(?:版|流程)|调整后|优化后)(?:为|是|只需|需要)?|[→➝]|[-=]>|(?:上升|下降|降低|增加|提升|减少|缩短|延长|下调|降|升|增长|减|增|涨|跌|变|改|调整)?(?:至|到|为)|对比|相比|[vV][sS])\s*(-?\d+(?:\.\d+)?)\s*(小时|分钟|秒钟?|天|元|万元|日元|人次|人|次|笔|项|个|%|分|家|件|单|倍|周|份|公里)(?![A-Za-z])/;
function pair(t: string) {
  const m = t.match(compareRx);
  if (!m || (m[2] && m[2] !== m[4])) return null;
  const title = trim(
    t
      .slice(0, m.index)
      .replace(/^.*?[。；\n]/g, '')
      .replace(/^(?:对比|比较|之前|原来)[：: ]*/, '')
      .replace(/(?:从|由|原来|原为|此前|为|原先|之前|原本|原版)\s*$/, ''),
  );
  return { title: title || '数值变化', old: m[1], value: m[3], unit: m[4] };
}
const topics = /(?:交付|进展|跟进|成果|待办|风险|计划|下一步)[：:]/g;
const amounts = (t: string) =>
  Array.from(
    t.matchAll(
      /(?:已验收|验收通过|待复核|待核对|待验收|进行中|已完成|待跟进|待开始|已交付|未完成|已确认|已关闭|延期|未验收)\s*(?:了|有|共|[:：])?\s*\d+\s*(?:项|件|个|笔|条)/g,
    ),
  );
const moneyUnits: Fields = {
  港币: 'HKD',
  港元: 'HKD',
  HK$: 'HKD',
  日元: 'JPY',
  円: 'JPY',
  元: 'CNY',
  人民币: 'CNY',
  美元: 'USD',
  欧元: 'EUR',
};
function bills(t: string) {
  const input = t.replace(/(\d)[,，](?=\d{3}(?!\d))/g, '$1');
  return input
    .replace(/^预算\s*[：:]\s*/, '')
    .split(/[，,。；;\n、]/)
    .flatMap((part) => {
      const m = part
        .trim()
        .match(
          /^(.+?)\s*[:：]?\s*(HK\$|JPY|HKD|CNY|RMB|USD|EUR|人民币|港币|日元|美元|欧元)?\s*(\d+(?:\.\d{1,2})?)\s*(日元|美元|元|港币|港元|人民币|円|欧元|JPY|CNY|HKD|USD|EUR)?$/i,
        );
      if (!m || (!m[2] && !m[4]) || /[0-9\-–~至负−.]$/.test(m[1].trim())) return [];
      const unit = (s: string) => moneyUnits[s.toUpperCase()] || (s.toUpperCase() === 'RMB' ? 'CNY' : s.toUpperCase());
      if (m[2] && m[4] && unit(m[2]) !== unit(m[4])) return [];
      if (!Number.isSafeInteger(Math.round(Number(m[3]) * 100))) return [];
      return [{ label: trim(m[1]), value: m[3], unit: unit(m[2] || m[4]) }];
    });
}
export function inferTemplate(t: string): TemplateId {
  t = words(t);
  if (!t) return 'memo';
  if (/(?:方案|选项)\s*[甲乙一二AB12]/i.test(t) && /(?:[AB12甲乙一二][:：]|对比|还是)/i.test(t)) return 'options';
  if (/^验证清单|^检查清单|^待验证[:：]/.test(t)) return 'verify';
  if (/^(?:后续行动|行动清单|下一步(?:要做)?[:：])/.test(t)) return 'action';
  if (/^(?:待办|提醒我|记得|任务[:：]|帮我安排|请提醒)/.test(t)) return 'todo';
  if (/(?:待决策|需要支持|请决策|需协调)[:：]/.test(t)) return 'support';
  if (amounts(t).length >= 2) return 'accept';
  if ((t.match(topics) || []).length >= 2) return 'digest';
  if (
    /(?:原来|原本|原计划|原先|最初|原定|起初|之前|从)[^。]*?(?:改为|调整为|换成|改成|改到|改住|决定选)/.test(t) &&
    !pair(t)
  )
    return 'change';
  if (/(?:初步判断|假设|依据|结论|推测)[:：]/.test(t)) return 'claim';
  if (/并排比较|并列对比|对照方案/.test(t)) return 'options';
  if (/^(?:[^。\n]{0,20}(?:说|回访|反馈|访谈)[：:,， ]*)?[“「『"]/.test(t) || /^(?:访谈|用户说|客户说|回访原话)/.test(t)) return 'voice';
  if (/(?:计划|进展|回顾|项目|工作|优化|本[周月]|今天).*(?:下一步|明天|后续)[:：]/.test(t)) return 'brief';
  if (pair(t)) return 'measure';
  if (/样本|抽样|统计口径|计时范围|共访谈/.test(t)) return 'sample';
  if (bills(t).length >= 2) return 'cost';
  if (
    /航班|起飞|飞(?:往|抵)/.test(t) ||
    (flightRx.test(t) && (/飞|航空|机票|搭乘|抵达|→/.test(t) ||
      /^(?!AI|IT|UI|UX|ID|OK|IP|HR)(?:[A-Z][A-Z0-9]|\d[A-Z])\d{3,4}$/.test(t.match(flightRx)![1])))
  )
    return 'ticket';
  const ds = dates(t),
    distinct = new Set(ds.map((x) => x.date)).size;
  if (distinct > 1 && /完成|确认|发布|收集|上线|试点|需求|反馈|调研|提交|评审|测试|交付|开发|启动/.test(t))
    return 'milestone';
  if (
    distinct > 1 &&
    /游览|游玩|旅行|打卡|抵达|出游|参观|拍照/.test(t) &&
    !/入住|退房|住宿|住在|酒店|旅馆|评审|开会|会议|客户/.test(t)
  )
    return 'day';
  if ((t.match(partsRx) || []).length >= 2 && distinct <= 1 && !/评审|会议|开会|回访|复盘|讨论|客户/.test(t))
    return 'day';
  if (/(?:→|->|途经|再到|经由|然后到)/.test(t)) return 'route';
  if (/入住|住宿|住在|住.{0,10}(?:酒店|旅馆)|酒店|要住|住一晚|民宿|旅店|温泉旅馆/.test(t)) return 'stay';
  if (/吃(?:饭|午|晚|早|点|一|寿司)|午餐|晚餐|早餐|晚饭|午饭|餐厅|美食|汤豆腐/.test(t)) return 'food';

  if (/拜访|开会|会议|评审|回访|复盘|面试|客户|例会|截止/.test(t))
    return ds.length || when(t).time || when(t).dateText ? 'schedule' : 'memo';
  if (
    /游玩|观光|旅行|游览|出游|打卡|散步|闲逛|赏樱|爬山|抵达|游一游|神社|景区|拍照|拍火车|看雪|泡温泉|去逛|参观/.test(
      t,
    ) ||
    ((ds.length || when(t).time) && /(?:前往|游|看|到|逛|去)/.test(t))
  )
    return 'visit';
  if (ds.length || when(t).dateText || when(t).hours.length) return 'schedule';
  if (/^本周|^今日|^日报|^周报|^月报|^项目回顾/.test(t)) return 'brief';
  return 'memo';
}
function withoutTime(t: string) {
  const { raw, period, hours } = when(t);
  return trim(
    t
      .replace(raw, '')
      .replace(period, '')
      .replace(hours[0] || '', '')
      .replace(/^[，,、:\s]*/, '')
      .replace(/^(?:我(?:们)?(?:想|要|会)?|准备|计划|想|要|先|打算|安排|可以|也许|希望|再|接着|然后|决定|旅行)*/, ''),
  );
}
function visitName(t: string) {
  let line = trim(
    withoutTime(t).replace(/^(?:前往|抵达|到达|去|到|在|逛|游览|游玩|参观|打卡|看看|看看去|到访|飞到)+\s*/, ''),
  );
  const parts = line.match(/^(.+?)(?:去)?(游玩|走走|闲逛|逛逛|赏樱|看日落|游览|看红叶|散步|拍照|打卡|漫步|爬山)$/);
  return {
    title: trim(parts?.[1] || line) || '地点待定',
    action: parts?.[2] || t.match(/观光|游玩|参观|游览|散步|拍照|抵达|赏樱|打卡|逛/)?.[0] || '',
  };
}
function dayPieces(t: string) {
  const marks = dates(t);
  if (new Set(marks.map((e) => e.date)).size > 1) {
    return marks.map((m, i) => {
      const original = trim(t.slice(m.offset, marks[i + 1]?.offset || t.length));
      const h = when(original);
      return { label: [m.label, h.time].filter(Boolean).join(' · '), ...visitName(original), original, date: m.date };
    });
  }
  let pieces = t
    .split(/(?=凌晨|上午|早上|早晨|清晨|中午|午后|下午|傍晚|晚上|夜间|深夜)/)
    .map(trim)
    .filter((k) => k && withoutTime(k));
  if (pieces.length < 2) pieces = split(t);
  return pieces.map((item) => ({ label: when(item).time, ...visitName(item), original: item }));
}
function sections(
  t: string,
  pat = /(?:交付|成果|进展|跟进|风险|计划|待办|下一步|后续|明天|初步判断|假设|结论|待核对|推测|依据|证据|待验证|建议|需要支持|待决策|需协调|请决策|支持)[:：]/g,
) {
  const items: { label: string; value: string }[] = [],
    parts = Array.from(t.matchAll(pat));
  const lead = trim(t.slice(0, parts[0]?.index ?? t.length));
  if (lead) items.push({ label: '', value: lead });
  parts.forEach((m, i) => {
    const value = trim(t.slice(m.index! + m[0].length, parts[i + 1]?.index ?? t.length));
    if (value) items.push({ label: trim(m[0]), value });
  });
  return items;
}
function list(t: string) {
  return t
    .replace(/^(?:验证清单|检查清单|后续行动|行动清单|下一步(?:要做)?|待办(?:清单)?|任务|待验证)[：: ]*/, '')
    .split(/[；;，,、\n]+/)
    .map(trim)
    .filter(Boolean)
    .map((s) => ({
      value: s.replace(/^\s*[-*]?\s*\[[xX ]\]\s*/, ''),
      checked: /^\s*[-*]?\s*\[[xX]\]/.test(s) ? '1' : '0',
    }));
}
function way(t: string) {
  const parts = t
    .replace(/^(?:路线|行程)[：: ]*/, '')
    .replace(/^从/, '')
    .split(/(?:→|->|途经|再到|经由|然后到|出发去|前往|中转|[，,、;；\n]|到(?!达))+/g)
    .map(trim)
    .filter(Boolean);
  return parts.map((s) => ({ value: s.replace(/^(?:再|到|去|在|最后|乘坐) */, '') }));
}
function airport(t: string) {
  const number = t.match(flightRx)?.[1].replace(/ /g, '').toUpperCase() || '';
  const cleaned = t
    .replace(
      /香港航空公司|香港航空|香港快运航空|香港快运|大湾区航空|国泰航空|深圳航空|乐桃航空|全日空|日本航空|中国国航|中国国际航空|东方航空|南方航空|祥鹏航空|春秋航空/g,
      '',
    )
    .replace(flightRx, '')
    .replace(dateRx, '')
    .replace(atRx, '')
    .replace(partsRx, '')
    .replace(
      /(?:乘坐|搭乘|我|航班|客机|飞机|机票|搭|坐|起飞|出发|落地|降落|(?:尚?未|已|暂未)?(?:预订|订票|出票|订|收藏)(?:的)?|直飞|从|至)/g,
      (m) => (m === '直飞' || m === '至' ? '→' : ''),
    );
  let [a, b] = cleaned.replace(/^(?:的)?第[一二三四五六七八九十0-9]+天|(?:^|[，,、；;])\s*(?:按|根据|依照)\s*(?=[，,、；;]|$)/g, '')
    .split(/(?:→|->|飞往|飞抵|飞|抵达|到达|到|，|,|；|;|\n)+/g)
    .map(trim)
    .filter(Boolean);
  if (!b && /^[A-Z]{3}\s+[A-Z]{3}$/i.test(cleaned.trim())) [a, b] = cleaned.trim().split(/\s+/);
  if (!b && /^(?:飞往|飞抵|飞|到达|抵达)/.test(cleaned.trim())) {
    b = a;
    a = '';
  }
  if (!b && !/飞|→|->|抵达|到|出发|起飞/.test(t)) a = '';
  // Prefer a marked endpoint to unrelated clauses earlier in the request.
  const start=t.match(/从\s*([^，,。；;、\n]{1,24}?)\s*(?:出发|起飞|飞往|飞抵|直飞|飞|到|至)/)?.[1];
  const finish=t.match(/(?:飞往|飞抵|抵达|到达|直飞)\s*([^，,。；;、\n]{1,24})/)?.[1];
  if(start)a=trim(start.replace(atRx,''));
  if(finish)b=trim(finish.replace(atRx,'').replace(/(?:落地|降落|出发)$/,''));
  const endpoint=(s?:string)=>s&&s.length<=26&&!/按我|尚未|已收藏|的(?:第|$)|接驳卡|请帮|帮我|的航班|让我|未确认|停留|预订/.test(s)?s:'';
  return {
    number,
    airline:t.match(/香港航空|香港快运|大湾区航空|国泰航空|深圳航空|乐桃航空|全日空|日本航空|中国国航|中国国际航空|东方航空|南方航空|祥鹏航空|春秋航空/)?.[0]||'',
    from: endpoint(a),
    to: endpoint(b),
    depart: when(t).hours[0] || '',
    arrive: when(t).hours[1] || '',
    state: t.match(/尚未预订|尚未出票|未预订|未订票|未出票|未订/)?.[0] || t.match(/已预订|已出票|已订票|已收藏|已订/)?.[0] || '',
  };
}
export function projectSentence(source: string, id: TemplateId = inferTemplate(source)): Projection {
  const text = source.trim(),
    t = words(text);
  const tm = when(t),
    pieces = split(t),
    first = pieces[0] || '',
    tail = pieces.slice(1).join('，');
  const f: Fields = { text };
  let steps: CardRow[] = [];
  const put = (o: Fields) => Object.assign(f, o);
  put({ date: tm.date, dateText: tm.dateText, time: tm.time });
  switch (id) {
    case 'visit': {
      const v = visitName(first);
      put({ ...v, detail: tail });
      break;
    }
    case 'day':
      steps = dayPieces(t);
      if (steps[0]?.date) {
        f.span = String(new Set(steps.map((e) => e.date)).size);
        f.dateText = '每日行程';
      }
      break;
    case 'route':
      steps = way(t);
      break;
    case 'ticket':
      put(airport(t));
      break;
    case 'stay': {
      const nights = t.match(/(\d+|[一二两三四五六七八九十]+)\s*晚/)?.[0] || '';
      const title = trim(
        withoutTime(first)
          .replace(/^(?:入住|在|住(?:在|进)?|选择|订了|住宿|酒店预订)[:： ]*/, '')
          .replace(/的酒店$/, '')
          .replace(/(?:住)?(?:\d+|[一二两三四五六七八九十]+) *晚/, ''),
      );
      put({
        title,
        nights,
        endText: dates(t)[1]?.label || '',
        detail: split(t)
          .slice(1)
          .filter((q) => q.replace(/住|晚|[一二两三四五六七八九十\d\s]/g, ''))
          .join('，'),
      });
      break;
    }
    case 'food': {
      const meal = first.match(/早餐|午餐|晚餐|午饭|晚饭|早饭|下午茶/)?.[0] || '';
      const title = trim(
        withoutTime(first)
          .replace(/^(?:在|去|到|吃)/, '')
          .replace(/(?:吃|用)?(?:早餐|午餐|晚餐|午饭|晚饭|早饭|下午茶)$/, ''),
      );
      put({ title, meal, detail: tail });
      break;
    }
    case 'cost':
      steps = bills(t);
      break;
    case 'measure': {
      const p = pair(t);
      if (p) put(p);
      const sample = t.match(
        /(?:样本|抽查|抽样|共计|共|试点|每周|本周)\s*(?:数量|量)?[:： ]*\d+\s*(?:笔|人|件|次|份|项|单|个)/,
      )?.[0];
      if (sample) f.sample = sample;
      break;
    }
    case 'options':
      steps = sections(t, /(?:方案|选项)\s*[一二三甲乙丙ABC123]\s*[:：]/gi);
      break;
    case 'sample': {
      const m = t.match(/(\d+)\s*(人|笔|家|位|次|份|项|个|组|件|条)/);
      if (m) {
        put({ value: m[1], unit: m[2], detail: trim(t.replace(m[0], '').replace(/^样本[:： ]*/, '')) });
      }
      break;
    }
    case 'voice': {
      const m = t.match(/^(.*?)[“「『"]([\s\S]*?)[”」』"]\s*[。.]?$/);
      if (m) put({ who: trim(m[1]), quote: m[2] });
      else {
        const seg = t.split(/[:：]/);
        put(seg.length > 1 ? { who: trim(seg.shift() || ''), quote: seg.join('：') } : { who: '', quote: t });
      }
      break;
    }
    case 'brief': {
      const lines = sections(t, /(?:下一步|明天|后续)[:：]/g),
        lead = lines.shift()?.value || t;
      const m = lead.match(/^([^:：\n，,。]{1,28})[:：]\s*([\s\S]+)/);
      put({ title: m ? m[1] : '项目回顾', detail: m ? m[2] : lead });
      steps = lines;
      break;
    }
    case 'milestone': {
      const ds = dates(t);
      steps = ds
        .map((m, i) => ({
          date: m.date,
          label: m.label,
          value: trim(t.slice(m.offset + m.raw.length, ds[i + 1]?.offset ?? t.length)),
        }))
        .filter((x) => x.value);
      break;
    }
    case 'change': {
      const m = t.match(
        /^(?:原先考虑|原本|原来|原定|原先|原计划|最初|起初|以前|之前|从)?[：: ]*(.*?)(?:改为|调整为|换成|改成|改到|改住|决定选|→|->)\s*(.+)$/s,
      );
      if (!m) break;
      const left = m[1].split(/(?:因为|考虑到|由于|原因[：:]|为避免)/),
        right = m[2].split(/(?:因为|考虑到|由于|原因[：:])/);
      put({ before: trim(left.shift() || ''), after: trim(right.shift() || '') });
      const reasons = [...left, ...right].join('、');
      steps = trim(reasons)
        .split(/[、；;，,]|以及/)
        .map(trim)
        .filter(Boolean)
        .map((value) => ({ value }));
      break;
    }
    case 'digest':
    case 'claim':
    case 'support':
      steps = sections(t);
      break;
    case 'accept': {
      const total = t.match(/(?:总计|总共|共|总数|合计)\s*[:：]?\s*(\d+)\s*(项|笔|件|个|条)/);
      if (total) f.total = total[1];
      steps = amounts(t).map((m) => ({
        label: m[0].match(/^[^\d\s:：]+/)![0].replace(/[了有共]$/, ''),
        value: m[0].match(/\d+/)![0],
        unit: m[0].slice(-1),
      }));
      break;
    }
    case 'verify':
    case 'action':
    case 'todo':
      steps = list(t);
      break;
    case 'schedule':
      f.title = withoutTime(t).replace(/^(?:之?前|以前|为止)[，,、\s]+/, '');
      break;
  }
  return { id, fields: f, steps };
}

/** Route explicit card creation requests without intercepting travel questions. */
export function asksForCard(input:string){
  const text=words(input);
  if(/(?:不要|无需|不用|不想|不必)[^，。\n]{0,14}(?:成卡|卡片|卡)/.test(text))return false;
  if(/一句话成卡/.test(text))return true;
  const verb=/(?:生成|制作|做|整理成|制成|画|输出|设计|转成|变成|做成|用)(?:为)?\s*(?:一张|一个|个|张)\s*([^，。\n]{0,18}?卡(?:片)?)(?=[，。\n、？！,!? ]|$|来|把|展示|呈现)/g;
  for(const match of text.matchAll(verb)){
    if(!/(?:交通|信用|银行|储蓄|公交|地铁|电话|会员|优惠|购物|礼品|SIM|IC|充值|学生|门禁|打)卡$/i.test(match[1]))return true;
  }
  return /(?:整理|生成|制作|转|做|变|设计)成(?:一张)?(?:[^，。\n]{0,12})卡片/.test(text);
}
