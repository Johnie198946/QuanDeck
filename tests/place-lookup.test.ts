import assert from 'node:assert/strict';
import {currentPlacePhoto,lookupPlaces,mapOverview} from '../src/integration/placeLookup';
import type {PlaceSearchResult} from '../src/data/noteMap';
import {setImmediate as flush, setTimeout as wait} from 'node:timers/promises';

async function exercise() {
  let calls=0;
  let started!:()=>void, release!:()=>void;
  const running=new Promise<void>(resolve=>{started=resolve;});
  const ready=new Promise<void>(resolve=>{release=resolve;});
  const slow={googleNoteMapFrame:async()=>'unused',searchEgoNotePlaces:async(query:string)=>{
    calls++;started();await ready;return [{url:'https://example.org/',label:query}];
  }};
  const options={delay:1,hedge:6,limit:2000,google:async(_:unknown,__:string,signal:AbortSignal)=>
    new Promise<PlaceSearchResult[]>((_,reject)=>signal.addEventListener('abort',()=>reject(Error('aborted'))))};
  const labels:string[]=[];
  function display(rows:PlaceSearchResult[]){labels.push(rows[0]?.label||'none');}
  const stop=lookupPlaces(slow,'城门',display,()=>assert.fail(),options);
  await running;
  stop();
  let googleRestarts=0;
  const next=new Promise<void>(resolve=>lookupPlaces(slow,'城门',rows=>{display(rows);resolve();},()=>assert.fail(),{
    ...options,google:async()=>{googleRestarts++;return [];},
  }));
  // Finish after the second subscription, before its debounce. No reliance on
  // the scheduler hitting a particular millisecond on Windows.
  release();
  await next;
  assert.equal(googleRestarts,0);
  lookupPlaces(slow,' 城门 ',display,()=>assert.fail(),options);
  assert.deepEqual(labels,['城门','城门']);
  assert.equal(calls,1);
  await new Promise<void>(resolve=>lookupPlaces(slow,'天台',rows=>{
    display(rows);
    if(rows[0].label==='天台＋图片')resolve();
  },()=>assert.fail(),{...options,google:async(_a,_b,_signal,show)=>{
    show([{url:'https://example.org/',label:'天台'}]);await wait(18);return [{url:'https://example.org/',label:'天台＋图片'}];
  }}));
  assert.deepEqual(labels.slice(2),['天台','天台＋图片']);
  assert.equal(calls,1);
  await new Promise<void>(resolve=>lookupPlaces({...slow,searchEgoNotePlaces:()=>new Promise(()=>{})},'慢',()=>assert.fail(),()=>{
    resolve();
  },{...options,limit:25}));
  lookupPlaces(slow,'   ',()=>assert.fail(),()=>assert.fail(),options);
  assert.equal(calls,1);
  let complete!:(rows:PlaceSearchResult[])=>void;
  let misses=0;
  const late={searchEgoNotePlaces:()=>new Promise<PlaceSearchResult[]>(resolve=>{complete=resolve;misses++;})};
  await new Promise<void>(resolve=>lookupPlaces(late,'神户',()=>assert.fail('late paint'),()=>resolve(),{delay:1,limit:15}));
  complete([{label:'神户',url:'https://example.org/'}]);
  await flush();
  lookupPlaces(late,'神户',display,()=>assert.fail(),options);
  assert.equal(labels.at(-1),'神户');
  assert.equal(misses,1);
  // Also cover the two sides of the fallback timer. A still-running browser
  // request is shared. A completed one is reused without a second IPC call.
  for(const when of ['pending','during-primary'] as const){
    let finish!:(rows:PlaceSearchResult[])=>void, count=0;
    let notify!:()=>void;
    const inFlight=new Promise<void>(resolve=>{notify=resolve;});
    const result=[{label:when,url:'https://example.org/'}];
    const host={googleNoteMapFrame:slow.googleNoteMapFrame,
      searchEgoNotePlaces:()=>{count++;return new Promise<PlaceSearchResult[]>(resolve=>{finish=resolve;notify();});}};
    const quick={...options,google:async()=>[]};
    const cancel=lookupPlaces(host,when,()=>assert.fail('cancelled picker painted'),()=>assert.fail(),quick);
    await inFlight;
    cancel();
    const second=new Promise<void>(resolve=>lookupPlaces(host,when,rows=>{
      assert.deepEqual(rows,result);resolve();
    },()=>assert.fail(),{...options,google:async()=>{
      if(when==='pending'){
        // The fallback runs in a microtask before the shared result resolves.
        setImmediate(()=>finish(result));
        return [];
      }
      finish(result);
      await flush();
      return [];
    }}));
    await second;
    assert.equal(count,1);
  }
  let close:()=>void;
  await new Promise<void>(resolve=>{
    close=lookupPlaces(slow,'大阪',()=>{close();resolve();},()=>assert.fail(),{...options,google:async(_a,_b,_signal,show)=>{
      show([{label:'大阪',url:'https://example.org/'}]);return [];
    }});
  });
  await new Promise<void>(resolve=>lookupPlaces(slow,'大阪',rows=>{display(rows);resolve();},()=>assert.fail(),{
    ...options,google:async()=>[{label:'大阪＋图片',url:'https://example.org/'}],
  }));
  assert.equal(labels.at(-1),'大阪＋图片');
  const marker={label:'城门',lat:12.25,lon:45.6};
  let count=0;
  const sheet={searchEgoNotePlaces:async()=>{count++;return [{...marker,url:'https://example.org/',mapSummary:'临水的山门'}]}};
  await new Promise<void>(resolve=>lookupPlaces(sheet,marker.label,()=>resolve(),()=>assert.fail(),options));
  assert.equal(await mapOverview(sheet,marker,'海港'), '临水的山门');
  assert.equal(await mapOverview(sheet,{...marker,lat:13},'海港'),undefined);
  assert.equal(await mapOverview(sheet,{...marker,personalPin:true},'海港',true),undefined);
  assert.equal(count,1);
  const source='https://www.google.com/maps/place/gate';
  const thumbnail={url:'https://lh3.googleusercontent.com/p/place',source,credit:'Google Maps'};
  const store={searchEgoNotePlaces:async()=>[{...marker,url:source,thumbnail}]};
  await new Promise<void>(resolve=>lookupPlaces(store,marker.label,()=>resolve(),()=>assert.fail(),options));
  assert.equal(currentPlacePhoto(store,marker),thumbnail);
  for(const other of [{label:marker.label},{...marker,lon:46},{...marker,label:'另一座门'},
    {...marker,personalPin:true as const},{...marker,openSource:'https://www.openstreetmap.org/node/100'},
    {...marker,placeId:'different'}])assert.equal(currentPlacePhoto(store,other),undefined);
  assert.equal(currentPlacePhoto(sheet,marker),undefined);
}
const guard=setTimeout(()=>assert.fail('place lookup did not settle'),10_000);
void exercise().then(()=>{
  clearTimeout(guard);
  console.log('Place lookup: in-flight, debounce, fallback, timeout and progressive images passed.');
});
