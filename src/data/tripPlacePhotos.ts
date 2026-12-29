import {KNOWLEDGE_FILES,type KnowledgeNote} from './knowledgeNotes';
import {guidePicture} from './tripMaterials';
import {saveOutputFile,removeOutputFile} from './outputFiles';
import {checkPhotoSet} from './photoUpload';
import {albumLimit,checkedPlaceUrl,type PlacePhoto,type PhotoOrigin} from './tripPlaceCapture';
import type {StudioPlace} from './travelStudio';
import type {OutputAttachment} from './types';

export type PhotoInput=PhotoOrigin&{key:string;file:File};
export type PhotoEdit={add:PhotoInput[];remove:string[];cover?:string;google?:string[]};
export function webPictures(images:string[],source:string,origins?:PhotoOrigin[]):PhotoInput[]{
  return images.slice(0,albumLimit).map((data,i)=>({key:'web-'+i,source:origins?.[i]?.source||source,credit:origins?.[i]?.credit,file:guidePicture(data,i)}));
}

// A thumbnail is an ordinary note attachment. Only IDs and the public page
// are part of the place. Browser tokens and provider media URLs stay out.
export async function preparePlacePhotos(edit?:PhotoEdit){
  const added:{key:string;file:OutputAttachment;photo:PlacePhoto}[]=[];
  const discard=async(ids:string[])=>Promise.allSettled(ids.map(id=>removeOutputFile(KNOWLEDGE_FILES,id)));
  const rollback=()=>discard(added.map(a=>a.file.id));
  if(edit?.add.length){
    if(edit.add.length>albumLimit)throw Error('每个地点最多保留 '+albumLimit+' 张照片。');
    checkPhotoSet(edit.add.map(p=>p.file));
    try{
      for(const item of edit.add){
        if(item.source&&checkedPlaceUrl(item.source)!==item.source)throw Error('图片来源无效。');
        const image=item.source?new File([item.file],item.file.name.replace(/^攻略配图/,'地点照片'),{type:item.file.type}):item.file;
        const file=await saveOutputFile(KNOWLEDGE_FILES,image);
        added.push({key:item.key,file,photo:{fileId:file.id,...item.source&&{source:item.source},...item.credit&&{credit:item.credit.slice(0,130)}}});
      }
    }catch(e){await rollback();throw e}
  }
  let unlinked:string[]=[];
  function apply(note:KnowledgeNote,place:StudioPlace|undefined,visible?:StudioPlace,late=false){
    unlinked=[];
    if(!place?.capture||!edit||!added.length&&!edit.remove.length&&!edit.cover)return;
    const album=place.capture.album??={photos:[],hidden:[]};
    const existing=album.photos.filter(p=>note.attachments.some(f=>f.id===p.fileId));
    const kept=existing.filter(p=>!edit.remove.includes(p.fileId));
    const publicPhotos=[...place.profile.photos,...visible?.profile.photos??[],...visible?.profile.photoLinks??[]];
    // A Google photo is always resolved from the selected place at render
    // time. Only the preference for a specific picture survives a session.
    const known=(id:string)=>publicPhotos.some(p=>p.url===id)||/^google:[\da-f]{64}$/u.test(id)&&edit.google?.includes(id);
    for(const id of edit.remove)if(known(id)&&!album.hidden.includes(id))album.hidden.push(id);
    if(album.cover&&edit.remove.includes(album.cover))delete album.cover;
    const ids=new Set(kept.map(p=>p.fileId));
    const hashes=new Map(note.attachments.flatMap(f=>f.sha256&&ids.has(f.id)?[[f.sha256,f.id] as const]:[]));
    const fresh:PlacePhoto[]=[];
    for(const {key,file,photo} of added){
      const duplicate=file.sha256&&hashes.get(file.sha256);
      if(duplicate){if(edit.cover===key)album.cover=duplicate;continue}
      if(kept.length+fresh.length>=albumLimit)break;
      if(file.sha256)hashes.set(file.sha256,file.id);
      note.attachments.push({...file,inline:true});
      fresh.push(photo);
      if(edit.cover===key)album.cover=file.id;
    }
    album.photos=late?[...kept,...fresh]:[...fresh,...kept];
    if(edit.cover&&(ids.has(edit.cover)||known(edit.cover)))album.cover=edit.cover;
    // Unlink only a file from this album and only if no other note content
    // uses it. An original attached by another feature is never ours to delete.
    const removed=existing.filter(p=>!ids.has(p.fileId));
    if(removed.length){
      const content=JSON.stringify({...note,attachments:undefined});
      unlinked=removed.map(p=>p.fileId).filter(id=>!content.includes(id));
      note.attachments=note.attachments.filter(f=>!unlinked.includes(f.id));
    }
    if(fresh.length)note.deferStoryAnalysis=true;
  }
  async function finish(note?:KnowledgeNote){
    const unused=added.map(a=>a.file.id).filter(id=>!note?.attachments.some(f=>f.id===id));
    await discard([...unused,...unlinked]);
  }
  return {apply,finish,rollback};
}
