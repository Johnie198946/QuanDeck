import assert from 'node:assert/strict';
import {test} from 'node:test';
import {atlasPlace,searchCatalog,type CatalogBatch} from '../src/data/tripCatalog';
import type {AtlasReader,AtlasRow} from '../src/data/tripAtlas';
import {byName} from './fixtures/atlas/ui';

const first=byName('清水寺');
const rows=Array.from({length:198},(_,i):AtlasRow=>({
  ...first,name:'演示公园'+i,local:'演示公园'+i,source:'https://ja.wikipedia.org/wiki/Park_'+i,
  point:[135.77,35+i/1000]
}));
function pages(total:number,seen:number){
  const requests:number[]=[];
  const existing=rows.slice(0,seen).map(row=>atlasPlace(row,[])!);
  const read:AtlasReader=async({page=0})=>{
    requests.push(page);
    const group=rows.slice(page*6,Math.min(total,page*6+6));
    return {rows:group,city:'京都',nextPage:group.length===6?page+1:undefined};
  };
  const more=(prior?:CatalogBatch,reader=read,active=()=>true)=>
    searchCatalog('京都还有哪些好玩的？','日本',existing,reader,active,prior);
  return {requests,read,more};
}

test('23 previous recommendations leave 7, then 13, 19 and 22 results as the pane advances',async()=>{
  const {more,requests}=pages(45,23);
  const first=await more();
  assert.deepEqual(requests,[0,1,2,3,4]);
  assert.equal(first.known.length,23);
  let batch=first;
  for(const count of [7,13,19,22]){
    if(count!==7)batch=await more(batch);
    assert.deepEqual(batch.fresh.map(p=>p.name),rows.slice(23,23+count).map(p=>p.name));
    assert.equal(batch.known.length,23);
  }
  assert.equal(first.fresh.length,7);
  assert.equal(batch.nextPage,undefined);
  assert.equal(await more(batch),batch);
  assert.deepEqual(requests,[0,1,2,3,4,5,6,7]);
});

test('a scroll shows one useful page even when a photo is excluded or a row repeats',async()=>{
  const {more,read,requests}=pages(30,0);
  const first=await more();
  const filtered:AtlasReader=async q=>{
    const page=await read(q);
    if(q.page===1)page.rows.shift();
    if(q.page===2)page.rows=rows.slice(0,6);
    if(q.page===3)page.rows[0]=rows[11];
    return page;
  };
  const second=await more(first,filtered);
  assert.deepEqual(requests,[0,1]);
  assert.equal(second.fresh.length,11);
  const third=await more(second,filtered);
  assert.deepEqual(requests,[0,1,2,3]);
  assert.equal(third.fresh.length,16);
  assert.deepEqual(third.fresh.slice(11).map(p=>p.name),rows.slice(19,24).map(r=>r.name));
  const last=await more(third,filtered);
  assert.equal(last.fresh.length,22);
  assert.deepEqual(requests,[0,1,2,3,4]);
});

test('a full last page needs an empty confirmation, including beyond 192 records',async()=>{
  const {more,requests}=pages(198,36);
  let batch=await more();
  assert.equal(batch.fresh.length,0);
  assert.equal(batch.nextPage,6);
  assert.equal(requests.length,6);
  while(batch.nextPage!==undefined){
    assert(requests.length<=33);
    batch=await more(batch);
  }
  assert.deepEqual(batch.fresh.map(p=>p.name),rows.slice(36).map(p=>p.name));
  assert.deepEqual(requests,Array.from({length:34},(_,i)=>i));
});

test('an interrupted query keeps the cards and clears its issue on a successful retry',async()=>{
  for(const issue of ['limited','timeout','denied'] as const){
    const {more,read}=pages(30,5);
    const partial=await more(undefined,q=>q.page===0?read(q):Promise.resolve({rows:[],unavailable:true,issue}));
    assert.equal(partial.issue,issue);
    assert.equal(partial.fresh.length,1);
    const resumed=await more(partial);
    assert(!resumed.unavailable);
    assert(!resumed.issue);
    assert.equal(resumed.fresh[0].key,partial.fresh[0].key);
  }
});

test('retry keeps partial results and skips a repeated row without fetching another batch',async()=>{
  const {more,requests,read}=pages(45,5);
  const partial=await more(undefined,q=>q.page===0?read(q):Promise.reject(Error('offline')));
  assert(partial.unavailable);
  assert.equal(partial.nextPage,1);
  assert.equal(partial.fresh.length,1);
  const resumed=await more(partial,async q=>{
    const reply=await read(q);
    reply.rows[0]=rows[5];
    return reply;
  });
  assert(!resumed.unavailable);
  assert.equal(resumed.nextPage,2);
  assert.deepEqual(resumed.fresh.map(p=>p.name),[5,7,8,9,10,11].map(i=>rows[i].name));
  assert.deepEqual(requests,[0,1]);
  const invalid=await more(resumed,async q=>({rows:[],nextPage:q.page}));
  assert(invalid.unavailable);
  assert.equal(invalid.nextPage,2);
  let active=true;
  const cancelled=await more(resumed,async q=>{active=false;return read(q)},()=>active);
  assert.deepEqual(cancelled.fresh,resumed.fresh);
  assert.deepEqual(requests,[0,1,2]);
});
