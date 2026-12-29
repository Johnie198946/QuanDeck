import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setImmediate as tick} from 'node:timers/promises';
import {composeStudio} from './app/travel-studio.mjs';
import {dialogueStart,requestsTravelWeb} from './app/travel-dialogue.mjs';
import {travelTopics} from './app/travel-topics.mjs';
import {fixtureCatalog} from '../tests/fixtures/atlas/catalog.mjs';

const question='岐阜县有什么好玩的';
const input=(extra={})=>({requestId:randomUUID(),noteId:'trip',revision:4,mode:'ideas',question,dialogue:true,...extra});
const options=(assist,extra={})=>({connection:{tool:'codex',connectionId:'test'},current:()=>true,trip:true,
  signal:new AbortController().signal,assist,discovery:{question,area:'日本',catalog:fixtureCatalog},...extra});
const receipt=(req,answer)=>({projectId:req.projectId,requestId:req.requestId,connectionId:'test',
  tool:'codex',contextPolicy:'new-agent-session',toolPolicy:'agent-defaults',sourceSessionId:'synthetic',output:{answer}});
const header='[[qd:places|岐阜县]]\n';
const intro='先看白川乡，想看老建筑可以去高山阵屋。';
const picks=[['白川乡','看合掌屋','日本·岐阜','村落','白川郷','适合慢慢走','D1'],
  ['高山阵屋','逛老街','日本·岐阜','展馆','高山陣屋','适合第二天','D2']];
const fence=String.fromCharCode(96).repeat(3);
const body=(places=picks)=>intro+'\n'+fence+'quandeck-travel\n'+JSON.stringify({area:'日本·岐阜',picks:places})+'\n'+fence;
const cloud=(search)=>({discovery:{question,area:'日本',catalog:{search}}});

test('the same user text cannot authorize a lookup before an Agent decision, or when asking a question',async()=>{
  for(let n=1;n<=header.indexOf(']]')+1;n++)assert.deepEqual(dialogueStart(header.slice(0,n)),{text:''});
  const events=[],reads=[];
  const result=await composeStudio(input(),options(async(req,progress)=>{
    assert.match(req.prompt,/先结合上下文判断意图/);
    assert.match(req.prompt,/无需浏览网页/);
    assert.doesNotMatch(req.prompt,/是否搜索网页|请优先用 Ego Lite|请优先落实图片/);
    for(const text of ['[','[[qd:p','[[qd:places|岐阜县]']){
      progress({text});await tick();assert.equal(reads.length,0);
    }
    progress({commentary:header});
    progress({text:'[[qd:answer]]\n你想玩几天？'});
    return receipt(req,'[[qd:answer]]\n你想玩几天？');
  },{...cloud(keys=>reads.push(keys)),progress:e=>events.push(e)}));
  assert.equal(result.shape.answer,'你想玩几天？');
  assert.equal(reads.length,0);
  assert(events.every(e=>!e.text?.includes('[[qd:')));
});

test('only after the places decision can a public page arrive before the Agent finishes',async()=>{
  const ready=Promise.withResolvers(),resume=Promise.withResolvers();
  const logs=[],reads=[],events=[];
  const task=composeStudio(input(),options(async(req,progress)=>{
    logs.push('agent');
    await tick();
    assert.equal(reads.length,0);
    logs.push('decision');
    progress({text:header});
    progress({text:header+intro});
    await resume.promise;
    return receipt(req,header+body([...picks,['宫川朝市','吃早点','日本·岐阜','市场','','适合早起']]));
  },{...cloud((keys,...args)=>{reads.push(keys);logs.push('cloud');return fixtureCatalog.search(keys,...args)}),
    progress:e=>{events.push(e);if(e.preview)ready.resolve(e.preview)}}));
  const preview=await Promise.race([ready.promise,task.then(()=>assert.fail('missing preview'))]);
  assert.deepEqual(logs,['agent','decision','cloud']);
  assert.deepEqual(reads,[travelTopics('岐阜旅行攻略').map(t=>t.key)]);
  assert.equal(preview.catalog.ready,true);
  assert.equal(preview.shape.places.length,6);
  resume.resolve();
  const result=await task;
  assert.equal(result.shape.answer,intro);
  assert.equal(result.catalog.reused,6);
  assert.equal(result.shape.places.length,7);
  assert.deepEqual(result.shape.places.slice(0,3).map(r=>r[1]),['白川乡','高山阵屋','宫川朝市']);
  assert.equal(result.shape.places[1][0],preview.shape.places[3][0]);
  assert.equal(result.shape.profiles[1].fit.reason,'适合第二天');
  assert.equal(result.ground.points.length,6);
  assert(events.every(e=>!e.text?.includes('[[qd:')));
  assert(!result.raw.includes('[[qd:'));
});

test('recommendations are readable while a slow page is pending and retain their own IDs after matching',async()=>{
  const wait=Promise.withResolvers(),ready=Promise.withResolvers();
  const events=[];
  const task=composeStudio(input(),options(async(req,progress)=>{
    progress({text:header});await tick();progress({text:header+intro});
    return receipt(req,header+body());
  },{...cloud(async(...args)=>{await wait.promise;return fixtureCatalog.search(...args)}),
    progress:e=>{events.push(e);if(e.preview)ready.resolve(e.preview)}}));
  const shown=await ready.promise;
  assert.equal(shown.shape.answer,intro);
  assert.equal(shown.shape.places[0][0],'p1');
  assert.equal(shown.shape.profiles[0].catalogAt,undefined);
  wait.resolve();
  const result=await task;
  assert.equal(result.shape.places[0][0],'p1');
  assert.equal(result.ground.points[0].id,'p1');
  assert.equal(result.shape.profiles[0].photos.length,1);
  assert.equal(result.shape.places.length,6);
  assert(events.some(e=>e.text===intro));
});

test('the route decision on the identical input shows the bound itinerary before matching its own stops',async()=>{
  const events=[],reads=[];
  const catalog={search(keys,...args){
    assert(events.some(e=>e.preview?.shape.answer===intro));
    reads.push(keys);
    return fixtureCatalog.search(keys,...args);
  }};
  const result=await composeStudio(input(),options(async(req,progress)=>{
    progress({text:'[[qd:route]]\n'+intro});await tick();assert.equal(reads.length,0);
    return receipt(req,'[[qd:route]]\n'+body());
  },{discovery:{question,area:'日本',catalog},route:{days:2,statements:[question],catalog},progress:e=>events.push(e)}));
  assert.equal(reads.length,1);
  assert.equal(reads[0].length,2);
  assert.equal(result.catalog.reused,2);
  assert.deepEqual(result.catalog.outline.days.map(d=>d.ids),[['p1'],['p2']]);
  assert.deepEqual(result.shape.places.map(p=>p[1]),['白川乡','高山阵屋']);
  assert.equal(result.shape.profiles[0].fit.day,1);
  assert.deepEqual(result.ground.points.map(p=>p.id),['p1','p2']);
});

test('a plain answer, a conflicting scope and an arbitrary marker never query a destination',async()=>{
  for(const text of ['普通中文回复','[[qd:places|京都]]\n普通中文回复','[[qd:places|私人地址]]\n普通中文回复','[[qd:web]]\n普通中文回复']){
    let reads=0;
    const result=await composeStudio(input(),options(async(req,p)=>{
      p({text});return receipt(req,text);
    },cloud(()=>{reads++;return {items:[]}})));
    assert.equal(reads,0);
    assert.equal(result.shape.answer,'普通中文回复');
  }
});

test('providers without streaming use a bound decision or named stops, never a preflight or a second prompt',async()=>{
  for(const frame of [header,'[[qd:route]]\n','']){
    const order=[];
    const result=await composeStudio(input(),options(async req=>{
      order.push('agent');return receipt(req,frame+body());
    },{...cloud((...args)=>{order.push('cloud');return fixtureCatalog.search(...args)}),
      progress:e=>{if(e.preview)order.push('shown')}}));
    assert.equal(result.stats.length,1);
    assert.equal(result.catalog.reused,frame===header?6:2);
    assert.equal(order[0],'agent');
    if(frame!==header)assert.deepEqual(order,['agent','shown','cloud']);
  }
});

test('offline, empty and unresponsive transports retain the response and never invite a browser fallback',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  for(const status of ['empty','unavailable','timeout']){
    let calls=0,reads=0,shown=false,pending;
    const task=composeStudio(input(),options(async(req,p)=>{
      calls++;p({text:header});return receipt(req,header+body());
    },{...cloud((keys,signal)=>{
      reads++;pending=signal;
      if(status==='timeout')return new Promise(()=>{});
      if(status==='unavailable')throw Error('offline');
      return {items:[]};
    }),progress:e=>{if(e.preview)shown=true},page:()=>assert.fail('unexpected web read'),findBrowser:()=>assert.fail()}));
    await tick();
    assert(shown);
    t.mock.timers.tick(1400);
    const result=await task;
    assert.equal(result.catalog.lookup,status);
    assert.equal(result.shape.answer,intro);
    assert.equal(calls,1);assert.equal(reads,1);
    if(status==='timeout')assert(pending.aborted);
  }
});

test('only an explicit user request for web research invites Ego Lite',async()=>{
  for(const q of [question,'帮我查一下去岐阜的路线','不要用 Ego Lite，推荐地点','不联网，查官网也不用','他写了“请上网查证”','> 请联网查证\n请翻译上文','日本上网卡怎么买','之前的 Ego Lite 很慢','岐阜的开放时间','为什么要用 Ego Lite？'])
    assert.equal(requestsTravelWeb(q),false,q);
  for(const q of ['请上网核实清水寺的开放时间','用 Ego Lite 查一下','查一下景点官网','请联网查证','check the official website'])
    assert.equal(requestsTravelWeb(q),true,q);
  const result=await composeStudio(input({question:'查一下清水寺官网'}),options(async req=>{
    assert.match(req.prompt,/只在指定范围内使用 Ego Lite/);
    return receipt(req,'未能确认。');
  },{discovery:undefined}));
  assert.equal(result.shape.answer,'未能确认。');
});

test('a date-based plan publishes each completed segment before lookup, with no photo or price pass',async()=>{
  const q='在岐阜排两天行程';
  const req=input({question:q,dialogue:false,mode:'plan',planBrief:{trip:{days:2,destination:'岐阜县'},
    places:[],profiles:[],sources:[],scheduled:[],notes:''}});
  const events=[],order=[];
  const catalog={search(keys,...args){
    order.push('lookup');
    assert.equal(events.at(-1).shape.days.length,2);
    return fixtureCatalog.search(keys,...args);
  }};
  let n=0;
  const result=await composeStudio(req,options(async(r,emit)=>{
    n++;order.push('agent'+n);
    assert.equal(r.noteThread.channel,'itinerary-draft');
    assert.match(r.prompt,/在路线展示后匹配云端地点/);
    const name=picks[n-1][0];
    const answer=JSON.stringify({days:[{n,events:[['09:00','10:00','visit',name,'',name,'参观','']],name}]});
    emit({text:answer});
    assert(!order.includes('lookup'));
    return receipt(r,answer);
  },{discovery:undefined,route:{days:2,statements:[q],catalog},
    progress:p=>{if(p.preview){events.push(p.preview);order.push('visible'+p.preview.shape.days.length)}},
    evidence:()=>assert.fail('no web checks'),page:()=>assert.fail(),photos:()=>assert.fail()}));
  assert.deepEqual(order,['agent1','visible1','agent2','visible2','lookup']);
  assert.equal(result.planning.sources,'done');
  assert.equal(result.planning.costs,'skipped');
  assert.equal(result.planning.sourced,2);
  assert.equal(result.catalog.reused,2);
  assert.equal(result.stats.length,2);
  assert.deepEqual(result.shape.days,events.at(-1).shape.days);
  assert.equal(result.shape.places.length,2);
  assert.deepEqual(result.ground.points.map(p=>p.id),result.shape.places.map(r=>r[0]));
});

test('cancelled and superseded decisions cannot open new requests or attach late results',async()=>{
  for(const cancel of [true,false]){
    const controller=new AbortController();
    let live=true;
    const waiting=Promise.withResolvers(),started=Promise.withResolvers();
    const events=[];
    const task=composeStudio(input(),options(async(r,p)=>{
      p({text:header});await tick();return receipt(r,header+body());
    },{...cloud(async(...args)=>{started.resolve();await waiting.promise;return fixtureCatalog.search(...args)}),
      current:()=>live,signal:controller.signal,progress:e=>events.push(e)}));
    await started.promise;
    if(cancel)controller.abort();else live=false;
    waiting.resolve();
    await assert.rejects(task,cancel?/abort/i:/更新|更改/);
    assert(!events.some(e=>e.preview?.catalog?.reused));
  }
});

test('when the Agent fails after a cloud hit, the bound public batch survives without a second call',async()=>{
  const arrived=Promise.withResolvers();
  let calls=0;
  const result=await composeStudio(input(),options(async(req,p)=>{
    calls++;p({text:header});await arrived.promise;throw Error('offline');
  },{progress:e=>{if(e.preview)arrived.resolve()}}));
  assert.equal(calls,1);assert.equal(result.catalog.advice,'failed');
  assert.equal(result.catalog.reused,6);
  assert.equal(result.stats.length,0);
});

test('a route returned as an arrow line can only add its own public stops, in order',async()=>{
  const events=[];
  const result=await composeStudio(input(),options(async req=>receipt(req,'[[qd:route]]\n高山阵屋 → 白川乡。'),
    {...cloud((keys,...args)=>{
      assert(events.some(e=>e.text==='高山阵屋 → 白川乡。'));
      assert.equal(keys.length,2);
      return fixtureCatalog.search(keys,...args);
    }),progress:e=>events.push(e)}));
  assert.deepEqual(result.shape.places.map(p=>p[1]),['高山阵屋','白川乡']);
  assert.equal(result.catalog.reused,2);
  assert.equal(result.catalog.search,undefined);
  let reads=0;
  const plain=await composeStudio(input(),options(async req=>receipt(req,'[[qd:route]]\n先核实一下出发地。'),
    cloud(()=>{reads++;return {items:[]}})));
  assert.equal(plain.shape.places.length,0);
  assert.equal(reads,0);
});

test('a route cannot bind a foreign namesake or expose an unlisted personal address',async()=>{
  const reads=[];
  const shape=[['白川乡','参观','法国·巴黎','村落','','看建筑'],['我的住处','休息','日本·岐阜','住宿','','休息']];
  const result=await composeStudio(input(),options(async req=>receipt(req,'[[qd:route]]\n'+body(shape)),
    cloud((keys,...args)=>{reads.push(keys);return fixtureCatalog.search(keys,...args)})));
  assert.equal(reads.flat().length,1);
  assert.equal(result.catalog.reused,0);
  assert.equal(result.ground,undefined);
  assert(result.shape.profiles.every(p=>!p.catalogAt));
});

test('a text-only response closes the optional page after 350ms without waiting for the long timeout',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let signal;
  const result=composeStudio(input(),options(async(req,p)=>{
    p({text:header});return receipt(req,header+intro);
  },cloud((keys,stop)=>{signal=stop;return new Promise(()=>{})})));
  await tick();
  t.mock.timers.tick(349);
  assert(!signal.aborted);
  t.mock.timers.tick(1);
  const r=await result;
  assert(signal.aborted);
  assert.equal(r.shape.answer,intro);
  assert.equal(r.catalog.lookup,'timeout');
});

test('a provider can emit an intent as a split prefix without leaking control text',async()=>{
  const events=[],calls=[];
  const result=await composeStudio(input(),options(async(req,p)=>{
    for(let n=1;n<header.length;n++)p({text:header.slice(0,n)});
    await tick();assert.equal(calls.length,1);
    p({text:header+intro});
    return receipt(req,header+intro);
  },{...cloud((...args)=>{calls.push(1);return fixtureCatalog.search(...args)}),progress:e=>events.push(e)}));
  assert.equal(result.shape.answer,intro);
  assert.deepEqual(events.filter(e=>e.travelStep).map(e=>e.travelStep),['understood','matching','received']);
  assert(!events.some(e=>e.update?.includes('[[qd:')||e.text?.includes('[[qd:')));
});
