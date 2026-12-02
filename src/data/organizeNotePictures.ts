import {readKnowledge} from './knowledgeStore';
import {analyzeNotePictures,hasPictureAI,pictureAnalysisForFile} from './pictureAI';
import {applyPictureSuggestions} from './notePictureGallery';

const noteQueues=new Map<string,Promise<void>>();
function ownNotePictureUpdates(noteId:string,work:()=>Promise<void>) {
  const previous=noteQueues.get(noteId)??Promise.resolve();
  const next=previous.catch(()=>undefined).then(work);
  noteQueues.set(noteId,next);
  const release=()=>{if(noteQueues.get(noteId)===next)noteQueues.delete(noteId);};
  next.then(release,release);
  return next;
}

/** Recover completed per-file receipts even if another photo in the batch failed. */
export async function organizeNotePictures(noteId:string,requested:string[]) {
  return ownNotePictureUpdates(noteId,async()=>{
    const original=(await readKnowledge()).notes.find(n=>n.id===noteId&&!n.archivedAt);
    if(!original)throw Error('来源笔记已移除。');
    const pending=original.attachments.filter(file=>requested.includes(file.id)&&!original.pictureGallery?.pictures[file.id]?.revision);
    if(!pending.length)return;
    const missing=pending.filter(file=>!pictureAnalysisForFile(original,file));
    const supported=missing.filter(file=>['image/png','image/jpeg','image/gif','image/webp'].includes(file.type)&&file.size>0&&file.size<=8*1024*1024);
    let failure=missing.length>supported.length?'部分图片超出读图范围。可整理 8 MB 以内的 PNG、JPEG、GIF 或 WebP。':'';
    if(supported.length){
      if(!hasPictureAI())throw Error('可在桌面端连接支持读图的 Agent 来按用途整理。');
      try{await analyzeNotePictures(noteId,supported.map(file=>file.id));}
      catch(error){failure=error instanceof Error?error.message:'图片识别失败，可以重试。';}
    }
    const latest=(await readKnowledge()).notes.find(n=>n.id===noteId);
    if(!latest)throw Error('来源笔记已移除。');
    const results=pending.flatMap(file=>pictureAnalysisForFile(latest,file)??[]);
    if(results.length)await applyPictureSuggestions(noteId,results,new Map(pending.map(f=>[f.id,undefined])));
    if(failure)throw Error(failure);
  });
}
