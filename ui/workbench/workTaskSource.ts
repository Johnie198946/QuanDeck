import type {NoteTaskSource} from '../../src/components/knowledge/NoteTaskDialog';
import {receiptSelection} from '../../src/data/noteReceipts';
import type {KnowledgeNote} from '../../src/data/knowledgeNotes';
import {pinWorkText,type NoteWorkRow,type WorkText} from '../../src/data/projections/noteWork';

export function workTaskSource(note:KnowledgeNote,body:string,projectId:string,rows:NoteWorkRow[],items:WorkText[],onSaved:()=>void,plan?:string):NoteTaskSource|undefined{
  const sources=items.map(item=>rows.find(row=>row.taskId===item.taskId));
  const anchor=sources.find(row=>row&&receiptSelection(row.anchor,body));
  const selection=anchor&&receiptSelection(anchor.anchor,body);
  if(!items.length||sources.some(row=>!row)||!selection||!anchor)return;
  const pins=items.map((item,i)=>pinWorkText(sources[i]!,item));
  // One return location, never an inferred link with a nearby reminder.
  // The picker validates the selected texts again on submission.
  return {noteId:note.id,noteTitle:note.title,selected:true,selection,lineIndex:anchor.anchor.lineIndex,
    text:'新回复将回到「'+anchor.title+'」的原文位置',fromWork:{projectId,taskIds:sources.map(row=>row!.taskId),pins,plan,onSaved}};
}
