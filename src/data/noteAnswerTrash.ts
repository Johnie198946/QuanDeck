import { mutateKnowledge } from './knowledgeStore';

// Keep the original expansion, including its travel cards and anchor. The
// deleted item does not own any other turn, the source text or saved clips.
export async function moveNoteAnswer(noteId:string, answerId:string, restore=false) {
  await mutateKnowledge(library=>{
    const note=library.notes.find(item=>item.id===noteId);
    if(!note)throw Error('笔记已移除');
    const removed=note.removedFollowUps ?? [];
    const visible=note.expansions;
    const index=visible.findIndex(answer=>answer.id===answerId);
    if(!restore) {
      if(index<0)return;
      const [answer]=visible.splice(index,1);
      note.removedFollowUps=[...removed,{answer,index}];
      return;
    }
    const target=removed.find(entry=>entry.answer.id===answerId);
    if(!target)return;
    // Indices in old records refer to the visible list at deletion time.
    // Replay in reverse so even out-of-order restores retain their positions.
    const ordered=[...visible];
    for(const entry of removed.slice().reverse()) {
      if(!ordered.some(item=>item.id===entry.answer.id)) ordered.splice(entry.index,0,entry.answer);
    }
    note.removedFollowUps=removed.filter(item=>item.answer.id!==answerId).map(({answer})=>{
      const position=ordered.findIndex(item=>item.id===answer.id);
      ordered.splice(position,1);
      return {answer,index:position};
    });
    note.expansions=ordered;
  },noteId);
}
