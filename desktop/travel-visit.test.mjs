import test from 'node:test';
import assert from 'node:assert/strict';
import {placeReader} from './app/travel-search.mjs';
import {visitCard} from './app/travel-visit.mjs';
import {publicKey} from './app/travel-place-keys.mjs';
import {firstActivity,streamedDays} from './app/travel-draft.mjs';
import {mergeReview} from './app/travel-review.mjs';

test('meal is an explicit visit alias, never a general repair for invalid days',()=>{
  const row=['12:00','12:45','meal','午餐','','港口小馆','品尝本地汤面','v1',''];
  const day={n:1,events:[row],name:'港口'};
  const text=JSON.stringify({days:[day]});
  assert.deepEqual(firstActivity(text),['12:00','12:45','午餐']);
  assert.equal(streamedDays(text,1,1).length,1);
  for(const broken of [text.replace('meal','snack'),text.replace('12:45','11:25'),text.replace('午餐','')])
    assert.equal(streamedDays(broken,1,1).length,0);
  const plan=mergeReview({days:[day],places:[],sources:[]},{patches:[[1,day]]});
  assert.deepEqual(plan.days[0].events[0],['12:00','12:45','visit',...row.slice(3)]);
  assert.equal(row[2],'meal');
});

const q={kind:'visit',question:'远帆展馆',area:'南港'};
const item={key:'a'.repeat(64),atlas:1,recorded:Math.floor(Date.now()/1000),name:q.question,local:'',kind:'展馆',
  point:[114.12,22.31],region:'中国·南港',reason:'本地历史展馆',play:'留意常设展览',source:'https://zh.wikipedia.org/wiki/test'};
test('only a fresh, unique, public record for the planned stop may fill a gap',()=>{
  assert.equal(visitCard([item],q).intro.text,item.reason);
  assert.equal(visitCard([item,{...item,source:item.source+'2'}],q),undefined);
  for(const patch of [{area:'北港'},{anchor:[114,22]},{food:true},{question:q.question+'东门'}])
    assert.equal(visitCard([item],{...q,...patch}),undefined);
  for(const patch of [{atlas:0},{recorded:1},{point:null},{source:'file:///etc/passwd'}])
    assert.equal(visitCard([{...item,...patch}],q),undefined);
});

test('the original catalogue transport receives only approved public hashes, never coordinates',async()=>{
  const batches=[];
  const read=placeReader(()=>({search:async keys=>{batches.push(keys);return {items:[]}}}));
  for(const question of ['我家','联系人小张','a@b.com','https://example.org','123456789'])
    assert.deepEqual(await read({...q,question}),{rows:[]});
  assert.equal(batches.length,0);
  const question='無鄰菴',area='京都';
  await read({kind:'visit',question,area,anchor:[135.7,35]});
  assert.deepEqual(batches,[[publicKey('visit',[area,question])]]);
  assert.equal((await placeReader(()=>undefined)({kind:'visit',question,area})).supplement,undefined);
});

test('a menu must belong to the exact branch and its reviewed official domain',()=>{
  const request={kind:'visit',area:'南港',question:'汤面馆（东街店）',food:true};
  const restaurant={...item,kind:'餐饮',name:request.question,source:'https://restaurant.example.org/branches/east',
    dining:{scope:'shared',branch:'东街店',checked:'2026-01-10',menu:'https://restaurant.example.org/menu.pdf'}};
  const check=(r,v=request)=>visitCard([r],v,r.key);
  assert.equal(check(restaurant)?.dining?.scope,'shared');
  assert.equal(check({...restaurant,dining:{...restaurant.dining,menu:'https://other.example.org/menu'}}),undefined);
  assert.equal(check(restaurant,{...request,question:'汤面馆（西街店）'}),undefined);
  assert.equal(check(restaurant,{...request,area:'北港'}),undefined);
});
