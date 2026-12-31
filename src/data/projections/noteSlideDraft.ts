import type {KnowledgeNote} from '../knowledgeNotes';
import type {NoteWorkGroup} from './noteWork';
import {canRevise,outlineOwner} from '../outlineRevision';
import {currentSlideTarget,sameOrigin,turnOutlineText} from '../slideDraft';
import {taskObjective} from '../taskRouting';
import {allowsSlideDraft,presentationInstruction} from '../requestRouting';
import type {PageOrigin} from '../notePages';

type Candidate={from:PageOrigin;text:string;goal?:string;mode:'create'|'repair'|'revise'};

// The task pane and a reopened note see the same public, non-discarded
// receipt. Never use a worker's intermediate answer or an unrelated project.
export function pendingSlideDraft(note:KnowledgeNote,groups:NoteWorkGroup[]):Candidate|undefined{
  const items=note.pageBook?.items??[],from=items[0]?.from;
  if(note.archivedAt||note.specProjectId||note.studio?.kind!=='note')return;
  const revision=!!items.length&&canRevise(note.pageBook);
  if(items.length&&!revision){
    if(!from||items.some(p=>p.slide||p.outlineNumber||!sameOrigin(p.from,from)))return;
    if('turnId' in from){
      const text=turnOutlineText(note,from.turnId);
      if(text)return {from,text,mode:'repair'};
      return;
    }
  }
  const ready:Candidate[]=[];
  for(const {snapshot,rows} of groups){
    const projectId=snapshot.project.id;
    if(snapshot.project.deletedAt||note.studio.work?.owner&&note.studio.work.owner.project!==projectId)continue;
    for(const {taskId,latest,material,anchor} of rows){
      const task=snapshot.tasks[taskId],text=material?.text;
      if(!task||!latest||!text||!anchor||anchor.noteId!==note.id||snapshot.deletedTasks?.[taskId]||
        latest.silent||latest.itemId||latest.replyTurn?.discarded||latest.taskId!==taskId||latest.projectId!==projectId||
        note.receiptEdits?.[latest.id]!==undefined)continue;
      const origin={projectId,taskId,receiptId:latest.id};
      if(revision&&sameOrigin(outlineOwner(note.pageBook),origin))continue;
      if(from&&!revision){
        if(sameOrigin(from,origin))return {from,text,mode:'repair'};
        continue;
      }
      const input=task.inputs?.find(i=>i.noteSource?.noteId===note.id&&i.noteSource.slideTarget);
      const target=input?.noteSource?.slideTarget;
      const goal=task.noteGoal||taskObjective(task);
      if(note.studio.work?.owner?.sub&&note.studio.work.owner.sub!==task.subprojectId)continue;
      if(!input||!target||!currentSlideTarget(note,target)||task.manualClosure||latest.at<input.at||
        !allowsSlideDraft(goal)||!presentationInstruction(goal))continue;
      ready.push({from:origin,text,goal,mode:revision?'revise':'create'});
    }
  }
  // Two simultaneous commissions must never silently choose each other's deck.
  return ready.length===1?ready[0]:undefined;
}
