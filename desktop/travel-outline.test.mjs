import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {composeStudio} from './app/travel-studio.mjs';
import {selection} from './app/travel-catalog.mjs';
import {outlineRequest,travelRequest,travelTopics} from './app/travel-topics.mjs';
import {fixtureCatalog,fixturePage,fixtureRows} from '../tests/fixtures/atlas/catalog.mjs';
import {routeReceipt,withTripOutline} from './app/travel-outline.mjs';

const first='日本春节旅行，从香港往返大阪，十一天，留几天去京都？请推荐沿线地点。';
const more='京都只做短暂观光，主要在山里玩雪和泡温泉。请再推荐。';
const input=(question=first)=>({question,requestId:randomUUID(),noteId:'test',revision:4,dialogue:true,mode:'ideas'});
const options=(extra={})=>({trip:true,signal:new AbortController().signal,current:()=>true,...extra});

test('dated requests only send public venue keys, never publish or invoke a missing provider',async()=>{
  const calls=[];
  const q=input();
  const route={days:11,statements:[first],catalog:{
    async search(keys){calls.push(keys);return fixtureCatalog.search(keys)},
    publish(){assert.fail('never contribute private turns')},
  }};
  const r=await composeStudio(q,options({route,assist(){assert.fail('no connection')}}));
  assert.equal(calls.length,1);
  assert.deepEqual(calls[0],outlineRequest({days:11,statements:['大阪往返，京都几天？'],area:'日本'}).keys.map(t=>t.key));
  assert(calls[0].every(k=>/^[0-9a-f]{64}$/.test(k)));
  assert.equal(r.catalog.outline.days.length,11);
  assert.match(r.shape.answer,/京都建议留 4 天/);
  assert.equal(r.shape.days.length,0);
  assert.equal(r.stats.length,0);
  assert.equal(r.ground.points.length,r.shape.places.length);
  assert.deepEqual(r.catalog.outline.days.at(-1).ids,[]);
  assert.equal(travelRequest({studio:{kind:'travel',turns:[{...q,id:q.requestId}]}},q),undefined);
});

test('guest itinerary allocation respects a second message without an Agent',async()=>{
  const q={...input(more),mode:'consult'};
  const route={days:11,statements:[first,more],catalog:fixtureCatalog};
  const cached=await composeStudio(q,options({route}));
  assert.equal(cached.catalog.outline,undefined);
  assert.match(cached.shape.answer,/京都建议留 1 天/);
  assert.match(cached.shape.answer,/把 7 天留给飞驒高山和奥飞驒/);
  assert.match(cached.shape.answer,/提前一天回大阪/);
  assert.match(cached.shape.answer,/金泽.*富山.*下吕.*名古屋/);
  assert.match(cached.shape.answer,/跨城交通待核/);
  assert.doesNotMatch(cached.shape.answer,/京都[^。]*→.*高山/);
  assert.match(cached.shape.answer,/雪场/);
  assert.match(cached.shape.answer,/温泉/);
  assert.equal(new Set(cached.shape.places.map(p=>p[0])).size,cached.shape.places.length);
  assert.equal(new Set(cached.ground.points.map(p=>p.reference)).size,cached.shape.places.length);
  assert.equal(cached.stats.length,0);
});

test('unrecognised or excluded scopes cannot fall back to unrelated cities and guesses',()=>{
  for(const s of ['从东京往返伦敦曼谷','不去京都','日本玩几天','不在索引的山村']){
    assert.equal(outlineRequest({days:6,statements:[s]}),undefined);
  }
  const request=outlineRequest({days:4,statements:['泰国曼谷四天']});
  assert.equal(routeReceipt({},request,[]),undefined);
  assert.equal(routeReceipt({},request,fixtureRows(request)).catalog.outline.days.length,4);
  assert.equal(outlineRequest({days:4,statements:['东京都4天']}).places.length,1);
  assert.equal(outlineRequest({days:4,statements:['东京都4天']}).places[0].city,'东京');
  assert.equal(outlineRequest({days:4,statements:['大阪4天'],area:'柏林'}),undefined);
});

test('online records take priority and only atlas evidence can supply a pin',async()=>{
  const request=outlineRequest({days:1,statements:['京都一日游']});
  const key=request.keys[0].key;
  const card={key,name:'测试庭院',region:'日本·京都',source:'https://ja.wikipedia.org/wiki/Example',
    reason:'院子里能看到山林',play:'沿着庭院步道散步',kind:'园林',atlas:1,point:[135,35],recorded:Math.floor(Date.now()/1000)};
  const r=routeReceipt(input(),request,[card]);
  assert.equal(r.shape.places[0][1],card.name);
  assert.equal(r.catalog.outline.local,undefined);
  assert.deepEqual(r.ground.points[0].xy,card.point);
  for(const overwrite of [{atlas:0},{point:[0,0]},{point:[181,0]},{point:[1,2,3]},{source:'https://example.org/guide'}]){
    assert.equal(selection([{...card,...overwrite}],request.keys,1)[0]?.point,undefined);
  }
  const controller=new AbortController();
  const route={days:1,statements:['京都一日游'],catalog:{
    search(){controller.abort();return Promise.resolve({items:[card]})},
  }};
  await assert.rejects(composeStudio(input(),options({signal:controller.signal,route,progress:()=>assert.fail()})),/abort/i);
});

test('home discovery hands explicit recommendations and guides to the approved catalogue before requiring an Agent',async()=>{
  for(const question of ['我想去日本，推荐几个景点','京都旅行攻略','克罗地亚旅行攻略']){
    const q=input(question);
    const topics=travelRequest({studio:{kind:'travel',turns:[{id:q.requestId,...q}]}},q);
    assert.ok(topics);
    const calls=[];
    const catalog={
      search(keys,signal,page){calls.push(keys);return fixtureCatalog.search(keys,signal,page)},
      publish(){assert.fail('a guest hit must not write')}
    };
    const result=await composeStudio(q,options({
      route:{discovery:true,statements:[question],catalog},
      publicTrip:{topics,catalog},assist(){assert.fail('a guest hit must not run the Agent')}
    }));
    assert.deepEqual(calls,[topics.map(t=>t.key)]);
    assert.equal(result.catalog.local,undefined);
    assert.equal(result.catalog.reused,3);
    assert.equal(result.shape.days.length,0);
    assert.equal(result.stats.length,0);
  }
});

test('a guest preference alone never reads places, even with a known itinerary or a cached holiday page',async()=>{
  for(const question of ['我想过年去日本玩','日本十一天，京都两晚','计划去日本，不需要推荐']){
    const q=input(question);
    let reads=0;
    const catalog={search(){reads++;return {items:[]}}};
    const result=await composeStudio(q,options({route:{discovery:true,statements:[question],catalog},
      discovery:{question,catalog},assist(){assert.fail('a guest preference needs no Agent')}}));
    assert.equal(reads,0);
    assert.match(result.shape.answer,/记下/);
    assert.equal(result.shape.places.length,0);
    assert.equal(result.shape.days.length,0);
    assert.equal(result.catalog,undefined);
  }
});

test('an explicit undated holiday recommendation uses the server without an agent or invented dates',async()=>{
  const q=input('我想过年去日本玩，请推荐几个景点');
  const result=await composeStudio(q,options({route:{discovery:true,statements:[q.question],catalog:fixtureCatalog},
    assist(){assert.fail('plain discovery should not wait for a provider')}}));
  assert.equal(result.stats.length,0);
  assert.equal(result.shape.days.length,0);
  assert.ok(result.shape.places.length>=3);
  assert.equal(result.catalog.outline,undefined);
  assert.match(result.shape.answer,/地图/);
  const {discoverPlaces}=await import('./app/travel-outline.mjs');
  for(const text of ['我想过年去日本玩','我不想去日本','春节去日本航班多少钱？','我想去日本11天','我想查日本的交通']){
    assert.equal(await discoverPlaces(input(text),fixtureCatalog),undefined);
  }
});

test('unreachable servers never synthesize a guest itinerary or a broad first page',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  for(const route of [{days:11,statements:[first]},{discovery:true,statements:['我想去日本，请推荐景点']}]){
    let pending;
    const slow=Promise.withResolvers();
    const request=composeStudio(input(route.statements[0]),options({
      route:{...route,catalog:{search(_,stop){pending=stop;return slow.promise}}},
      progress:()=>assert.fail('No local preview')
    }));
    await new Promise(resolve=>setImmediate(resolve));
    t.mock.timers.tick(2200);
    await assert.rejects(request,/在线地点库/);
    assert(pending.aborted);
    slow.resolve({items:[]});
  }
});

test('a complete, fresh online draft wins before the network deadline; a changed note never gets a preview',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const route={days:1,statements:['京都一日游']};
  let pending,valid=true;
  route.catalog={async search(keys,stop){
    pending=stop;
    const row=fixturePage(keys).items[0];
    return {items:[{...row,name:'新展厅',local:''}]};
  }};
  const r=await composeStudio(input(),options({route}));
  assert.equal(r.shape.places[0][1],'新展厅');
  assert.equal(r.catalog.outline.local,undefined);
  t.mock.timers.tick(1000);
  assert.equal(pending.aborted,false);
  route.catalog.search=()=>{valid=false;return new Promise(()=>{})};
  const changed=composeStudio(input(),options({route,current:()=>valid,progress(){assert.fail('stale')}}));
  await new Promise(resolve=>setImmediate(resolve));
  t.mock.timers.tick(2200);
  await assert.rejects(changed,/旅行条件已更新/);
});

test('a timed out server keeps the connected Agent path',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let pending;
  const route={days:21,statements:['京都21天'],catalog:{search(_,stop){pending=stop;return new Promise(()=>{})}}};
  const r=withTripOutline(input(),options({route,connection:{connectionId:'test'},progress(p){assert(!p.preview)}}),()=> 'continue');
  await new Promise(resolve=>setImmediate(resolve));
  t.mock.timers.tick(2199);
  assert.equal(pending.aborted,false);
  t.mock.timers.tick(1);
  assert.equal(await r,'continue');
  assert.equal(pending.aborted,true);
});

test('the full city index supplies pins outside the short itinerary list and both pages of winter baths',()=>{
  const request=outlineRequest({days:2,statements:['伦敦两天']});
  const r=routeReceipt(input(),request,fixtureRows(request));
  assert.equal(r.catalog.outline.local,undefined);
  assert.equal(r.catalog.outline.days.length,2);
  assert.ok(r.ground.points.every(p=>p.region.includes('伦敦')));
  const keys=travelTopics('日本玩雪泡温泉').map(t=>t.key);
  const checked=Date.parse('2026-12-28T09:05:00Z')/1000;
  const rows=[0,1].flatMap(page=>fixturePage(keys,page,checked).items);
  assert.equal(new Set(rows.map(v=>v.source)).size,11);
  assert.ok(rows.every(v=>v.point.length===2&&v.photo.credit&&v.recorded<=checked));
});
