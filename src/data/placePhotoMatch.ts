import {hashText} from './contentHash';
import {postCards,postPlace,type PlaceAlbum,type PostPlace} from './tripPlaceCapture';
import {tripOwner} from './tripContinuity';
import type {StudioPlace} from './travelStudio';
import type {KnowledgeNote} from './knowledgeNotes';
import type {GuidePreview} from './tripMaterials';

// Identifiers survive sorting, a fresh CDN signature and repeated readings.
// The GUI never sends a prompt, a local file path or an arbitrary image.
export type PhotoMatchSource={matchKey?:string;photoIds?:string[]};
export type PostRow={id:string;entry:PostPlace;target?:StudioPlace;ambiguous?:boolean;photos?:number[];previous?:string[];handPicked?:boolean};
export type MatchCue='sign'|'landmark'|'context'|'none';
export type PhotoMatch={photo:string;place?:string;cue:MatchCue;reason:string;confidence:number};
export type PhotoMatchRecord={
  requestId:string;noteId:string;owner:string;revision:number;brief:number;agentConnectionId?:string;
  action:'智能配图';entry:'place'|'guide';places:string[];photos:string[];album?:string;at:string;
  status:'pending'|'ready'|'partial'|'failed'|'stopped';assigned?:number;finished?:string;
};
export type PhotoMatchInput={requestId:string;noteId:string;matchKey:string;temporary?:PhotoMatchRecord};
export type PhotoMatchReceipt={requestId:string;matches:PhotoMatch[]};
export type PostSelection={
  skip?:string[];manual?:Record<string,string[]|null>;matches?:PhotoMatch[];all?:'none'|'shared';
  matched?:{places:string[];album:string};
};
export const postId=({fields,subject}:PostPlace)=>hashText(JSON.stringify([subject.area,fields.name,fields.address||'']));
// A hand-picked full set looks identical to the default shared gallery.
// Keep that intent on the saved album, scoped to the same source only.
export function rememberPhotoChoice(album:PlaceAlbum|undefined,url:string,handPicked?:boolean){
  if(!album||handPicked===undefined)return;
  const source=hashText(url),manual=new Set(album.manualSources);
  if(handPicked)manual.add(source);
  else manual.delete(source);
  if(manual.size)album.manualSources=[...manual];
  else delete album.manualSources;
}
export function postRows(entries:PostPlace[],places:StudioPlace[],url:string,files:KnowledgeNote['attachments'],place?:StudioPlace):PostRow[]{
  const source=hashText(url);
  return entries.map(entry=>{
    const target=place&&postPlace(entry,places,place)||postPlace(entry,places);
    const capture=target?.capture;
    const handPicked=capture?.album?.manualSources?.includes(source);
    const previous=capture?.album&&(handPicked||capture.url===url||capture.album.photos.some(p=>p.shared&&p.source===url))?capture.album.photos.flatMap(p=>
      p.shared&&p.source===url?files.find(f=>f.id===p.fileId)?.sha256??[]:[]):undefined;
    return {entry,target,id:postId(entry),previous,handPicked,ambiguous:!target&&places.some(p=>postPlace(entry,places,p))};
  });
}
export const autoMatch=(row:PhotoMatch)=>!!row.place&&row.confidence>=85&&(row.cue==='sign'||row.cue==='landmark');
// [] is an explicit choice to leave the card empty. null releases a saved
// subset via “还原”, including after reopening a draft.
export function manualPhotos(selection:PostSelection,{id,previous,handPicked}:PostRow,ids:string[]){
  const picked=selection.manual?.[id];
  if(picked!==undefined)return picked??undefined;
  if(!selection.all&&previous&&(handPicked||ids.some(p=>!previous.includes(p))))return previous;
}
export function photoSelection(selection:PostSelection,row:PostRow,ids:string[]){
  const manual=manualPhotos(selection,row,ids);
  if(manual)return ids.filter(photo=>manual.includes(photo));
  if(selection.matches&&(!selection.matched||selection.matched.places.includes(row.id)))
    return ids.filter(photo=>selection.matches!.some(m=>m.photo===photo&&m.place===row.id&&autoMatch(m)));
  return selection.all==='none'?[]:ids;
}
export function selectedPostRows(rows:PostRow[],selection:PostSelection,ids:string[]){
  return rows.filter(r=>!r.ambiguous&&!selection.skip?.includes(r.id)).map(row=>{
    const pictures=new Set(photoSelection(selection,row,ids));
    return {...row,handPicked:ids.length?!!manualPhotos(selection,row,ids):undefined,
      photos:ids.flatMap((p,i)=>pictures.has(p)?[i]:[])};
  });
}

// Hand-picked images can still be reused by hand on other cards. Only the
// remaining pictures and places are candidates for automatic assignment.
export const albumId=(ids:string[])=>hashText(JSON.stringify(ids));
export function photoMatchScope(rows:PostRow[],selection:PostSelection,ids:string[]){
  const reserved=new Set<string>(),places:string[]=[];
  for(const row of rows){
    if(row.ambiguous||selection.skip?.includes(row.id))continue;
    const picked=manualPhotos(selection,row,ids);
    if(picked)for(const photo of picked)reserved.add(photo);
    else places.push(row.id);
  }
  return {places,photos:ids.filter(id=>!reserved.has(id))};
}

export function applyPhotoMatches(selection:PostSelection,rows:PostRow[],ids:string[],requested:string[],result:PhotoMatch[]){
  // A late answer can only narrow the original request. Never assign to a
  // place or photo the user took over while recognition was running.
  const scope=photoMatchScope(rows,selection,ids);
  const places=scope.places.filter(id=>requested.includes(id));
  if(!places.length||!scope.photos.length)return selection;
  const matches=result.filter(m=>scope.photos.includes(m.photo)&&(!m.place||places.includes(m.place)));
  return {...selection,matches,matched:{places,album:albumId(ids)}};
}

export function currentPhotoMatch(note:KnowledgeNote|undefined,record:PhotoMatchRecord){
  const s=note?.studio;
  return !!note&&!note.archivedAt&&s?.kind==='travel'&&note.id===record.noteId&&note.revision===record.revision&&
    (s.briefRevision??0)===record.brief&&tripOwner(s)===record.owner;
}
// The native reader owns both the text and image bytes. Reconstruct the
// allowlisted public labels from it, independently of the editable fields.
export function matchCandidates(preview:GuidePreview,record:PhotoMatchRecord){
  const ids=preview.photoIds;
  if(!record?.places?.length||new Set(record.places).size!==record.places.length||
    record.action!=='智能配图'||record.status!=='pending'||!ids?.length||ids.length!==preview.images.length||
    !Array.isArray(record.photos)||!record.photos.length||new Set(record.photos).size!==record.photos.length||
    (record.album!==undefined&&record.album!==albumId(ids))||
    JSON.stringify(record.photos)!==JSON.stringify(record.album?ids.filter(p=>record.photos.includes(p)):ids))
    throw Error('图片或地点已变化，请重新识别。');
  const entries=new Map(postCards(preview).map(p=>[postId(p),p]));
  return record.places.map(id=>{
    const entry=entries.get(id);
    if(!entry)throw Error('请重新核对本次选择的地点。');
    return {id,name:entry.fields.name,area:entry.subject.area};
  });
}
