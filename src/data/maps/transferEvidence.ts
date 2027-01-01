import type {GoogleNotePoint,RailwayTrack} from '../noteMap';
import type {StudioResult} from '../travelStudio';
import type {TripItem} from '../tripPlan';
import {railSource,usableOpenPoint} from './pointSources';

const station=/(?:駅|站|station)$/i;
const close=(a:GoogleNotePoint,b:GoogleNotePoint)=>Math.hypot(a.lat!-b.lat!,a.lon!-b.lon!)<=.004;
const endpoint=(label:string,xy:[number,number]):GoogleNotePoint=>({label,kind:'station',lat:xy[1],lon:xy[0],openSource:railSource});
const valid=(line:RailwayTrack)=>line.edition==='N02-25'&&Array.isArray(line.points)&&line.points.length>=2&&
  line.points.length<=640&&line.points.every(p=>Array.isArray(p)&&p.length===2&&Number.isFinite(p[0])&&Number.isFinite(p[1])&&p[0]>120&&p[0]<154&&p[1]>20&&p[1]<47);

// The itinerary can be adopted before the rail worker finishes. Only join
// network data to the original event, never to an event now at that index.
export function transferEvidence(result:StudioResult){
  const tracks=new Map<string,RailwayTrack>();
  const byName=new Map<string,GoogleNotePoint|null>();
  function add(point:GoogleNotePoint){
    if(!station.test(point.label)||!usableOpenPoint(point))return;
    const old=byName.get(point.label);
    if(old===null||old&&!close(old,point))byName.set(point.label,null);
    else if(!old)byName.set(point.label,point);
  }
  for(const p of result.ground?.points||[]){
    if(p.id||!station.test(p.name)||!Array.isArray(p.xy))continue;
    // The traveller may have adopted “站” labels while the gazetteer was
    // resolving “駅”. Only admit aliases actually observed on this train.
    const names=[p.name,...(p.labels||[]).filter(label=>station.test(label)&&
      result.shape.days.some(day=>day.events.some(e=>e[2]==='train'&&(e[4]===label||e[5]===label))))];
    for(const label of new Set(names))
      add({label,kind:'station',lat:p.xy[1],lon:p.xy[0],openSource:p.reference});
  }
  for(const t of result.ground?.tracks||[]){
    const row=result.shape.days[t.i]?.events?.[t.k];
    if(row?.[2]!=='train'||!valid(t))continue;
    const {edition,line,company,points}=t;
    tracks.set(t.i+':'+t.k,{edition,line,company,points});
    add(endpoint(row[4],points[0]));
    add(endpoint(row[5],points.at(-1)!));
  }
  function trackFor(item:TripItem){
    const j=item.journey,m=item.map;
    if(!j||j.mode!=='train'||!j.original||j.chosenService||!m?.to||m.legs?.length!==1||
       m.legs[0].railway||m.legs[0].transitMode!=='RAIL'||m.legs[0].googleOnly||
       m.from.label!==j.from||m.to.label!==j.to||m.from.placeId||m.to.placeId)return;
    const [i,k]=j.original,original=result.shape.days[i]?.events?.[k];
    if(original?.[4]!==j.from||original?.[5]!==j.to)return;
    return tracks.get(i+':'+k);
  }
  function locate(p:GoogleNotePoint){
    if(p.address||!station.test(p.label))return p;
    const hit=byName.get(p.label);
    return hit?{...p,lat:hit.lat,lon:hit.lon,openSource:hit.openSource,kind:'station'}:p;
  }
  return {locate,trackFor};
}
