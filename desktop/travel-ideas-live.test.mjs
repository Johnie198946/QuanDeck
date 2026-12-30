import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {setImmediate as tick} from 'node:timers/promises';
import {composeStudio} from './app/travel-studio.mjs';
import {restoreTripCards} from './app/travel-agent-first.mjs';
import {previewIdeas} from './app/travel-receipt.mjs';
import {lookupStops} from './app/travel-search.mjs';
import {samePrefecturalStop,stopName} from './app/travel-query.mjs';
import {fixtureCatalog} from '../tests/fixtures/atlas/catalog.mjs';

const fence=String.fromCharCode(96).repeat(3);
const picks=[['白川乡合掌村','看合掌造','日本·岐阜','村落','白川郷','慢慢走','D1'],
  ['高山阵屋','参观建筑','日本·岐阜','展馆','高山陣屋','看看展品','D2']];
function turn(question='岐阜县有什么好玩的'){
  return {requestId:randomUUID(),noteId:'test',revision:1,mode:'ideas',question,dialogue:true};
}
function options(input,catalog,assist,events=[]){
  return {connection:{tool:'codex',connectionId:'test'},current:()=>true,trip:true,assist,
    signal:new AbortController().signal,discovery:{question:input.question,area:'日本',catalog},progress:e=>events.push(e)};
}
const receipt=(req,answer)=>({projectId:req.projectId,requestId:req.requestId,connectionId:'test',
  tool:'codex',contextPolicy:'new-agent-session',toolPolicy:'agent-defaults',sourceSessionId:'test',output:{answer}});
const response='[[qd:route]]\n先到白川乡，次日去高山。\n'+fence+'quandeck-travel\n'+JSON.stringify({area:'日本·岐阜',picks})+'\n'+fence;

test('a requested recommendation searches after a places decision and before the Agent finishes',async()=>{
  const input=turn('我过年想去日本玩11天，请推荐几个景点');
  const events=[],keys=[];
  const marker='[[qd:places|日本]]\n';
  const catalog={search(batch,...args){keys.push(batch);return fixtureCatalog.search(batch,...args)}};
  const result=await composeStudio(input,options(input,catalog,async(req,progress)=>{
    progress({text:marker.slice(0,-2)});
    await tick();assert.equal(keys.length,0);
    progress({text:marker+'先看下面的地点。'});
    await tick();
    assert.equal(keys.length,1);
    assert.equal(keys[0].length,1);
    assert.match(keys[0][0],/^[a-f0-9]{64}$/);
    assert(events.some(e=>e.preview?.shape.places.length));
    return receipt(req,marker+'先看下面的地点。');
  },events));
  assert.equal(result.shape.places.length,6);
  assert(!result.catalog.outline);
});

test('a different country, exclusion, unknown address or city-only request must never fall back to a country page',async()=>{
  for(const scope of ['我想去日本玩11天，不去东京','我想去日本京都某小区玩11天','我想去岐阜市玩11天','我过年想去泰国玩11天']){
    const question=scope+'，请推荐景点';
    const input=turn(question),calls=[];
    const catalog={search(keys){calls.push(keys);throw Error('unexpected')}};
    const text='[[qd:places|日本]]\n先核对范围。';
    await composeStudio(input,options(input,catalog,async(req,progress)=>{
      progress({text});await tick();return receipt(req,text);
    }));
    assert.deepEqual(calls,[],question);
  }
});

test('stream legacy area-first cards and current picks-first cards, ignore nested or quoted objects',()=>{
  for(const prefix of ['',fence+'json\n',fence+'quandeck-travel\n']){
    const legacy=prefix+JSON.stringify({area:'日本·京都"府',picks});
    assert.deepEqual(previewIdeas(legacy).ideas.map(p=>p[1]),picks.map(p=>p[0]));
    assert.deepEqual(previewIdeas(legacy.slice(0,legacy.indexOf('高山阵屋'))).ideas.map(p=>p[1]),[picks[0][0]]);
    assert.equal(previewIdeas(prefix+JSON.stringify({picks,area:'日本'})).ideas.length,2);
  }
  for(const text of [JSON.stringify({other:{picks}}),JSON.stringify({area:JSON.stringify({picks})}),
    '说明：'+JSON.stringify({picks}),JSON.stringify({area:'x',unknown:true,picks})]){
    assert.equal(previewIdeas(text).ideas.length,0);
  }
});

test('public aliases match complete names; known conflicting municipalities do not match',()=>{
  for(const [a,b] of [['二宁坂','二年坂'],['白川乡合掌村','白川乡'],['三町传统建筑群','高山三町老街']]){
    assert.equal(stopName(a),stopName(b));
    assert.notEqual(stopName(a+'附近'),stopName(b));
  }
  assert.equal(samePrefecturalStop('日本·京都市','日本·京都府宇治市'),false);
  assert.equal(samePrefecturalStop('日本·京都府京都市','日本·京都市'),true);
  assert.equal(samePrefecturalStop('日本·岐阜市','日本·岐阜县高山市'),false);
  assert.equal(samePrefecturalStop('日本·岐阜县高山市','日本·岐阜县白川村'),false);
  assert.equal(samePrefecturalStop('日本·岐阜','日本·岐阜县白川村'),true);
  assert.equal(samePrefecturalStop('日本·兵库县·丰冈市','日本·兵库·城崎'),true);
  assert.equal(samePrefecturalStop('日本·兵庫県豊岡市','日本·兵库·城崎'),true);
  assert.equal(samePrefecturalStop('日本·兵库县·神户市','日本·兵库·城崎'),false);
  assert.equal(samePrefecturalStop('日本·兵库·神锅高原','日本·兵库·城崎'),false);
  assert.notEqual(stopName('神锅高原滑雪场'),stopName('神锅高原'));
  assert.notEqual(stopName('平汤温泉滑雪场'),stopName('平汤温泉'));
  assert.notEqual(stopName('京都岚山酒店'),stopName('岚山'));
});

test('restore exact saved rows without changing the original answer or accepting a superseded receipt',async()=>{
  const input=turn(),empty={search:async()=>({items:[]})};
  const result=await composeStudio(input,{...options(input,empty,async req=>receipt(req,response)),
    route:{days:2,statements:[input.question],catalog:empty}});
  assert.equal(result.shape.places.length,2);
  assert(!result.shape.profiles[0].photos.length);
  const original=structuredClone(result),saved={result,places:result.shape.places};
  const restored=await restoreTripCards(input,()=>saved,fixtureCatalog);
  assert.equal(restored.receipt.catalog.reused,2);
  assert.equal(restored.receipt.shape.answer,result.shape.answer);
  assert.deepEqual(restored.receipt.shape.places.map(p=>p[0]),['p1','p2']);
  assert(restored.receipt.shape.profiles.every(p=>p.photos.length));
  assert.deepEqual(result,original);
  const changed=structuredClone(saved);
  changed.result.revision++;
  for(const second of [undefined,changed,{...saved,places:[]}]){
    let visits=0;
    assert.deepEqual(await restoreTripCards(input,()=>visits++?second:saved,fixtureCatalog),{rows:[]});
  }
  assert.deepEqual(await restoreTripCards({...input,requestId:'other'},()=>saved,fixtureCatalog),{rows:[]});
});

const stopNames=['浅草寺','白川乡','高山阵屋','清水寺','东大寺','宫川朝市','道顿堀','伏见稻荷大社','祇园','金阁寺','大阪城','东京塔','上野公园','岚山','奈良公园','雷门','通天阁'];

test('a failed shard cannot discard completed public stops or exceed the concurrency budget',async()=>{
  const calls=[];
  let live=0,peak=0;
  const catalog={async search(keys,...rest){
    const index=calls.push(keys);
    peak=Math.max(peak,++live);
    await tick();live--;
    if(index===2)throw Error('sample network failure');
    return fixtureCatalog.search(keys,...rest);
  }};
  const stops=stopNames.map((n,i)=>['p'+i,n,'日本']);
  const rows=await lookupStops(catalog,stops,new AbortController().signal);
  assert(rows.length>0);
  assert(peak>=2&&peak<=3);
  assert(calls.length>=2&&calls.every(group=>group.length<=4));
  assert.equal(new Set(calls.flat()).size,calls.flat().length);
  const stop=AbortSignal.abort();
  const before=calls.length;
  assert.deepEqual(await lookupStops(catalog,stops,stop),[]);
  assert.equal(calls.length,before);
});

test('a refusal stops queued stop lookups but keeps verified matches already in flight',async()=>{
  const stops=stopNames.map((name,i)=>['p'+i,name,'日本']);
  for(const [status,issue] of [[401,'denied'],[403,'denied'],[429,'limited']]){
    const calls=[],partial=[];
    const catalog={async search(keys,...args){
      if(calls.push(keys)===2)throw Object.assign(Error('refused'),{status});
      await tick();
      return fixtureCatalog.search(keys,...args);
    }};
    const rows=await lookupStops(catalog,stops,new AbortController().signal,undefined,reason=>partial.push(reason));
    assert.equal(calls.length,3);
    assert(rows.some(row=>row.name==='高山阵屋'));
    assert.deepEqual(partial,[issue]);
  }
});
