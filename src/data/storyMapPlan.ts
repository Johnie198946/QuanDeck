import limits from '../../desktop/app/question-limits.json';
import {desktopHost} from '../integration/desktop';
import {mutateKnowledge, readKnowledge} from './knowledgeStore';
import {noteDisplayTitle} from './knowledgeNotes';
import {storyLandmarks, type SavedStoryMapPlan, type StoryLandmark, type StoryMapPlan, type StoryStop, type StoryTheme} from './storyMap';
export type {SavedStoryMapPlan, StoryMapPlan} from './storyMap';

interface MapInput {noteId:string; title:string; body:string; stops:StoryStop[]; version:string; discussionProjectId?:string}

const themes = new Set<StoryTheme>(['city','travel','science','construction','growth','frontier','atlas']);
const isTheme = (value:unknown): value is StoryTheme => themes.has(value as StoryTheme);
const isText = (v:unknown, max:number): v is string => typeof v === 'string' && !!v.trim() && v.length <= max;
const isObject = (v:unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function needsStoryAnalysis(body:string, stops:StoryStop[]) {
  if (!body.trim()) return false;
  // Numbered prose headings are useful as a preview, but may only cover part of the note.
  const headings = body.replace(/^(?:`{3,}|~{3,})[^\n]*\n[\s\S]*?^(?:`{3,}|~{3,})[^\n]*$/gm, '')
    .match(/^#{1,6}[ \t]+\S/gm) ?? [];
  return stops.length < 2 || headings.length < stops.length ||
    headings.length > stops.length + 1;
}

export async function storyMapVersion(noteId:string, title:string, body:string, stops:StoryStop[], discussionProjectId?:string) {
  const source = JSON.stringify([needsStoryAnalysis(body,stops) ? 2 : 1,noteId,discussionProjectId ?? null,noteDisplayTitle(title,body),body,stops.map(stop=>[stop.level, stop.title])]);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source));
  return Array.from(new Uint8Array(digest), byte=>byte.toString(16).padStart(2,'0')).join('');
}

function validPlan(value:unknown): value is StoryMapPlan {
  if (!isObject(value) || !isTheme(value.theme) || !isText(value.worldSeed, 100) || !Array.isArray(value.sections)) return false;
  const seen = new Set<string>();
  return value.sections.every(section => {
    if (!isObject(section) || !isText(section.id, 100) || seen.has(section.id) || !isTheme(section.landmarkTheme) ||
      (section.landmark !== undefined && !storyLandmarks.includes(section.landmark as StoryLandmark)) ||
      !isText(section.summary, 300) || !Array.isArray(section.highlights) || section.highlights.length > 3) return false;
    seen.add(section.id);
    const summary = section.summary;
    return new Set(section.highlights).size === section.highlights.length &&
      section.highlights.every(phrase => isText(phrase, 48) && summary.includes(phrase));
  });
}

/** Geography survives an edit; chapter summaries stay bound to the exact source digest. */
export function savedStoryMapWorld(saved:SavedStoryMapPlan|undefined): Pick<StoryMapPlan,'theme'|'worldSeed'>|undefined {
  const plan = saved?.plan;
  if (isObject(plan) && isTheme(plan.theme) && isText(plan.worldSeed,100))
    return {theme:plan.theme, worldSeed:plan.worldSeed};
}

export function cachedStoryMapPlan(saved:SavedStoryMapPlan|undefined, version:string, stops:StoryStop[]): StoryMapPlan|undefined {
  if (!saved || saved.version !== version || !validPlan(saved.plan) || !saved.plan.sections.length) return;
  if (saved.plan.sections.every(({title,sourceLine}) => isText(title,80) &&
      sourceLine !== undefined && Number.isSafeInteger(sourceLine) && sourceLine >= 0)) return saved.plan;
  if (saved.plan.sections.length !== stops.length) return;
  // The source digest includes the ordered heading levels and titles. DOM-stable IDs
  // may be different after reopening a note that had a heading renamed in place.
  return {...saved.plan, sections:saved.plan.sections.map((section,index)=>({...section,id:stops[index].id}))};
}

export function readStoryMapAnswer(answer:string, stops:Pick<StoryStop,'id'>[] | {firstLine:number; lastLine:number}): StoryMapPlan {
  const invalid = () => Error('Agent 返回的地图或章节摘要格式不完整，请重新生成。');
  if (typeof answer !== 'string' || answer.length > 40000) throw invalid();
  // Accept a single fenced JSON document from providers that insist on Markdown.
  const text = answer.trim().replace(/^\x60{3}(?:json)?\s*\n([\s\S]*?)\n\x60{3}$/i, '$1');
  let value: unknown;
  try { value = JSON.parse(text); } catch { throw invalid(); }
  if (!validPlan(value)) throw invalid();
  if (!Array.isArray(stops)) {
    if (!value.sections.length || value.sections.length > 12) throw invalid();
    const sections = value.sections.map(({title,sourceLine,summary,highlights,landmarkTheme,landmark}) => {
      if (!isText(title,80) || sourceLine === undefined || !Number.isSafeInteger(sourceLine) ||
          sourceLine < stops.firstLine || sourceLine > stops.lastLine) throw invalid();
      return {id:'inferred-' + sourceLine,title:title.trim(),sourceLine,summary:summary.trim(),highlights,landmarkTheme,
        ...(landmark && {landmark})};
    }).sort((a,b)=>a.sourceLine-b.sourceLine);
    return {theme:value.theme, worldSeed:value.worldSeed, sections};
  }
  if (value.sections.length !== stops.length) throw invalid();
  const byId = new Map(value.sections.map(section => [section.id, section]));
  return {theme:value.theme,worldSeed:value.worldSeed,sections:stops.map(({id})=>{
    const section = byId.get(id);
    if (!section) throw invalid();
    // Copy only the supported plain-text fields from the model output.
    return {id, landmarkTheme:section.landmarkTheme, ...(section.landmark && {landmark:section.landmark}),
      summary:section.summary.trim(), highlights:section.highlights};
  })};
}

function sourceSample(raw:string) {
  const value = raw.replace(/[\u0000-\u001f]+/g, ' ').trim();
  if (value.length <= 1400) return value;
  const middle = Math.floor(value.length / 2);
  return value.slice(0,650) + '\n…\n' + value.slice(middle - 200, middle + 200) + '\n…\n' + value.slice(-340);
}

function chaptersFor(stops:StoryStop[]) {
  return stops.map(stop => ({id:stop.id,title:stop.title.slice(0,150),level:stop.level,
    source:sourceSample(stop.sectionText ?? stop.excerpt)}));
}

function* analysisRanges(body:string) {
  // Keep attachment and URL references whole, even inside a long Markdown card.
  const references = /!?\[(?:\\[^\n]|[^\\\[\]\n])*\]\(<?(?:attachment:[\w-]+|https?:\/\/[^\s<>()[\]"']+)>?(?:[ \t]+"[^"\n]*")?\)|https?:\/\/[^\s<>()[\]"']+/gu;
  let start = 0;
  while (start < body.length) {
    let end = Math.min(body.length, start + limits.quoteChars);
    if (end < body.length) {
      const newline = body.lastIndexOf('\n',end-1);
      if (newline > start + 1000) end = newline + 1;
    }
    references.lastIndex = start;
    let referencesInRange = 0;
    let attachments = 0;
    for (let match = references.exec(body); match && match.index < end; match = references.exec(body)) {
      if (match.index + match[0].length > end || ++referencesInRange > 4 || match[0].includes('](attachment:') && ++attachments > 1) {
        // A malformed URL longer than the entire request is plain source text.
        if (match.index > start) end = match.index;
        break;
      }
    }
    const quote = body.slice(start,end);
    if (quote.trim()) yield {quote,offset:start};
    start = end;
  }
}

const pending = new Map<string, { request: Promise<StoryMapPlan>; signal?: AbortSignal }>();

async function generate(input:MapInput, signal?:AbortSignal) {
  const {noteId,body,stops,version,discussionProjectId} = input;
  const title = noteDisplayTitle(input.title,body);
  signal?.throwIfAborted();
  const note = (await readKnowledge()).notes.find(item => item.id === noteId && !item.archivedAt);
  if (!note || note.title !== title || note.body !== body) throw Error('请先保存当前笔记，再生成叙事地图。');
  const cached = cachedStoryMapPlan(note.storyMapPlan,version,stops);
  if (cached) return cached;
  const host = desktopHost();
  const expandKnowledge = host?.expandKnowledge?.bind(host);
  if (!expandKnowledge) throw Error('请在桌面版连接笔记 Agent 后生成。');
  if (!body.trim() && !stops.length) throw Error('请先添加笔记内容。');
  const infer = needsStoryAnalysis(body,stops);
  const chapters = chaptersFor(stops);
  const previousWorld = savedStoryMapWorld(note.storyMapPlan);
  const variation = previousWorld?.worldSeed ?? crypto.randomUUID().slice(0, 8);
  let result: StoryMapPlan | undefined;
  let agentConnectionId: string | undefined;
  const revision = note.revision;
  async function ask(notePurpose:'story-map'|'story-map-source', selection:{quote:string;offset:number}) {
    signal?.throwIfAborted();
    const requestId = crypto.randomUUID();
    const cancel = () => { void host?.stopAssistant?.(requestId).catch(()=>{}); };
    signal?.addEventListener('abort',cancel,{once:true});
    try {
      const response = await expandKnowledge!({
        requestId, noteId, revision, notePurpose,
        question: notePurpose === 'story-map-source' ? '分析笔记内容' : '生成叙事地图与章节导览',
        selection, discussionProjectId, agentConnectionId, cancellable:true,
      });
      signal?.throwIfAborted();
      if (discussionProjectId && response.discussionProjectId !== discussionProjectId ||
          agentConnectionId && response.agentConnectionId !== agentConnectionId) throw Error('笔记 Agent 会话已变化，请重试。');
      agentConnectionId = response.agentConnectionId;
      return response.answer;
    } finally { signal?.removeEventListener('abort',cancel); }
  }
  if (infer) {
    let analyses: {firstLine:number;lastLine:number;summary:string}[] = [];
    let line = 0;
    let cursor = 0;
    for (const range of analysisRanges(body)) {
      line += body.slice(cursor,range.offset).split('\n').length - 1;
      const firstLine = line;
      cursor = range.offset + range.quote.length;
      line += range.quote.split('\n').length - 1;
      const summary = (await ask('story-map-source',range)).trim();
      if (!summary) throw Error('Agent 未返回笔记分析，请重试。');
      analyses.push({firstLine,lastLine:line,summary:summary.replace(/[\u0000-\u001f]+/g,' ').slice(0,700)});
    }
    const payload = (mode:'digest'|'infer', notes:typeof analyses) => JSON.stringify({
      mode,title:title.slice(0,100),variation,notes,
    });
    // Reduce overlapping material into one article outline before choosing map stops.
    while (payload('infer',analyses).length > limits.quoteChars) {
      const next: typeof analyses = [];
      let start = 0;
      while (start < analyses.length) {
        const notes = [analyses[start++]];
        while (start < analyses.length) {
          notes.push(analyses[start]);
          if (payload('digest',notes).length > limits.quoteChars) { notes.pop(); break; }
          start++;
        }
        if (notes.length === 1) { next.push(notes[0]); continue; }
        const summary = (await ask('story-map',{quote:payload('digest',notes),offset:0})).trim();
        if (!summary) throw Error('Agent 未返回笔记概要，请重试。');
        next.push({firstLine:notes[0].firstLine,lastLine:notes.at(-1)!.lastLine,summary:summary.replace(/[\u0000-\u001f]+/g,' ').slice(0,700)});
      }
      analyses = next;
    }
    if (!analyses.length) throw Error('暂未生成笔记概要。');
    const part = readStoryMapAnswer(await ask('story-map',{quote:payload('infer',analyses),offset:0}),
      {firstLine:analyses[0].firstLine,lastLine:analyses.at(-1)!.lastLine});
    result = {...part,worldSeed:previousWorld?.worldSeed ?? part.worldSeed,
      sections:part.sections.map((section,index)=>({...section,id:'inferred-' + index}))};
  }
  let offset = 0;
  while (!infer && offset < chapters.length) {
    signal?.throwIfAborted();
    const batch: typeof chapters = [];
    const payload = () => JSON.stringify({title:title.slice(0,100), variation, total:chapters.length,
      ...(result && {world:{theme:result.theme,worldSeed:result.worldSeed}}), chapters:batch});
    while (offset < chapters.length && batch.length < 12) {
      batch.push(chapters[offset]);
      if (payload().length > limits.quoteChars) {
        batch.pop();
        break;
      }
      offset++;
    }
    if (!batch.length) throw Error('章节超出笔记 Agent 的输入限制，请缩短标题后重试。');
    const part = readStoryMapAnswer(await ask('story-map',{quote:payload(),offset:0}), batch);
    if (!result) result = {...part, worldSeed:previousWorld?.worldSeed ?? part.worldSeed};
    else result.sections.push(...part.sections);
  }
  if (!result) throw Error('暂未生成章节导览。');
  let plan = result;
  await mutateKnowledge(library => {
    signal?.throwIfAborted();
    const current = library.notes.find(item => item.id === noteId && !item.archivedAt);
    if (!current || current.title !== title || current.body !== body || infer && current.revision !== revision) throw Error('笔记内容已变化，请重新生成。');
    // Two windows can plan the same note. Honor the first completed result
    // for this exact source, and preserve its terrain seed across revisions.
    const ready = cachedStoryMapPlan(current.storyMapPlan,version,stops);
    if (ready) plan = ready;
    else {
      plan = {...plan,worldSeed:savedStoryMapWorld(current.storyMapPlan)?.worldSeed ?? plan.worldSeed};
      current.storyMapPlan = {version,plan};
    }
  }, noteId);
  return plan;
}

export function requestStoryMapPlan(input:MapInput, signal?:AbortSignal) {
  const key = input.version;
  const existing = pending.get(key);
  if (existing && !existing.signal?.aborted) return existing.request;
  const request = generate(input,signal).finally(()=>{ if (pending.get(key)?.request === request) pending.delete(key); });
  pending.set(key,{request,signal});
  return request;
}
