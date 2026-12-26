import type {KnowledgeNote} from './knowledgeNotes';
import type {StudioRequest,StudioResult} from './travelStudio';

/** Only finish the admitted direct question. Never apply its answer to the document. */
export function attachDirectNoteReply(note:KnowledgeNote|undefined,input:StudioRequest,result:StudioResult,admitted:KnowledgeNote,timing?:import('./studioProgress').StudioTiming){
  const studio=note?.studio;
  const original=admitted.studio?.turns.find(t=>t.id===input.requestId);
  // A newer body is allowed while waiting. The receipt belongs to the revision
  // at admission and must never be rebased onto that newer text.
  if(!note||note.archivedAt||note.id!==input.noteId||admitted.id!==note.id||
    admitted.revision!==input.revision||note.revision<input.revision||note.specProjectId||
    studio?.kind!=='note'||studio.work?.owner||admitted.studio?.kind!=='note'||admitted.studio.work?.owner||
    (studio.membershipRevision??0)!==(admitted.studio.membershipRevision??0)||
    input.direct!==true||input.mode!=='note'||result.mode!=='note'||result.noteId!==note.id||
    result.revision!==input.revision||result.requestId!==input.requestId||
    result.sourceIds.length!==1||result.sourceIds[0]!==note.id+'@'+input.revision||
    !result.raw.trim()||result.shape.answer!==result.raw)return false;
  const turn=studio.turns.find(t=>t.id===input.requestId);
  if(!original?.direct||original.question!==input.question||original.stopped||original.error||original.result||
    !turn?.direct||turn.at!==original.at||turn.mode!=='note'||turn.memoryScope||turn.question!==input.question||
    turn.stopped||turn.error||turn.dismissed||turn.result||turn.candidates||
    turn.work||turn.reference||turn.workspace||turn.channel)return false;
  turn.result=result;
  if(timing)turn.timing=timing;
  if(note.updatedAt<result.at)note.updatedAt=result.at;
  return true;
}
