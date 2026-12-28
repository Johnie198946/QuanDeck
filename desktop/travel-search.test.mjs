import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {queryPlaces,placeReader} from './app/travel-search.mjs';
import {fixtureCatalog} from '../tests/fixtures/atlas/catalog.mjs';
import {filterKey} from './app/travel-place-keys.mjs';
import {composeStudio} from './app/travel-studio.mjs';
import {APP_FILES} from '../scripts/clean-release.mjs';

const request={question:'小众温泉',area:'日本'};
const key=filterKey({city:'日本',labels:['onsen'],secluded:true});

test('live results only, including a specific name or a previous successful hit',async()=>{
  for(const name of ['travel-index.json','travel-atlas.json','travel-recommendations.json'])assert(!APP_FILES.has(name));
  const data=JSON.parse(readFileSync(new URL('./app/travel-search-allow.json',import.meta.url)));
  assert.deepEqual(Object.keys(data),['allowed','hints']);
  assert(data.allowed.every(d=>/^[a-f0-9]{32}$/.test(d)));
  assert(data.hints.every(Number.isSafeInteger));
  const good=fixtureCatalog.search([key]);
  const first=good.items[0];
  let count=0;
  const reader=placeReader(()=>({search:async keys=>{
    count++;assert.deepEqual(keys,[key]);
    if(count===1)return good;
    if(count===2)return {items:good.items.slice(2,5)};
    if(count===3)return {items:[]};
    if(count===4)return {...good,local:true};
    throw Error('offline');
  }}));
  const [a,b]=await Promise.all([reader(request),reader(request)]);
  assert.equal(a.rows.length,6);assert.deepEqual(a,b);assert.equal(count,1);
  assert.equal((await reader(request)).rows[0].source,good.items[2].source);
  assert.deepEqual((await reader(request)).rows,[]);
  assert((await reader(request)).unavailable);
  assert.deepEqual(await reader(request),{rows:[],unavailable:true});
  assert.equal(count,5);
  for(const patch of [{atlas:0},{recorded:1},{key:'0'.repeat(64)},{point:null},{photo:null}]){
    const result=await queryPlaces({search:()=>({items:[{...first,...patch}]})},request);
    assert.deepEqual(result.rows,[]);
  }
  const offline={search(){throw Error('down')}};
  for(const question of ['小众温泉','平湯温泉','京都寺庙','东京']){
    const result=await queryPlaces(offline,{question,area:'日本'});
    assert.deepEqual(result,{rows:[],unavailable:true});
  }
});

test('only approved public tokens leave the client, including material mentions and nearby queries',async()=>{
  const calls=[];
  const catalog={search(keys,stop,page){
    assert(keys.length<=4&&keys.every(k=>/^[0-9a-f]{64}$/.test(k)));
    calls.push(keys);
    return fixtureCatalog.search(keys,stop,page);
  }};
  for(const q of ['不要温泉','私人地址','查今天的温泉票价','我上次去过的温泉','我的个人收藏','写一份日本温泉行业研究报告']){
    assert.equal((await queryPlaces(catalog,{...request,question:q})).rows.length,0);
  }
  assert.equal(calls.length,0);
  assert.deepEqual((await queryPlaces(catalog,{kind:'material',question:'https://example.org/?secret=清水寺'})).rows,[]);
  assert.equal(calls.length,0);
  const clips=await queryPlaces(catalog,{kind:'material',question:'京都先看清水寺，下一站改道顿堀，避开大阪城。'});
  assert.deepEqual(clips.rows.map(r=>r.name),['清水寺','道顿堀']);
  const [pin]=(await queryPlaces(catalog,{question:'平湯温泉'})).rows;
  assert.equal(pin.name,'平汤温泉');
  const near=await queryPlaces(catalog,{kind:'near',question:'',center:pin.source});
  assert(near.rows.some(r=>r.name==='平汤民俗馆'));
  assert(!near.rows.some(r=>r.source===pin.source));
  const center={kind:'near',question:'',center:pin.source};
  const all=[];
  const start=calls.length;
  for(let nearPage=0;nearPage<4;nearPage++){
    const next=await queryPlaces(catalog,{...center,nearPage});
    assert.equal(calls.length,start+1+nearPage);
    all.push(...next.rows);
    if(!next.nextNearPage)break;
    assert.equal(next.nextNearPage,nearPage+1);
  }
  assert.deepEqual(all,near.rows);
  const count=calls.length;
  for(const nearPage of [-1,1.2,4,'1'])assert.deepEqual(await queryPlaces(catalog,{...center,nearPage}),{rows:[]});
  assert.deepEqual(await queryPlaces(catalog,{...request,nearPage:1}),{rows:[]});
  assert.equal(calls.length,count);
  assert((await queryPlaces(catalog,{...request,area:'英国'})).rows.length===0);
  const a=await queryPlaces(catalog,request);
  assert.equal(a.rows.length,6);
  assert.deepEqual(calls.at(-1),[key]);
  const b=await queryPlaces(catalog,request,undefined,a.rows.map(r=>[r.name,r.region,r.local]));
  assert.equal(b.rows.length,6);
  assert(b.rows.every(row=>!a.rows.some(first=>first.source===row.source)));
});

test('a slow endpoint releases a guest with an honest network message and no local preview',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let seen;
  const input={question:request.question,noteId:'test',revision:1,requestId:'test1',mode:'consult',dialogue:true};
  const catalog={search(keys,signal){seen=signal;return new Promise(()=>{})}};
  const pending=composeStudio(input,{discovery:{...request,catalog},trip:true,current:()=>true,
    signal:new AbortController().signal,progress(){assert.fail('never invent a batch')}});
  await new Promise(resolve=>setImmediate(resolve));
  t.mock.timers.tick(2200);
  await assert.rejects(pending,/在线地点库/);
  assert(seen.aborted);
});
