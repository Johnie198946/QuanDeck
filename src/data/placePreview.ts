import type {Studio,StudioPlace,StudioProgress,StudioResult,StudioTurn,TravelPhotoRef,TravelProfile} from './travelStudio';
import {publicImageLink} from './publicImageLink';

export const coverList=(result?:StudioResult)=>result?.mode==='ideas'||!!result?.coverOnly;

// A completed travel answer may show a live thumbnail without becoming
// an editable recommendation album or changing the accepted itinerary.
export function canFindCover(turn?:StudioTurn){
  if(!turn||turn.stopped||turn.dismissed||turn.work||turn.reference)return false;
  return coverList(turn.result??turn.candidates)||!!turn.result&&['plan','consult','explore'].includes(turn.result.mode);
}
export function publicCover(photo:TravelPhotoRef){
  const url=publicImageLink(photo.url);
  const page=publicImageLink(photo.page);
  return url&&page&&url!==page&&!/(?:^|\.)googleusercontent\.com$/.test(new URL(url).hostname)?url:undefined;
}

// Only immutable public Atlas thumbnails may cross travel views in memory.
// Full-size photos, third-party links and private material never use this store.
export function atlasCover(url:string){
  return /^https:\/\/www\.t-react\.com\/quandeck\/v1\/travel\/media\/[a-f0-9]{64}\.(?:jpg|png|webp)$/.test(url);
}

export function createAtlasPreviews(budget=4*1024*1024,now=Date.now){
  const previews=new Map<string,{data:string;expires:number}>();
  let size=0;
  function remove(url:string){
    const entry=previews.get(url);
    if(entry){size-=entry.data.length;previews.delete(url)}
  }
  function get(url:string){
    const entry=previews.get(url);
    if(entry&&entry.expires>now())return entry.data;
    remove(url);
  }
  function put(url:string,data:string){
    if(!atlasCover(url)||data.length>budget||!/^data:image\/(?:jpeg|webp|png);base64,[a-zA-Z0-9+/]+=*$/.test(data))return;
    remove(url);
    previews.set(url,{data,expires:now()+10*60_000});
    size+=data.length;
    for(const key of previews.keys()){
      if(size<=budget&&previews.size<=64)break;
      remove(key);
    }
  }
  return {get,put,remove};
}

// Preserve the list cover and reject temporary display URLs. A cover and
// a detail photo may use different thumbnail sizes of the same file.
export function appendIdeaPhotos(result:StudioResult,id:string,photos:TravelPhotoRef[],cover=false){
  const profile=result.shape.profiles.find(p=>p.id===id);
  if(!profile||!coverList(result))return;
  appendPlacePhotos(profile,result.shape.profiles,photos,cover);
}

export function appendPlacePhotos(profile:TravelProfile,group:TravelProfile[],photos:TravelPhotoRef[],cover=false){
  const key=(url:string)=>url.replace(/\/thumb\/(.+?)\/\d+px-[^/]+$/,'/$1');
  const seen=new Set(group.flatMap(p=>p.photos.map(pic=>key(pic.url))));
  for(const photo of photos){
    if(!cover&&profile.photos.length>=8)break;
    const url=publicCover(photo);
    if(!url||seen.has(key(url)))continue;
    if(cover){
      profile.photos=[photo,...profile.photos].slice(0,8);
      return;
    }
    seen.add(key(url));
    profile.photos.push(photo);
    profile.albumLoaded=true;
  }
}

// The reference pass can finish while a detail sheet is open. Its receipt
// owns the text, sources and pins, but must retain that place's opened album.
export function withOpenedAlbums(next:StudioResult,previous?:StudioResult){
  if(!coverList(next)||!previous||!coverList(previous)||previous.requestId!==next.requestId||
    previous.noteId!==next.noteId||previous.revision!==next.revision)return next;
  for(const p of previous.shape.profiles){
    if(!p.photos.length)continue;
    const row=previous.shape.places.find(r=>r[0]===p.id);
    const current=next.shape.profiles.find(n=>n.id===p.id);
    if(!row||!current||current.address&&p.address&&current.address!==p.address||
       !next.shape.places.some(r=>r[0]===p.id&&r[1]===row[1]&&r[2]===row[2]&&r[6]===row[6]))continue;
    if(p.albumLoaded)appendIdeaPhotos(next,p.id,p.photos);
    // Keep a repaired public lead across a late receipt without turning
    // that single thumbnail into a completed album.
    else if(!current.photos.length)appendIdeaPhotos(next,p.id,p.photos,true);
  }
  return next;
}

// A cover lives in the running job only. Bind it to the matching receipt
// before displaying it, even if multiple requests use the same place id.
export function withLiveCovers(studio:Studio,places:StudioPlace[],request?:string,covers?:StudioProgress['covers']){
  if(!request||!covers?.length||!studio.turns.some(t=>t.id===request&&t.candidates&&coverList(t.candidates)&&!t.result))return places;
  return places.map(p=>{
    if(p.turn!==request)return p;
    const cover=covers.find(c=>c.id===p.profile.id);
    const photo=cover?.photo;
    if(!photo||!publicImageLink(photo.url)||!publicImageLink(photo.page))return p;
    const others=p.profile.photos.filter(pic=>pic.url!==photo.url);
    if(others.length===p.profile.photos.length&&others.length&&!p.profile.albumLoaded)return p;
    // A renderer-confirmed picture already loaded here. Only ask the
    // native cache for covers that were validated there. Neither hint is saved.
    return {...p,profile:{...p.profile,photos:[cover?.displayed?photo:{...photo,cached:true},...others].slice(0,8)}};
  });
}

// The discovery page appends batches. Other views retain newest-first ranking.
export function orderedIdeas(studio:Studio,places:StudioPlace[]){
  const index=new Map(studio.turns.map((t,i)=>[t.id,i]));
  const first=(p:StudioPlace)=>index.get(p.rounds?.at(-1)??p.turn)??0;
  return [...places].sort((a,b)=>first(a)-first(b));
}

// Ideas have no pending route or price review. They can be used as soon as
// the full reply is bound to the turn, even while map pins are being checked.
export function placePreview(event:StudioProgress,turn:StudioTurn,noteId:string,revision:number):StudioResult|undefined{
  const result=event.preview;
  const draft=turn.mode==='plan'&&result?.planning;
  const details=coverList(result)&&event.stage==='photos'&&event.details;
  const ready=coverList(result)||turn.dialogue?event.stage==='checking'||details:
    ['explore','consult','plan'].includes(turn.mode)&&['photos','supplement'].includes(event.stage);
  if(!result||!ready&&!draft||
    result.noteId!==noteId||result.requestId!==turn.id||result.mode!==turn.mode||result.revision!==revision||
    !result.sourceIds?.includes(noteId+'@'+revision)||!result.shape||!draft&&(!result.shape.places?.length||!result.shape.profiles?.length))return;
  if(draft&&(!Number.isInteger(draft.total)||draft.total<1||draft.total>60||!result.shape.days.length||
    result.shape.days.length>draft.total||result.shape.days.some(d=>!d.events.length)))return;
  const {shape}=result;
  if(result.catalog?.outline&&event.stage==='checking'&&result.catalog.reused===shape.places.length&&
    !result.stats.length&&!shape.days.length&&(turn.dialogue||turn.mode==='plan'))return {...result,raw:''};
  // A fully matched read-only batch is available while the Agent considers
  // the selection. Keep the vetted photographs, coordinates and attribution.
  if(result.catalog?.ready){
    if(event.stage!=='checking'||!completeBatch(turn,result))return;
    return {...result,raw:''};
  }
  // A catalog preview is a complete public receipt for the available cities.
  // Do not discard its photos while the same turn supplies missing places.
  if(turn.dialogue){
    if(!result.catalog?.reused&&!result.stats.length)return;
    return {...result,raw:''};
  }
  const profiles=shape.profiles.map(({candidates:_,...p})=>({...p,photos:event.stage==='supplement'?p.photos:
    details&&result.ground?p.photos.filter(photo=>publicImageLink(photo.url)&&publicImageLink(photo.page)):[]}));
  if(turn.mode==='ideas'){
    const places:typeof shape.places=shape.places.map(([id,name,region,kind,description,refs,local,x,y])=>
      [id,name,region,kind,description,refs,local,x,y,'','']);
    return {...result,raw:'',shape:{...shape,places,profiles,document:'',days:[],legs:[],flights:[],tables:[]}};
  }
  const ground=result.ground&&{...result.ground};
  if(ground&&'tickets' in ground)delete ground.tickets;
  if(turn.mode==='plan'){
    if(!draft&&!result.review||!shape.days.length)return;
    return {...result,raw:'',ground,shape:{...shape,profiles}};
  }
  return {...result,raw:'',ground,shape:{...shape,profiles,document:'',days:[],legs:[],flights:[],tables:[]}};
}

function completeBatch(turn:StudioTurn,result:StudioResult){
  const {shape,catalog}=result;
  return !!catalog?.ready&&catalog.reused>0&&catalog.reused===shape.places.length&&
    !result.stats.length&&!catalog.outline&&!shape.days.length&&!shape.legs.length&&!shape.document&&
    result.requestId===turn.id&&result.mode===turn.mode&&['ideas','consult','explore'].includes(turn.mode)&&
    !turn.dismissed&&!turn.stopped&&!turn.operation&&!turn.bookingFor&&!turn.workspace&&!turn.reference&&!turn.work&&
    shape.places.every(([id],i)=>shape.profiles[i]?.id===id&&shape.profiles[i].catalogAt);
}

// A complete day-by-day draft may finish its fact and cost checks in the
// background. Keep work revisions, selections and partial drafts attached.
export function canFinishInBackground(turn:StudioTurn|undefined){
  if(!turn||turn.work||turn.reference||turn.error||turn.result)return false;
  const draft=turn.candidates;
  // A complete editable catalogue route can take a refinement immediately.
  // No provider text, clarification or partial day is treated as an answer.
  if(turn.dialogue&&!turn.stopped&&!turn.dismissed&&turn.outline?.requestId===turn.id&&
    turn.outline.mode===turn.mode&&turn.outline.catalog?.outline?.days.length)return true;
  if(draft?.catalog?.ready)return completeBatch(turn,draft);
  // A partial cache hit is displayed while the provider is still speaking.
  // Only the provider's completed receipt can release this input.
  if(turn.dialogue&&!draft?.stats.length)return false;
  if(turn.mode==='plan')return draft?.mode==='plan'&&draft.requestId===turn.id&&!!draft.planning&&
    draft.shape.days.length===draft.planning.total;
  return !!draft&&draft.requestId===turn.id&&draft.mode===turn.mode&&
    (turn.mode==='ideas'||turn.mode==='consult'||turn.mode==='explore')&&
    draft.shape.places.length>0&&draft.shape.profiles.length>0;
}

// Compatibility for reviewed plans without a staged receipt. Only the
// progressive pipeline can decide when a segmented draft is ready.
export function adoptedPhotoPass(turn?:StudioTurn){
  const draft=turn?.candidates;
  return !!turn&&turn.mode==='plan'&&!!turn.applied&&turn.planRevision!=null&&
    !turn.work&&!turn.reference&&!turn.stopped&&!turn.dismissed&&!turn.error&&!turn.result&&
    draft?.requestId===turn.id&&draft.mode==='plan'&&!draft.planning&&!!draft.review?.done&&
    draft.shape.days.length>0&&draft.shape.places.length>0&&draft.shape.profiles.length>0;
}
