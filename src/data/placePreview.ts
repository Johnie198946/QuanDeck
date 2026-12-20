import type {Studio,StudioPlace,StudioProgress,StudioResult,StudioTurn} from './travelStudio';
import {publicImageLink} from './publicImageLink';

// A cover lives in the running job only. Bind it to the matching receipt
// before displaying it, even if multiple requests use the same place id.
export function withLiveCovers(studio:Studio,places:StudioPlace[],request?:string,covers?:StudioProgress['covers']){
  if(!request||!covers?.length||!studio.turns.some(t=>t.id===request&&t.mode==='ideas'&&t.candidates&&!t.result))return places;
  return places.map(p=>{
    if(p.turn!==request||p.profile.photos.length)return p;
    const photo=covers.find(c=>c.id===p.profile.id)?.photo;
    if(!photo||!publicImageLink(photo.url)||!publicImageLink(photo.page))return p;
    return {...p,profile:{...p.profile,photos:[photo]}};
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
