import type {PlaceSearchResult} from '../data/noteMap';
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
  let active=true,expired=false,shown=false,empty=false,primaryDone=false,secondaryStarted=false,secondaryDone=false;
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
  function fallback(reason?:unknown) {
    if(!active || shown)return;
    if(!host?.searchEgoNotePlaces || secondaryDone){
      if(primaryDone)finish(reason);
      return;
    }
    if(secondaryStarted)return;
    secondaryStarted=true;
    void browserSearch(host,key,query).then(rows=>{
      // External searches cannot be aborted. Warm the next lookup after a
      // deadline, but never paint late or replace an already delivered list.
      if(expired && !shown && (cache?.get(key)?.until??0)<=Date.now())remember(rows);
      if(!active || shown)return;
      if(rows.length)publish(rows,true);
      else {secondaryDone=true;empty=true;if(primaryDone)finish(reason);}
    },error=>{secondaryDone=true;if(primaryDone)finish(error);});
  }
  later(()=>{
    later(()=>{expired=true;finish(Error('地点服务响应较慢，请稍后再试。'));},limit);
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
