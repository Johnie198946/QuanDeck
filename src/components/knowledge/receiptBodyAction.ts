import { blockMarkdown, blockNode, type BlockKind } from '../../../ui/workbench/NoteBlocks';
import { hashText } from '../../data/contentHash';
import { createNoteTodo, mutateKnowledge } from '../../data/knowledgeStore';
import { locateSelection, makeSelection, updateNote, type KnowledgeNote, type NoteSelection, type ReceiptClipSource } from '../../data/knowledgeNotes';
import { todoLineText } from '../../data/noteTodos';
import { flushDraft, syncSavedNote, type DraftSession } from './noteDraft';

function clipKey(source:ReceiptClipSource) {
  return hashText(JSON.stringify([source.receiptId,source.projectId,source.taskId,source.offset,source.quote]));
}

function savedExcerpt(note:KnowledgeNote,source:ReceiptClipSource) {
  const selection=note.receiptTodoLines?.[clipKey(source)];
  const at=selection && locateSelection(note.body,selection);
  if (at===undefined || !selection) return;
  const lineIndex=note.body.slice(0,at).split('\n').length-1;
  if(note.body.split('\n')[lineIndex]!==selection.quote) return;
  return {lineIndex, todo:note.todos?.find(todo=>!todo.follows && todo.lineIndex===lineIndex)};
}

export function receiptTodo(note:KnowledgeNote,source:ReceiptClipSource) {
  return savedExcerpt(note,source)?.todo;
}

// Body tools need a real editable line. Keep the new line and its schedule entry in one
// knowledge transaction, with the receipt identity distinguishing identical quotations.
export async function applyReceiptBodyAction(session:DraftSession, source:ReceiptClipSource, anchor:NoteSelection, kind:BlockKind|'todo') {
  await flushDraft(session,true);
  const quote=source.quote.trim().replace(/\s+/g,' ');
  const asText=quote.replace(/[\\`*_~\[\]<>#|]/g,'\\$&').replace(/^(\d+)([.)])/, '$1\\$2').replace(/^([+>-]) /,'\\$1 ');
  const todo=kind==='todo' ? await createNoteTodo(todoLineText(asText),0) : undefined;
  const block=kind==='todo' ? '' : blockMarkdown(blockNode(kind,kind==='idea' ? source.quote : undefined)).trim();
  const fragment=kind==='todo' ? asText : kind==='idea' ? block : asText+'\n\n'+block;
  const library=await mutateKnowledge(library=>{
    const index=library.notes.findIndex(n=>n.id===session.noteId && !n.archivedAt);
    const note=library.notes[index];
    if(!note || session.discarded || session.view.dirty || session.view.body!==note.body) throw Error('笔记刚有变化，请重新选择。');
    const saved=kind==='todo' ? savedExcerpt(note,source) : undefined;
    if(saved) {
      if(todo && !saved.todo) (note.todos??=[]).push({...todo,lineIndex:saved.lineIndex});
      return;
    }
    const at=locateSelection(note.body,anchor);
    if(at===undefined) throw Error('任务原文位置已变化，请先恢复原文。');
    const nextLine=note.body.indexOf('\n',at+anchor.quote.length);
    const end=nextLine<0 ? note.body.length : nextLine;
    const body=note.body.slice(0,end)+'\n\n'+fragment+note.body.slice(end);
    if(body.length>50_000) throw Error('笔记过长，请缩短所选内容。');
    const updated=updateNote(note,{title:note.title,body,editVisit:session.activeVisit},new Date().toISOString());
    if(todo) {
      const lineIndex=body.slice(0,end+2).split('\n').length-1;
      (updated.todos??=[]).push({...todo,lineIndex});
      updated.receiptTodoLines={...updated.receiptTodoLines,[clipKey(source)]:makeSelection(body,end+2,end+2+fragment.length)};
    }
    library.notes[index]=updated;
  },session.noteId);
  const latest=library.notes.find(n=>n.id===session.noteId);
  if(latest)syncSavedNote(session,latest);
}
