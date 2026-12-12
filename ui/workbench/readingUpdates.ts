import { readingTextChanges, isReadingTextEdit } from '../../src/data/noteTextEdits';
import type { KnowledgeNote, NoteChange, NoteExpansion } from '../../src/data/knowledgeNotes';
import { locateSelection } from '../../src/data/knowledgeNotes';
import { receiptSelection, type NoteReceipt, type ReceiptAnchor } from '../../src/data/noteReceipts';
import type { ScheduleProgress } from '../../src/data/scheduleProgress';
import type { ProgressRow } from '../../src/components/knowledge/noteProgressRows';

import { readingChangeRanges, type ChangedRange } from '../../src/data/projections/readingChangeRanges';

export type ReadingUpdate={id:string; at:string; label:string; text:string; before?:string; ranges?:ChangedRange[]; line?:number; receipt?:NoteReceipt; answer?:NoteExpansion};
export function readingTextUpdates(note: KnowledgeNote, changes: NoteChange[]): ReadingUpdate[] {
  const edits = readingTextChanges(changes);
  const ranges = readingChangeRanges(note, note.body, edits, isReadingTextEdit);
  return edits.flatMap((edit, index) => {
    if (!isReadingTextEdit(edit)) return [];
    const positions = ranges.get(index);
    return [{
      id: 'change-' + index, at: edit.at, label: edit.field + (edit.after ? ' · 修改' : ' · 删除'),
      text: edit.after, before: edit.before, ranges: positions, line: positions?.[0]?.line,
    }];
  });
}

export function readingUpdates(note:KnowledgeNote,body:string,edits:ReadingUpdate[],progress:ProgressRow[],anchors:ReceiptAnchor[], projectMarks:{events:ScheduleProgress[]}[]) {
  const result:ReadingUpdate[] = body === note.body ? [...edits] : edits.map(edit => ({...edit, line: undefined, ranges: undefined}));
  const savedProgress=new Map<string,{event:ScheduleProgress;line?:number}>();
  for(const todo of note.todos??[])for(const event of [...(todo.progress??[]),...(todo.followup?.progress??[])])
    savedProgress.set(event.id,{event});
  for(const mark of projectMarks)for(const event of mark.events)savedProgress.set(event.id,{event});
  for(const row of progress)for(const event of row.events)savedProgress.set(event.id,{event,line:row.lineIndex});
  for(const {event,line} of savedProgress.values())
    result.push({id:'progress-'+event.id,at:event.at,label:'日程进展',text:event.text,line});
  for(const answer of note.expansions) {
    if(!answer.answer.trim())continue;
    const offset=locateSelection(body,answer.selection);
    const line=offset===undefined?undefined:body.slice(0,offset).split('\n').length-1;
    result.push({id:'answer-'+answer.id,at:answer.at,label:'选段补充',text:answer.question,answer,
      line,ranges:offset!==undefined && line!==undefined?[{start:offset,end:offset+answer.selection.quote.length,line}]:undefined});
  }
  const reported=new Set<string>();
  for(const anchor of anchors) {
    const matched=receiptSelection(anchor,body), offset=matched && locateSelection(body,matched);
    const line=offset===undefined ? undefined : body.slice(0,offset).split('\n').length-1;
    for(const receipt of anchor.receipts) if(!reported.has(receipt.id)) {
      reported.add(receipt.id);
      result.push({id:'receipt-'+receipt.id,at:receipt.at,label:'任务'+receipt.kind,text:receipt.title+(receipt.text?'\n'+receipt.text:''),line,receipt});
    }
  }
  return result.sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
}
