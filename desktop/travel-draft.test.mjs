import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {composeStudio} from './app/travel-studio.mjs';
import {firstActivity,streamedDays} from './app/travel-draft.mjs';
import {reconcileBudget,refreshSegmentQuotes} from './app/travel-plan-checks.mjs';
import {readTravelReceipt} from './app/travel-receipt.mjs';

const connection={tool:'codex',connectionId:'chosen-connection',model:'chosen-model'};
const brief=(days=3)=>({mode:'plan',requestId:randomUUID(),noteId:randomUUID(),revision:2,question:'按想去的地点安排行程',
  context:'最初想法：去河口\n旧的长篇内容',
  planBrief:{trip:{days,destination:'河口',companions:'两个人'},notes:'上午游玩，午餐前结束',
    places:[['p1','白塔公园','河口','公园','看河'],['p2','河口博物馆','河口','博物馆','看展']],
    profiles:[],sources:[],scheduled:[]}});
const success=(req,value)=>({projectId:req.projectId,requestId:req.requestId,connectionId:connection.connectionId,
  tool:'codex',contextPolicy:'new-agent-session',toolPolicy:'agent-defaults',sourceSessionId:'synthetic',
  output:{answer:typeof value==='string'?value:JSON.stringify(value)}});
const empty=()=>({media:[],rail:[],holidays:[],windows:[],points:[]});
const opts=(assist,other={})=>({connection,current:()=>true,assist,signal:new AbortController().signal,
  shuttles:async()=>[],evidence:async()=>empty(),photos:async()=>{throw Error('no gallery in a day draft')},...other});
const visit=(i=1)=>['09:00','10:00','visit',i===1?'白塔公园':i===2?'河口博物馆':'河岸散步','','', '看看河景',i<3?'p'+i:''];
const day=n=>({n,events:[visit(n)],name:'河口第'+n+'日',base:'河口镇'});
const defer=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return {promise,resolve}};
const link='https://example.org/open';
const tick=()=>new Promise(r=>setImmediate(r));

test('source groups share at most two slots, with itinerary order preserved across slow and failed groups',{timeout:4000},async()=>{
  const input=brief(3),release=defer(),later=defer();
  const names=['白塔公园','河口博物馆','江边公园','东区庭园','画廊','城墙','西山','海岸','北山','天文馆'];
  input.planBrief.places=names.map((name,i)=>['p'+(i+1),name,'河口','名胜','散步']);
  let drafts=0,active=0,peak=0;
  const seen=[],published=[];
  const result=composeStudio(input,opts(async req=>{
    if(req.noteThread.channel==='itinerary-draft')
      return success(req,{days:++drafts===1?[day(1)]:[day(2),day(3)]});
    if(req.noteThread.channel!=='idea-sources')return success(req,{prices:[]});
    const ids=names.flatMap((name,i)=>req.prompt.includes(name)?[i]:[]);
    seen.push(ids);
    peak=Math.max(peak,++active);
    try{
      if(ids[0]===0)await release.promise;
      if(ids[0]===6)throw Error('source unavailable');
      if(ids[0]===9)later.resolve();
      return success(req,{profiles:ids.map(i=>({id:'p'+(i+1),name:names[i],region:'河口',
        title:names[i],url:link+'/'+i,tips:'提示'+i}))});
    }finally{active--}
  },{progress:p=>{if(p.preview)published.push(p.preview)}}));
  await later.promise;
  assert.equal(peak,2);
  assert.deepEqual(seen,[[0,1,2],[3,4,5],[6,7,8],[9]]);
  assert.ok(published.some(p=>p.shape.days.length===3));
  release.resolve();
  const {shape,planning}=await result;
  assert.equal(planning.sources,'partial');
  assert.deepEqual(shape.sources.map(s=>s[2]),[0,1,2,3,4,5,9].map(i=>link+'/'+i));
  assert.deepEqual(shape.places.map(p=>p[1]),names);
  assert.equal(shape.profiles[9].tips,'提示9');
  assert.ok(!shape.places[6][5]);
});

test('stopping a busy itinerary does not admit queued source requests',async()=>{
  const input=brief(1),stop=new AbortController(),gate=defer();
  input.planBrief.places=Array.from({length:12},(_,i)=>['p'+(i+1),'青山'+i+'公园','河口','名胜','散步']);
  let requests=0;
  const job=composeStudio(input,opts(async req=>{
    if(req.noteThread.channel==='itinerary-draft')return success(req,{days:[day(1)]});
    if(req.noteThread.channel==='idea-sources'){requests++;await gate.promise}
    return success(req,{profiles:[],prices:[]});
  },{signal:stop.signal}));
  await tick();
  assert.equal(requests,2);
  stop.abort();
  gate.resolve();
  await assert.rejects(job,{name:'AbortError'});
  assert.equal(requests,2);
});

test('first activity is display-only and needs a valid day, time, type and closed title',()=>{
  const text='{"days":[{"n":1,"events":[["09:00","10:00","visit","游览 \\"白塔\\" ]"';
  assert.deepEqual(firstActivity(text),['09:00','10:00','游览 "白塔" ]']);
  assert.deepEqual(streamedDays(text,1,1),[]);
  for(const bad of [text.slice(0,-1),text.replace(':1,',':2,'),text.replace('09:00','10:30'),
    text.replace('09:00','09:72'),text.replace('visit','other'),'日志 '+text,text+'x']){
    assert.equal(firstActivity(bad),undefined);
  }
});

test('draft stream accepts only complete event rows under consecutive leading days, including escaped delimiters',()=>{
  const a=day(2),b=day(3);
  b.events[0][6]='引号 " ] } \\ 和花园';
  b.events.push(['11:00','12:00','walk','步行','桥头','河口','','']);
  const text=JSON.stringify({days:[a,b],answer:'简要说明'});
  const emitted=streamedDays(text.slice(0,text.indexOf('11:00')+3),2,3);
  assert.deepEqual(emitted,[a,{n:3,events:[b.events[0]]}]);
  assert.deepEqual(streamedDays(text,2,3),[a,b]);
  assert.deepEqual(streamedDays(text,1,2),[]);
  assert.deepEqual(streamedDays('说明文字'+text,2,3),[]);
  assert.deepEqual(streamedDays('{"days":[{"n":2,"events":[["09:00","10:0',2,4),[]);
  assert.deepEqual(streamedDays(text.replace('09:00','19:00'),2,3),[]);
  assert.deepEqual(streamedDays(text.replace('"n":3','"n":4'),2,3),[a]);
});

test('first day, following rows, then complete draft are visible before three independent checks settle',{timeout:4000},async()=>{
  const input=brief(),first=defer(),second=defer(),ground=defer(),pages=defer(),cost=defer();
  const progress=[],calls=[];
  let drafts=0,routes=0;
  const approved=()=>false;
  const result=composeStudio(input,opts(async(req,emit,o)=>{
    calls.push({req,o});
    const kind=req.noteThread.channel;
    if(kind==='itinerary-draft'){
      drafts++;
      if(drafts===1){
        const start=JSON.stringify({days:[day(1)]}).split(',"name"')[0];
        emit({text:start.split(',"",""')[0]});
        emit({text:start});
        await first.promise;
        return success(req,{days:[day(1)],answer:'第一天游园'});
      }
      emit({text:JSON.stringify({days:[day(2),day(3)]}).split(',"name":"河口第3日')[0]});
      await second.promise;
      return success(req,{days:[day(2),day(3)],answer:'次日看展'});
    }
    if(kind==='idea-sources'){
      await pages.promise;
      return success(req,{profiles:[{id:'p1',name:'白塔公园',region:'河口',title:'公园原页',url:link}]});
    }
    if(kind==='itinerary-check'){
      await cost.promise;
      return success(req,{prices:[['d1_1',6,8,'CNY','person','门票',link],['d2_1',3,3,'CNY','person','门票',link]]});
    }
    throw Error('unexpected contract');
  },{askAgentPermission:approved,progress:p=>progress.push(p),evidence:async()=>{routes++;await ground.promise;return empty()}}));
  await tick();
  assert.equal(calls.length,1);
  assert.equal(progress[0].planning.selected,2);
  assert.equal(progress[0].planning.total,3);
  assert.equal(progress[0].planning.flexible,true);
  const early=progress.filter(p=>p.firstActivity);
  assert.equal(early.length,1);
  assert.deepEqual(early[0].firstActivity,['09:00','10:00','白塔公园']);
  assert.equal(early[0].draftDays,undefined);
  assert.equal(progress.at(-1).firstActivity,null);
  assert.equal(progress.at(-1).draftDays[0].events[0][3],'白塔公园');
  assert.equal(progress.some(p=>p.preview),false);
  const initial=calls[0].req;
  assert.equal(initial.requestId,input.requestId);
  assert.match(initial.prompt,/这次只排第 1 天/);
  assert.match(initial.prompt,/白塔公园/);
  assert.match(initial.prompt,/午餐前结束/);
  assert.doesNotMatch(initial.prompt,/旧的长篇内容|通票|gallery|profiles|每晚|方案链接/);
  first.resolve();
  await tick();
  const visible=progress.find(p=>p.preview)?.preview;
  assert.deepEqual(visible.sourceIds,[input.noteId+'@2']);
  assert.equal(visible.shape.days.length,1);
  assert.equal(visible.raw,'');
  assert.equal(routes,1);
  assert.equal(drafts,2);
  assert.equal(progress.at(-1).draftDays.length,3);
  assert.ok(calls.some(({req})=>req.noteThread.channel==='idea-sources'));
  assert.ok(calls.some(({req})=>req.noteThread.channel==='itinerary-check'));
  const later=calls.findLast(({req})=>req.noteThread.channel==='itinerary-draft').req;
  assert.match(later.prompt,/第 2 至 3 天/);
  assert.match(later.prompt,/前面已排/);
  second.resolve();
  await tick();
  assert.equal(progress.findLast(p=>p.preview).preview.shape.days.length,3);
  assert.equal(visible.shape.days.length,1);
  assert.equal(progress.findLast(p=>p.preview).preview.budget,undefined);
  pages.resolve();
  await tick();
  assert.equal(progress.findLast(p=>p.preview).preview.shape.sources[0][2],link);
  ground.resolve();cost.resolve();
  const final=await result;
  assert.equal(final.shape.start,'');
  assert.equal(final.review.left.some(q=>q.kind==='empty'),false);
  assert.equal(final.shape.days.length,3);
  assert.deepEqual(final.shape.days.map(d=>d.events[0][9]),['plan','plan','plan']);
  assert.deepEqual(final.budget.prices.map(p=>p.key).sort(),['d1_1','d2_1']);
  assert.equal(final.shape.sources.filter(s=>s[2]===link).length,1);
  assert.equal(final.stats.length,calls.length);
  assert.equal(new Set(calls.map(({req})=>req.requestId)).size,calls.length);
  assert.ok(calls.every(({req,o})=>req.connectionId===connection.connectionId&&o.askAgentPermission===approved));
  assert.ok(calls.every(({req})=>req.noteThread.channel!=='travel-ideas'));
});

test('a dated single day reuses sourced places and anchors, skips self-managed costs and rejects invented evidence',async()=>{
  const input=brief(1);
  input.context='最初想法：住宿和餐食自理';
  input.planBrief.trip.start='2030-05-11';
  input.planBrief.places=input.planBrief.places.slice(0,1);
  input.planBrief.places[0][5]='s1';
  input.planBrief.sources=[['s1','已选来源',link]];
  input.planBrief.profiles=[{id:'p1',sources:'s1',hours:'闭园前半小时停止入场'}];
  input.planBrief.scheduled=[[1,'09:00','10:00','visit','白塔公园','','','已确认']];
  const prompts=[];
  const result=await composeStudio(input,opts(async req=>{
    prompts.push(req);
    if(req.noteThread.channel==='itinerary-draft'){
      const d=day(1);
      d.food='午餐自行安排';
      d.events[0].push('madeup','dated','999','无需核对');
      return success(req,{start:'2024-01-01',days:[d,day(2)],places:[['p1','陌生地点']],sources:[['madeup','伪造','https://example.org/other']]});
    }
    return success(req,{prices:[]});
  }));
  assert.equal(result.shape.start,'2030-05-11');
  assert.equal(result.planning.fixed,1);
  assert.equal(result.planning.sourced,1);
  assert.equal(result.planning.ownMeals,true);
  assert.deepEqual(result.shape.sources,input.planBrief.sources);
  assert.equal(result.shape.places[0][1],'白塔公园');
  assert.equal(result.shape.days.length,1);
  assert.deepEqual(result.shape.days[0].events[0].slice(8),['','plan','','']);
  assert.match(prompts[0].prompt,/闭园前半小时/);
  assert.match(prompts[0].prompt,/已确认/);
  assert.deepEqual(prompts.map(p=>p.noteThread.channel),['itinerary-draft','itinerary-check']);
  assert.doesNotMatch(prompts[1].prompt,/d1_meal|d1_stay|已确认|旧的长篇内容/);
  assert.equal(result.budget.missing.length,1);
});

test('insufficient materials ask for only the missing destination and never send a fabricated itinerary',async()=>{
  const input=brief();
  input.planBrief.places=[];
  input.planBrief.trip.destination='待定';
  let calls=0;
  await assert.rejects(composeStudio(input,opts(async()=>{calls++})),/先选一个/);
  assert.equal(calls,0);
  input.planBrief.trip.destination='河口';
  input.planBrief.trip.days=undefined;
  const result=await composeStudio(input,opts(async r=>success(r,{days:[day(1)]})));
  assert.equal(result.planning.total,1);
  assert.ok(result.planning.sample);
  assert.equal(result.shape.start,'');
  assert.equal(result.shape.days.length,1);
  assert.ok(!result.review.left.some(q=>q.kind==='empty'));
});

test('background failures keep dated days, price gaps and a checkable source status',async()=>{
  const input=brief(2);
  input.planBrief.trip.start='2030-05-01';
  let count=0;
  const result=await composeStudio(input,opts(async r=>{
    if(r.noteThread.channel==='itinerary-draft')return success(r,{days:[day(++count)]});
    throw Error('no public pages');
  },{evidence:async()=>{throw Error('no route provider')}}));
  assert.equal(result.shape.days.length,2);
  assert.equal(result.planning.sources,'partial');
  assert.equal(result.planning.route,'partial');
  assert.equal(result.planning.costs,'partial');
  assert.ok(result.budget.missing.length);
  assert.deepEqual(result.budget.prices,[]);
});

test('invalid or mismatched later receipts cannot replace a bound first day or create a gap',async()=>{
  for(const mismatch of [true,false]){
    const progress=[];
    let drafts=0;
    const job=composeStudio(brief(3),opts(async req=>{
      if(req.noteThread.channel!=='itinerary-draft')return success(req,{prices:[]});
      if(++drafts===1)return success(req,{days:[day(1)]});
      if(mismatch)return {...success(req,{days:[day(2)]}),requestId:'different'};
      return success(req,{days:[day(3)]});
    },{progress:p=>progress.push(p)}));
    await assert.rejects(job);
    assert.equal(progress.filter(p=>p.preview).length,1);
    assert.equal(progress.find(p=>p.preview).preview.shape.days.length,1);
  }
});

test('the first receipt includes timing conflicts but no missing-day error while later days are pending',async()=>{
  const input=brief(3),seen=[];
  const first=day(1);
  first.events.push(['09:30','10:40','walk','沿江步行','白塔公园','河口','','']);
  const job=composeStudio(input,opts(async req=>{
    if(req.noteThread.channel!=='itinerary-draft')return success(req,{profiles:[],prices:[]});
    return success(req,{days:[req.requestId===input.requestId?first:day(3)]});
  },{progress:p=>{if(p.preview)seen.push(p.preview)}}));
  await assert.rejects(job,/第 2 天/);
  assert.deepEqual(seen[0].review.left.map(q=>q.kind),['overlap']);
  assert.equal(seen[0].review.left[0].day,1);
});

test('resume from committed days carries the last stop forward without another draft of day one',async()=>{
  const input=brief(3),prompts=[];
  const existing=day(1);
  input.planBrief.scheduled=[[1,...existing.events[0].slice(0,6),'手排']];
  input.planBrief.resumeDays=[existing];
  const result=await composeStudio(input,opts(async req=>{
    if(req.noteThread.channel!=='itinerary-draft')return success(req,{profiles:[],prices:[]});
    prompts.push(req.prompt);
    return success(req,{days:[day(2),day(3)]});
  }));
  assert.equal(prompts.length,1);
  assert.match(prompts[0],/这次只排第 2 至 3 天/);
  assert.match(prompts[0],/"上段夜宿":"河口镇"/);
  assert.match(prompts[0],/"还未排入的收藏":\["p2"\]/);
  assert.deepEqual(result.shape.days.map(d=>d.name),[1,2,3].map(n=>day(n).name));
  for(const bad of [[],[day(2)],[day(1),day(2)],null]){
    input.planBrief.resumeDays=bad;
    await assert.rejects(composeStudio(input,opts(async()=>assert.fail('invalid resume reached the agent'))),/行程有变化/);
  }
  input.planBrief.resumeDays=[existing];
  input.planBrief.scheduled[0][7]='已确认';
  await assert.rejects(composeStudio(input,opts(async()=>assert.fail('booked day is protected'))),/行程有变化/);
  existing.events.push(visit(1));
  input.planBrief.scheduled=existing.events.map(e=>[1,...e.slice(0,6),'手排']);
  await assert.rejects(composeStudio(input,opts(async()=>assert.fail('overlapping saved day'))),/行程有变化/);
});

test('stop after one day cancels the next model, costs and page lookup together without publishing late data',async()=>{
  const ac=new AbortController(),seen=[],saved=[];
  let drafts=0;
  const job=composeStudio(brief(4),opts(async (req,_,{signal})=>{
    if(req.noteThread.channel==='itinerary-draft'&&++drafts===1)return success(req,{days:[day(1)]});
    seen.push(signal);
    await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
    throw signal.reason;
  },{signal:ac.signal,progress:p=>{if(p.preview)saved.push(p.preview)}}));
  await tick();
  assert.equal(seen.length,3);
  ac.abort();
  await assert.rejects(job,{name:'AbortError'});
  assert.ok(seen.every(s=>s.aborted));
  assert.equal(saved.length,1);
  assert.deepEqual(saved[0].shape.days.map(d=>d.name),['河口第1日']);
});

test('long trips request bounded consecutive slices and never repeat the first day',async()=>{
  const ranges=[];
  const input=brief(12);
  input.planBrief.places=[];
  const result=await composeStudio(input,opts(async req=>{
    if(req.noteThread.channel!=='itinerary-draft')return success(req,{prices:[]});
    const [,a,b]=req.prompt.match(/这次只排第 (\d+)(?: 至 (\d+))? 天/);
    ranges.push([+a,+(b||a)]);
    return success(req,{days:Array.from({length:+(b||a)-a+1},(_,i)=>day(+a+i))});
  }));
  assert.deepEqual(ranges,[[1,1],[2,6],[7,11],[12,12]]);
  assert.equal(result.shape.days.length,12);
  assert.deepEqual(result.shape.days.map(d=>d.name),Array.from({length:12},(_,i)=>day(i+1).name));
});

test('a changed booking or endpoint cannot inherit an old quote with an identical index',()=>{
  const before=readTravelReceipt({start:'2030-02-01',days:[day(1),day(2)]});
  const after=structuredClone(before);
  after.days[0].events[0][3]='海洋博物馆';
  after.days[0].base='西岸饭店';
  const budget={prices:['d1_1','d1_stay','d2_1'].map(key=>({key})),passes:[],missing:[]};
  const result=reconcileBudget(before,after,empty(),{total:2},budget);
  assert.deepEqual(result.prices.map(r=>r.key),['d2_1']);
  assert.deepEqual(result.missing.map(r=>r.key),['d1_stay','d1_1']);
});

test('each segment receives unmatched favourites, an ID on a different venue cannot claim a visit',async()=>{
  const q=brief(2),prompts=[];
  const plan=await composeStudio(q,opts(async req=>{
    if(req.noteThread.channel==='itinerary-draft'){
      prompts.push(req.prompt);
      const n=prompts.length,d=day(n);
      d.events[0][5]=n===1?'新街公园':'河口博物馆';
      d.events[0][3]=d.events[0][5];
      return success(req,{days:[d]});
    }
    assert.doesNotMatch(req.prompt,/仅供规划的私有约束/);
    return success(req,{profiles:[],prices:[]});
  },{trip:true,projectMemory:'仅供规划的私有约束'}));
  assert.equal(prompts.length,2);
  for(const prompt of prompts){
    assert.match(prompt,/仅供规划的私有约束/);
    assert.match(prompt,/"还未排入的收藏":\["p1","p2"\]/);
  }
  assert.notEqual(plan.shape.days[0].events[0][7],'p1');
  assert.equal(plan.shape.days[1].events[0][7],'p2');
  assert.deepEqual(plan.planning.omitted,['白塔公园']);
});

test('segment handoff keeps a saved station and viewpoint while a shopping walk keeps its own street pin',async()=>{
  const q=brief(2),prompts=[];
  q.planBrief.places=[
    ['p1','北川站','雪原','铁路摄影','拍雪景','','北川駅'],
    ['p2','东川桥梁','东川町','摄影','拍车','','東川橋梁ビューポイント'],
    ['p3','中町','北川','购物','沿中町中央通选购文具'],
    ['p4','南川站','雪原','摄影','看雪景'],
    ['p5','长山桥梁','雪原','风景','看桥'],
    ['p6','西川站','甲县','铁路摄影','看雪景'],
    ['p7','西川站','乙县','铁路摄影','看雪景'],
    ['p8','下町','北川','购物','选购文具']
  ];
  const plan=await composeStudio(q,opts(async r=>{
    if(r.noteThread.channel!=='itinerary-draft')return success(r,{profiles:[],prices:[]});
    prompts.push(r.prompt);
    const n=prompts.length;
    const names=n===1?['JR 北川站','东川桥梁观景点','中町中央通']:
      ['南川站西口','长山桥梁观景点','JR西川站','下町购物街'];
    return success(r,{days:[{...day(n),events:names.map((name,k)=>[
      10+k+':00',10+k+':30','visit',name==='中町中央通'?'中町购物':name,'',name,'',''])}]});
  }));
  assert.match(prompts[1],/"还未排入的收藏":\["p4","p5","p6","p7","p8"\]/);
  assert.deepEqual(plan.shape.days[0].events.slice(0,2).map(e=>e[7]),['p1','p2']);
  const street=plan.shape.days[0].events[2];
  assert.notEqual(street[7],'p3');
  assert.equal(street[5],'中町中央通');
  assert.deepEqual(plan.planning.omitted,['南川站','长山桥梁','西川站','西川站','下町']);
});
test('verified correction with no ids reattaches visits before checking and recalculates what is still omitted',async()=>{
  const q=brief(1);
  const first=['08:00','08:30','train','海岸线','海边站','白塔站','停运改乘巴士',''];
  const bus=when=>[when,'09:20','bus','接驳','白塔站','公园','停运改乘出租车',''];
  const itinerary=(start,place,id)=>({...day(1),events:[
    first,bus(start),['10:00','11:00','visit','参观','公园',place,'欣赏风景',id]]});
  const plan=await composeStudio(q,opts(async r=>{
    if(r.noteThread.channel==='itinerary-draft')return success(r,{days:[itinerary('08:10','白塔公园','p1')]});
    const corrected=itinerary('08:55','河口博物馆','');
    corrected.events=corrected.events.map(e=>[...e,'','plan','','']);
    return success(r,{patches:[[1,corrected]],profiles:[],prices:[]});
  }));
  assert.deepEqual(plan.review.changed,[1],JSON.stringify(plan.review));
  assert.equal(plan.shape.days[0].events[2][7],'p2');
  assert.deepEqual(plan.planning.omitted,['白塔公园']);
});
test('a single redundant closing bracket after tip keeps the complete bound day and original text',async()=>{
  const tip='山路有[积雪]，留意「"]}」和风向。';
  const raw=JSON.stringify({days:[{...day(1),tip}],answer:'走到河边'}).replace('}],"answer"',']}],"answer"');
  assert.throws(()=>JSON.parse(raw));
  let calls=0;
  const result=await composeStudio(brief(1),opts(async r=>{
    if(r.noteThread.channel!=='itinerary-draft')return success(r,{prices:[]});
    calls++;
    return success(r,raw);
  }));
  assert.equal(calls,1);
  assert.equal(result.shape.days[0].tip,tip);
  assert.equal(result.raw,raw);
});

test('malformed tail is requested once in the same scope with no duplicate day or cost job',async()=>{
  const ranges=[],ids=[],seen=[];
  const input=brief(11);
  const result=await composeStudio(input,opts(async r=>{
    if(r.noteThread.channel!=='itinerary-draft')return success(r,{prices:[]});
    const [,a,b]=r.prompt.match(/这次只排第 (\d+)(?: 至 (\d+))? 天/);
    ranges.push([+a,+(b||a)]);
    if(a==='2')assert.match(r.prompt,/本段结束后还剩 5 天/);
    if(a==='7'){
      assert.match(r.prompt,/"上段夜宿":"河口镇"/);
      assert.match(r.prompt,/本段结束后还剩 0 天/);
    }
    ids.push(r.requestId);
    if(ranges.length===3)return success(r,'{"days":[{"n":7,"events":[["08:00","09:00","visit","未完成"]]');
    return success(r,{days:Array.from({length:+(b||a)-a+1},(_,i)=>day(+a+i))});
  },{progress:p=>{if(p.preview)seen.push(p.preview.shape.days.length)}}));
  assert.deepEqual(ranges,[[1,1],[2,6],[7,11],[7,11]]);
  assert.equal(new Set(ids).size,4);
  assert.equal(result.shape.days.length,11);
  assert.deepEqual(result.shape.days.map(d=>d.name),Array.from({length:11},(_,i)=>day(i+1).name));
  assert.equal(seen.filter(n=>n===1).length,1);
  assert.ok(result.raw.includes('未完成'));
  assert.ok(!JSON.stringify(result.shape.days).includes('未完成'));
});

test('never invent a closing event or retry a clarification, skip, or user stop',async()=>{
  for(const [value,limit] of [['{"days":[{"n":1,"events":[[',2],[{answer:'请先确认日期'},1],[{days:[day(2)]},1]]){
    let calls=0;
    const result=await composeStudio(brief(2),opts(async req=>{calls++;return success(req,value)}));
    assert.equal(calls,limit);
    assert.equal(result.shape.days.length,0);
    assert.equal(result.unstructured,true);
  }
});

test('a new walk shifts a fare, an amended ride is repriced once without repricing unchanged matches',async()=>{
  const taxi=(time,from,to)=>[time,'10:00','car','打车',from,to,'',''];
  const before=readTravelReceipt({start:'2031-02-10',days:[
    {n:1,name:'港口',events:[taxi('09:10','渡口','山门')]},
    {n:2,name:'机场',events:[taxi('09:10','广场','机场')]}]});
  const shape=structuredClone(before);
  shape.days[0].events.unshift(['08:45','08:52','walk','过街','码头','渡口','','']);
  shape.days[1].events[0][0]='09:20';
  const prior={prices:[{key:'d1_1',i:0,k:0,low:12},{key:'d2_1',i:1,k:0,low:23}],missing:[]};
  const ground=empty(),planning={total:2};
  const budget=reconcileBudget(before,shape,ground,planning,prior);
  assert.deepEqual(budget.prices,[{key:'d1_2',i:0,k:1,low:12}]);
  assert.deepEqual(budget.missing.map(t=>t.key),['d2_1']);
  const result={shape,planning,ground,budget};
  const pending=structuredClone(result);
  const messages=[],steps=[];
  const deps={guard(){},intent:'独自出行',ask:async (prompt,_,stage)=>{
    messages.push(prompt);
    assert.equal(stage,'costs');
    return {answer:JSON.stringify({prices:[
      ['d1_2',99,99,'CNY','car','旧行程不应被覆盖',link],
      ['d2_1',30,40,'CNY','car','改时后的新报价',link]]})};
  }};
  await refreshSegmentQuotes(before,result,deps,()=>steps.push(planning.costs));
  assert.deepEqual(steps,['running','done']);
  assert.equal(messages.length,1);
  assert.match(messages[0],/09:20/);
  assert.doesNotMatch(messages[0],/山门/);
  assert.deepEqual(budget.prices.map(t=>[t.key,t.low]),[['d1_2',12],['d2_1',30]]);
  assert.deepEqual(budget.missing,[]);
  assert.equal(prior.prices[0].k,0);
  await refreshSegmentQuotes(before,result,deps,()=>{});
  assert.equal(messages.length,1);
  await refreshSegmentQuotes(before,pending,{...deps,ask:async()=>{throw Error('no price')}},()=>{});
  assert.equal(pending.planning.costs,'partial');
  assert.equal(pending.budget.missing.length,1);
  let count=0;
  await assert.rejects(refreshSegmentQuotes(before,pending,{...deps,guard(){if(++count===2)throw Error('stopped')}},()=>{}),/stopped/);
  assert.equal(pending.budget.prices.length,1);
});

test('a venue introduced by review can request its own photo while a broad area remains a label',async()=>{
  const first=['08:00','08:30','train','海岸线','海边站','白塔站','停运改乘巴士',''];
  const itinerary=start=>({...day(1),events:[first,[start,'09:20','bus','接驳','白塔站','公园','停运改乘出租车',''],
    ['10:00','11:00','visit','参观','','城中站周边住宿','休息',''],
    ['12:00','13:00','visit','泡汤','公园',start==='08:10'?'白塔公园':'清泉之汤','散步','']]});
  const plan=await composeStudio(brief(1),opts(async r=>{
    if(r.noteThread.channel==='itinerary-draft')return success(r,{days:[itinerary('08:10')]});
    const approved=itinerary('08:55');
    approved.events=approved.events.map(e=>[...e,'','plan','','']);
    return success(r,{patches:[[1,approved]],profiles:[],prices:[]});
  }));
  assert.deepEqual(plan.review.changed,[1]);
  assert.equal(plan.shape.days[0].events[2][7],'');
  const id=plan.shape.days[0].events[3][7];
  assert.ok(id);
  assert.equal(plan.shape.places.find(p=>p[0]===id)?.[1],'清泉之汤');
  assert.deepEqual(plan.shape.profiles.find(p=>p.id===id)?.photos,[]);
});
