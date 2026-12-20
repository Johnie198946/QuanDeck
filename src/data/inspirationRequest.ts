import type {TripPlan} from './tripPlan';
import {planResult,type Studio,type StudioPlace} from './travelStudio';
import {pendingAlbums} from './planAlbums';
import {sceneHint} from './placeContinuity';

function missingSeason(place:StudioPlace,seed:string){
  return /摄影|观景|観景|ビューポイント|拍摄|雪|风景|户外|公园|viewpoint|outdoor/i.test(place.kind+' '+place.local)
    &&place.profile.photos.length>0&&place.profile.photos.every(p=>!!sceneHint(p,seed));
}

// A search radius, a meal slot or a hotel district cannot own the photo
// of an arbitrary business there. The user can still search explicitly.
export function albumVenue(p:StudioPlace){
  return !/(?:周边|周辺|附近|一带|一帯)(?:住宿|酒店|旅馆|旅館|餐厅|餐廳|商店|用餐|日归温泉|吃饭|午餐|晚餐|散步)?$|待定|未定|自选|^酒店$|^住宿$/.test(p.name.trim());
}

// The suggested keyword in the web search box is not a selection. A batch
// follows the visible scope until a person selects a place or types a query.
export function inspirationRequest(places:StudioPlace[],seed:string,favorites:string[],focus?:StudioPlace,entry?:string,
    rows?:Map<string,string>){
  const query=entry?.trim();
  if(!focus&&query)return {label:'帮我找实景',question:'请根据我的想法和灵感，查找符合「'+query+'」的地点和实景。'};
  const needs=places.filter(p=>albumVenue(p)&&(p.profile.photos.length<5||missingSeason(p,seed)));
  const order=(place:StudioPlace)=>(place.profile.photos.length===0?0:missingSeason(place,seed)?10:20)
    +(rows?.has(place.key)?-30:0)+(favorites.includes(place.key)?0:5)+Math.min(4,place.profile.photos.length);
  const scope=focus?[focus]:needs.sort((a,b)=>order(a)-order(b)).slice(0,4);
  if(!scope.length)return {label:'帮我找实景',question:'根据我的想法和收集的灵感，再查找合适的新地点和当季实景。'};
  const targets=scope.map(p=>(rows?.get(p.key)||p.region+' '+p.local)+(p.profile.photos.length?'（已有 '+p.profile.photos.length+' 张'+
    (missingSeason(p,seed)?'，缺冬景':'')+'）':'（缺图）')).join('、');
  return {label:focus?'帮我找实景':'补实景 · '+scope.length+' 处',question:'只为这些地点补实景，按原名和地区更新原卡片。'+targets+
    '。请优先查当地官方相册和有明确出处的实拍，每处争取 5 至 8 张不同角度的当季照片。不要换地点、用示意图或臆测季节。'};
}

// Keep a trip label (often a railway or an entire country) out of a venue's
// district. Give the search the day and any already sourced address instead.
export function itineraryAlbums(plan:TripPlan|undefined,s:Studio,places:StudioPlace[],focus?:StudioPlace,entry?:string){
  const base=planResult(s);
  if(!plan||!base?.planning||focus||entry?.trim())return inspirationRequest(places,s.seed,s.favorites,focus,entry);
  const pending=new Set(pendingAlbums(plan,s,places).map(row=>row.prior.key));
  const rows=new Map<string,string>();
  const keys=new Map(places.map(p=>[p.key,p]));
  plan.days.forEach((day,i)=>{
    for(const t of day.items){
      const j=t.journey;
      const p=j?.placeKey&&keys.get(j.placeKey);
      if(!p||!albumVenue(p)||j?.mode!=='visit'||pending.has(p.key)||rows.has(p.key))continue;
      const district=p.region!==base.shape.area?p.region:'';
      const label=p.profile.address||district;
      const hint=label?'（'+label.slice(0,95)+'）':'';
      rows.set(p.key,'第 '+(i+1)+' 天'+hint+' '+p.name);
    }
  });
  const selected=places.filter(p=>rows.has(p.key));
  const missing=selected.filter(p=>p.profile.photos.length<5||missingSeason(p,s.seed));
  return inspirationRequest(missing.length?missing:places.filter(p=>!pending.has(p.key)),
    s.seed,s.favorites,undefined,undefined,rows);
}

// Photo batches may continue after the chat input becomes available again.
// Only block the same targets, not a different search or the next turn.
export function findingAlbums(s:Studio,active:readonly {id:string;cancelled?:boolean}[]|undefined,
  places:StudioPlace[],question:string){
  if(!active?.length||!question.startsWith('只为这些地点补实景'))return false;
  return s.turns.some(t=>t.mode==='explore'&&!t.result&&!t.error&&!t.stopped&&
    active.some(a=>a.id===t.id&&!a.cancelled)&&t.question.startsWith('只为这些地点补实景')&&
    (t.question===question||places.some(p=>[p.local,p.name].some(n=>n&&
      t.question.includes(' '+n+'（')&&question.includes(' '+n+'（')))));
}
