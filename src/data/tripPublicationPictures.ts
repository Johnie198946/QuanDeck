import type {KnowledgeNote} from './knowledgeNotes';
import type {StudioPlace} from './travelStudio';
import {visitPin} from './maps/personalPin';
import type {PendingItinerary} from './projections/pendingItinerary';
import {routeOptions} from './maps/itineraryMap';
import {generatedHandbook,documentAppendix,subjectCover} from './travelStudio';
import {documentSpans} from './documentText';
import {publicImageLink} from './publicImageLink';
import {cardImageFile} from './tripBundledPhotos';
import {atlasCover} from './maps/placeMedia';
import {tripPictureScope} from './tripPictureScope';
import {tripRows} from './studioTable';
import {guideIdentity,handbookSelection,publicationGuides,publicationPortrait,type PackagedPortrait,type PublicationGuides} from './tripPublicationGuides';
import {collectImages,isRaster} from './exportImages';

// A generated handbook stores the author's own cards in its appendix.
// Do not fetch hidden cards from an old generated body or an earlier discussion.
export function notePhotos(note:KnowledgeNote){
  return documentSpans(generatedHandbook(note)?documentAppendix(note.studio):note.body)
    .flatMap(s=>s.card?.fields.media?.pictures||[]).filter(p=>publicImageLink(p.url));
}
export const tripPhotoLimit=30_000_000;
export function tripImageUrls(note:KnowledgeNote,{places,rows}=tripRows(note)){
  const cover=note.studio&&subjectCover(places,note.studio.seed,note.projectTripPlan);
  const galleries=places.flatMap(p=>p.profile.photos.slice(0,8).map((shot,i)=>({i,url:shot.url})));
  const cards=notePhotos(note);
  return [cover?.photo.url||((note.studio?.kind==='travel'||note.projectTripPlan)&&cards[0]?.url),...rows.map(r=>r.photo?.url),
    ...cards.map(p=>p.url),...galleries.sort((a,b)=>a.i-b.i).map(p=>p.url)]
    .filter((url):url is string=>!!url);
}

// Collect restrictions before de-duplicating or ordering the gallery.
// If two occurrences disagree, the more restrictive one wins everywhere.
export function publicationPictures(note:KnowledgeNote,report=tripRows(note),guides?:PublicationGuides){
  const urls=tripImageUrls(note,report);
  const local=new Set<string>();
  const packaged=new Map<string,PackagedPortrait['read']>();
  const scope=tripPictureScope(note.studio,note.projectTripPlan,report.places);
  const offline=scope.local||!!routeOptions(note.projectTripPlan,note.studio).localOnly;
  for(const place of report.places){
    const portrait=guides?.get(guideIdentity(place))?.portrait;
    for(const photo of place.profile.photos){
      const url=publicImageLink(photo.url);
      if(url&&(scope.onlyLocal(photo.url)||photo.localOnly||cardImageFile(photo)))local.add(url);
      if(url&&portrait?.photo===photo)packaged.set(url,portrait.read);
    }
  }
  if(offline)for(const raw of urls){
    const url=publicImageLink(raw);
    if(url)local.add(url);
  }
  // A matching public digest may have an offline edition. Its absence
  // must not turn an ordinary link into a local-only restriction.
  const previews=new Set(local);
  for(const raw of urls){
    const url=publicImageLink(raw);
    if(url&&(atlasCover(url)||/^https:\/\/(?:thumb|upload)\.wikimedia\.org\/wikipedia\/commons\//.test(url)))previews.add(url);
  }
  return {urls,local,previews,offline,packaged};
}

// Only a directly added file that is the current cover may be copied.
// Never put a file identifier into the public image queue or its URLs.
export function personalCovers(note:KnowledgeNote,places:readonly StudioPlace[]){
  const selected=handbookSelection(note);
  const files=new Map((note.attachments??[]).map(file=>[file.id,file]));
  const covers=new Map<string,{key:string;file:KnowledgeNote['attachments'][number]}>();
  for(const p of places){
    const album=p.capture?.album;
    if(!album||!selected(p)||p.point.personalPin||p.point.placeId||p.profile.mapMarker||p.capture?.google||
        p.capture?.pin||visitPin(note.projectTripPlan,p.point))continue;
    const photo=album.cover?album.photos.find(f=>f.fileId===album.cover):album.photos[0];
    if(!photo||photo.shared||photo.source||photo.credit||album.hidden.includes(photo.fileId))continue;
    const file=files.get(photo.fileId);
    if(!file?.inline||file.pictureSourceId||file.projectRelativePath||!Number.isSafeInteger(file.size)||file.size<=0||
        !/^image\/(jpeg|png|webp|gif|heic|heif)$/i.test(file.type))continue;
    const key=JSON.stringify([note.id,note.revision,p.key,p.capture?.version,file.id,file.size,file.sha256]);
    covers.set(p.key,{key,file});
  }
  return covers;
}

export function publicationResources(note:KnowledgeNote,proposal?:PendingItinerary){
  const draft=proposal?{...note,projectTripPlan:proposal.plan}:note;
  const rows=tripRows(draft,proposal?.result);
  const pictures=publicationPictures(draft,rows),guides=publicationGuides(draft,rows);
  // Count the cover, repeated stops and gallery before loading the first
  // byte. Packaged portraits share the ordinary copy's limits and credits.
  const withGuides=(resolved:PublicationGuides)=>guides.subjects.size&&resolved.size?
    publicationPictures(draft,tripRows(draft,proposal?.result,publicationPortrait(draft,resolved)),resolved):pictures;
  const covers=personalCovers(note,proposal?[]:rows.places);
  return {...pictures,covers,guides,withGuides};
}

type Reader=(url:string,full?:boolean|'local')=>Promise<string>;
export function loadTripImages(plan:ReturnType<typeof publicationPictures>,read:Reader,signal:AbortSignal,
  localOnly=false,progress?:(done:number,total:number,available:number)=>void,limit=tripPhotoLimit){
  const {local,urls,previews}=plan;
  const needed=localOnly?urls.filter(url=>previews.has(publicImageLink(url)||'')):urls;
  return collectImages(needed,{count:200,limit:Math.min(limit,tripPhotoLimit),signal,progress,read:async url=>{
    const portrait=plan.packaged.get(url);
    if(portrait)return portrait(signal);
    if(localOnly||local.has(url))return read(url,'local');
    if(previews.has(url)){
      const data=await read(url,'local').catch(()=>'');
      if(signal.aborted||isRaster(data))return data;
    }
    return read(url);
  }});
}
