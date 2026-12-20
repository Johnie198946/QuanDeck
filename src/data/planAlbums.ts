import type {GoogleNotePoint} from './noteMap';
import type {TripItem,TripPlan} from './tripPlan';
import {planResult,studioPlaces,type Studio,type StudioPlace} from './travelStudio';
import {sharedAddress,streetLine} from './placeContinuity';
import {currentVenues} from './venueUpdate';

const fold=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/\s+/g,'');
const link=(s:string)=>/^https:\/\/[^/]+\/[^/?#]+/i.test(s);
function near(a:GoogleNotePoint,b:GoogleNotePoint){
  return a.lat==null||a.lon==null||b.lat==null||b.lon==null||
    Math.hypot(a.lat-b.lat,a.lon-b.lon)<.003;
}
type PendingAlbum={day:number;prior:StudioPlace;next:StudioPlace;token:string;verified:boolean};

function originalPoint(p:GoogleNotePoint|undefined,place:StudioPlace){
  if(!p||p.personalPin||p.placeId||p.label!==place.name||!near(p,place.point))return false;
  return !p.address||p.address===place.region+' '+place.name||p.address===place.point.address||
    p.address===place.profile.address;
}
function touches(t:TripItem,place:StudioPlace){
  const m=t.map;
  return !!m&&[m.from,m.to,...m.stops||[]].some(p=>originalPoint(p,place));
}

// Older segmented plans can have two entries for a single saved stop. Only
// suggest explicit viewpoint aliases or a station corroborated by an adjacent
// rail endpoint. A subject, a district or a similarly named shop is not a pin.
const normalized=(s:string)=>fold(s).replace(/見/g,'见').replace(/橋/g,'桥');
const lookout=/(?:ビューポイント|観景点|观景点|觀景點|viewpoint)$/;
function sameSavedStop(prior:StudioPlace,next:StudioPlace,items:TripItem[],visited:TripItem){
  const label=normalized(prior.name),aliases=[normalized(next.name),normalized(next.local)];
  if(lookout.test(label)){
    const stem=label.replace(lookout,'');
    return stem.length>=4&&aliases.some(v=>lookout.test(v)&&v.replace(lookout,'')===stem);
  }
  if(!/^(?:jr)?.{2,}(駅|站)$/.test(label)||/巴士|公交|汽车|大巴|バス|bus/i.test(label+next.kind))return false;
  const station=(name:string)=>normalized(name).replace(/^jr/,'').replace(/駅$/,'站');
  if(!aliases.some(v=>station(v)===station(label))||next.point.lat==null||next.point.lon==null)return false;
  const at=items.indexOf(visited);
  const ends=[items[at-1]?.journey?.mode==='train'&&items[at-1].map?.to,
    items[at+1]?.journey?.mode==='train'&&items[at+1].map?.from].filter((p):p is GoogleNotePoint=>
      !!p&&station(p.label)===station(label)&&p.lat!=null&&p.lon!=null);
  return ends.length>0&&ends.every(p=>!!p.openSource&&!p.personalPin&&near(p,next.point));
}

// The fast itinerary only knows a label and the trip's general area. A later
// photo search can supply a local name and real district. Present a match
// to the author, never silently reinterpret a ticket, pin or another city.
export function pendingAlbums(plan:TripPlan|undefined,s:Studio,places:StudioPlace[]):PendingAlbum[]{
  const base=planResult(s);
  if(!plan||!base?.planning||!s.activePlanId)return [];
  const accepted=s.turns.findIndex(t=>t.id===s.activePlanId);
  const batches=new Map(s.turns.slice(accepted+1).filter(t=>t.mode==='explore'&&
    t.result?.requestId===t.id&&t.result.noteId===base.noteId&&!t.error&&
    t.question.startsWith('只为这些地点补实景')).map(t=>[t.id,t.question]));
  const saved=base.shape.places.slice(0,base.planning.selected);
  const candidates=places.filter(p=>s.favorites.includes(p.key)&&
    (p.rounds||[p.turn]).includes(base.requestId)&&saved.some(v=>v[1]===p.name&&v[2]===p.region&&
      (!v[6]||v[6]===p.local)));
  if(!batches.size&&!candidates.length)return [];
  const placeholders=base.shape.places.filter(row=>!row[3]&&!row[6]&&row[2]===base.shape.area);
  const byKey=new Map(places.map(p=>[p.key,p]));
  return plan.days.flatMap(({id,items},day)=>{
    const seen=new Set<string>();
    return items.flatMap(t=>{
      const j=t.journey;
      // A duration edit correctly discards the old fare index (original).
      // It does not discard a still-bound venue. Check that venue separately.
      if(!j?.placeKey||j.turn!==base.requestId||j.mode!=='visit'||seen.has(j.placeKey))return [];
      const prior=byKey.get(j.placeKey);
      if(!prior||prior.profile.photos.length||prior.point.personalPin||prior.point.placeId||
        !placeholders.some(r=>r[0]===prior.profile.id&&r[1]===prior.name&&r[2]===prior.region)||
        fold(prior.name).length<3||!originalPoint(t.map?.from,prior))return [];
      seen.add(prior.key);
      const aliases=candidates.filter(p=>p.key!==prior.key&&sameSavedStop(prior,p,items,t));
      const saved=aliases.length===1&&aliases[0];
      if(items.some(v=>!(saved&&v.journey?.mode==='train')&&(touches(v,prior)||v.journey?.placeKey===prior.key)&&
        (v.timeLocked||v.confirmedBooking||!v.journey||!['visit','walk'].includes(v.journey.mode)||
          (v.journey.placeKey===prior.key&&!touches(v,prior)))))return [];
      const choices=places.filter(p=>p.key!==prior.key&&
        !p.point.personalPin&&near(prior.point,p.point)&&p.profile.photos.length&&
        p.profile.photos.some(pic=>link(pic.page)&&link(pic.url))&&p.sources.some(row=>link(row[2]))&&
        (p===saved||fold(p.name)===fold(prior.name)&&
          (p.rounds||[p.turn]).some(turn=>batches.get(turn)?.includes(prior.name+'（'))));
      if(choices.length!==1)return [];
      const next=choices[0];
      const page=prior.sources.some(r=>link(r[2])&&next.sources.some(o=>r[2]===o[2]));
      const verified=next!==saved&&sharedAddress(prior,next)&&page;
      const token=JSON.stringify([id,prior.key,next.key,next.turn,prior.profile.address,next.profile.address,
        next.point.lat,next.point.lon,next.point.openSource,next.profile.photos[0].url]);
      return [{day,prior,next,verified,token}];
    });
  });
}

// Resolve the selection again on the current snapshot, then update all linked
// endpoints in one revision. Restoring the day also restores its prior keys.
export function attachAlbums(plan:TripPlan,s:Studio,tokens:string[]){
  const choices=pendingAlbums(plan,s,currentVenues(plan,studioPlaces(s),s.favorites));
  const selected=choices.filter(x=>tokens.includes(x.token));
  if(!tokens.length||selected.length!==tokens.length||new Set(tokens).size!==tokens.length)
    throw Error('照片或地点已更新，请重新核对。');
  const days=Array.from(new Set(selected.map(x=>x.day)));
  s.lastAdjustment={revision:plan.revision+1,turn:s.activePlanId,planning:s.planning,
    days:days.map(day=>structuredClone(plan.days[day]))};
  for(const {day,prior,next,verified} of selected){
    const target=plan.days[day];
    const fix=(p:GoogleNotePoint)=>{
      if(!originalPoint(p,prior))return p;
      const updated=next.point;
      if(p.lat!=null&&p.lon!=null&&p.openSource&&(!updated.openSource||updated.lat==null||updated.lon==null))return p;
      return {...updated,address:streetLine(next.profile.address)||updated.address};
    };
    for(const t of target.items){
      const m=t.map,j=t.journey;
      if(!m||!j||!['walk','visit'].includes(j.mode)||!touches(t,prior))continue;
      t.map={...m,from:fix(m.from),to:m.to&&fix(m.to),stops:m.stops?.map(fix),
        legs:m.legs?.map(leg=>({...leg,coordinates:undefined}))};
      if(j.placeKey===prior.key){
        j.priorVenues=[...new Set([...(j.priorVenues||[]),prior.key])];
        j.placeKey=next.key;
        const seen=new Set(j.sources.map(v=>v[2]));
        next.sources.filter(v=>link(v[2])&&!seen.has(v[2])).slice(0,2).forEach(([,title,url],i)=>
          j.sources.push(['album-'+next.turn+'-'+next.profile.id+'-'+i,title,url]));
      }
      if(!verified&&j.mode==='walk')t.reviewAddress=true;
    }
    delete target.routeCard;
  }
  return days;
}
