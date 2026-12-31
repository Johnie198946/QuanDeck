import {hashText} from './contentHash';
import {postCards,postPlace,type PostPlace} from './tripPlaceCapture';
import {tripOwner} from './tripContinuity';
import type {StudioPlace} from './travelStudio';
import type {KnowledgeNote} from './knowledgeNotes';
import type {GuidePreview} from './tripMaterials';

// Identifiers survive sorting, a fresh CDN signature and repeated readings.
// The GUI never sends a prompt, a local file path or an arbitrary image.
export type PhotoMatchSource={matchKey?:string;photoIds?:string[]};
export type PostRow={id:string;entry:PostPlace;target?:StudioPlace;ambiguous?:boolean;photos?:number[];previous?:string[]};
export type MatchCue='sign'|'landmark'|'context'|'none';
export type PhotoMatch={photo:string;place?:string;cue:MatchCue;reason:string;confidence:number};
export type PhotoMatchRecord={
  requestId:string;noteId:string;owner:string;revision:number;brief:number;agentConnectionId?:string;
  action:'智能配图';entry:'place'|'guide';places:string[];photos:string[];at:string;
  status:'pending'|'ready'|'partial'|'failed'|'stopped';assigned?:number;finished?:string;
};
export type PhotoMatchInput={requestId:string;noteId:string;matchKey:string;temporary?:PhotoMatchRecord};
export type PhotoMatchReceipt={requestId:string;matches:PhotoMatch[]};
export type PostSelection={
  skip?:string[];manual?:Record<string,string[]>;matches?:PhotoMatch[];all?:'none'|'shared';
};
export const postId=({fields,subject}:PostPlace)=>hashText(JSON.stringify([subject.area,fields.name,fields.address||'']));
export function postRows(entries:PostPlace[],places:StudioPlace[],url:string,files:KnowledgeNote['attachments'],place?:StudioPlace):PostRow[]{
  return entries.map(entry=>{
    const target=place&&postPlace(entry,places,place)||postPlace(entry,places);
    const capture=target?.capture;
    const previous=capture?.album&&(capture.url===url||capture.album.photos.some(p=>p.shared&&p.source===url))?capture.album.photos.flatMap(p=>
      p.shared&&p.source===url?files.find(f=>f.id===p.fileId)?.sha256??[]:[]):undefined;
    return {entry,target,id:postId(entry),previous,ambiguous:!target&&places.some(p=>postPlace(entry,places,p))};
  });
}
export const autoMatch=(row:PhotoMatch)=>!!row.place&&row.confidence>=85&&(row.cue==='sign'||row.cue==='landmark');
// Treat a previously saved subset (including an explicitly empty album)
// as a deliberate choice. The user can release it with “还原”.
export function keepChosen(selection:PostSelection,rows:PostRow[],ids:string[]){
  if(selection.all||selection.matches)return selection;
  const manual={...selection.manual};
  for(const {id,previous} of rows){
    if(previous&&!manual[id]&&ids.some(p=>!previous.includes(p)))manual[id]=previous;
  }
  return {...selection,manual};
}
export function photoSelection(selection:PostSelection,{id,previous}:PostRow,ids:string[]){
  if(selection.manual?.[id])return ids.filter(photo=>selection.manual![id].includes(photo));
  if(selection.matches)return ids.filter(photo=>selection.matches!.some(m=>m.photo===photo&&m.place===id&&autoMatch(m)));
  return selection.all==='none'?[]:previous&&!selection.all?ids.filter(photo=>previous.includes(photo)):ids;
}
export function selectedPostRows(rows:PostRow[],selection:PostSelection,ids:string[]){
  return rows.filter(r=>!r.ambiguous&&!selection.skip?.includes(r.id)).map(row=>{
    const pictures=new Set(photoSelection(selection,row,ids));
    return {...row,photos:ids.flatMap((p,i)=>pictures.has(p)?[i]:[])};
  });
}

export function currentPhotoMatch(note:KnowledgeNote|undefined,record:PhotoMatchRecord){
  const s=note?.studio;
  return !!note&&!note.archivedAt&&s?.kind==='travel'&&note.id===record.noteId&&note.revision===record.revision&&
    (s.briefRevision??0)===record.brief&&tripOwner(s)===record.owner;
}
// The native reader owns both the text and image bytes. Reconstruct the
// allowlisted public labels from it, independently of the editable fields.
export function matchCandidates(preview:GuidePreview,record:PhotoMatchRecord){
  if(!record?.places?.length||new Set(record.places).size!==record.places.length||
    record.action!=='智能配图'||record.status!=='pending'||!preview.images.length||
    JSON.stringify(record.photos)!==JSON.stringify(preview.photoIds))throw Error('图片或地点已变化，请重新识别。');
  const entries=new Map(postCards(preview).map(p=>[postId(p),p]));
  return record.places.map(id=>{
    const entry=entries.get(id);
    if(!entry)throw Error('请重新核对本次选择的地点。');
    return {id,name:entry.fields.name,area:entry.subject.area};
  });
}
