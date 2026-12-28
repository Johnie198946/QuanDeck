import type {GoogleNotePoint,PlaceSearchResult} from '../data/noteMap';
import type {MapBridge} from './mapBridge';
import {searchGoogleNotePlaces} from './googlePlacesFrame';

type Results = PlaceSearchResult[];
type Entry = {until:number; results:Results};
const recent=new WeakMap<MapBridge,Map<string,Entry>>();
const pending=new WeakMap<MapBridge,Map<string,Promise<Results>>>();

// The Ego IPC starts an external browser operation. Reuse it when the user
// retypes a query while it is in flight. Only the current subscriber may paint.
function browserSearch(host:MapBridge,key:string,query:string) {
  let requests=pending.get(host);
  if(!requests){requests=new Map();pending.set(host,requests);}
  const prior=requests.get(key);
  if(prior)return prior;
  const result=Promise.resolve().then(()=>host.searchEgoNotePlaces!(query))
    .finally(()=>requests.delete(key));
  requests.set(key,result);
  return result;
}

// A selected row can reuse the same live thumbnail while its search is
// current. Never export it, cache it on disk or match it by name alone.
export function currentPlacePhoto(host:MapBridge|undefined,point:GoogleNotePoint){
  if(!host||point.personalPin||point.openSource)return;
  for(const entry of recent.get(host)?.values()??[]){
    if(entry.until<=Date.now())continue;
    const hit=entry.results.find(p=>p.thumbnail&&(point.placeId?p.placeId===point.placeId:
      point.lat!=null&&point.lon!=null&&p.label===point.label&&p.lat===point.lat&&p.lon===point.lon));
    if(hit?.thumbnail)return hit.thumbnail;
  }
}

// Reuse the provider's editorial card, never a review or a same-name
// branch. This text is only shown in the sheet, never stored on the trip.
export async function mapOverview(host:MapBridge|undefined,point:GoogleNotePoint,region:string,refresh=false){
  if(!host?.searchEgoNotePlaces||point.personalPin||point.openSource||point.lat==null||point.lon==null)return;
  const matches=(v:PlaceSearchResult)=>v.label===point.label&&v.lat===point.lat&&v.lon===point.lon&&
    (!point.placeId||!v.placeId||v.placeId===point.placeId);
  for(const entry of recent.get(host)?.values()??[]){
    const row=entry.until>Date.now()?entry.results.find(matches):undefined;
    if(row?.mapSummary)return row.mapSummary;
  }
  if(!refresh)return;
  const query=[point.label,region&&!point.label.includes(region)&&region].filter(Boolean).join(' ');
  const key=query.normalize('NFKC').toLowerCase();
  const rows=await browserSearch(host,key,query);
  return rows.find(matches)?.mapSummary;
}

/** Start after IME composition. Show the first valid list and never substitute
 * a different provider's ranking while the pointer is moving across it. */
export function lookupPlaces(host:MapBridge|undefined,query:string,show:(rows:Results)=>void,failed:(reason:unknown)=>void,
  {delay=200,hedge=900,limit=6200,google=searchGoogleNotePlaces}={}) {
  const key=query.normalize('NFKC').trim().toLowerCase();
  if(!key)return ()=>{};
  const cache=host && (recent.get(host) ?? new Map<string,Entry>());
  if(host && cache)recent.set(host,cache);
  const hit=cache?.get(key);
  if(hit && hit.until>Date.now()){show(hit.results);return ()=>{};}
  const controller=new AbortController();
  const timers:ReturnType<typeof setTimeout>[]=[];
  const later=(fn:()=>void,ms:number)=>timers.push(setTimeout(fn,ms));
  let active=true,shown=false,empty=false,primaryDone=false,secondaryStarted=false,secondaryDone=false;
  function stop() {
    active=false;
    timers.forEach(clearTimeout);
    controller.abort();
  }
  function remember(rows:Results) {
    if(!cache || !rows.length)return;
    if(cache.size>=32 && !cache.has(key))cache.delete(cache.keys().next().value!);
    cache.set(key,{until:Date.now()+90_000,results:rows});
  }
  function publish(rows:Results,final:boolean) {
    if(!active)return;
    if(rows.length) {
      shown=true;
      // A partial Google list can still be waiting for the cover images.
      // Closing the picker at that point must not freeze it for 90 seconds.
      if(final)remember(rows);
      show(rows);
    } else if(!shown)empty=true;
    if(final)stop();
  }
  function finish(reason:unknown) {
    if(!active)return;
    stop();
    if(!shown){
      if(empty)show([]);
      else failed(reason);
    }
  }
  // The previous browser request may finish during debounce, or after the
  // Google request starts but before its fallback timer fires.
  function reuseCompleted() {
    const entry=cache?.get(key);
    if(!entry || entry.until<=Date.now())return false;
    publish(entry.results,true);
    return true;
  }
  function fallback(reason?:unknown) {
    if(!active || shown || reuseCompleted())return;
    if(!host?.searchEgoNotePlaces || secondaryDone){
      if(primaryDone)finish(reason);
      return;
    }
    if(secondaryStarted)return;
    secondaryStarted=true;
    void browserSearch(host,key,query).then(rows=>{
      // External searches cannot be aborted. Keep their final results after
      // closing or timing out, but never paint late or displace a newer list.
      if(!active && !shown && (cache?.get(key)?.until??0)<=Date.now())remember(rows);
      if(!active || shown)return;
      if(rows.length)publish(rows,true);
      else {secondaryDone=true;empty=true;if(primaryDone)finish(reason);}
    },error=>{secondaryDone=true;if(primaryDone)finish(error);});
  }
  later(()=>{
    if(reuseCompleted())return;
    later(()=>finish(Error('地点服务响应较慢，请稍后再试。')),limit);
    if(!host?.googleNoteMapFrame){primaryDone=true;fallback(Error('Google 地点查询不可用。'));return;}
    later(fallback,hedge);
    void Promise.resolve().then(()=>google(host.googleNoteMapFrame!,query,controller.signal,rows=>{
      if(rows.length)publish(rows,false);
    })).then(rows=>{
      primaryDone=true;
      if(rows.length || shown)publish(rows,true);
      else {empty=true;fallback();}
    },reason=>{
      primaryDone=true;
      if(shown)stop();else fallback(reason);
    });
  },delay);
  return stop;
}
