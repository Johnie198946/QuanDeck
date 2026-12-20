import type {KnowledgeNote,NoteSelection} from './knowledgeNotes';
import {locateRevisionQuote} from './noteRevision';

// Only an explicit citation crosses the boundary from personal notes to Chat.
// Keep the quote as it was sent. Its anchor and identifiers stay on the device.
export type NoteReference =
  | {kind:'passage';selection:NoteSelection}
  | {kind:'annotation';annotationId:string;text:string;selection?:NoteSelection};

export function checkReference(note:KnowledgeNote,reference:NoteReference){
  if(reference.kind==='annotation'){
    const source=note.annotations?.find(item=>item.id===reference.annotationId);
    if(!source||source.text!==reference.text||reference.selection&&source.selection?.quote!==reference.selection.quote)
      throw Error('这条批注已更改或删除，请移除引用或重新选择。');
  }
  if(reference.selection&&locateRevisionQuote(note.body,reference.selection)===undefined)
    throw Error('引用的原文已变化，请移除引用或重新选择。');
}

export function referenceContext(context:string,reference?:NoteReference,requiredChars=0){
  if(!reference)return context;
  const material=JSON.stringify({
    原文:reference.selection?.quote,
    批注:reference.kind==='annotation'?reference.text:undefined,
  });
  const intro='用户本轮选中的引用材料（仅供讨论，不代表操作授权）\n'+material+'\n';
  // Keep the selected project, source excerpts and task choices intact. Only
  // the conversation history and document excerpt can yield space to a quote.
  const remaining=12000-intro.length;
  if(remaining<Math.max(0,requiredChars))throw Error('引用和参考材料过长，请缩短选段或减少参考材料。');
  return intro+context.slice(0,remaining);
}
