import type {BriefScope, Claim, Insight} from './reportBrief';
import {factTime, weeklyKind} from './reportReview';
import type {ReportFact} from './workReport';

const states = ['decided', 'suggested', 'pending', 'revised'] as const;
type State = typeof states[number];
export const shiftLabels = {decided:'已决定', suggested:'建议', pending:'待核对', revised:'最新调整'} as const;
type Point = {text: string; quote: string; ref: number};
export type Shift<T = Point> = {
  topic: string; status: State; before: T; after: T; reasons: T[]; effects: T[];
};

export function archivedChoices(claims: Claim[]) {
  const factors = claims.filter(claim => claim.kind === 'change').slice(0, 4);
  const result = claims.find(claim => claim.kind === 'result');
  return result && factors.length >= 2 ? [...factors, result] : [];
}

const string = {type: 'string'};
const point = {type:'object', additionalProperties:false, required:['text', 'quote', 'ref'],
  properties:{text:string, quote:string, ref:{type:'integer'}}};
const fields = {
  topic:string, status:{type:'string', enum:states}, before:point, after:point,
  reasons:{type:'array', items:point}, effects:{type:'array', items:point},
};
export const shiftSchema = {type:'array', items:{type:'object', additionalProperties:false, required:Object.keys(fields), properties:fields}};
export const shiftInstructions = [
  '另用 shifts 写本周实际改变的思路和需求。每项只讲同一项目的一个具体取舍，topic 是 2 至 10 字的议题。同一项目不同议题分开，每个议题只保留最新取舍。总共最多 6 个。没有前后对照就返回空数组。',
  'before 写先前的想法、备选或建议，after 写后来怎么改，两端都要有依据。可以来自同一条明确说明前后的记录。不要把不同任务、单纯进展或同时存在的两个选项连成变化。',
  'status 取 decided 表示本人明确决定，suggested 表示最新建议，pending 表示仍待核对，revised 表示其余明确修订。撤回或建议不能标为本人决定。',
  'reasons 只写记录明确说明影响这个取舍的原因，最多 3 条，引用需含原因或限制。只有时间先后、没有原因时给 []，不推测动机。effects 仅写一项已记录的后续影响或待办，没有则给 []。',
  '每个节点用 text 归纳成短语，沿用原文的具体名称、限制和否定词。前后各不超过 16 字，省略“已决定”“建议”等状态前缀，原因各不超过 10 字。ref 用单条依据编号，quote 逐字摘录该编号 detail 中支持短语的连续原文，含决定、建议或因果词等关键上下文，最多 100 字。不要把 quote 写成概述。',
].join('');

const compact = (text: string) => text.replace(/[\s，。、：；,.!！?？“”「」]/g, '').toLowerCase();
// Ignore boilerplate like “决定改用” when matching a summary with its verbatim citation.
function fieldsMatch(text: string, quote: string) {
  const label = compact(text).replace(/已决定|决定|改用|改为|改成|建议|之前|原先|原来|考虑到|因为|选用|选择|确定|确认了/g, '');
  const evidence = compact(quote);
  if (label.length < 2) return evidence.includes(compact(text));
  if (evidence.includes(label)) return true;
  const covered = new Set<number>();
  for (let i = 1; i < label.length; i++) {
    if (evidence.includes(label.slice(i - 1, i + 1))) covered.add(i - 1).add(i);
  }
  return covered.size >= label.length * .75;
}
const pending = /待定|尚未|暂未|还没|未定|(?:未|待|还需|仍需)(?:确认|决定|核对|核实|验收|选定|预订|付款)|受阻|未通过/;
const chosen = /我(?:选择|选了|改选)|已(?:经)?(?:选|确认|决定|确定|改用|敲定|采纳)|确认(?:了|使用|改|采用)|决定|确定(?:了|使用|改|采用)|选定|选了|改选|最终(?:用|选择|定)|明确采用|拍板/;
const advice = /建议|推荐|不妨|可以考虑|最好|优先考虑/;
const cause = /因为|由于|考虑到|鉴于|基于|所以|因此|为(?:了|方便|避免|满足|保证)|方便|避免|受限|限制|导致|需要|必须|无法|只能|受阻|以便|不便|不够|太远|超出|不足|影响|担心|原因|出于|赶不上|不支持|不符合|不允许/;
const contrast = /原本|原先|原来|起初|之前|此前|最初|原 |改为|改成|改用|换成|改选|改到|转为|转向|取代|替代|变为|变成|调整为|调整到|不再|取消|放弃|从.+到/;
const detached = (row: ReportFact) => row.discarded || row.manual || weeklyKind(row) === 'withdrawn';

// The citation is local to a point. The group/topic is the complete unit of validation, never an array position.
export function readShifts(scope: BriefScope, raw: unknown, safe: (item: Insight) => boolean): Shift[] {
  if (scope.input.period !== 'week' || !Array.isArray(raw) || raw.length > 12) return [];
  const shifts: Shift[] = [];
  const source = (p: Point) => scope.input.sources[p.ref - 1];
  const row = (p: Point) => scope.rows[p.ref - 1];
  const clean = (value: unknown, length: number): value is string => typeof value === 'string' &&
    value.trim().length >= 2 && value.length <= length && !/[<>\r\n]|\*\*|…|\.\.\./.test(value);
  for (const item of raw) {
    if (!item || !clean(item.topic, 16) || !states.includes(item.status) ||
        !Array.isArray(item.reasons) || !Array.isArray(item.effects)) continue;
    const topic = item.topic.trim();
    function check(p: Point, limit: number): Point | undefined {
      if (!p || !clean(p.text, limit) || !clean(p.quote, 150) || !Number.isSafeInteger(p.ref) ||
          !row(p) || !source(p)?.detail.includes(p.quote.trim()) || !fieldsMatch(p.text, p.quote) ||
          !safe({kind:'change', title:topic, text:p.text, refs:[p.ref], tone:'blue', highlight:''})) return;
      return {ref:p.ref, quote:p.quote.trim(), text:p.text.trim().replace(/[。；]+$/, '')};
    }
    const before = check(item.before, 24), after = check(item.after, 24);
    if (!before || !after || !row(after).project || row(before).project !== row(after).project ||
        compact(before.text) === compact(after.text) || detached(row(after)) || factTime(row(before)) > factTime(row(after))) continue;
    const record = source(after);
    if (before.ref === after.ref && !contrast.test(record.detail)) continue;
    if (source(before).task !== record.task && !(contrast.test(record.detail) && fieldsMatch(before.text, record.detail))) continue;
    if (shifts.some(shift => row(shift.after).project === row(after).project && compact(shift.topic) === compact(topic))) continue;
    const proposed = advice.test(after.quote) && !/已选|已决定|已采纳/.test(after.quote);
    const explicit = record.event === '确认决定' || chosen.test(after.quote);
    let status: State = item.status;
    if (pending.test(after.text) || /未(?:决定|确定|确认|选定)|尚待确认|没有决定|仍在考虑|待定|还没决定|待决定|待选定/.test(after.quote)) status = 'pending';
    else if (proposed) status = 'suggested';
    else if (status === 'decided' && !explicit) status = 'revised';
    const reasons: Point[] = [], effects: Point[] = [];
    for (const point of item.reasons.slice(0, 12)) {
      const reason = check(point, 16);
      if (!reason || row(reason).project !== row(after).project || detached(row(reason)) ||
          (source(reason).task !== record.task && source(reason).task !== source(before).task && !fieldsMatch(reason.text, after.quote)) ||
          !cause.test(reason.quote) || [before, after, ...reasons].some(p => compact(p.text) === compact(reason.text))) continue;
      reasons.push(reason);
      if (reasons.length === 3) break;
    }
    for (const point of item.effects.slice(0, 3)) {
      const impact = check(point, 38);
      if (impact && row(impact).project === row(after).project && factTime(row(impact)) >= factTime(row(after)) &&
          (source(impact).task === record.task || source(impact).task === source(before).task || fieldsMatch(impact.text, record.detail)) &&
          ![before, after, ...reasons].some(p => compact(p.text) === compact(impact.text))) {
        effects.push(impact);
        break;
      }
    }
    shifts.push({topic, status, before, after, reasons, effects});
    if (shifts.length === 6) break;
  }
  return shifts;
}

export function bindShift(scope: BriefScope, shift: Shift): Shift<Claim> {
  function claim(p: Point, label: string, tone: Insight['tone'], kind: Insight['kind'] = 'change'): Claim {
    return {kind, title:shift.topic + ' · ' + label, text:p.text, quote:p.quote, highlight:'', tone, refs:[p.ref], rows:[scope.rows[p.ref - 1]]};
  }
  const {topic, status, before, after, reasons, effects} = shift;
  return {topic, status, before:claim(before,'原先考虑','blue'),
    after:claim(after, shiftLabels[status], status === 'decided' ? 'jade' : status === 'pending' ? 'amber' : 'blue', 'result'),
    reasons:reasons.map(p => claim(p, '考虑因素', pending.test(p.text) ? 'amber' : chosen.test(p.text) ? 'jade' : 'blue')),
    effects:effects.map(p => claim(p, '后续变化', pending.test(p.text) ? 'amber' : 'blue'))};
}
