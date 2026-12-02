import {editDraft,flushDraft,type DraftSession} from '../../src/components/knowledge/noteDraft';
import {pictureLegend,type PictureInfo} from '../../src/data/notePictureGallery';
import {renderPictureReference} from '../../src/data/pictureComposition';
import {saveOutputFile,removeOutputFile} from '../../src/data/outputFiles';
import {KNOWLEDGE_FILES} from '../../src/data/knowledgeNotes';
import type {OutputAttachment} from '../../src/data/types';

export async function uploadGalleryPictures(session:DraftSession,files:File[]):Promise<OutputAttachment[]> {
  const staged:OutputAttachment[]=[];
  try{
    for(const file of files){
      if(!/^image\/(png|jpeg|gif|webp|hei[cf])$/iu.test(file.type) && !/\.hei[cf]$/iu.test(file.name))throw Error('请选择 PNG、JPEG、WebP、GIF 或 HEIC 图片。');
      staged.push(await saveOutputFile(KNOWLEDGE_FILES,file));
    }
    if(session.discarded)throw Error('笔记已关闭。');
  }catch(error){
    await Promise.allSettled(staged.map(file=>removeOutputFile(KNOWLEDGE_FILES,file.id)));throw error;
  }
  editDraft(session,{incoming:[...session.view.incoming,...staged]});
  const note=await flushDraft(session,true);
  if(!note || staged.some(file=>!note.attachments.some(ref=>ref.id===file.id)))throw Error('图片尚未保存，请检查笔记保存状态。');
  return staged;
}
export async function insertGalleryReference(session:DraftSession,original:OutputAttachment,info:PictureInfo|undefined) {
  let file=original;
  if(info){
    file=await saveOutputFile(KNOWLEDGE_FILES,await renderPictureReference(session.noteId,original,info));
    if(session.discarded){await removeOutputFile(KNOWLEDGE_FILES,file.id);throw Error('笔记已关闭。');}
  }
  const title=(info?.title??file.name).replace(/[\[\]\\\n]/gu,' ');
  const body=[session.view.body.trimEnd(),'!['+title+'](attachment:'+file.id+')',info?pictureLegend(info):''].filter(Boolean).join('\n\n');
  const incoming=info?[...session.view.incoming,{...file,inline:true,pictureSourceId:original.id}]:session.view.incoming;
  editDraft(session,{body,incoming});
  if(!await flushDraft(session,true))throw Error('引用尚未保存。');
}
