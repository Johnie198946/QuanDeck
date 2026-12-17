import {hashText} from './contentHash';
import {KNOWLEDGE_FILES, type KnowledgeLibrary} from './knowledgeNotes';
import type {AtlasArtwork} from './maps/routeAtlasTypes';
import {routeStops, type GoogleNotePoint} from './noteMap';
import type {MaterialFile} from './projections/outcomeMaterials';
import {getProjectSpaceCollection, projectTripNote, type ProjectCollectionItem} from './projections/projectSpaceCollection';
import {urlImages, type TripImage, type TripItem} from './tripPlan';
import type {Snapshot} from './types';

type PictureInfo = {id:string; title:string};
export type OutcomePictureSource = PictureInfo & ({file:MaterialFile} | {url:string; credit?:string; source?:string});

// Memo titles can be the first line of the original Markdown, including an image link.
function label(raw:string) {
  const text=raw.replace(/!?\[([^\]\n]*)\]\([^\n)]*\)/gu,'$1')
    .replace(/(?:https?:|blob:|data:|file:|attachment:)\S*/gi,'').replace(/\s+/g,' ').trim();
  if (/(?:[A-Za-z]:\\|[/\\](?:[^/\\]+[/\\])+|^[/\\~])/.test(text)) return '';
  return text.slice(0,44);
}

export function publicImageLink(raw?:string) {
  if (typeof raw!=='string'||!raw || raw.length>2048) return;
  try {
    const url=new URL(raw);
    if (url.protocol!=='https:' || url.username || url.password || url.port ||
        !url.hostname.includes('.') || /(?:^|\.)(?:local|localhost|internal|lan|localdomain|home|corp|intranet|\d+)\.?$/i.test(url.hostname) ||
        [...url.searchParams.keys()].some(key=>/^(?:key|api_key|api-key|apikey|token|secret|password|session|auth|access_token|signature|x-amz-.+|x-goog-.+)$/i.test(key))) return;
    return url.href;
  } catch { return; }
}

/** Resolve only media owned by this project's current itinerary and filed material. */
export function outcomePictureSources(library:KnowledgeLibrary,snapshot:Snapshot,collection?:readonly ProjectCollectionItem[]) {
  const sources=new Map<string,OutcomePictureSource>();
  if (snapshot.project.deletedAt) return sources;
  const project=snapshot.project.id;
  const owner=projectTripNote(library,project);
  const removed=new Set(library.deletedNoteIds);
  const plan=owner && !removed.has(owner.id) ? owner.projectTripPlan : undefined;
  const hidden=new Set(plan?.hiddenSourceIds);
  const notes=new Map(library.notes.filter(note=>!note.archivedAt && !removed.has(note.id)).map(note=>[note.id,note]));
  const idFor=(key:unknown)=>'P'+hashText(JSON.stringify([project,key])).slice(0,16);
  const caption=(context:string,name:string)=>[...new Set([context,label(name)].filter(Boolean))].join(' · ') || '行程图片';

  function local(context:string,name:string,source:MaterialFile) {
    const {file,storage,noteId}=source;
    if (!file.id || !(file.size>0) || file.size>25*1024*1024 || !/^image\/(?:png|gif|jpe?g|webp|avif|bmp|hei[cf]|svg\+xml)$/i.test(file.type)) return;
    const digest=file.sha256 && /^[a-f0-9]{64}$/i.test(file.sha256) ? file.sha256.toLowerCase() : undefined;
    const id=idFor(['file',digest ?? [storage,file.id]]);
    const title=noteId && notes.get(noteId)?.pictureGallery?.pictures[file.id]?.title;
    const filename=/(?:https?:|blob:|data:|attachment:)/i.test(name) ? '' : name.split(/[/\\]/).pop();
    if (!sources.has(id)) sources.set(id,{id,title:caption(context,title || filename || ''),file:source});
  }
  function remote(context:string,image:TripImage,point?:GoogleNotePoint,sourcePage?:string) {
    const url=publicImageLink(image.url);
    if (!url) return;
    const id=idFor(['url',url]);
    const photo=point?.photo;
    const source=publicImageLink(photo?.source??sourcePage);
    if (!sources.has(id) || photo || source) sources.set(id,{id,title:caption(context,image.name),url,
      ...(photo && {credit:photo.credit}),...(source&&{source})});
  }
  function place(context:string,point:GoogleNotePoint) {
    if (point.photo) remote(context,{url:point.photo.url,name:point.label},point);
    for (const url of [point.photoUrl,...point.receiptPhotos??[]]) remote(context,{url,name:point.label});
  }
  function diagram(context:string,artwork?:AtlasArtwork) {
    const file=artwork?.diagram?.file;
    if (file?.type==='image/png' && artwork?.version===1 && artwork.noteId===owner?.id)
      local(context,'行程路线图',{storage:KNOWLEDGE_FILES,noteId:artwork.noteId,file});
  }
  function visit(item:TripItem,where:string) {
    const context=caption(where,item.title);
    for (const image of item.images) {
      // Filed note photos get their own project copy. Older links to the original
      // note remain accessible only through its still-filed collection entry below.
      if (!image.file) remote(context,image);
      else if (!image.noteId && (image.storageId ?? project)===project)
        local(context,image.name,{file:image.file,storage:project,owner:{kind:'trip',itemId:item.id}});
    }
    diagram(context,item.routeAtlas?.artwork);
    if (item.place) place(context,item.place);
    if (item.map) for (const point of routeStops(item.map)) place(context,point);
    for (const image of urlImages(item.body)) remote(context,image);
  }
  plan?.days.forEach((day,index)=>{
    const name='Day '+(index+1);
    if (day.routeCard?.status==='ready') diagram(caption(name,day.title),day.routeCard.artwork);
    day.items.forEach(item=>visit(item,name));
  });
  for (const item of plan?.ideas ?? []) visit(item,'想去');
  for (const item of collection ?? getProjectSpaceCollection(library,project,snapshot)) {
    if (!item.noteId && (!owner || removed.has(owner.id))) continue;
    if (hidden.has(item.id.replace(/^saved:/,'')) || (item.noteId && !notes.has(item.noteId))) continue;
    const context=label(item.title);
    for (const file of item.files ?? []) {
      if (item.noteId) local(context,file.name,{storage:KNOWLEDGE_FILES,noteId:item.noteId,file});
      else if (item.source==='chat') local(context,file.name,{storage:project,file,owner:{kind:'message',id:item.sourceId}});
      else if (item.taskId) local(context,file.name,{storage:project,file,outputId:item.outputId,
        owner:{kind:'result',id:item.sourceId,taskId:item.taskId,itemId:item.itemId}});
    }
    for (const card of item.answerSnapshot?.cards??[])if(card.kind==='places'){
      for(const p of card.places){
        if(p.photoUrl)remote(context,{url:p.photoUrl,name:p.name},undefined,p.sourceUrl);
        for(const photo of p.stay?.photos??[]){
          const category=({property:'外观',room:'客房',bath:'浴场',meal:'餐食'} as const)[photo.kind];
          remote(label(p.name),{url:photo.url,name:[category,photo.caption].filter(Boolean).join(' · ')},undefined,photo.sourceUrl||p.sourceUrl);
        }
      }
    }
    if (item.tripMap) for (const point of routeStops(item.tripMap)) place(context,point);
    for (const image of item.tripPictures ?? []) remote(context,image);
    for (const image of urlImages(item.text)) remote(context,image);
  }
  return sources;
}

/** Only opaque IDs and short labels belong in the Agent's material list. */
export function outcomePictures(library:KnowledgeLibrary,snapshot:Snapshot,collection?:readonly ProjectCollectionItem[]):PictureInfo[] {
  return Array.from(outcomePictureSources(library,snapshot,collection).values(),({id,title})=>({id,title}));
}
