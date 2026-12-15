import {hashText} from './contentHash';
import type {KnowledgeNote} from './knowledgeNotes';
import type {NoteReceipt,ReceiptAnchor} from './noteReceipts';
import {noteExpansionTravelFields} from './noteTravelContext';
import {receiptFlightResults} from './receiptFlightResults';
import {receiptNarrative} from './receiptNarrative';

export type TravelReply=Pick<NoteReceipt,'id'|'at'|'title'|'travelCards'|'travelRequest'|'travelContext'|'travelRequestedAt'|'replyTurn'> & Partial<Pick<NoteReceipt,'projectId'|'taskId'>>;
export function receiptFlightKey(reply:TravelReply,index:number) {
  const turn=reply.replyTurn;
  const identity=turn?'reply:'+JSON.stringify([turn.sessionId,turn.roundId]):reply.id;
  return hashText(JSON.stringify([identity,index]));
}

export function receiptFlightInput(reply:TravelReply,body:string,noteTitle?:string) {
  return {body,request:reply.travelRequest||reply.title,context:[reply.travelContext,reply.title,noteTitle].filter(Boolean).join('\n'),
    createdAt:reply.travelRequestedAt||reply.at};
}

// Earlier saved flight blocks kept only the identifier derived from the exact answer and card.
export function originalReceiptFlight(blockId:string,note:KnowledgeNote,anchors:readonly ReceiptAnchor[]=[]) {
  if(!/^receipt-flight:[a-f0-9]{64}$/.test(blockId))return;
  const key=blockId.slice('receipt-flight:'.length);
  function fromReply(reply:TravelReply,body:string,edited=false) {
    const input=receiptFlightInput(reply,body,note.title);
    if(!edited){
      const match=reply.travelCards?.find((card,index)=>card.kind==='flights' && receiptFlightKey(reply,index)===key);
      if(match)return receiptFlightResults({...input,structured:match});
    }
    if(receiptFlightKey(reply,-1)===key)return receiptFlightResults(input);
  }
  for(const anchor of anchors){
    if(anchor.noteId!==note.id)continue;
    for(const row of anchor.receipts){
      const original=receiptNarrative(row.entry?.record.text??row.text).body;
      const text=note.receiptEdits?.[row.id]??original;
      const result=fromReply(row,text,text!==original);
      if(result)return result;
    }
  }
  for(const answer of note.expansions){
    const reply={id:answer.id,at:answer.at,title:answer.question,...noteExpansionTravelFields(answer,note.expansions)};
    const result=fromReply(reply,answer.answer);
    if(result)return result;
  }
}
