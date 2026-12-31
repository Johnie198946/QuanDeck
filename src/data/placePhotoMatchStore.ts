import {desktopHost} from '../integration/desktop';
import {mutateStudio,readDiscovery} from './discoveryStore';
import {tripOwner} from './tripContinuity';
import {albumId,autoMatch,currentPhotoMatch,photoMatchScope,type PhotoMatchRecord,type PhotoMatchSource,type PostRow,type PostSelection} from './placePhotoMatch';
import {hasSecret,isLocalOnly} from './chat/privacy';
import type {KnowledgeNote} from './knowledgeNotes';

const changed=()=>Error('图片或旅行已变化，请重新打开后配图。');

// One isolated visual request, never a new chat goal. In a temporary
// conversation passive mutation only touches the live window's copy.
export async function requestPlacePhotos(note:KnowledgeNote,entry:PhotoMatchRecord['entry'],rows:PostRow[],selection:PostSelection,
    source:PhotoMatchSource,agentConnectionId:string|undefined,signal:AbortSignal){
  const host=desktopHost();
  if(!host?.matchPlacePhotos)throw Error('请在支持读图的桌面客户端中使用智能配图。');
  const {matchKey,photoIds}=source,s=note.studio;
  if(!matchKey||!photoIds?.length)throw Error('请重新读取这篇笔记的配图。');
  if(!s||!rows.length||isLocalOnly(s.seed)||hasSecret(s.seed))throw Error('请在当前旅行中手动选图。');
  const {places,photos}=photoMatchScope(rows,selection,photoIds);
  if(!places.length||!photos.length)throw Error('没有需要智能配图的地点或图片。');
  const temporary=!!readDiscovery(note.id);
  const requestId=crypto.randomUUID(),now=()=>new Date().toISOString();
  const record:PhotoMatchRecord={requestId,noteId:note.id,entry,action:'智能配图',revision:note.revision,
    owner:tripOwner(s),brief:s.briefRevision??0,places,photos,album:albumId(photoIds),at:now(),status:'pending',
    ...agentConnectionId&&{agentConnectionId}};
  const update=async(status:PhotoMatchRecord['status'],assigned?:number)=>{
    if(temporary&&!readDiscovery(note.id))throw changed();
    const library=await mutateStudio(note.id,lib=>{
      const current=lib.notes.find(n=>n.id===note.id);
      if(!current?.studio||current.archivedAt)throw changed();
      const log=current.studio.photoMatching??=[];
      const previous=log.find(a=>a.requestId===requestId);
      if(status==='pending'){
        signal.throwIfAborted();
        if(!currentPhotoMatch(current,record)||previous)throw changed();
        log.push(structuredClone(record));
      }else{
        if(!previous||previous.status!=='pending')throw changed();
        if((status==='ready'||status==='partial')&&(signal.aborted||!currentPhotoMatch(current,record)))throw changed();
        Object.assign(previous,{status,finished:now(),...assigned!==undefined&&{assigned}});
      }
    },true);
    const saved=library.notes.find(n=>n.id===note.id)?.studio?.photoMatching?.find(a=>a.requestId===requestId);
    if(saved?.status!==status)throw changed();
  };
  await update('pending');
  // The model may still be unwinding after cancellation. Settle the
  // preview and its record without waiting for that transport to return.
  let cancel!:(reason:unknown)=>void;
  const cancelled=new Promise<never>((_,reject)=>{cancel=reject});
  const stop=()=>{
    cancel(signal.reason);
    void host.stopAssistant?.(requestId).catch(()=>{});
  };
  signal.addEventListener('abort',stop,{once:true});
  try{
    signal.throwIfAborted();
    const answer=await Promise.race([cancelled,host.matchPlacePhotos({requestId,noteId:note.id,matchKey,...temporary&&{temporary:record}})]);
    signal.throwIfAborted();
    if(answer?.requestId!==requestId||!Array.isArray(answer.matches)||answer.matches.length!==photos.length||
      answer.matches.some((m,i)=>m.photo!==photos[i]||m.place&&!places.includes(m.place)||
        !Number.isInteger(m.confidence)||m.confidence<0||m.confidence>100||typeof m.reason!=='string'||
        m.reason.length>160||hasSecret(m.reason)||isLocalOnly(m.reason)))throw changed();
    const count=answer.matches.filter(autoMatch).length;
    await update(count===photos.length?'ready':'partial',count);
    return answer.matches;
  }catch(error){
    await update(signal.aborted?'stopped':'failed');
    throw error;
  }finally{signal.removeEventListener('abort',stop)}
}
