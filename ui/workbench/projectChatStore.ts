import type { KnowledgeNote } from '../../src/data/knowledgeNotes';
import { mutateKnowledge } from '../../src/data/knowledgeStore';
import { materialId, type ChatMaterial } from './chatMaterials';
import type { ChatNote, ProjectChatTurn } from '../../src/data/projectChatRecords';
export type { ChatNote, ProjectChatTurn, ChatReply } from '../../src/data/projectChatRecords';
import { analysisNoteId } from './projectAnalysisNotes';
import {hasSecret,isLocalOnly} from '../../src/data/chat/privacy';

export function chatHistory(note?: KnowledgeNote): ProjectChatTurn[] {
  return (note as ChatNote | undefined)?.projectAnalysisChat ?? [];
}

function write(projectId: string, change: (rows: ProjectChatTurn[],note:ChatNote) => void) {
  const id = analysisNoteId(projectId);
  return mutateKnowledge(lib => {
    const note = lib.notes.find(n => n.id === id && !n.archivedAt) as ChatNote | undefined;
    if (!note) throw Error('这篇项目分析已移除，请返回项目列表。');
    change(note.projectAnalysisChat ??= [],note);
  });
}
export function beginChatTurn(projectId: string, turn: ProjectChatTurn, previous?: ProjectChatTurn) {
  // Mark the saved attempt, never an unsent draft or an old interrupted turn.
  if(turn.status==='working'&&!isLocalOnly(turn.question)&&!hasSecret(turn.question))
    turn={...turn,memoryInput:true};
  return write(projectId, (rows,note) => {
    const index = rows.findIndex(row => row.id === turn.id);
    if (previous) {
      const original = rows.find(row => row.id === previous.id && row.attempt === previous.attempt);
      if (!original) throw Error('这条消息已在另一个窗口更新。');
      // An answered retry is a new turn, with the original question and already-owned materials.
      if (original.status === 'answered' && index < 0) {
        rows.push({...turn, question:original.question, scope:original.scope, quote:original.quote, materials:original.materials});
        return;
      }
      if (original.id !== turn.id) throw Error('原消息已变化，请刷新后重试。');
    }
    if(index < 0) {
      const consumed=new Set((turn.materials??[]).map(materialId));
      if([...consumed].some(id=>!note.projectChatDraftMaterials?.some(m=>materialId(m)===id))) throw Error('聊天附件已变化，请核对后重新发送。');
      note.projectChatDraftMaterials=note.projectChatDraftMaterials?.filter(m=>!consumed.has(materialId(m)));
      rows.push(turn);
    }
    else if (rows[index].status !== 'answered' && rows[index].status !== 'guide') rows[index] = turn;
    else throw Error('这条消息已有回复。');
  });
}
export function updateChatTurn(projectId: string, id: string, attempt: string, patch: Partial<ProjectChatTurn>) {
  return write(projectId, rows => {
    const turn = rows.find(row => row.id === id);
    if (!turn || turn.attempt !== attempt) throw Error('这条消息已在另一个窗口更新。');
    if (patch.status === 'answered' && turn.status !== 'answered') turn.answeredAt = new Date().toISOString();
    Object.assign(turn, patch);
  });
}

export function changeChatDraftMaterial(project:string,entry:ChatMaterial,remove=false) {
  return write(project,(_rows,note)=>{
    const items=note.projectChatDraftMaterials??=[],id=materialId(entry);
    if(remove && !items.some(m=>materialId(m)===id))throw Error('附件已移除或已发送，请刷新后重试。');
    note.projectChatDraftMaterials=remove?items.filter(m=>materialId(m)!==id):
      items.some(m=>materialId(m)===id)?items:[...items,entry];
  });
}

export function saveReplyCollection(projectId:string,id:string,collected:boolean,name?:string,folderId?:string) {
  return write(projectId,(_rows,note)=>{
    const ids=new Set(note.projectCollectedReplies??[]);
    if(collected) {
      if(folderId){
        const folder=note.projectCollectionIndex?.folders.find(row=>row.id===folderId);
        if(!folder)throw Error('目标收藏夹已移除，请重新选择。');
        folder.itemIds=[...new Set([...folder.itemIds,'saved:'+id])];
      }
      if (!ids.has(id)) note.projectCollectionTimes={...note.projectCollectionTimes,[id]:new Date().toISOString()};
      ids.add(id);
      if(name?.trim()) note.projectCollectionNames={...note.projectCollectionNames,[id]:name.trim()};
    } else {
      ids.delete(id);
      if(note.projectCollectionTimes) delete note.projectCollectionTimes[id];
      if(note.projectCollectionIndex){
        for(const folder of note.projectCollectionIndex.folders)folder.itemIds=folder.itemIds.filter(key=>key!=='saved:'+id);
        delete note.projectCollectionIndex.itemTags['saved:'+id];
      }
      if(note.projectCollectionNames) delete note.projectCollectionNames[id];
    }
    note.projectCollectedReplies=[...ids];
  });
}
