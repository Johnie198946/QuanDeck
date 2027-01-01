import type {KnowledgeNote} from './knowledgeNotes';
import type {StudioPlace,TravelPhotoRef} from './travelStudio';
import {cardPhotoSubject,photoSubjectPlace,reviewedAtlasPhoto} from './tripBundledPhotos';
import {protectedCover} from './tripCardCovers';
import {atlasGuideKey,guideForPlace,type AtlasGuide,type GuidePage} from './atlasGuide';
import {lookupTripPlaces,permittedLookup,type AtlasReader,type AtlasSearch,type VisitNotes} from './tripAtlas';
import {publicImageLink} from './publicImageLink';
import {routeOptions} from './maps/itineraryMap';
import {tripRows} from './studioTable';
import {tripPictureScope} from './tripPictureScope';

export const mapLabels={site:'地点位置',gate:'入口位置',area:'区域参考',access:'接驳参考',context:'周边地标'};
export const mapNotes={site:'',gate:'',area:'，仅供辨认方位，请另查入口。',access:'，到达后再确认入口。',context:'，具体位置需另向管理方确认。'};

function publicCard(p:StudioPlace){
  return !!p.profile.catalogAt&&!p.point.personalPin&&!p.point.placeId&&!p.profile.mapMarker&&
    !p.capture?.pin&&!p.capture?.title&&!p.capture?.fields.includes('address');
}

// Both the detail sheet and an opt-in export use the same verified identity.
// Only the desktop reader can match it to an approved public digest.
export function visitGuideRequest(p:StudioPlace){
  if(!publicCard(p)||p.profile.localPicturesOnly)return;
  const center=p.point.openSource||p.sources[0]?.[2];
  if(!publicImageLink(center))return;
  const request:AtlasSearch={kind:'guide',question:p.name,area:p.region,center};
  if(permittedLookup(request))return request;
}

// A packaged portrait belongs to the reading copy only. A photo match
// never vouches for the guide's opening hours, address, itinerary or pin.
export type PackagedPortrait={photo:TravelPhotoRef;read:(signal:AbortSignal)=>Promise<string>};
export type PublishedGuide={local?:AtlasGuide;visit?:VisitNotes;portrait?:PackagedPortrait};
export type PublicationGuides=ReadonlyMap<string,PublishedGuide>;
export function guideIdentity(p:StudioPlace){
  return JSON.stringify([p.key,p.name,p.local,p.kind,p.region,p.point.label,p.point.openSource,p.point.lat,p.point.lon,
    p.sources[0],p.profile.catalogAt]);
}

export function handbookSelection(note:KnowledgeNote){
  const {studio,projectTripPlan:plan}=note;
  const selected=new Set(studio?.favorites),privatePins=new Set<string>();
  for(const day of plan?.days??[])for(const item of day.items){
    const key=item.journey?.placeKey;
    if(!key)continue;
    selected.add(key);
    if(item.map?.from?.personalPin||item.map?.to?.personalPin)privatePins.add(key);
  }
  return (p:StudioPlace)=>studio?.kind==='travel'&&selected.has(p.key)&&!privatePins.has(p.key);
}

function publicSelection(note:KnowledgeNote){
  const selected=handbookSelection(note);
  return (p:StudioPlace)=>selected(p)&&!p.capture&&publicCard(p);
}

function missingPortrait(p:StudioPlace){
  const source=p.sources[0];
  return source?.[0]==='atlas'&&(!p.point.openSource||p.point.openSource===source[2])&&
    !protectedCover(p)&&!p.profile.photos.length&&!p.profile.photoLinks?.length;
}

// Recheck the selection and identity on every render. Never reuse the
// portrait after a move, personal edit, newly hidden photo or cancellation.
export function publicationPortrait(note:KnowledgeNote,guides?:PublicationGuides){
  if(!guides?.size)return;
  const selected=publicSelection(note);
  return (p:StudioPlace)=>{
    if(!selected(p)||!missingPortrait(p))return;
    return guides.get(guideIdentity(p))?.portrait?.photo;
  };
}

// This projection lives only while preparing the reader or a single export.
// Never enrich an unchosen suggestion, a personal pin or an edited place.
export function publicationGuides(note:KnowledgeNote,report=tripRows(note)){
  const pages=new Map<string,StudioPlace[]>(),requests=new Map<string,AtlasSearch>();
  const subjects=new Map<string,StudioPlace>();
  const {studio,projectTripPlan:plan}=note;
  if(studio?.kind!=='travel')return {pages,requests,subjects};
  const scope=tripPictureScope(studio,plan,report.places);
  const offline=scope.local||routeOptions(plan,studio).localOnly;
  const selected=publicSelection(note);
  for(const place of report.places){
    if(!selected(place))continue;
    if(missingPortrait(place)&&subjects.size<200){
      const subject=photoSubjectPlace(place);
      if(reviewedAtlasPhoto(subject)||cardPhotoSubject(subject))subjects.set(guideIdentity(place),place);
    }
    const bucket=atlasGuideKey(place)?.[0];
    if(bucket){
      if(!pages.has(bucket))pages.set(bucket,[]);
      pages.get(bucket)!.push(place);
    }
    const source=place.sources[0];
    if(offline||source?.[0]!=='atlas'||source[2].startsWith('https://www.openstreetmap.org/'))continue;
    const request=visitGuideRequest(scope.view(place));
    if(request&&request.center===source[2])requests.set(guideIdentity(place),request);
  }
  return {pages,requests,subjects};
}

type GuideOptions={
  signal:AbortSignal;
  readPage:(bucket:string)=>Promise<GuidePage|undefined>;
  portrait?:(place:StudioPlace)=>Promise<PackagedPortrait|undefined>;
  read?:AtlasReader;
  progress?:(done:number,total:number)=>void;
};
export async function readPublicationGuides({pages,requests,subjects}:ReturnType<typeof publicationGuides>,
  {readPage,portrait,signal,read,progress}:GuideOptions){
  const guides=new Map<string,PublishedGuide>();
  if(signal.aborted)return guides;
  await Promise.all([...pages].map(async([bucket,places])=>{
    const page=await readPage(bucket).catch(()=>undefined);
    if(signal.aborted||!page)return;
    for(const place of places){
      const local=guideForPlace(place,page);
      if(local)guides.set(guideIdentity(place),{local});
    }
  }));
  if(portrait&&!signal.aborted)await Promise.all([...subjects].map(async([id,place])=>{
    const found=await portrait(place).catch(()=>undefined);
    if(!signal.aborted&&found?.photo.localOnly&&found.photo.credit&&publicImageLink(found.photo.page)&&
      publicImageLink(found.photo.url)&&publicImageLink(found.photo.license))guides.set(id,{...guides.get(id),portrait:found});
  }));
  if(!read||!requests.size||signal.aborted)return guides;
  // Stop scheduling on cancellation, refusal, rate limiting or deadline.
  // A late bridge reply cannot change an already rendered file.
  const pending=requests.entries();
  const stop=AbortSignal.any([signal,AbortSignal.timeout(12000)]);
  let done=0,blocked=false;
  let cancel:()=>void;
  const stopped=new Promise<void>(resolve=>{cancel=resolve});
  stop.addEventListener('abort',cancel!,{once:true});
  async function worker(){
    for(const [id,request] of pending){
      if(blocked||stop.aborted)return;
      const reply=await lookupTripPlaces(request,read);
      if(stop.aborted)return;
      if(reply.issue==='denied'||reply.issue==='limited')blocked=true;
      if(reply.guide&&!reply.issue&&!reply.unavailable)guides.set(id,{...guides.get(id),visit:reply.guide});
      progress?.(++done,requests.size);
    }
  }
  progress?.(0,requests.size);
  try{
    await Promise.race([Promise.all(Array.from({length:Math.min(3,requests.size)},worker)),stopped]);
  }finally{stop.removeEventListener('abort',cancel!)}
  return guides;
}
