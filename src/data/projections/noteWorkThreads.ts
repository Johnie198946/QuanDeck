import type {KnowledgeNote,NoteExpansion,NoteSelection} from '../knowledgeNotes';
import {previewAnswerSelection} from '../answerAnchor';
import type {IdeaTaskRun} from '../noteIdeaFlow';
import {noteQuestionThreads} from '../noteQuestionThreads';
import {isCommentReceipt,receiptSelection,type NoteReceipt,type ReceiptAnchor} from '../noteReceipts';
import {locateRevisionQuote} from '../noteRevision';
import type {NoteWorkGroup} from './noteWork';

export interface WorkTurn {
  id:string; at:string; text:string; selection?:NoteSelection; adopted?:NoteSelection;
  answer?:NoteExpansion; receipt?:NoteReceipt; edited?:boolean;
}

export interface WorkThread {
  key:string; title:string; kind:'task'|'question'|'idea'|'manual';
  turns:WorkTurn[]; latest:WorkTurn; ideaId?:string;
}

export function workTaskKey(projectId:string,taskId:string,itemId?:string){
  return 'task:'+JSON.stringify([projectId,taskId,itemId]);
}

// The margin and work list use the same identities. A paragraph can have
// several tasks, and an item can have many versions but only one list row.
export function noteWorkThreads(note:KnowledgeNote,body:string,answers:NoteExpansion[],
  anchors:ReceiptAnchor[],groups:NoteWorkGroup[],ideaRuns:readonly IdeaTaskRun[]=[]){
  const threads:WorkThread[]=[];
  const tasks=new Map<string,WorkTurn[]>();
  const rows=new Map(groups.flatMap(g=>g.rows.map(row=>[workTaskKey(g.snapshot.project.id,row.taskId),row] as const)));
  const seen=new Set<string>();
  for(const anchor of anchors){
    if(anchor.noteId!==note.id||note.archivedAt)continue;
    for(const receipt of anchor.receipts){
      if(!isCommentReceipt(receipt)||receipt.silent||receipt.replyTurn?.discarded||seen.has(receipt.id))continue;
      // The work groups own visibility. A discarded or archived parent must
      // not reappear among child results just because an older reply survives.
      if(!rows.has(workTaskKey(receipt.projectId,receipt.taskId)))continue;
      seen.add(receipt.id);
      const key=workTaskKey(receipt.projectId,receipt.taskId,receipt.itemId);
      const id='receipt:'+receipt.id;
      const edited=note.receiptEdits?.[receipt.id];
      let turns=tasks.get(key);
      if(!turns)tasks.set(key,turns=[]);
      turns.push({id,receipt,at:receipt.at,text:edited??receipt.text,edited:edited!==undefined,
        selection:receiptSelection(anchor,body),adopted:note.commentEdits?.[id]});
    }
  }
  for(const [key,turns] of tasks){
    const row=rows.get(key);
    // For matching timestamps, keep the primary receipt chosen by noteWorkGroups.
    turns.sort((a,b)=>a.at.localeCompare(b.at)||
      Number(a.receipt?.id===row?.latest?.id)-Number(b.receipt?.id===row?.latest?.id));
    const latest=turns.at(-1)!;
    threads.push({key,kind:'task',turns,latest,title:row?.title||latest.receipt!.title});
  }
  for(const thread of noteQuestionThreads(answers.filter(a=>a.answer.trim()))){
    const turns=thread.turns.map(answer=>{
      const id='answer:'+answer.id;
      return {id,answer,at:answer.at,text:answer.answer,selection:previewAnswerSelection(body,answer),adopted:note.commentEdits?.[id]};
    });
    threads.push({key:thread.key,kind:thread.ideaId?'idea':'question',ideaId:thread.ideaId,
      turns,latest:turns.at(-1)!,title:thread.first.question});
  }
  for(const entry of note.annotations??[]){
    const key='manual:'+entry.id;
    const selection=entry.selection&&locateRevisionQuote(body,entry.selection)!==undefined?entry.selection:undefined;
    const latest={id:key,at:entry.at,text:entry.text,selection};
    threads.push({key,kind:'manual',title:entry.text,turns:[latest],latest});
  }
  const byId=new Map<string,WorkThread>();
  for(const thread of threads){
    byId.set(thread.key,thread);
    for(const turn of thread.turns)byId.set(turn.id,thread);
  }
  // A card with one task and no separate question belongs to that task.
  // Keep ambiguous links separate, including a task fed by several cards.
  const byCard=new Map<string,string|null>(),byTask=new Map<string,string|null>();
  function link(map:Map<string,string|null>,id:string,target:string){
    if(!map.has(id))map.set(id,target);
    else if(map.get(id)!==target)map.set(id,null);
  }
  for(const {projectId,taskId,cardId} of ideaRuns){
    const key=workTaskKey(projectId,taskId);
    if(!rows.has(key))continue;
    link(byCard,cardId,key);
    link(byTask,key,cardId);
  }
  const taskIdeas=new Map<string,string>();
  for(const [key,cardId] of byTask){
    if(!cardId||byCard.get(cardId)!==key||byId.has('idea:'+cardId))continue;
    taskIdeas.set(key,cardId);
    const thread=byId.get(key);
    if(thread)byId.set('idea:'+cardId,thread);
  }
  return {threads,byId,taskIdeas};
}

export type WorkThreads=ReturnType<typeof noteWorkThreads>;
