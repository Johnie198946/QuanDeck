import type { InspirationBoard } from './inspirationCanvas';
import type { KnowledgeNote } from './knowledgeNotes';

export const methodToolLabels = {
  'google-search': 'Google 搜索', 'google-transit': 'Google 地图 · 公共交通', custom: '自定义方法',
} as const;
export type MethodTool = keyof typeof methodToolLabels;
export interface CanvasFilterItem { name: string; facts: string[]; source?: string; fields?: Record<string,string|number|boolean> }
export interface CanvasFilterSummary {
  total: number;
  matched: number;
  unknown: number;
  conditions: string[];
  items: CanvasFilterItem[];
  pendingItems?: CanvasFilterItem[];
}
export interface CanvasMethodResult {
  text: string;
  sources: string[];
  at: string;
  by: 'agent' | 'manual' | 'workflow';
  status?: 'complete' | 'partial' | 'empty' | 'blocked';
  filtered?: CanvasFilterSummary;
  hotelEvidence?: Array<{platform:'booking'|'agoda'|'trip'; url?:string; title?:string; verdict?:'matched'|'excluded'|'unknown'; status:'read'|'unavailable'|'unconfirmed'; onsen?:string; breakfast?:string; price?:string; reason?:string}>;
  inputId?: string;
}
export interface HotelCheck {
  name: string;
  maxNightlyCny?: number;
  urls?: Partial<Record<'booking' | 'agoda' | 'trip', string>>;
  stay?: {checkIn: string; checkOut: string; adults: number; rooms: number};
}
export function isHotelCheck(value: unknown): value is HotelCheck {
  if (!value || typeof value !== 'object') return false;
  const {name, urls, stay, maxNightlyCny} = value as HotelCheck;
  if (typeof name !== 'string' || !name.trim() || name.length > 240) return false;
  if (maxNightlyCny !== undefined && (typeof maxNightlyCny !== 'number' || !Number.isFinite(maxNightlyCny) || maxNightlyCny < 0)) return false;
  if (urls !== undefined && (!urls || typeof urls !== 'object' || Array.isArray(urls) || !Object.entries(urls).every(([platform, raw]) => {
    if (!['booking','agoda','trip'].includes(platform) || typeof raw !== 'string' || raw.length > 2000) return false;
    try {
      const u = new URL(raw);
      return u.protocol === 'https:' && !u.username && !u.password && !u.port && (u.hostname === platform+'.com' || u.hostname.endsWith('.'+platform+'.com'));
    } catch { return false; }
  }))) return false;
  if (stay === undefined) return true;
  function date(day: unknown) {
    if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(day)) return false;
    const utc = Date.parse(day);
    return Number.isFinite(utc) && new Date(utc).toISOString().startsWith(day+'T');
  }
  return !!stay && date(stay.checkIn) && date(stay.checkOut) && stay.checkOut > stay.checkIn &&
    Number.isSafeInteger(stay.adults) && stay.adults > 0 && Number.isSafeInteger(stay.rooms) && stay.rooms > 0;
}
export interface CanvasMethod {
  hotelCheck?: HotelCheck;
  tool: MethodTool; query: string; origin: string; destination: string; output: string;
  steps?: string[];
  result?: CanvasMethodResult;
}
export const emptyCanvasMethod = (tool: MethodTool = 'google-search'): CanvasMethod =>
  ({tool, query:'', origin:'', destination:'', output:''});

export const MAX_METHOD_STEPS = 80;

export function methodSteps(method: CanvasMethod): string[] {
  return method.steps ?? (method.query ? [method.query] : ['']);
}

export function methodSourceUrl(raw: string) {
  try {
    const url = new URL(raw);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}
export function isCanvasMethod(value: unknown): value is CanvasMethod {
  if (!value || typeof value !== 'object') return false;
  const row = value as CanvasMethod;
  const text = (s: unknown, max: number) => typeof s === 'string' && s.length <= max;
  if (!Object.prototype.hasOwnProperty.call(methodToolLabels, row.tool) || !text(row.query,2000) || !text(row.origin,500) ||
      !text(row.destination,500) || !text(row.output,2000)) return false;
  if (row.hotelCheck !== undefined && (row.tool !== 'custom' || !isHotelCheck(row.hotelCheck))) return false;
  if (row.steps !== undefined && (!Array.isArray(row.steps) || row.steps.length > MAX_METHOD_STEPS ||
      row.steps.some(step => !text(step,2000)))) return false;
  return row.result === undefined || isCanvasMethodResult(row.result);
}
export function isCanvasMethodResult(value:unknown): value is CanvasMethodResult {
  if (!value || typeof value !== 'object') return false;
  const result = value as CanvasMethodResult;
  if (result.hotelEvidence !== undefined && (!Array.isArray(result.hotelEvidence) || result.hotelEvidence.length > 3 ||
      !result.hotelEvidence.every(e => e && ['booking','agoda','trip'].includes(e.platform) && ['read','unavailable','unconfirmed'].includes(e.status) &&
        (!e.verdict || ['matched','excluded','unknown'].includes(e.verdict)) && (e.url === undefined || !!methodSourceUrl(e.url)) && [e.title,e.onsen,e.breakfast,e.price,e.reason].every(v => v === undefined || typeof v === 'string')))) return false;
  const summary = result.filtered;
  if (summary !== undefined && (!summary || ![summary.total, summary.matched, summary.unknown].every(n => Number.isSafeInteger(n) && n >= 0) ||
    summary.matched + summary.unknown > summary.total || !Array.isArray(summary.conditions) || !summary.conditions.every(s => typeof s === 'string') ||
    !Array.isArray(summary.items) || summary.items.length > summary.matched ||
    (summary.pendingItems !== undefined && (!Array.isArray(summary.pendingItems) || summary.pendingItems.length>summary.unknown)) ||
    ![...summary.items,...(summary.pendingItems || [])].every(item => item && typeof item.name === 'string' && Array.isArray(item.facts) && item.facts.every(s => typeof s === 'string') &&
      (item.source === undefined || typeof item.source === 'string')))) return false;
  return ['agent','manual','workflow'].includes(result.by) &&
    (result.status === undefined || ['complete','partial','empty','blocked'].includes(result.status)) &&
    (result.inputId === undefined || typeof result.inputId === 'string') &&
    typeof result.text === 'string' && result.text.length <= 10000 && !!result.text.trim() &&
    typeof result.at === 'string' && Number.isFinite(Date.parse(result.at)) &&
    Array.isArray(result.sources) && result.sources.length <= 20 &&
    result.sources.every(url => typeof url === 'string' && url.length <= 4096 &&
      (!!methodSourceUrl(url) || /^node:[\w.-]{1,256}$/u.test(url)));
}
export function methodLookupUrl(method: CanvasMethod) {
  if (method.tool === 'google-search' && method.query.trim()) {
    const url = new URL('https://www.google.com/search');
    url.searchParams.set('q',method.query.trim());
    return url.href;
  }
  if (method.tool === 'google-transit' && method.origin.trim() && method.destination.trim()) {
    const url = new URL('https://www.google.com/maps/dir/');
    url.search = new URLSearchParams({api:'1', origin:method.origin.trim(), destination:method.destination.trim(),travelmode:'transit'}).toString();
    return url.href;
  }
  return undefined;
}
export function canvasMethodLines(method: CanvasMethod) {
  return ['执行方法：'+methodToolLabels[method.tool],
    ...(method.tool === 'custom' ? methodSteps(method).map((step,i) => step && (i+1)+'. '+step) : []),
    method.tool === 'google-search' && method.query && '查询：'+method.query,
    methodLookupUrl(method), method.output && '需要取得：'+method.output,
    method.result && (method.result.by==='agent'?'Agent 结果':'人工记录')+'（'+method.result.at+'）：'+method.result.text,
    ...(method.result?.sources ?? []),
  ].filter((v):v is string => typeof v === 'string' && !!v);
}

function urlsIn(body:string) {
  const urls=body.match(/https?:\/\/[^\s<>"'()\[\]，。；、）]+/gu)??[];
  return urls.map(url=>methodSourceUrl(url.replace(/[.,;!?]+$/u,''))).filter(Boolean);
}

/** Only explicit incoming edges supply context. An edge's label and detail define the requested input. */
export function canvasMethodPlan(board: InspirationBoard, nodeId: string, notes: KnowledgeNote[]) {
  const method = board.nodes.find(node=>node.noteId===nodeId)?.methodCall;
  if (!method || !isCanvasMethod(method)) throw Error('方法卡已移除或格式已变化。');
  const {result:previous, ...settings} = method;
  const byId = new Map(notes.filter(n=>!n.archivedAt).map(n=>[n.id,n]));
  const inputs = board.links.filter(edge=>edge.to===nodeId).map(edge=>{
    const source=board.nodes.find(node=>node.noteId===edge.from);
    if (!source) throw Error('输入卡片已移除，请重新连线。');
    const note = byId.get(source.noteId);
    const attachments=[...(note?.attachments??[])];
    const urls:string[]=[];
    const references:unknown[]=[];
    for(const entry of source.dataset?.sources??[]) {
      if (entry.kind==='note') {
        const record=byId.get(entry.noteId);
        if (!record) throw Error('输入数据集有已移除的笔记，请重新关联。');
        attachments.push(...record.attachments);
        references.push({kind:'note',title:record.title,body:record.body,revision:record.revision});
        urls.push(...urlsIn(record.body));
      } else {
        references.push(entry);
        if (entry.kind==='file') attachments.push(entry.file);
        if (entry.kind==='link') urls.push(entry.url);
      }
    }
    if(note)urls.push(...urlsIn(note.body));
    const ref=source.idea?.reference;
    if(ref && 'file' in ref)attachments.push(ref.file);
    if(ref && 'url' in ref)urls.push(ref.url);
    urls.push(...(source.methodCall?.result?.sources.filter(methodSourceUrl)??[]));
    return {id:source.noteId,title:source.displayTitle||source.idea?.title||note?.title||'未命名节点',read:edge.label,detail:edge.detail,
      ...(edge.conditions?.length && {conditions:edge.conditions}),
      text:source.idea?.detail||note?.body||'',settings:source.configuration,methodOutput:source.resultCard?.result ?? source.methodCall?.result,
      sources:references,attachments,urls};
  });
  return {settings,inputs,lookup:methodLookupUrl(method)};
}
