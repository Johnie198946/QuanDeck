import type { OutputAttachment } from './types';

export type DatasetFormat = 'json' | 'csv' | 'tsv';
export interface DatasetSheet {
  name: string;
  rows: { number: number; cells: { ref: string; text: string; formula?: string }[] }[];
}
export type CanvasDatasetSource =
  | { id: string; kind: 'structured'; format: DatasetFormat; text: string; fileName?: string }
  | { id: string; kind: 'text'; text: string }
  | { id: string; kind: 'link'; url: string }
  | { id: string; kind: 'note'; noteId: string }
  | { id: string; kind: 'file'; file: OutputAttachment; sheets?: DatasetSheet[] };
export interface CanvasDataset { sources: CanvasDatasetSource[]; original?:{id:string;name:string} }
export const emptyCanvasDataset = (): CanvasDataset => ({ sources: [] });
export const MAX_DATASET_TEXT = 100_000;
export const MAX_DATASET_SOURCES = 100;

const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const string = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.length <= max && !!value.trim();

export function datasetUrl(value: string) {
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

function isDatasetSheet(sheet: unknown): sheet is DatasetSheet {
  return object(sheet) && string(sheet.name,255) && Array.isArray(sheet.rows) &&
    sheet.rows.every(row => object(row) && Number.isSafeInteger(row.number) && Number(row.number)>0 &&
      Array.isArray(row.cells) && row.cells.every(cell => object(cell) && string(cell.ref,32) &&
        typeof cell.text === 'string' && (cell.formula === undefined || typeof cell.formula === 'string')));
}

export function isCanvasDataset(value: unknown): value is CanvasDataset {
  if (!object(value) || !Array.isArray(value.sources) || value.sources.length > MAX_DATASET_SOURCES) return false;
  if(value.original!==undefined&&(!object(value.original)||!string(value.original.id,64)||!string(value.original.name,255)))return false;
  const ids = new Set<string>();
  return value.sources.every(source => {
    if (!object(source) || !string(source.id, 256) || ids.has(source.id)) return false;
    ids.add(source.id);
    switch (source.kind) {
      case 'note': return string(source.noteId, 256);
      case 'link': return string(source.url, 8192) && !!datasetUrl(source.url);
      case 'text': return string(source.text, MAX_DATASET_TEXT);
      case 'structured': return ['json','csv','tsv'].includes(String(source.format)) && string(source.text, MAX_DATASET_TEXT) && (source.fileName === undefined || string(source.fileName,255));
      case 'file': {
        const file = source.file;
        return object(file) && string(file.id, 256) && string(file.name, 255) && typeof file.type === 'string' &&
          typeof file.size === 'number' && Number.isSafeInteger(file.size) && file.size >= 0 && (source.sheets === undefined ||
            Array.isArray(source.sheets) && source.sheets.every(isDatasetSheet));
      }
      default: return false;
    }
  });
}

interface TableSample { rows: string[][]; rowCount: number }
const sampleSize = 4;
function sampleCell(value: unknown) {
  return (typeof value === 'string' ? value : JSON.stringify(value) ?? '').slice(0, 180);
}

function sampleJson(text: string): TableSample {
  let value: unknown;
  try { value = JSON.parse(text); } catch { throw Error('JSON 格式有误，请检查括号、引号和逗号。'); }
  if (Array.isArray(value)) {
    const sample = value.slice(0, sampleSize - 1);
    if (sample.length && sample.every(object)) {
      const keys = [...new Set(sample.flatMap(record => Object.keys(record)))].slice(0, 5);
      return {rowCount:value.length, rows:[keys, ...sample.map(record => keys.map(key => sampleCell(record[key])))]};
    }
    return {rowCount:value.length, rows:sample.map(row => Array.isArray(row) ? row.slice(0, 5).map(sampleCell) : [sampleCell(row)])};
  }
  if (object(value)) {
    const entries = Object.entries(value);
    return {rowCount:entries.length, rows:[['字段','值'], ...entries.slice(0, sampleSize - 1).map(([key, cell]) => [key,sampleCell(cell)])]};
  }
  throw Error('请输入 JSON 数组或对象。');
}

export function structuredSample(text: string, format: DatasetFormat): TableSample {
  if (!string(text, MAX_DATASET_TEXT)) throw Error('请填写数据；超过 10 万字的资料可上传为附件。');
  const input = text.replace(/^\uFEFF/, '');
  if (format === 'json') return sampleJson(input);
  const delimiter = format === 'csv' ? ',' : '\t';
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false, closed = false, columns = -1, records = 0;
  function endRow() {
    row.push(cell);
    if (columns < 0) columns = row.length;
    else if (row.length !== columns) throw Error('第 ' + (records + 1) + ' 行与表头列数不同。');
    records++;
    if (rows.length < sampleSize) rows.push(row.slice(0, 5).map(sampleCell));
    row = []; cell = ''; closed = false;
  }
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (input[i+1] === '"') { cell += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (char === delimiter) {
      row.push(cell); cell = ''; closed = false;
    } else if (char === '\n' || char === '\r') {
      endRow();
      if (char === '\r' && input[i+1] === '\n') i++;
    } else if (char === '"' && !cell && !closed) quoted = true;
    else if (char === '"' || closed) throw Error('第 ' + (records + 1) + ' 行的引号格式不正确。');
    else cell += char;
  }
  if (quoted) throw Error('最后一个引号还没有闭合。');
  if (cell || row.length || closed) endRow();
  return { rows, rowCount: Math.max(0, records - 1) };
}

export function applyDatasetSources(dataset: CanvasDataset, additions: CanvasDatasetSource[], replacing?: CanvasDatasetSource) {
  let next: CanvasDatasetSource[];
  if (replacing) {
    const index = dataset.sources.findIndex(source => source.id === replacing.id);
    if (index < 0 || JSON.stringify(dataset.sources[index]) !== JSON.stringify(replacing)) {
      throw Error('这条来源已在别处修改，请重新打开核对。');
    }
    next = [...dataset.sources];
    next.splice(index, 1, ...additions);
  } else next = [...dataset.sources, ...additions];
  if (next.length > MAX_DATASET_SOURCES) throw Error('每张数据卡最多保存 ' + MAX_DATASET_SOURCES + ' 条来源。');
  if (!isCanvasDataset({ sources:next })) throw Error('来源内容或格式无效。');
  const noteIds = next.flatMap(source => source.kind === 'note' ? [source.noteId] : []);
  if (noteIds.length !== new Set(noteIds).size) throw Error('这篇笔记已关联。');
  dataset.sources = next;
}

/** Recognize saved and newly pasted map URLs locally, including opaque Google share links. */
export function datasetLinkInfo(raw: string) {
  if (/\s/.test(raw.trim())) return undefined;
  const href = datasetUrl(raw.trim());
  if (!href) return undefined;
  const url = new URL(href);
  const host = url.hostname.toLowerCase();
  const google = /^(?:(?:www|maps)\.)?google\.(?:com(?:\.[a-z]{2})?|[a-z]{2}|co\.[a-z]{2})$/.test(host);
  const short = host === 'maps.app.goo.gl' || host === 'goo.gl' && /^\/maps(?:\/|$)/.test(url.pathname);
  if (!short && !(google && (host.startsWith('maps.') || /^\/maps(?:\/|$)/.test(url.pathname))))
    return {type:'网页链接', title:host, href};
  let title = url.searchParams.get('query') || url.searchParams.get('q') || url.searchParams.get('destination') || '';
  if (!title) {
    const part = /\/(?:place|search)\/([^/]+)/.exec(url.pathname)?.[1];
    if (part) {
      try { title = decodeURIComponent(part.replace(/\+/g,' ')); } catch { title = part; }
    }
  }
  return {type:'Google 地图', title:title || (short ? '分享链接' : '地图链接'), href};
}

const summaries = new WeakMap<CanvasDatasetSource,string>();
export function datasetCardFields(dataset:CanvasDataset, noteTitle?:(id:string)=>string | undefined): [string,string][] {
  if (!dataset.sources.length) return [['来源','尚未添加']];
  const source = dataset.sources[dataset.sources.length-1];
  const first:[string,string] = ['来源',dataset.sources.length+' 条'];
  if (source.kind === 'structured') {
    let summary = summaries.get(source);
    if (!summary) {
      try {
        const table=structuredSample(source.text,source.format);
        summary=table.rowCount+(source.format==='json'?' 项':' 行数据')+' · '+(table.rows[0]?.join(' / ') || '空表');
      } catch { summary='数据格式待核对'; }
      summaries.set(source,summary);
    }
    return [first, [source.format.toUpperCase(), source.fileName || '粘贴的数据'], ['预览',summary]];
  }
  if (source.kind === 'file') {
    if (source.sheets) return [first,['Excel',source.file.name],['工作表',source.sheets.map(s=>s.name+'（'+s.rows.length+' 行）').join('、')]];
    return [first,['文件',source.file.name]];
  }
  if (source.kind === 'note') return [first,['笔记',noteTitle?.(source.noteId) || '帮你记笔记']];
  const info=datasetLinkInfo(source.kind==='link'?source.url:source.text);
  if (info) return [first,[info.type,info.title]];
  return [first,['文本',source.kind==='text' ? source.text : source.url]];
}
