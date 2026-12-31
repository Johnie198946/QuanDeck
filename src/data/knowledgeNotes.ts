import { isAnalysisNoteId } from './projectAnalysisIdentity';
import { eraseKnowledgeNote, retainedNotes } from './deleteKnowledgeNote';
import { hashText } from './contentHash';
import { noteTextSplices } from './noteTextEdits';
import {keepProjectRevisionPositions} from './projections/projectRevisionPositions';
import { itineraryDisplayText } from './maps/itineraryText';
import { validateMethodCollections, type MethodBoards, type MethodTemplate } from './methodBoards';
import { sameTableSizes, type NoteTableSizes } from './noteTableSizes';
import { isInspirationBoard, type InspirationBoard } from './inspirationCanvas';
import { matchingNoteLines, noteTodosForBody, validNoteTodos, type NoteTodo } from './noteTodos';
import type { OutputAttachment } from './types';
import type { PageBook } from './notePages';

export const KNOWLEDGE_STORAGE_KEY = 'quandeck.personal-knowledge.v1';
export const KNOWLEDGE_FILES = 'personal-knowledge';
export type NoteSelection = { before: string; quote: string; after: string; offset: number; repeated?: true; originalBodyHash?: string };
export interface UnreadKnowledgeSource { label: string; url?: string; reason: string; checkedAt: string }
export interface PublicKnowledgeSource {
  label?: string;
  url: string;
  title: string;
  excerpt: string;
  checkedAt: string;
}
export type NoteMemoryRef = { kind:'passage'; noteId:string; revision:number; start:number; end:number } | {kind:'idea'; nodeId:string; boardId?:string; title:string; detail:string};
export interface NoteQuestionContext { title: string; before: string; after: string }
export interface NoteAttachmentRef { noteId: string; revision: number; fileId: string }
interface NoteReceiptBase {
  promptVersion: string;
  promptSha256: string;
  instructionSha256?: string;
  sourceSessionId?: string;
  quoteChars: number;
  beforeChars: number;
  afterChars: number;
  backgroundChars: number;
  referenceCount: number;
  attachments: { name: string; kind: 'image' | 'text'; bytes: number; partial?: boolean }[];
}
interface LegacyNoteReceipt extends NoteReceiptBase {
  version: 1;
  project?: {
    name: string;
    records: { kind: string; title: string }[];
    availableRecords: number;
    ledgerCount: number;
    blackboardCount: number;
  };
  code?: {
    clientVersion?: string;
    status: string;
    reason?: string;
    directory?: string;
    version?: string;
    citedFiles?: number;
    limited?: boolean;
    revision?: string;
    files: { path: string; startLine: number; endLine: number; sha256: string }[];
  };
}
interface RelayNoteReceipt extends NoteReceiptBase {
  version: 2;
  project?: { name: string; ledgerCount: number; blackboardCount: number; memorySha256: string };
  projectFileAccess?: {
    available: boolean;
    listCalls: number;
    files: { path: string; startLine: number; endLine: number; sha256: string }[];
  };
}
export type NoteEvidenceReceipt = LegacyNoteReceipt | RelayNoteReceipt;
export interface QuestionMaterials {
  htmlAnnotationContext?:string;
  /** Explicit notebook-level project choice, including choosing no project. */
  noteProjectChoice?: string;
  receiptSource?: ReceiptClipSource;
  attachmentRefs?: NoteAttachmentRef[];
  discussionProjectId?: string;
  background?: string;
  memoryRefs?: NoteMemoryRef[];
  surrounding?: NoteQuestionContext;
  agentConnectionId?: string;
}

/** A previewable window around the exact selection, including unsaved edits. */
export function questionContext(title: string, body: string, selection: NoteSelection): NoteQuestionContext {
  const end = selection.offset + selection.quote.length;
  return {
    title: title.slice(0, 360),
    before: body.slice(Math.max(0, selection.offset - 360), selection.offset),
    after: body.slice(end, end + 360),
  };
}
export interface NoteExpansion extends QuestionMaterials {
  travelCards?:import('./agentTravelCards').AgentTravelCard[];
  evidenceReceipt?: NoteEvidenceReceipt;
  discussionProjectName?: string;
  actionPlan?: import("./noteActions").NoteActionPlan;
  workspaceReply?:boolean;
  workspace?: import('./workspaceQuestion').WorkspaceAnswer;
  additionalReads?: import('./workspaceQuestion').WorkspaceAnswer[];
  questionRequestId?:string;
  askedAt?: string;
  /** Elapsed time of the successful request, excluding earlier attempts and persistence. */
  generationDurationMs?: number;
  sourceIdeaId?:string;
  ideaInputs?: import('./noteIdeaFlow').IdeaInput[];
  insertedIntoBodyAt?:string;
  parentAnswerId?:string;
  /** Keep the original note anchor local after changing projects in a thread. */
  detachedNoteAnchor?:true;
  conversationMode?:'new'|'resumed'|'replayed';

  id: string;
  at: string;
  selection: NoteSelection;
  question: string;
  answer: string;
  sourceIds: string[];
  sources?: PublicKnowledgeSource[];
  unreadSources?: UnreadKnowledgeSource[];
}
export function sharedNoteText(plainBody: string, expansions: ReadonlyArray<Pick<NoteExpansion, 'question' | 'answer' | 'insertedIntoBodyAt'>>) {
  return [plainBody, ...expansions.flatMap(item => item.insertedIntoBodyAt ? [] : ['', item.question, item.answer])].join('\n').trim();
}

export interface NoteVersion {
  revision: number;
  title: string;
  body: string;
  at: string;
}
export interface NoteChange {
  editVisit?: string;
  offset?: number;
  at: string;
  field: '标题' | '正文' | '附件';
  before: string;
  after: string;
}
export interface GuideFigure {url:string;caption:string;materialId?:string;fullFrame?:boolean}
export interface GuideChapterEdit {
  title:string;text:string;figure?:GuideFigure|null;revision:string;sourceHash:string;
  /** Source numbers belong to the edition whose prose the author revised. */
  sourceEdition?:Pick<import('./outcomeGuide').OutcomeGuide,'id'|'at'|'sources'|'materialBasis'|'manual'>;
}
export interface GuideCrop {x:number;y:number;zoom:number}
export interface GuideCoverSettings {coverId:string;albumId?:string;originalUrl?:string;crop:GuideCrop}

export interface KnowledgeNote {
  /** Optional pages share this document's identity, owner and conversation. */
  pageBook?:PageBook;
  /** Explicit, device-local delegations. Never implicit context for an ordinary conversation. */
  agentFollows?:import('./noteFollow').NoteFollow[];
  /** Local working draft, never part of an ordinary Agent request or export. */
  taskPreparation?:import('./notePreparation').TaskPreparation;
  relatedWork?:import('./projections/noteConnections').NoteConnection[];
  /** Independent documents belonging to the project specification editor. */
  specProjectId?:string;
  libraryStarred?: true;
  projectTripPlan?: import('./tripPlan').TripPlan;
  studio?: import('./travelStudio').Studio;
  ideaFlow?: import('./noteIdeaFlow').NoteIdeaFlow;
  deferStoryAnalysis?: boolean;
  storyMapPlan?: import('./storyMap').SavedStoryMapPlan;
  noteDate?: string;
  pictureAnalyses?: Record<string, import('./pictureAI').NotePictureAnalysis>;
  pictureGallery?: import('./notePictureGallery').PictureGallery;
  projectCollectionIndex?: import('./projectCollectionIndex').ProjectCollectionIndex;
  routeCards?: Record<string, import('./maps/noteRouteCards').NoteRouteVersion>;
  travelSnapshots?: import('./noteTravelSnapshots').NoteTravelSnapshots;
  projectGuideFigures?: Record<string, GuideFigure>;
  projectFlights?:{id:string;revision:string;fields:Record<string,string>}[];
  projectBriefing?: {
    revision:string;
    audience?:import('./leadershipBriefing').BriefingAudience;
    innovation?:boolean;
    presentation?:{name:string; html:string; at?:string};
  };
  collectionChoices?:import('./collectionChoices').CollectionDecisions;
  collectionReview?:import('./collectionChoices').CollectionReview;
  collectionEdits?:Record<string,{revision:string;memo:string;adopted:boolean}>;
  projectGuideEdits?: Record<string, GuideChapterEdit>;
  projectVenuePhotos?:Record<string,import('./projections/guidePlaces').VenuePhoto[]>;
  projectOutcome?: import('./outcomeGuide').OutcomeGuide;
  /** Read old saved results in the official guide until they are regenerated. */
  projectOutcomeDraft?: import('./outcomeGuide').OutcomeGuide;
  projectGuideCover?: GuideCoverSettings;
  materialInsights?: Record<string, import('./materialInsight').ProjectMaterialInsight>;
  coverId?: string;
  tableSizes?: NoteTableSizes;
  id: string;
  title: string;
  body: string;
  createdAt: string;
  updatedAt: string;
  revision: number;
  archivedAt?: string;
  attachments: (OutputAttachment & { inline?: boolean; pictureSourceId?:string })[];
  expansions: NoteExpansion[];
  removedFollowUps?: {answer:NoteExpansion;index:number}[];
  history: NoteVersion[];
  changes?: NoteChange[];
  todos?: NoteTodo[];
  readReceiptIds?: string[];
  receiptEdits?: Record<string,string>;
  receiptTodoLines?: Record<string,NoteSelection>;
  annotations?: {id:string;at:string;text:string;selection?:NoteSelection;turnId?:string;message?:import('./noteDiscussion').MessageQuote}[];
  commentFeedback?: Record<string,'up'|'down'>;
  commentEdits?: Record<string, NoteSelection>;
  projectWritebacks?: string[];
  projectQuotes?: FiledNoteQuote[];
  records?: NoteRecord[];
}
export interface ReceiptClipSource {
  receiptId: string;
  projectId: string;
  taskId: string;
  quote: string;
  offset: number;
}
export interface NoteRecord {
  answerSnapshot?: {id:string;live?:boolean;cards?:import('./agentTravelCards').AgentTravelCard[]};
  tripMap?:import('../integration/desktop').GoogleNoteRoute;
  receiptSource?: ReceiptClipSource;
  selection?: NoteSelection;
  origin?: 'project';
  id: string;
  title: string;
  body: string;
  createdAt: string;
  project?: { id?: string; name: string };
  attachments?: OutputAttachment[];
}
export interface FiledNoteQuote {
  id: string;
  projectId: string;
  lineIndex: number;
  text: string;
  markdown?: string;
  at: string;
}
export interface KnowledgeDecision {
  evidence: string;
  result: 'accepted' | 'dismissed';
  at: string;
}
export interface AtomAnchor {
  noteId:string; revision:number; source:string; start:number; end:number; origin:string; at?:string; digest?:string;
}
export interface AgentKnowledgeEdge {
  category?: '同源'|'补充'|'矛盾'|'复用'|'创新';
  evidenceKey?:string;
  anchors?: AtomAnchor[];
  consequence?:string;
  check?:string;
  limitation?:string;
  sourceEvidence?: {noteId:string; title:string; quote:string; origin:string}[];

  from: string;
  to: string;
  fromRevision: number;
  toRevision: number;
  label: string;
  explanation: string;
  fromQuote?: string;
  toQuote?: string;
  provider: string;
}
export interface AgentKnowledgeGraph {
  reasoning?: {version:number; attachmentCoverage?: {noteId:string;fileId:string;name:string;status:string;method?:string}[]};
  fingerprint?: string;
  provider: string;
  at: string;
  notes: { id: string; revision: number }[];
  edges: AgentKnowledgeEdge[];
}

export interface KnowledgeLibrary {
  coverImages?: Record<string, string>;
  manualGraphLinks?: [string, string][];
  deletedNoteIds?: string[];
  orphanedNoteFiles?: string[];
  agentGraph?: AgentKnowledgeGraph;
  inspirationCanvas?: InspirationBoard;
  inspirationBoards?: MethodBoards;
  methodTemplates?: MethodTemplate[];
  hideTravelTemplateCard?: boolean;
  taskWorkflowLinks?: Record<string, {kind:'board' | 'template' | 'builtin'; id:string}>;
  schema: 1;
  notes: KnowledgeNote[];
  decisions: KnowledgeDecision[];
}
export function blankNote(id: string = crypto.randomUUID()): KnowledgeNote {
  const at = new Date().toISOString();
  return { id, title: '未命名', body: '', createdAt: at, updatedAt: at, revision: 1, attachments: [], expansions: [], history: [] };
}
export const emptyKnowledge = (): KnowledgeLibrary => ({ schema: 1, notes: [], decisions: [] });
export function parseKnowledge(raw: string | null, mode: 'read' | 'edit' = 'read'): KnowledgeLibrary {
  if (raw === null) return emptyKnowledge();
  const value = JSON.parse(raw);
  if (value?.schema !== 1 || !Array.isArray(value.notes) || !Array.isArray(value.decisions)) throw new Error('识别不了笔记数据，已保留原文件');
  if ([value.deletedNoteIds,value.orphanedNoteFiles].some(ids=>ids!==undefined && (!Array.isArray(ids) || ids.some(id=>typeof id!=='string')))) throw new Error('识别不了笔记删除记录，已保留原文件');
  if (value.manualGraphLinks !== undefined && (!Array.isArray(value.manualGraphLinks) ||
      !value.manualGraphLinks.every((pair: unknown) => Array.isArray(pair) && pair.length === 2 &&
        pair.every(id => typeof id === 'string' && id.trim()) && pair[0] !== pair[1]))) {
    throw new Error('识别不了手动关联的笔记，已保留原文件');
  }
  if (value.inspirationCanvas !== undefined && !isInspirationBoard(value.inspirationCanvas)) throw new Error('识别不了灵感画布，已保留原文件');
  validateMethodCollections(value);
  for (const note of value.notes) {
    if (typeof note?.id !== 'string' || typeof note.title !== 'string' || typeof note.body !== 'string' ||
        typeof note.createdAt !== 'string' || typeof note.updatedAt !== 'string' || !Number.isInteger(note.revision) ||
        !Array.isArray(note.attachments) || !Array.isArray(note.expansions) || !Array.isArray(note.history))
      throw new Error('识别不了笔记内容，已保留原文件');
    if (note.pageBook !== undefined && !validPageBook(note.pageBook))
      throw Error('识别不了笔记中的子页或素材，已保留原文件');
    if (note.removedFollowUps !== undefined && (!Array.isArray(note.removedFollowUps) ||
        !note.removedFollowUps.every((entry: NonNullable<KnowledgeNote['removedFollowUps']>[number]) =>
          entry?.answer && typeof entry.answer.id === 'string' && typeof entry.answer.question === 'string' &&
          (entry.answer.parentAnswerId === undefined || typeof entry.answer.parentAnswerId === 'string') && Number.isSafeInteger(entry.index) && entry.index >= 0)))
      throw new Error('识别不了笔记中的已删除回答，已保留原文件');
    if (note.receiptEdits !== undefined && (!note.receiptEdits || typeof note.receiptEdits!=='object' || Array.isArray(note.receiptEdits) ||
        !Object.values(note.receiptEdits).every(body=>typeof body==='string'))) throw Error('识别不了回执编辑内容，已保留原文件');
    if (note.readReceiptIds !== undefined && (!Array.isArray(note.readReceiptIds) || !note.readReceiptIds.every((id: unknown) => typeof id === 'string')))
      throw new Error('识别不了笔记中的回执记录，已保留原文件');
    if (note.relatedWork !== undefined && (!Array.isArray(note.relatedWork) || !note.relatedWork.every((link:NonNullable<KnowledgeNote['relatedWork']>[number])=>
        link?.kind==='task' ? typeof link.project==='string'&&!!link.project&&typeof link.task==='string'&&!!link.task :
        link?.kind==='schedule'&&typeof link.key==='string'&&!!link.key&&
        (link.project===undefined||typeof link.project==='string'&&!!link.project)&&
        (link.task===undefined||!!link.project&&typeof link.task==='string'&&!!link.task))))
      throw Error('识别不了笔记的任务与日程关联，已保留原文件');
    const draft:KnowledgeNote['taskPreparation']=note.taskPreparation;
    if (draft!==undefined&&(!draft||![draft.goal,draft.idea,draft.method,draft.data].every(v=>typeof v==='string')||
        !Array.isArray(draft.excerpts)||!draft.excerpts.every(v=>v&&['idea','method','data'].includes(v.kind)&&
          (v.masked===undefined||v.masked===true)&&[v.key,v.source,v.text].every(s=>typeof s==='string'&&!!s))))
      throw Error('识别不了笔记的任务草稿，已保留原文件');
    if (note.todos !== undefined && !validNoteTodos(note.todos, note.body)) throw new Error('识别不了笔记待办，已保留原文件');
    if (note.records !== undefined && (!Array.isArray(note.records) || !note.records.every((record: NoteRecord) =>
      record && typeof record.id === 'string' && typeof record.title === 'string' && typeof record.body === 'string' &&
      Number.isFinite(Date.parse(record.createdAt)) &&
      (record.receiptSource === undefined || record.receiptSource &&
        [record.receiptSource.receiptId,record.receiptSource.projectId,record.receiptSource.taskId,record.receiptSource.quote]
          .every(value => typeof value === 'string' && value.length > 0) &&
        Number.isSafeInteger(record.receiptSource.offset) && record.receiptSource.offset >= 0) &&
      (record.selection === undefined || record.selection &&
        typeof record.selection.before === 'string' && typeof record.selection.after === 'string' &&
        record.selection.quote === record.body && Number.isSafeInteger(record.selection.offset) && record.selection.offset >= 0) &&
      (record.attachments === undefined || Array.isArray(record.attachments) && record.attachments.every(file =>
        file && typeof file.id === 'string' && typeof file.name === 'string' &&
        typeof file.type === 'string' && Number.isSafeInteger(file.size) && file.size >= 0)) && (record.project === undefined || record.project &&
        typeof record.project.name === 'string' && (record.project.id === undefined || typeof record.project.id === 'string')))))
      throw new Error('识别不了笔记中的记录块，已保留原文件');
    if (note.projectQuotes !== undefined && (!Array.isArray(note.projectQuotes) || !note.projectQuotes.every((q: FiledNoteQuote) =>
      q && typeof q.id === 'string' && typeof q.projectId === 'string' && typeof q.text === 'string' &&
      (q.markdown === undefined || typeof q.markdown === 'string') &&
      Number.isSafeInteger(q.lineIndex) && q.lineIndex >= 0 && Number.isFinite(Date.parse(q.at)))))
      throw new Error('识别不了笔记中的项目引用，已保留原文件');
  }
  if (value.agentGraph && !isAgentGraph(value.agentGraph)) delete value.agentGraph;
  if (value.deletedNoteIds?.length) {
    // Reads must not enqueue file cleanup. On a real edit, retire conflicting
    // rows and references against this exact snapshot before the compare/write.
    if (mode === 'edit') {
      const deleted = new Set<string>(value.deletedNoteIds);
      for (const note of value.notes) if (deleted.has(note.id)) eraseKnowledgeNote(value, note.id);
    } else value.notes = retainedNotes(value);
  }
  return value;
}

// Shape only. Rendering, import, clipboard and export also require staticSvg.
function validPageBook(book:PageBook){
  const id=(s:unknown)=>typeof s==='string'&&!!s;
  const version=(n:number)=>Number.isSafeInteger(n)&&n>0;
  if(!book||!version(book.version)||!Array.isArray(book.items)||
    book.graphics!==undefined&&(!Array.isArray(book.graphics)||
      !book.graphics.every(g=>g&&id(g.id)&&typeof g.name==='string'&&id(g.source))))return false;
  const graphics=new Set(book.graphics?.map(g=>g.id));
  const pins=(ids?:string[])=>ids===undefined||Array.isArray(ids)&&
    ids.every(key=>graphics.has(key))&&new Set(ids).size===ids.length;
  const origin=(from:PageBook['outline'])=>from===undefined||from===null||typeof from==='object'&&
    ('turnId' in from?id(from.turnId):[from.receiptId,from.projectId,from.taskId].every(id));
  const validItems=(items:PageBook['items'])=>Array.isArray(items)&&items.every(p=>
    p&&id(p.id)&&version(p.version)&&id(p.title)&&typeof p.body==='string'&&id(p.updatedAt)&&
    (p.hidden===undefined||p.hidden===true)&&pins(p.graphics)&&
    (p.diagram===undefined||p.graphics?.includes(p.diagram))&&(p.outlineNumber===undefined||version(p.outlineNumber))&&
    (p.slide===undefined||p.slide&&version(p.slide.number)&&id(p.slide.fileId)&&id(p.slide.version))&&
    (p.authored===undefined||['edit','insert','outline'].includes(p.authored))&&
    (p.outlineTitle===undefined||id(p.outlineTitle))&&p.from!==null&&origin(p.from))&&
    new Set(items.map(p=>p.id)).size===items.length;
  return graphics.size===(book.graphics?.length??0)&&pins(book.mainGraphics)&&validItems(book.items)&&origin(book.outline)&&
    (book.previousOutline===undefined||!!book.previousOutline&&validItems(book.previousOutline.items)&&origin(book.previousOutline.outline));
}

function isAgentGraph(graph: AgentKnowledgeGraph) {
  return typeof graph.provider === 'string' && typeof graph.at === 'string' &&
    Array.isArray(graph.notes) && graph.notes.every(n => typeof n?.id === 'string' && Number.isSafeInteger(n.revision)) &&
    Array.isArray(graph.edges) && graph.edges.every(e => e && [e.from, e.to, e.label, e.explanation, e.provider]
      .every(text => typeof text === 'string' && text.trim()) && Number.isSafeInteger(e.fromRevision) && Number.isSafeInteger(e.toRevision) &&
      (e.anchors ? Array.isArray(e.anchors) && e.anchors.length>=2 && e.anchors.every(a=>typeof a?.noteId==='string' &&
        typeof a.source==='string' && Number.isSafeInteger(a.revision) && Number.isSafeInteger(a.start) && Number.isSafeInteger(a.end) &&
        a.start>=0 && a.end>a.start) : !!e.fromQuote && !!e.toQuote));
}

export function knowledgeAnchorText(note: KnowledgeNote, anchor: AtomAnchor) {
  if (note.revision !== anchor.revision) return;
  let source: string | undefined;
  if (anchor.source === 'body' || anchor.source === 'title') source = note[anchor.source];
  else if (anchor.source.startsWith('attachment:')) {
    const file=note.attachments.find(f=>'attachment:'+f.id===anchor.source);
    if (file && anchor.digest) return file.name+' · 第 '+(anchor.start+1)+'–'+anchor.end+' 字';
  } else if (anchor.source.startsWith('question:')) source=note.expansions.find(e=>'question:'+e.id===anchor.source)?.question;
  else if (anchor.source.startsWith('background:')) source=note.expansions.find(e=>'background:'+e.id===anchor.source)?.background;
  else if (anchor.source.startsWith('expansion:')) source = note.expansions.find(e => 'expansion:'+e.id === anchor.source)?.answer;
  else for (const expansion of note.expansions) {
    const index = expansion.sources?.findIndex((_,i) => 'citation:'+expansion.id+':'+i===anchor.source) ?? -1;
    if (index>=0) { source=expansion.sources![index].excerpt; break; }
  }
  return source && anchor.end<=source.length ? source.slice(anchor.start,anchor.end) : undefined;
}

export function makeSelection(body: string, start: number, end: number): NoteSelection {
  const quote = body.slice(start, end);
  const selection: NoteSelection = { before: body.slice(Math.max(0, start - 28), start), quote, after: body.slice(end, end + 28), offset: start };
  if (quote && body.indexOf(quote) !== body.lastIndexOf(quote)) {
    selection.repeated = true;
    const context = selection.before + quote + selection.after;
    if (body.indexOf(context) !== body.lastIndexOf(context)) selection.originalBodyHash = hashText(body);
  }
  return selection;
}

export function locateSelection(body: string, selection: NoteSelection): number | undefined {
  const { before, quote, after } = selection;
  if (!quote) return;
  if (selection.originalBodyHash) {
    if (body.slice(selection.offset, selection.offset + quote.length) === quote && hashText(body) === selection.originalBodyHash)
      return selection.offset;
    return;
  }
  const original = (before ?? '') + quote + (after ?? '');
  const contextual = body.indexOf(original);
  if (contextual >= 0 && body.indexOf(original, contextual + 1) === -1) return contextual + (before?.length ?? 0);
  if (selection.repeated) return;
  const exact = body.indexOf(quote);
  if (exact >= 0 && body.indexOf(quote, exact + 1) === -1) return exact;
}

function textDelta(before: string, after: string) {
  const left = Array.from(before), right = Array.from(after);
  let start = 0, end = 0;
  while (start < left.length && start < right.length && left[start] === right[start]) start++;
  while (end + start < left.length && end + start < right.length && left[left.length - end - 1] === right[right.length - end - 1]) end++;
  return { before: left.slice(start, left.length - end).join(''), after: right.slice(start, right.length - end).join('') };
}

function changesBetween(previous: Pick<KnowledgeNote, 'title' | 'body'>, current: Pick<KnowledgeNote, 'title' | 'body'>, at: string, exactOffsets = false) {
  const changes: NoteChange[] = [];
  if (previous.title !== current.title) changes.push({ at, field: '标题', before: previous.title, after: current.title });
  if (previous.body !== current.body) {
    const deltas = exactOffsets ? noteTextSplices(previous.body, current.body) : bodyDeltas(previous.body, current.body);
    changes.push(...deltas.map(delta => ({ at, field: '正文' as const, ...delta })));
  }
  return changes;
}

function bodyDeltas(before: string, after: string) {
  const left = before ? before.split('\n') : [];
  const right = after ? after.split('\n') : [];
  if (!left.length || !right.length || (left.length + 1) * (right.length + 1) > 90_000) return [textDelta(before, after)];
  const result: ReturnType<typeof textDelta>[] = [];
  let fromA = 0, fromB = 0;
  for (const [a,b] of [...matchingNoteLines(left, right), [left.length, right.length]]) {
    const prior = left.slice(fromA, a).join('\n'), next = right.slice(fromB, b).join('\n');
    if (prior !== next) result.push(textDelta(prior, next));
    fromA = a + 1;
    fromB = b + 1;
  }
  // Whitespace-only edits can leave identical blocks after line splitting.
  return result.length ? result : [textDelta(before, after)];
}

// A note's updatedAt also advances on read receipts, covers and todo progress.
// Older snapshots are trustworthy only at their own revision times.
export function reportNoteEdits(note: KnowledgeNote): NoteChange[] {
  if (note.changes?.length) return note.changes;
  const versions = note.history ?? [];
  const first = versions[0];
  const start = first ?? note;
  const at = first?.at ?? note.createdAt;
  const edits: NoteChange[] = [];
  if (at && (first || note.revision === 1 || note.createdAt === note.updatedAt))
    edits.push({at, field: '正文', before: '', after: start.body || start.title});
  for (let i = 1; i < versions.length; i++)
    edits.push(...changesBetween(versions[i-1], versions[i], versions[i].at));
  return edits;
}

export function noteChanges(note: KnowledgeNote): NoteChange[] {
  if (Array.isArray(note.changes)) return note.changes;
  return note.history.flatMap((version, index) => {
    const next = note.history[index + 1];
    return next ? changesBetween(version, next, next.at) : changesBetween(version, note, note.updatedAt);
  });
}

export function noteDisplayTitle(title: string, body: string) {
  return title.trim() || itineraryDisplayText(body.trim().split('\n')[0])?.replace(/!\[[^\]]*\]\([^)]+\)/g, '').trim().slice(0, 40) || '未命名';
}

function updateStoredNote(note: KnowledgeNote, draft: { title: string; body: string; editVisit?: string; attachments?: OutputAttachment[]; tableSizes?: NoteTableSizes }, now: string): KnowledgeNote {
  const title = noteDisplayTitle(draft.title, draft.body);
  const attachments = draft.attachments ?? note.attachments;
  const tableSizes = draft.tableSizes ?? note.tableSizes;
  if (title === note.title && draft.body === note.body && attachments.length === note.attachments.length &&
      attachments.every((file, index) => file.id === note.attachments[index].id)) {
    // Display dimensions do not invalidate citations to this text revision.
    return sameTableSizes(tableSizes, note.tableSizes) ? note : { ...note, tableSizes, updatedAt: now };
  }
  const exactOffsets = !!draft.editVisit || !!note.changes?.some(change => change.editVisit);
  const changes = changesBetween(note, { title, body: draft.body }, now, exactOffsets);
  for (const file of attachments) if (!note.attachments.some(previous => previous.id === file.id))
    changes.push({ at: now, field: '附件', before: '', after: file.name });
  for (const file of note.attachments) if (!attachments.some(current => current.id === file.id))
    changes.push({ at: now, field: '附件', before: file.name, after: '' });
  return {
    ...note, ...(tableSizes && (Object.keys(tableSizes).length || note.tableSizes) && { tableSizes }), title, body: draft.body, attachments, updatedAt: now, revision: note.revision + 1,
    ...(note.todos?.length ? { todos: noteTodosForBody(note, draft.body, new Date(now)) } : {}),
    changes: [...noteChanges(note), ...changes.map(change => draft.editVisit ? { ...change, editVisit: draft.editVisit } : change)],
  };
}

export function noteLinks(body: string): string[] {
  const urls = new Set<string>();
  for (const match of body.matchAll(/https?:\/\/[^\s<>()\[\]"'，。；！、]+/gu)) {
    try {
      const url = new URL(match[0].replace(/[.,;!?]+$/, ''));
      if (url.username || url.password) continue;
      urls.add(url.href);
    } catch { /* Invalid text stays in the original note. */ }
  }
  return [...urls];
}

// The desktop checks query parameters and the resolved destination before fetching.
export function publicNoteLinks(body: string): string[] {
  const links = new Set<string>();
  for (const value of noteLinks(body)) {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.port || url.href.length > 2048) continue;
    if (!url.hostname.includes('.') || url.hostname.includes(':') || /^\d+\.\d+\.\d+\.\d+$/.test(url.hostname) ||
        /(?:^|\.)(?:local|localhost|internal|lan|test|invalid|onion)\.?$/i.test(url.hostname)) continue;
    url.hash = '';
    links.add(url.href);
  }
  return [...links];
}

export function updateNote(...args: Parameters<typeof updateStoredNote>): KnowledgeNote {const next=updateStoredNote(...args); return isAnalysisNoteId(next.id) ? keepProjectRevisionPositions(args[0],next) : next; }
