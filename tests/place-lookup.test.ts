import assert from 'node:assert/strict';
import {lookupPlaces} from '../src/integration/placeLookup';
import type {PlaceSearchResult} from '../src/data/noteMap';
import {setTimeout as wait} from 'node:timers/promises';

async function exercise() {
  let calls=0;
  const slow={googleNoteMapFrame:async()=>'unused',searchEgoNotePlaces:async(query:string)=>{
    calls++;await wait(15);return [{url:'https://example.org/',label:query}];
  }};
  const options={delay:1,hedge:6,limit:150,google:async(_:unknown,__:string,signal:AbortSignal)=>
    new Promise<PlaceSearchResult[]>((_,reject)=>signal.addEventListener('abort',()=>reject(Error('aborted'))))};
  const labels:string[]=[];
  function display(rows:PlaceSearchResult[]){labels.push(rows[0]?.label||'none');}
  const stop=lookupPlaces(slow,'城门',display,()=>assert.fail(),options);
  await wait(12);
  stop();
  await new Promise<void>(resolve=>lookupPlaces(slow,'城门',rows=>{display(rows);resolve();},()=>assert.fail(),options));
  lookupPlaces(slow,' 城门 ',display,()=>assert.fail(),options);
  assert.deepEqual(labels,['城门','城门']);
  assert.equal(calls,1);
  lookupPlaces(slow,'天台',display,()=>assert.fail(),{...options,google:async(_a,_b,_signal,show)=>{
    show([{url:'https://example.org/',label:'天台'}]);await wait(18);return [{url:'https://example.org/',label:'天台＋图片'}];
  }});
  await wait(50);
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
  await wait(5);
  lookupPlaces(late,'神户',display,()=>assert.fail(),options);
  assert.equal(labels.at(-1),'神户');
  assert.equal(misses,1);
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
}
void exercise();
