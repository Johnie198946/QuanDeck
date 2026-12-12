import {tripCardStops,type TripItem} from '../../../src/data/tripPlan';
import {desktopHost,type GoogleNotePoint} from '../../../src/integration/desktop';
import {locateGoogleNoteStop} from './searchGoogleNotePlaces';

type Position=Required<Pick<GoogleNotePoint,'lat'|'lon'>> & Pick<GoogleNotePoint,'placeId'>;
type Locate=(point:GoogleNotePoint,signal:AbortSignal)=>Promise<Position|null>;
const positions=new Map<string,{point:Position|null;expires:number}>();
const pointKey=(p:GoogleNotePoint)=>p.placeId || JSON.stringify([p.label,p.address??'']);
const located=(p:GoogleNotePoint)=>Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat!)<=90 && Math.abs(p.lon!)<=180;

// This projection is for the scheduler only. The editable materials retain their
// original map evidence. No provider coordinates or addresses are written to disk.
export async function resolveTripScheduleStops(items:readonly TripItem[],lookup?:Locate) {
  const result=new Map(items.map(item=>[item.id,tripCardStops(item)]));
  const frame=typeof window!=='undefined' && desktopHost()?.googleNoteMapFrame;
  const locate=lookup || (frame ? (p:GoogleNotePoint,signal:AbortSignal)=>locateGoogleNoteStop(frame,{label:p.label,address:p.address,placeId:p.placeId},signal) : undefined);
  const missing=new Map<string,GoogleNotePoint>();
  const now=Date.now();
  for(const [key,entry] of positions)if(entry.expires<=now)positions.delete(key);
  for(const stops of result.values())for(const p of stops){
    if(!located(p) && p.label.trim() && !positions.has(pointKey(p)))missing.set(pointKey(p),p);
  }
  if(locate && missing.size){
    const queue=missing.entries();
    const signal=AbortSignal.timeout(3500);
    let unavailable=false;
    async function worker(){
      for(const [key,point] of queue){
        if(signal.aborted || unavailable)return;
        try{
          const match=await locate!(point,signal);
          if(signal.aborted)return;
          if(match && !located({...point,...match}))continue;
          if(positions.size>=256)positions.delete(positions.keys().next().value!);
          positions.set(key,{point:match,expires:Date.now()+(match ? 600_000 : 60_000)});
        }catch{unavailable=true;return;}
      }
    }
    await Promise.all(Array.from({length:Math.min(missing.size,3)},worker));
  }
  for(const [id,stops] of result)result.set(id,stops.map(p=>{
    const match=!located(p) && positions.get(pointKey(p))?.point;
    return match ? {...p,...match} : p;
  }));
  return result;
}
