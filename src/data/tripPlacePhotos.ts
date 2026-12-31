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
        added.push({key:item.key,file,photo:{fileId:file.id,...item.source&&{source:item.source},...item.credit&&{credit:item.credit.slice(0,130)},...item.shared&&{shared:true}}});
        if(item.source&&!file.sha256){
          const hash=await crypto.subtle.digest('SHA-256',await image.arrayBuffer());
          file.sha256=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
        }
      }
    }catch(e){await rollback();throw e}
  }
  let unlinked:string[]=[];
  function attach(note:KnowledgeNote,{file,photo}:typeof added[number]){
    // The guide and independently editable albums can point at one copy.
    // Reuse is scoped to the exact source and content, even on re-import.
    const places=note.studio?.userPlaces??[];
    const refs=photo.shared&&file.sha256?new Set([
      ...places.flatMap(p=>p.capture?.album?.photos?.flatMap(i=>i.shared&&i.source===photo.source?[i.fileId]:[])??[]),
      ...note.studio?.collected?.flatMap(c=>c.url===photo.source&&c.guide?c.guide.imageIds:[])??[]
    ]):undefined;
    const prior=refs&&note.attachments.find(f=>refs.has(f.id)&&f.sha256===file.sha256);
    if(prior)return prior.id;
    if(!note.attachments.some(f=>f.id===file.id))note.attachments.push({...file,inline:true});
    return file.id;
  }
  function apply(note:KnowledgeNote,place:StudioPlace|undefined,visible?:StudioPlace,late=false,selection?:number[]){
    if(!place?.capture||!edit||!added.length&&!edit.remove.length&&!edit.cover)return;
    const album=place.capture.album??={photos:[],hidden:[]};
    const existing=album.photos.filter(p=>note.attachments.some(f=>f.id===p.fileId));
    const chosen=selection&&new Set(selection);
    const kept=existing.filter(p=>{
      if(edit.remove.includes(p.fileId))return false;
      if(!chosen||!p.shared)return true;
      const hash=note.attachments.find(f=>f.id===p.fileId)?.sha256;
      const index=added.findIndex(a=>a.photo.shared&&a.photo.source===p.source&&hash&&a.file.sha256===hash);
      return index<0||chosen.has(index);
    });
    const publicPhotos=[...place.profile.photos,...visible?.profile.photos??[],...visible?.profile.photoLinks??[]];
    // A Google photo is always resolved from the selected place at render
    // time. Only the preference for a specific picture survives a session.
    const known=(id:string)=>publicPhotos.some(p=>p.url===id)||/^google:[\da-f]{64}$/u.test(id)&&edit.google?.includes(id);
    for(const id of edit.remove)if(known(id)&&!album.hidden.includes(id))album.hidden.push(id);
    if(album.cover&&edit.remove.includes(album.cover))delete album.cover;
    const ids=new Set(kept.map(p=>p.fileId));
    if(album.cover&&existing.some(p=>p.fileId===album.cover)&&!ids.has(album.cover))delete album.cover;
    const hashes=new Map(note.attachments.flatMap(f=>f.sha256&&ids.has(f.id)?[[f.sha256,f.id] as const]:[]));
    const fresh:PlacePhoto[]=[];
    for(const [i,item] of added.entries()){
      if(chosen&&!chosen.has(i))continue;
      const {key,file,photo}=item;
      const duplicate=file.sha256&&hashes.get(file.sha256);
      if(duplicate){if(edit.cover===key)album.cover=duplicate;continue}
      if(kept.length+fresh.length>=albumLimit)break;
      const fileId=attach(note,item);
      if(file.sha256)hashes.set(file.sha256,fileId);
      fresh.push({...photo,fileId});
      if(edit.cover===key)album.cover=fileId;
    }
    album.photos=late?[...kept,...fresh]:[...fresh,...kept];
    if(edit.cover&&(ids.has(edit.cover)||known(edit.cover)))album.cover=edit.cover;
    // Unlink only a file from this album and only if no other note content
    // uses it. An original attached by another feature is never ours to delete.
    const removed=existing.filter(p=>!ids.has(p.fileId));
    if(removed.length){
      const content=JSON.stringify({...note,attachments:undefined});
      unlinked.push(...removed.map(p=>p.fileId).filter(id=>!content.includes(id)));
      note.attachments=note.attachments.filter(f=>!unlinked.includes(f.id));
    }
    if(fresh.length)note.deferStoryAnalysis=true;
  }
  async function finish(note?:KnowledgeNote){
    const unused=added.map(a=>a.file.id).filter(id=>!note?.attachments.some(f=>f.id===id));
    await discard([...unused,...unlinked]);
  }
  return {apply,finish,rollback,attachGuide:(note:KnowledgeNote)=>added.map(item=>attach(note,item))};
}

export function preparePostPhotos(url:string,photos:PhotoInput[]){
  if(photos.some(p=>p.source!==url))throw Error('配图来源有变化，请重新读取。');
  return preparePlacePhotos({add:photos.map(p=>({...p,shared:true,credit:'小红书 · 原笔记配图'})),remove:[]});
}
