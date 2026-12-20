import type {Studio,StudioPlace,StudioProgress,StudioResult,StudioTurn,TravelPhotoRef} from './travelStudio';
import {publicImageLink} from './publicImageLink';

// Only the adopted plan's remaining media work is detached here.
// The normal preview path decides independently when a draft is ready.
export function adoptedPhotoPass(turn?:StudioTurn){
  const draft=turn?.candidates;
  return !!turn&&turn.mode==='plan'&&!!turn.applied&&turn.planRevision!=null&&
    !turn.work&&!turn.reference&&!turn.stopped&&!turn.dismissed&&!turn.error&&!turn.result&&
    draft?.requestId===turn.id&&draft.mode==='plan'&&!!draft.review?.done&&
    draft.shape.days.length>0&&draft.shape.places.length>0&&draft.shape.profiles.length>0;
}

// Preserve the list cover and reject temporary display URLs. A cover and
// a detail photo may use different thumbnail sizes of the same file.
export function appendIdeaPhotos(result:StudioResult,id:string,photos:TravelPhotoRef[],cover=false){
  const profile=result.shape.profiles.find(p=>p.id===id);
  if(!profile||result.mode!=='ideas')return;
  const key=(url:string)=>url.replace(/\/thumb\/(.+?)\/\d+px-[^/]+$/,'/$1');
  const seen=new Set(result.shape.profiles.flatMap(p=>p.photos.map(pic=>key(pic.url))));
  for(const photo of photos){
    if(!cover&&profile.photos.length>=8)break;
    const url=publicImageLink(photo.url);
    if(!url||!publicImageLink(photo.page)||url===photo.page||seen.has(key(url))||
       /(?:^|\.)googleusercontent\.com$/.test(new URL(url).hostname))continue;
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
  if(next.mode!=='ideas'||previous?.mode!=='ideas'||previous.requestId!==next.requestId||
    previous.noteId!==next.noteId||previous.revision!==next.revision)return next;
  for(const p of previous.shape.profiles){
    if(!p.albumLoaded)continue;
    const row=previous.shape.places.find(r=>r[0]===p.id);
    if(row&&next.shape.places.some(r=>r[0]===p.id&&r[1]===row[1]&&r[2]===row[2]&&r[6]===row[6]))
      appendIdeaPhotos(next,p.id,p.photos);
  }
  return next;
}

// A cover lives in the running job only. Bind it to the matching receipt
// before displaying it, even if multiple requests use the same place id.
export function withLiveCovers(studio:Studio,places:StudioPlace[],request?:string,covers?:StudioProgress['covers']){
  if(!request||!covers?.length||!studio.turns.some(t=>t.id===request&&t.mode==='ideas'&&t.candidates&&!t.result))return places;
  return places.map(p=>{
    if(p.turn!==request)return p;
    const photo=covers.find(c=>c.id===p.profile.id)?.photo;
    if(!photo||!publicImageLink(photo.url)||!publicImageLink(photo.page))return p;
    const others=p.profile.photos.filter(pic=>pic.url!==photo.url);
    if(others.length===p.profile.photos.length&&others.length&&!p.profile.albumLoaded)return p;
    // The native image reader has just validated and cached this URL.
    // Keep this hint in the live projection, never in the note.
    return {...p,profile:{...p.profile,photos:[{...photo,cached:true},...others].slice(0,8)}};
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
  const details=turn.mode==='ideas'&&event.stage==='photos'&&event.details;
  const ready=turn.mode==='ideas'?event.stage==='checking'||details:
    ['explore','consult','plan'].includes(turn.mode)&&['photos','supplement'].includes(event.stage);
  if(!result||!ready||
    result.noteId!==noteId||result.requestId!==turn.id||result.mode!==turn.mode||result.revision!==revision||
    !result.sourceIds?.includes(noteId+'@'+revision)||!result.shape?.places?.length||!result.shape.profiles?.length)return;
  const {shape}=result;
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
    if(!result.review||!shape.days.length)return;
    return {...result,raw:'',ground,shape:{...shape,profiles}};
  }
  return {...result,raw:'',ground,shape:{...shape,profiles,document:'',days:[],legs:[],flights:[],tables:[]}};
}

// Place discovery can finish its photo pass while the next conversation
// starts. Never detach a proposal, a work revision or a request on a selection.
export function canFinishInBackground(turn:StudioTurn|undefined){
  if(!turn||turn.work||turn.reference||turn.error||turn.result)return false;
  const draft=turn.candidates;
  return !!draft&&draft.requestId===turn.id&&draft.mode===turn.mode&&
    (turn.mode==='ideas'||turn.mode==='consult'||turn.mode==='explore')&&
    draft.shape.places.length>0&&draft.shape.profiles.length>0;
}
