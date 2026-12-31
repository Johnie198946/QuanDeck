import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setImmediate as tick} from 'node:timers/promises';
import {composeStudio} from './app/travel-studio.mjs';
import {dialogueStart,requestsTravelWeb} from './app/travel-dialogue.mjs';
import {travelTopics} from './app/travel-topics.mjs';
import {createRecommendationCatalog} from './app/travel-recommendations.mjs';
import {batches} from '../tests/fixtures/atlas/publications.mjs';
import {filterKey,publicKey} from './app/travel-place-keys.mjs';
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

test('preferences and transfer questions cannot authorize a recommendation, even from streamed Agent cards',async()=>{
  for(const q of ['我过年想去日本，留两晚看雪和泡温泉','我想住车站附近','我喜欢京都周边的温泉',
    '从车站到游览路线怎么走？','只问交通，游览路线怎么走？','不用推荐，游览路线怎么走？',
    '从机场怎么走到车站？','路线是我自己定的，能赶上末班吗？','我喜欢适合小孩的地方',
    '帮我看看从机场到车站的路线怎么走','仅记录，不要推荐地点，岐阜游览路线怎么走？',
    '先别推荐，我有自己的安排','我没让你推荐，不需要给我景点','他说“推荐一下”，这里只是转述']){
    for(const reply of [header+body(),body(),JSON.stringify({answer:intro,picks})]){
      const reads=[],events=[];
      const result=await composeStudio(input({question:q}),options(async (req,emit)=>{
        assert.match(req.prompt,/没有要求推荐/);
        emit({commentary:reply});
        emit({text:reply});
        return receipt(req,reply);
      },{...cloud(keys=>{reads.push(keys);return {items:[]}}),progress:p=>events.push(p)}));
      assert.deepEqual(reads,[],q);
      assert.deepEqual(result.shape.places,[],q);
      assert.doesNotMatch(JSON.stringify([events,result.shape,result.raw]),/合掌屋|白川乡|qd:places/,q);
    }
  }
});

test('a transfer question still gets its direct answer without place suggestions',async()=>{
  const text='预留取行李时间，再步行到站台。';
  const result=await composeStudio(input({question:'从机场到车站怎么走？'}),options(async req=>receipt(req,'[[qd:answer]]\n'+text)));
  assert.equal(result.shape.answer,text);
  assert.deepEqual(result.shape.places,[]);
});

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
  assert.equal(result.catalog.reused,7);
  assert.equal(result.shape.places.length,7);
  assert.deepEqual(result.shape.places.slice(0,3).map(r=>r[1]),['白川乡','高山阵屋','宫川朝市']);
  assert.equal(result.shape.places[1][0],preview.shape.places[3][0]);
  assert.equal(result.shape.profiles[1].fit.reason,'适合第二天');
  assert.equal(result.ground.points.length,7);
  assert.equal(result.shape.profiles[2].photos[0]?.caption,'宫川朝市');
  assert.equal(reads.length,2);
  assert.deepEqual(reads[1],[publicKey('name','宫川朝市')]);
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

test('a sightseeing route can load its own photos after the Agent supplies public stops',async()=>{
  const question='帮我看看岐阜县的游览路线怎么走';
  const reads=[];
  const catalog={search(keys,...args){
    reads.push(keys);
    return fixtureCatalog.search(keys,...args);
  }};
  const result=await composeStudio(input({question}),options(async(req,emit)=>{
    emit({text:'[[qd:route]]\n'+intro});
    await tick();
    assert.deepEqual(reads,[]);
    return receipt(req,'[[qd:route]]\n'+body());
  },{discovery:{question,area:'日本',catalog},route:{days:2,statements:[question],catalog}}));
  assert.deepEqual(reads,[picks.map(([name])=>publicKey('name',name))]);
  assert.equal(result.catalog.reused,2);
  assert.equal(result.shape.profiles.filter(p=>p.photos.length).length,2);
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

test('legacy hot spring sightseeing does not start a hotel read even if the query mentions overnight stays',async()=>{
  const q='日本冬天想去关西，京都住两晚，再看看温泉';
  const requests=[];
  const catalog={search(keys,...args){
    requests.push(keys);
    return fixtureCatalog.search(keys,...args);
  }};
  const result=await composeStudio(input({question:q}),options(async req=>
    receipt(req,'[[qd:places]]\n'+body([['清水寺','参观舞台','日本·京都府·京都市','寺院','清水寺','沿坡道走']])),{
    discovery:{question:q,area:'日本',catalog},recommendationCatalog:createRecommendationCatalog(()=>catalog)
  }));
  assert.deepEqual(requests,[[publicKey('name','清水寺')]]);
  assert.equal(result.catalog.reused,1);
});

test('a publication deadline leaves the remaining time for stops, while an HTTP rejection never triggers more traffic',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  for(const [error,lookup] of [[0,'hit'],[401,'denied'],[403,'denied'],[408,'timeout'],[429,'limited'],[503,'unavailable'],[504,'timeout']]){
    const q='岐阜有温泉旅馆和哪些值得去的地方？';
    const reads=[];
    const catalog={search(keys,...args){
      reads.push(keys);
      if(keys[0]!==batches[0][0].key)return fixtureCatalog.search(keys,...args);
      if(error)throw Object.assign(Error('test'),{status:error});
      return new Promise(()=>{});
    }};
    const task=composeStudio(input({question:q}),options(async req=>
      receipt(req,'[[qd:places.v1|岐阜|inn]]\n'+body()),{
      discovery:{question:q,area:'日本',catalog},recommendationCatalog:createRecommendationCatalog(()=>catalog)
    }));
    await tick();
    assert.equal(reads.length,1);
    assert.equal(reads[0][0],batches[0][0].key);
    t.mock.timers.tick(850);
    const result=await task;
    assert.equal(reads.length,error?1:2);
    assert.equal(result.catalog.lookup,lookup);
    assert.equal(result.catalog.reused,error?0:2);
    if(!error)assert.deepEqual(reads[1],[publicKey('name','白川乡'),publicKey('name','高山阵屋')]);
  }
});

test('the typed hotel and restaurant read stays inside the chosen Japanese region and publication type',async()=>{
  for(const [city,code,kind] of [['秋田','inn','温泉'],['京都','dining','餐厅'],['巴黎','inn',''],['秋田','inn,quiet','']]){
    const q=city+'有哪些值得去的地方？',reads=[];
    const catalog={search(keys){reads.push(keys);return {items:batches.flat()}}};
    const result=await composeStudio(input({question:q}),options(async req=>
      receipt(req,'[[qd:places.v1|'+city+'|'+code+']]\n先看这几处。'),{
      discovery:{question:q,area:'日本',catalog},recommendationCatalog:createRecommendationCatalog(()=>catalog)
    }));
    assert.equal(reads.length,kind?1:0);
    const expected=kind?batches.flat().filter(c=>c.region.includes(city)&&c.kind===kind).slice(0,4):[];
    assert.deepEqual(result.shape.places.map(r=>r[1]),expected.map(c=>c.name));
    assert(result.shape.places.every(row=>row[2].includes(city)&&row[3]===kind));
  }
});

test('an empty inn selection still resolves the confirmed public sights, without searching the web',async()=>{
  const q='日本冬季想去关西，京都住两晚，再去玩雪找温泉旅馆';
  const rows=[
    ['城崎温泉','沿河散步','日本·兵库县·丰冈市','温泉','城崎温泉','夜晚看灯'],
    ['清水寺','参观舞台','日本·京都府·京都市','寺院','清水寺','沿坡道走'],
    ['琵琶湖山谷','上山','日本·滋贺县·大津市','赏雪','','看湖'],
    ['京都岚山','逛竹林','日本·京都府·京都市','景区','','适合散步'],
    ['雄琴温泉','休息','日本·滋贺县·大津市','温泉','おごと温泉','温泉体验'],
    ['我的住处','回家','日本·京都','其他','','休息'],
    ['白川乡合掌村','看街景','日本·岐阜县·白川村','村落','','看民居'],
  ];
  let bound=false,calls=0;
  const reads=[],events=[];
  const catalog={search(keys,...rest){
    if(keys[0]===batches[0][0].key){
      assert(!bound);events.push('inns');return {items:batches.flat()};
    }
    assert(bound);events.push('exact');reads.push(...keys);
    assert(keys.length<=4);
    return fixtureCatalog.search(keys,...rest);
  }};
  const result=await composeStudio(input({question:q}),options(async(req,p)=>{
    calls++;
    const frame='[[qd:places]]\n';
    p({text:frame+intro});
    await tick();
    bound=true;
    return receipt(req,frame+body(rows));
  },{discovery:{question:q,area:'日本',catalog},recommendationCatalog:createRecommendationCatalog(()=>catalog),
    progress:e=>{if(e.preview?.shape.places.length)events.push('visible')},
    page:()=>assert.fail('unexpected web lookup'),findBrowser:()=>assert.fail('unexpected browser')}));
  assert.equal(calls,1);
  assert.deepEqual(events,['inns','visible','exact','exact']);
  assert.equal(reads.length,6);
  assert.equal(new Set(reads).size,6);
  assert(reads.every(k=>/^[a-f0-9]{64}$/.test(k)));
  assert.deepEqual(result.shape.places.map(p=>p[0]),['p1','p2','p3','p4','p5','p7']);
  assert.equal(result.catalog.reused,6);
  assert.equal(result.catalog.lookup,'hit');
  assert.equal(result.ground.points.length,6);
  for(const [index,p] of result.shape.profiles.entries()){
    const row=result.shape.places[index];
    assert(p.photos[0]?.credit&&p.photos[0].license&&p.photos[0].page,row[1]);
    assert.equal(p.fit.reason,rows[Number(p.id.slice(1))-1][5]);
    assert.equal(p.sources,row[5]);
    assert(result.shape.sources.some(s=>s[0]===p.sources.split(',')[0]));
  }
});

test('a partial page supplements only missing picks and preserves the first page and its sources',async()=>{
  const q='京都有什么好玩的',reads=[];
  const rows=[['清水寺','逛古寺','日本·京都府·京都市','寺院','','看建筑'],
    ['南禅寺','逛庭院','日本·京都府·京都市','寺院','','看庭院']];
  const catalog={search(keys,...rest){reads.push(keys);return fixtureCatalog.search(keys,...rest)}};
  const result=await composeStudio(input({question:q}),options(async(req,p)=>{
    const marker='[[qd:places|京都]]\n';
    p({text:marker+intro});await tick();
    return receipt(req,marker+body(rows));
  },{discovery:{question:q,area:'日本',catalog}}));
  assert.deepEqual(reads,[travelTopics('京都旅行攻略').map(t=>t.key),[publicKey('name','南禅寺')]]);
  assert.equal(result.catalog.reused,7);
  assert(result.catalog.search);
  assert.deepEqual(result.shape.places.slice(0,2).map(p=>p[1]),['清水寺','南禅寺']);
  assert.equal(result.shape.places[1][0],'p2');
  assert.equal(new Set(result.shape.sources.map(s=>s[0])).size,result.shape.sources.length);
  for(const [id,name,,,,refs] of result.shape.places){
    assert(result.shape.sources.some(s=>s[0]===refs.split(',')[0]&&s[1]===name));
    assert(result.shape.profiles.find(p=>p.id===id)?.photos[0]);
    assert(result.ground.points.some(p=>p.id===id&&p.name===name));
  }
});

test('a delayed exact lookup cannot remove a partial page or write after cancellation',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  for(const cancelled of [false,true]){
    const stop=new AbortController(),late=Promise.withResolvers(),reads=[];
    const rows=[...picks,['宫川朝市','看早市','日本·岐阜','市场','','挑选蔬果']];
    const task=composeStudio(input(),options(async(req,p)=>{
      p({text:header});await tick();
      return receipt(req,header+body(rows));
    },{...cloud((keys,signal)=>{
      reads.push({keys,signal});
      return reads.length===1?fixtureCatalog.search(keys,signal):late.promise;
    }),signal:stop.signal}));
    await tick();await tick();
    assert.deepEqual(reads[1].keys,[publicKey('name','宫川朝市')]);
    if(cancelled)stop.abort();
    else t.mock.timers.tick(1400);
    assert(reads[1].signal.aborted);
    if(cancelled)await assert.rejects(task,{name:'AbortError'});
    else{
      const result=await task;
      assert.equal(result.catalog.reused,6);
      assert.equal(result.catalog.lookup,'hit');
      assert.equal(result.shape.profiles.filter(p=>p.photos.length).length,6);
      late.resolve(fixtureCatalog.search(reads[1].keys));await tick();
      assert.equal(result.shape.profiles.filter(p=>p.photos.length).length,6);
    }
  }
});

test('a local deadline marks only unfinished exact rows, never a refusal or HTTP timeout',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const question='日本冬天想去关西，京都住两晚，再看温泉，请推荐具体地点';
  const rows=[...picks,...['清水寺','浅草寺','宫川朝市','东大寺','岚山','金阁寺','大阪城']
    .map(name=>[name,'慢慢走','日本','景点','','看风景'])];
  for(const failure of ['slow','all',401,403,408,429,503,504,'offline']){
    const calls=[];
    const task=composeStudio(input({question}),options(async(req,report)=>{
      report({text:'[[qd:places]]\n'});
      return receipt(req,'[[qd:places]]\n'+body(rows));
    },{discovery:{question,area:'日本',catalog:{search(keys,signal){
      const n=calls.push(keys);
      if(n===1&&failure!=='all')return fixtureCatalog.search(keys,signal);
      if(n===2&&!['all','slow'].includes(failure))throw Object.assign(Error('test'),{status:failure});
      return new Promise(()=>{});
    }}}}));
    await tick();
    assert.deepEqual(calls.map(c=>c.length),[4,4,1]);
    t.mock.timers.tick(1400);
    const result=await task;
    const c=result.catalog;
    assert.equal(c.partial??c.lookup,({401:'denied',403:'denied',429:'limited',503:'unavailable',offline:'unavailable'})[failure]??'timeout');
    assert.deepEqual(c.pendingStops,['slow','all'].includes(failure)?
      result.shape.places.slice(failure==='all'?0:4).map(r=>r[0]):undefined);
    if(failure!=='all')assert(c.reused>0);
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
    assert.equal(calls,1);assert.equal(reads,status==='empty'?2:1);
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

test('the Agent can choose a typed read after interpreting the question, with no second prompt or text on the wire',async()=>{
  const question='京都第一次带家人去，想看看有禅意的地方，樱花季也能去的。';
  for(const [filter,expected] of [
    ['all',travelTopics('京都旅行攻略')[0].key],
    ['temple',filterKey({city:'京都',labels:['temple']})],
    ['temple,quiet',filterKey({city:'京都',labels:['temple'],secluded:true})],
  ]){
    const marker='[[qd:places.v1|京都|'+filter+']]';
    const sent=[],events=[];
    const result=await composeStudio(input({question}),options(async(req,progress)=>{
      assert.match(req.prompt,/qd:places\.v1/);
      assert.match(req.prompt,/本轮可选地区：京都/);
      assert.match(req.prompt,/temple=寺庙/);
      assert.match(req.prompt,/qd:picks/);
      for(let i=1;i<marker.length;i++)progress({text:marker.slice(0,i)});
      await tick();assert.equal(sent.length,0);
      progress({text:marker+'\n'});
      await tick();assert.deepEqual(sent,[[expected]]);
      return receipt(req,marker+'\n可以从这里慢慢走。');
    },{discovery:{question,area:'日本',catalog:{search(keys,...args){
      sent.push(keys);return fixtureCatalog.search(keys,...args);
    }}},progress:e=>events.push(e)}));
    assert.equal(result.stats.length,1);
    assert.equal(result.shape.answer,'可以从这里慢慢走。');
    assert(result.shape.places.length&&result.shape.places.every(p=>p[2].includes('京都')));
    assert.equal(result.catalog.search,true);
    assert.equal(sent.length,1);
    assert(!JSON.stringify(events).includes('[[qd:'));
  }
});

test('a v1 request cannot invent a scope, change methods, inject terms or fall back to a different query',async()=>{
  const question='岐阜县有什么好玩的';
  for(const frame of ['京都|all','日本|all','岐阜|未知主题','岐阜|temple,temple','岐阜|all,food','岐阜|food,art,photo,snow',
    '岐阜|https://invalid.test','私人住址|all','岐阜|','岐阜|constructor','岐阜|__proto__','岐阜|all|extra']){
    const sent=[];
    const result=await composeStudio(input({question}),options(async req=>
      receipt(req,'[[qd:places.v1|'+frame+']]\n'+body()),{
      ...cloud(keys=>{sent.push(keys);return {items:[]}}),
      recommendationCatalog:{search(){sent.push('publication')}}
    }));
    assert.equal(result.shape.answer,intro);
    assert.deepEqual(sent,[],frame);
  }
});

test('a multi-area instruction shares one bounded read, honours the chosen order and checks the actual trip',async()=>{
  const cases=[
    ['从东京出发，京都和大阪哪里适合散步？','大阪、京都',['大阪','京都']],
    ['京都和大阪哪里适合散步？','京都、京都',[]],
    ['京都和大阪哪里适合散步？','东京、京都',[]],
    ['除了京都还有哪里好玩？','京都',[]],
    ['火星有哪些好玩的地方？','京都',[]],
    ['当地有什么好玩的？','京都',['京都']],
  ];
  for(const [question,areas,cities] of cases){
    const sent=[];
    const result=await composeStudio(input({question}),options(async req=>
      receipt(req,'[[qd:places.v1|'+areas+'|all]]\n先看几处。'),{
      discovery:{question,area:'京都',catalog:{search(keys,...args){
        sent.push(keys);return fixtureCatalog.search(keys,...args);
      }}}
    }));
    assert.deepEqual(sent,cities.length?[cities.map(city=>travelTopics(city+'旅行攻略')[0].key)]:[],question);
    if(cities.length)assert(result.shape.places[0][2].includes(cities[0]));
  }
});

test('an explicit picks instruction bypasses category and publication pages and resolves only the final stops',async()=>{
  const question='岐阜温泉附近还可以去哪里';
  const marker='[[qd:picks]]\n';
  const sent=[];
  const result=await composeStudio(input({question}),options(async(req,progress)=>{
    progress({text:marker+intro});
    await tick();assert.equal(sent.length,0);
    return receipt(req,marker+body());
  },{discovery:{question,area:'日本',catalog:{search(keys,...args){
    sent.push(keys);return fixtureCatalog.search(keys,...args);
  }}},recommendationCatalog:{search(){sent.push('publication')}}}));
  assert.deepEqual(sent,[[publicKey('name','白川乡'),publicKey('name','高山阵屋')]]);
  assert.equal(result.catalog.reused,2);
  assert.equal(result.shape.places.length,2);
  assert(!result.catalog.outline);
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

const kyoto='我想去京都，帮我推荐吃喝玩乐';
const combined='[[qd:places.v2|京都|all+food+dining]]\n';
const kyotoAll=travelTopics('京都旅行攻略')[0].key;
const kyotoFood=filterKey({city:'京都',labels:['food']});
const groups=(question,search,progress)=>({
  discovery:{question,area:'日本',catalog:{search}},
  recommendationCatalog:createRecommendationCatalog(()=>({search})),progress,
});

test('Kyoto food, dinner and sights start together, emit independent snapshots, and preserve chosen IDs and source references',async()=>{
  const slow=Promise.withResolvers(),hold=Promise.withResolvers(),events=[],sent=[];
  const read=async(keys,stop)=>{
    sent.push(keys);
    if(keys.length===4)return {items:batches.flat()};
    if(keys[0]===kyotoFood)throw Object.assign(Error('one group refused'),{status:403});
    await slow.promise;
    return fixtureCatalog.search(keys,stop);
  };
  const answer='清水寺先看舞台。';
  const pending=composeStudio(input({question:kyoto}),options(async(req,progress)=>{
    assert.match(req.prompt,/places\.v2\|京都\|all\+food\+dining/);
    assert.match(req.prompt,/OpenStreetMap MCP/);
    assert.match(req.prompt,/Google Places/);
    progress({text:combined.slice(0,-2)});
    assert.equal(sent.length,0);
    progress({text:combined});
    await hold.promise;
    const card=['清水寺','看舞台','日本·京都','寺庙','清水寺','适合清晨前往'];
    return receipt(req,combined+answer+'\n'+fence+'quandeck-travel\n'+JSON.stringify({picks:[card],area:'京都'})+'\n'+fence);
  },groups(kyoto,read,event=>{if(event.preview)events.push(event.preview)})));
  await tick();
  assert.deepEqual(sent.map(keys=>keys.length),[1,1,4]);
  assert.deepEqual(sent.slice(0,2),[[kyotoAll],[kyotoFood]]);
  assert.equal(events.length,1);
  assert.equal(events[0].shape.places.length,4);
  assert(events[0].shape.places.every(p=>p[3]==='餐厅'));
  slow.resolve();await tick();
  assert.equal(events.length,2);
  assert.equal(events[1].shape.places.length,10);
  assert.deepEqual(events[1].shape.places.slice(0,4),events[0].shape.places);
  hold.resolve();
  const result=await pending;
  assert.equal(result.shape.answer,answer);
  assert.equal(result.catalog.saved,0);
  assert.equal(result.catalog.reused,10);
  assert.equal(result.catalog.partial,'denied');
  assert.equal(sent.length,3);
  assert.deepEqual(result.shape.places.map(r=>r[0]),events[1].shape.places.map(r=>r[0]));
  assert.equal(result.shape.places.filter(r=>r[1]==='清水寺').length,1);
  for(const [id,, ,,,refs] of result.shape.places){
    assert(result.shape.profiles.some(p=>p.id===id&&p.catalogAt));
    for(const ref of refs.split(','))assert(result.shape.sources.some(s=>s[0]===ref));
  }
  assert(!JSON.stringify(sent).includes('京都'));
});

test('overlapping topic pages keep one venue and never wait for a late group to show the first page',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const previews=[],sent=[];
  const request='京都的庭园和寺庙都想看';
  const marker='[[qd:places.v2|京都|all+temple+garden]]\n';
  let last;
  const read=(keys,stop)=>{
    sent.push(keys);
    if(sent.length===3){last=stop;return new Promise(()=>{})}
    return fixtureCatalog.search(keys,stop);
  };
  const job=composeStudio(input({question:request}),options(async(req,onProgress)=>{
    onProgress({text:marker});await tick();return receipt(req,marker+'先看看这批。');
  },groups(request,read,e=>{if(e.preview)previews.push(e.preview)})));
  await tick();await tick();
  assert.equal(sent.length,3);
  assert.deepEqual(previews.map(x=>x.shape.places.length),[6,11]);
  assert.equal(last.aborted,false);
  // Both preview events are already available. A quick text completion
  // must not cut off the remaining typed group at the legacy 350 ms.
  t.mock.timers.tick(351);
  assert.equal(last.aborted,false);
  t.mock.timers.tick(1048);
  assert.equal(last.aborted,false);
  t.mock.timers.tick(1);
  const result=await job;
  assert.equal(last.aborted,true);
  assert.equal(result.catalog.reused,11);
  assert.equal(result.shape.places.filter(r=>r[1]==='清水寺').length,1);
  assert.equal(new Set(result.shape.places.map(r=>r[0])).size,11);
});

test('an invalid union, a private or excluded destination, or a note-only turn authorizes no public read',async()=>{
  for(const [question,frame] of [[kyoto,'东京|all+food'],[kyoto,'京都|all+all'],[kyoto,'京都|all'],
    [kyoto,'京都|all+food+temple+quiet+art'],[kyoto,'京都|all+food,bad'],[kyoto,'京都|all+constructor'],
    ['我想去京都，只记下','京都|all+food'],['京都不要推荐餐厅','京都|all+food'],
    ['巴黎有哪些餐厅','巴黎|all+dining'],['京都、东京都想去','京都、东京|all+food']]){
    const sent=[];
    await composeStudio(input({question}),options(async req=>receipt(req,'[[qd:places.v2|'+frame+']]\n'+body()),
      groups(question,keys=>{sent.push(keys);return {items:[]}})));
    assert.deepEqual(sent,[],frame);
  }
});

test('explicit web research can run beside a typed cloud lookup, and a user restriction still wins',async()=>{
  for(const exclusive of [false,true]){
    const question=exclusive?'京都推荐景点，只查官网':'京都推荐景点，再联网查证一下';
    const seen=[];
    await composeStudio(input({question}),options(async(req,progress)=>{
      assert.match(req.prompt,/指定范围内使用 Ego Lite/);
      if(exclusive)assert.doesNotMatch(req.prompt,/places\.v2/);
      const text=exclusive?'官网暂时不可用。':combined+'官网暂时不可用。';
      progress({text});await tick();
      assert.equal(seen.length,exclusive?0:3);
      return receipt(req,text);
    },groups(question,keys=>{seen.push(keys);return {items:[]}})));
  }
});

test('stopped groups cannot publish a later batch after cancellation or a change of destination',async()=>{
  for(const cancel of [true,false]){
    const stop=new AbortController(),gate=Promise.withResolvers(),resume=Promise.withResolvers();
    let current=true;
    const events=[];
    const job=composeStudio(input({question:kyoto}),options(async(req,progress)=>{
      progress({text:combined});await resume.promise;
      return receipt(req,combined+'继续。');
    },{...groups(kyoto,async keys=>{await gate.promise;return keys.length===4?{items:batches.flat()}:fixtureCatalog.search(keys)},
      e=>{if(e.preview)events.push(e)}),signal:stop.signal,current:()=>current}));
    await tick();
    if(cancel)stop.abort();else current=false;
    gate.resolve();await tick();resume.resolve();
    await assert.rejects(job);
    assert.deepEqual(events,[]);
  }
});

test('a circuit uses independent four-key reads only after a matching instruction, keeping Agent picks regardless of page order',async()=>{
  const question='之前你推荐的路线不对。时间改到下周，走大阪-京都-金泽-高山-下吕-名古屋-大阪环线，看看沿线推荐。';
  const marker='[[qd:places.v1|大阪、京都、金泽、高山、下吕、名古屋|all]]\n';
  const sent=[],events=[];
  const choices=[['长町武家屋敷迹','沿着土墙小路散步','日本·金泽','街区'],['兼六园','参观庭园','日本·金泽','公园']];
  const result=await composeStudio(input({question}),options(async(req,progress)=>{
    assert.match(req.prompt,/大阪、京都、金泽、飞驒高山、下吕、名古屋/);
    assert.match(req.prompt,/首次推荐顺序/);
    assert(req.prompt.includes(question));
    assert.deepEqual(sent,[]);
    progress({text:marker});
    await tick();await tick();
    const lead='金泽留时间走长町武家屋敷迹和兼六园。';
    return receipt(req,marker+lead+'\n'+fence+'quandeck-travel\n'+JSON.stringify({area:'日本',picks:choices})+'\n'+fence);
  },groups(question,keys=>{
    sent.push(keys);
    return {items:[]};
  },e=>{if(e.preview)events.push(e.preview)})));
  assert.deepEqual(sent.slice(0,2).map(keys=>keys.length),[4,2]);
  assert.equal(new Set(sent.slice(0,2).flat()).size,6);
  // Empty pages permit the existing exact pass, but only for registered names.
  assert.deepEqual(sent.slice(2),[[publicKey('name','兼六园')]]);
  assert(sent.flat().every(key=>/^[a-f0-9]{64}$/.test(key)));
  assert.deepEqual(result.routePicks.map(id=>result.shape.places.find(row=>row[0]===id)?.[1]),choices.map(row=>row[0]));
  assert(events.some(e=>e.routePicks?.length===2));
});

test('a full early region page cannot push the Agent choices past the receipt ceiling',async()=>{
  const {supplementPlaces}=await import('./app/travel-agent-first.mjs');
  const shape=(prefix,names)=>({places:names.map((name,i)=>[prefix+i,name,'日本·金泽','景点','','',name]),
    profiles:names.map((_,i)=>({id:prefix+i})),sources:[]});
  const expected=['东茶屋街','兼六园','近江町市场','金泽21世纪美术馆','长町武家屋敷迹'];
  const result={shape:shape('p',expected),routePicks:expected.map((_,i)=>'p'+i)};
  const batch={shape:shape('venue',[...Array.from({length:35},(_,i)=>'景点'+i),'兼六园'])};
  supplementPlaces(result,batch,{cloudFirst:true,keepOrder:true});
  assert.equal(result.shape.places.length,36);
  assert.equal(result.shape.profiles.length,36);
  assert.deepEqual(result.routePicks.map(id=>result.shape.places.find(row=>row[0]===id)?.[1]),expected);
  assert.equal(result.routePicks[1],'venue35');
  assert.equal(result.shape.places[0][0],'venue0');
  assert.deepEqual(result.shape.places.map(p=>p[0]),result.shape.profiles.map(p=>p.id));
});

test('only a menu-bound route may use the extra waypoints, never a private, duplicate or unrelated city',async()=>{
  const {placeCommands}=await import('./app/travel-place-command.mjs');
  const question='大阪-京都-金泽-高山-下吕-名古屋-大阪这条路有什么沿线推荐？';
  const cities='大阪、京都、金泽、飞驒高山、下吕、名古屋';
  const resolve=(q,areas=cities)=>placeCommands({question:q}).resolve({areas,terms:'all'});
  assert.deepEqual(resolve(question).groups.map(g=>g.cities),[['大阪','京都','金泽','飞驒高山'],['下吕','名古屋']]);
  assert.equal(resolve(question,cities+'、东京'),undefined);
  assert.equal(resolve(question,cities+'、大阪'),undefined);
  assert.equal(resolve(question,cities+'、高山'),undefined);
  assert.equal(resolve('京都看高山风景，有什么沿途推荐？','飞驒高山'),undefined);
  for(const extra of ['请翻译','只记下','我家地址','仅本机','电话12345678','https://example.org/','引用材料','不想去大阪'])
    assert.equal(resolve(extra+question),undefined,extra);
  assert.equal(resolve(question.replace('这条路有什么沿线推荐？','的火车票。')),undefined);
});
