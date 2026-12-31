import type {IdeaRunInput} from './noteIdeaFlow';
import { hashText } from './contentHash';
import { locateSelection, type KnowledgeNote, type ReceiptClipSource, type NoteExpansion, type NoteSelection } from './knowledgeNotes';
import { noteRequirement } from './noteRequirement';
import { todoLineText,noteDueEndsDay,type NoteTodo } from './noteTodos';
import type { Snapshot,Task } from './types';

// An arrangement originates in the approved task list, before any paragraph exists.
// Resolve historical intakes by their exact input identity, never by a title match.
export const intakeInputId=(intake:NonNullable<Task['workIntake']>)=>'intake-'+intake.fingerprint+'-'+intake.index;
export const intakeSource=(task:Task)=>task.workIntake?task.inputs?.find(i=>i.id===intakeInputId(task.workIntake!))?.noteSource:undefined;

export interface AnswerSourceRef {
  id: string;
  scope: 'full' | 'excerpt';
  answerHash: string;
  projectId?: string;
}
export type SlideTarget={revision:number;membership:number;book:number;owner:string};
export interface NoteSourceRef {
  /** An approved note-level brief has no single paragraph or todo anchor. */
  prepared?:true;
  /** Present only for a new, explicitly requested presentation outline. */
  slideTarget?:SlideTarget;
  noteId: string;
  lineIndex: number;
  todoId?: string;
  selection?: NoteSelection;
  answerRef?: AnswerSourceRef;
  receiptSource?: ReceiptClipSource;
  ideaRun?: IdeaRunInput;
}

/** An answer keeps its own original quote even after the note body changes. */
export function noteAnswerTaskSource(note: KnowledgeNote, expansion: NoteExpansion, excerpt?: string) {
  const { selection, question } = expansion;
  const scope = excerpt === undefined ? 'full' : 'excerpt';
  const answerText = excerpt ?? expansion.answer;
  if (!answerText.trim()) throw Error('请选择需要执行的回答内容。');
  const answerRef: AnswerSourceRef = {
    id: expansion.id, scope, answerHash: hashText(expansion.answer),
    ...(expansion.discussionProjectId && {projectId: expansion.discussionProjectId}),
  };
  const located = locateSelection(note.body, selection);
  const historicalBody = located === undefined && note.history.find(version =>
    version.body.slice(selection.offset, selection.offset + selection.quote.length) === selection.quote)?.body;
  const lineIndex = located !== undefined ? note.body.slice(0, located).split('\n').length - 1
    : historicalBody ? historicalBody.slice(0, selection.offset).split('\n').length - 1 : 0;
  const text = [
    '按方案执行：' + noteRequirement(selection.quote).title,
    '原文\n' + selection.quote,
    '研讨问题\n' + question,
    (scope === 'full' ? 'AI 回答' : 'AI 回答（选段）') + '\n' + answerText,
  ].join('\n\n');
  return {noteId: note.id, noteTitle: note.title, text, selected: true, lineIndex, selection, answerRef};
}

export function noteTaskKey(noteId: string, lineIndex: number, text: string) {
  return 'note-' + hashText(JSON.stringify([noteId, lineIndex, text]));
}

/** Only an exact, unlinked line may share completion with a new task.
 * A linked appointment can still supply a destination for part of its text. */
export function taskAppointment(note:KnowledgeNote,line:number|undefined,quote:string){
  const appointment=line===undefined||quote.includes('\n')?undefined:
    note.todos?.find(todo=>!todo.follows&&todo.lineIndex===line);
  if(appointment&&(appointment.association||note.body.split('\n')[appointment.lineIndex]===quote))
    return todoDispatchFields(note,appointment);
  return {};
}

export function todoDispatchFields(note:KnowledgeNote,todo:NoteTodo){
  if(todo.association)return {scopeTodoId:todo.id};
  return {todoId:todo.id,sourceDueAt:todo.dueAt,sourceDayEnd:todo.dayEnd??(noteDueEndsDay(todo,note.updatedAt)||undefined)};
}

// A selection can start inside one emphasis run and end outside another.
// Only use the visible prose when the source differs solely by formatting.
// Keep links, code, attachments and structured Markdown with their targets.
export function selectedTaskText(quote: string, visible?: string) {
  if (!visible || (!quote.includes('<!-- -->') && !(quote.includes('\n') && quote.includes('**')))) return quote;
  if (/^[ \t]*\*[ \t]/mu.test(quote)) return quote;
  const text = visible.trim().replace(/\u00a0/gu, ' ').replace(/\n{3,}/gu, '\n\n');
  const content = quote.replace(/(?<=[*~])<!-- -->(?=[*~])|\*+|~~|\s/gu, '');
  return content && content === text.replace(/\s/gu, '') ? text : quote;
}

/** Separate two equal phrases selected at different points in the same line. */
export function noteSelectionTaskKey(source: NoteSourceRef, text: string) {
  if (source.ideaRun) return 'note-'+hashText(JSON.stringify(['idea-card',source.noteId,source.ideaRun.cardId,
    source.ideaRun.inputs.map(input=>[input.from,input.id,input.version]),text]));
  if (source.receiptSource) {
    const {projectId,taskId,receiptId,offset,quote}=source.receiptSource;
    return 'note-'+hashText(JSON.stringify(['receipt',source.noteId,projectId,taskId,receiptId,offset,quote,text]));
  }
  if (source.answerRef) {
    const {id, scope, answerHash} = source.answerRef;
    return 'note-' + hashText(JSON.stringify(['answer',source.noteId,id,scope,answerHash,text]));
  }
  if (!source.selection) return noteTaskKey(source.noteId, source.lineIndex, text);
  const {before,after,offset} = source.selection;
  return 'note-' + hashText(JSON.stringify([source.noteId, source.lineIndex, text, before, after, offset]));
}

export function dispatchSourceKey(source: NoteSourceRef, text: string, kind: 'line' | 'selection') {
  if(source.prepared)return 'note-'+hashText(JSON.stringify(['prepared',source.noteId,text]));
  return kind === 'line' ? noteTaskKey(source.noteId, source.lineIndex, text) : noteSelectionTaskKey(source, text);
}

/** Plain note transfers from older clients can still carry their original row key. */
export function matchesNoteTaskSource(source: NoteSourceRef, text: string, key: string) {
  if (typeof source.noteId !== 'string' || !source.noteId || !Number.isSafeInteger(source.lineIndex) || source.lineIndex < 0 ||
      (source.todoId !== undefined && (typeof source.todoId !== 'string' || !source.todoId))) return false;
  if(source.slideTarget!==undefined){
    const target=source.slideTarget;
    if(!target||typeof target.owner!=='string'||source.ideaRun||source.receiptSource||source.answerRef||
      ![target.revision,target.membership,target.book].every(n=>Number.isSafeInteger(n)&&n>=0))return false;
  }
  if(source.prepared!==undefined)return source.prepared===true&&!source.todoId&&!source.selection&&!source.answerRef&&
    !source.receiptSource&&!source.ideaRun&&source.lineIndex===0&&key===dispatchSourceKey(source,text,'line');
  if (source.ideaRun !== undefined) {
    const run=source.ideaRun;
    return !!run && typeof run.cardId==='string' && !!run.cardId && Array.isArray(run.inputs) && run.inputs.every(input=>
      !!input && [input.id,input.version,input.from,input.text].every(value=>typeof value==='string' && !!value)) &&
      !!source.selection?.quote && !source.answerRef && !source.receiptSource && !source.todoId && key===noteSelectionTaskKey(source,text);
  }
  if (source.receiptSource !== undefined) {
    const clip=source.receiptSource;
    return !!clip && [clip.receiptId,clip.projectId,clip.taskId,clip.quote].every(v=>typeof v==='string' && !!v.trim()) &&
      Number.isSafeInteger(clip.offset) && clip.offset>=0 && !source.answerRef && !source.todoId &&
      key===noteSelectionTaskKey(source,text);
  }
  if (source.answerRef !== undefined) {
    const ref = source.answerRef;
    return !!ref && typeof ref.id === 'string' && !!ref.id && (ref.scope === 'full' || ref.scope === 'excerpt') &&
      typeof ref.answerHash === 'string' && /^[a-f0-9]{64}$/.test(ref.answerHash) && !!source.selection?.quote && !source.todoId &&
      (ref.projectId === undefined || (typeof ref.projectId === 'string' && !!ref.projectId)) &&
      key === noteSelectionTaskKey(source,text);
  }
  return key === noteTaskKey(source.noteId, source.lineIndex, text) || key === noteSelectionTaskKey(source,text);
}

// 0.25.2 and earlier stored the quote and its fingerprint but no navigable note ID.
// Only link a historical input when the original note, line and quote verify together.
export function legacyNoteSources(projects: Snapshot[], notes: KnowledgeNote[]) {
  const found = new Map<string, NoteSourceRef>();
  const byQuote = new Map<string, Set<string>>();
  for (const project of projects) for (const task of Object.values(project.tasks)) for (const input of task.inputs ?? []) {
    if (input.noteSource || !/^note-[a-f0-9]{64}$/.test(input.id)) continue;
    const split = input.text.indexOf('\n');
    if (split < 0) continue;
    const quote = input.text.slice(split + 1);
    const keys = byQuote.get(quote) ?? new Set<string>();
    keys.add(input.id);
    byQuote.set(quote, keys);
  }
  if (!byQuote.size) return found;
  for (const note of notes) note.body.split('\n').forEach((line, lineIndex) => {
    const text = todoLineText(line);
    const keys = byQuote.get(text);
    if (!keys) return;
    const key = noteTaskKey(note.id, lineIndex, text);
    if (keys.has(key)) found.set(key, { noteId: note.id, lineIndex, todoId: note.todos?.find(todo => todo.lineIndex === lineIndex)?.id });
  });
  return found;
}
