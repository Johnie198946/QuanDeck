import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {composeStudio} from './app/travel-studio.mjs';
import {firstActivity,streamedDays} from './app/travel-draft.mjs';
import {reconcileBudget,refreshSegmentQuotes} from './app/travel-plan-checks.mjs';
import {readTravelReceipt} from './app/travel-receipt.mjs';
import {itineraryGallery} from './app/travel-evidence.mjs';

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
  shuttles:async()=>[],reader:async()=>undefined,evidence:async()=>empty(),photos:async()=>{throw Error('no gallery in a day draft')},...other});
const visit=(i=1)=>['09:00','10:00','visit',i===1?'白塔公园':i===2?'河口博物馆':'河岸散步','','', '看看河景',i<3?'p'+i:''];
const day=n=>({n,events:[visit(n)],name:'河口第'+n+'日',base:'河口镇'});
const defer=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return {promise,resolve}};
const link='https://example.org/open';

test('a city section keeps the trip window, offsets local dates and shows omitted and excess days even with a summary',async()=>{
  const q=brief(11),calls=[],events=[];
  q.question='这次先安排河口段的第 4 到 5 天';
  q.context='已选日期 2032-04-01 起 11 天\n要留一天在大城购物';
  q.planBrief.trip={destination:'海岸',start:'2032-04-01',days:11,companions:'朋友'};
  q.planBrief.section={area:'河口',first:4,days:2,tripDays:11,tripStart:'2032-04-01'};
  q.planBrief.scheduled=[[1,'10:00','11:00','visit','外地预约','','','锁定'],[11,'18:30','19:30','visit','返程集合','','','已确认']];
  const answer=await composeStudio(q,opts(async req=>{
    assert.equal(req.noteThread.channel,'itinerary-draft');
    calls.push(req.prompt);
    const n=calls.length;
    return success(req,{answer:'两天在河口镇。',days:n===1?[{...day(1),events:[[...visit(1),'','河口']]}]:[{...day(2),events:[visit(3)]},day(3)],
      ...n===2&&{omitted:['郊外亭','白塔公园'],requiredDays:3}});
  },{trip:true,progress:p=>events.push(structuredClone(p))}));
  assert.equal(calls.length,2);
  for(const prompt of calls){
    assert.match(prompt,/本段 河口 共 2 天/);
    assert.match(prompt,/全程第 4 天对应本段第 1 天/);
    assert.match(prompt,/出发城市.*到达或游玩城市/);
    assert.match(prompt,/落地机场.*由近到远.*一个城市玩完/);
    assert.doesNotMatch(prompt,/外地预约|返程集合|没有明确要求推荐就不新增|不列落选清单/);
  }
  const first=events.find(p=>p.planning)?.planning;
  assert.equal(first.area,'河口');
  assert.equal(first.total,2);
  assert.equal(first.phase,'daily');
  assert.equal(answer.shape.start,'2032-04-04');
  assert.deepEqual(answer.shape.days[0].events[0].slice(12),['','河口']);
  assert.equal(answer.shape.days.length,2);
  assert.equal(answer.review.left.some(x=>['start','wholeDay','count'].includes(x.kind)),false);
  assert.deepEqual(answer.planning.omitted,['河口博物馆','郊外亭']);
  assert.match(answer.planning.warnings.join(''),/超出 1 天/);
  assert.deepEqual(events.findLast(p=>p.preview).preview.planning.omitted,answer.planning.omitted);
});

test('day budgets are hard limits, and only the admitted confirmation may join the trip',async()=>{
  for(const connect of [false,true]){
    const q=brief(2);
    q.planBrief.connect=connect;
    q.planBrief.sections=[{area:'河口',days:[['旧建议','灯塔街']]}];
    q.question=connect?'行程都确认了，串起来':'帮我排三天行程';
    const requests=[];
    const result=await composeStudio(q,opts(async req=>{
      requests.push(req.prompt);
      return success(req,{days:[day(requests.length)]});
    },{trip:true}));
    assert.equal(result.shape.days.length,2);
    assert.equal(result.planning.phase,connect?'connect':'daily');
    assert.ok(requests.every(p=>p.includes('旧建议')&&p.includes('用户已确认全部日程')===connect));
    if(!connect)assert.match(result.planning.warnings.join(''),/超出 1 天/);
  }
  const q=brief(2);
  q.planBrief.section={area:'河口',first:2,days:2,tripDays:2};
  await assert.rejects(composeStudio(q,opts(()=>assert.fail('should not ask'),{trip:true})),/超出原行程/);
});
test('an underfilled city gets one local repair, unless the traveller wants that space',async()=>{
  for(const limits of ['','只玩半天，不要推荐','保留原来的一站','留白']){
    const input=brief(1);
    input.planBrief.notes=limits;
    input.planBrief.section={area:'河口',first:1,days:1,tripDays:1};
    input.question='安排河口行程';
    const first=['09:00','09:25','visit','白塔公园','','白塔公园','沿河散步','p1'];
    if(limits.startsWith('保留'))input.planBrief.scheduled=[[1,first[0],first[1],'visit',first[3],'',first[3],'锁定']];
    let calls=0;
    const result=await composeStudio(input,opts(async req=>{
      calls++;
      const events=[first];
      if(calls>1){
        assert.match(req.prompt,/空档.*同城.*顺路推荐/);
        events.push(['10:00','11:45','visit','河口博物馆','','河口博物馆','看展','p2']);
      }
      return success(req,{days:[{...day(1),events}]});
    },{trip:true}));
    assert.equal(calls,limits?1:2,limits);
    assert.equal(result.shape.days[0].events.length,limits?1:2);
    assert.deepEqual(result.planning.omitted,limits?['河口博物馆']:[]);
  }
});
test('fixed city stays and provider overflow are reported separately without extending the trip',async()=>{
  const q=brief(2);
  q.planBrief.blocks={cities:[{area:'甲港',days:2,ids:['p1']},{area:'乙港',days:2,ids:['p2']}]};
  let i=0;
  const plan=await composeStudio(q,opts(async req=>success(req,{days:[day(++i)],requiredDays:5,
    omitted:i===1?['码头展馆','河口博物馆']:[]}),{trip:true}));
  assert.equal(plan.shape.days.length,2);
  assert.deepEqual(plan.planning.omitted,['码头展馆']);
  assert.match(plan.planning.warnings.join(''),/超出 2 天.*超出 3 天/);
});
const tick=()=>new Promise(r=>setImmediate(r));

test('schedule output keeps city labels independent of endpoints and quote columns',async()=>{
  const input=brief(1);
  input.planBrief.places=[];
  const transfer=['08:00','08:35','bus','海湾接驳','东港站','西门码头','待核时间','','东港','西门'];
  const result=await composeStudio(input,opts(async req=>req.noteThread.channel==='itinerary-draft'?
    success(req,{days:[{...day(1),events:[transfer,['09:00','09:40','visit','看展','','西门博物馆','看常设展','','','西门']]}]}):
    success(req,{prices:[]})));
  const [ride,stop]=result.shape.days[0].events;
  assert.deepEqual(ride.slice(4,6),['东港站','西门码头']);
  assert.deepEqual(ride.slice(12),['东港','西门']);
  assert.deepEqual(stop.slice(12),['','西门']);
  assert.equal(ride[9],'plan');
  assert.deepEqual(readTravelReceipt(result.shape).days[0].events[0].slice(12),['东港','西门']);
});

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

test('a short trip checks each public stop independently, shows early pages and merges by identity',async()=>{
  const input=brief(),blocking=defer(),other=defer(),progress=[],questions=[];
  input.planBrief.places.push(['p3','河岸小径','河口','散步','看水']);
  input.planBrief.notes='仅本轮的私人说明';
  let drafts=0;
  const job=composeStudio(input,opts(async req=>{
    if(req.noteThread.channel==='itinerary-draft')return success(req,{days:++drafts===1?[day(1)]:[day(2),day(3)]});
    if(req.noteThread.channel!=='idea-sources')return success(req,{prices:[]});
    questions.push(req.prompt);
    const hits=input.planBrief.places.filter(p=>req.prompt.includes(p[1]));
    if(hits.length!==1)return success(req,{profiles:[]});
    const [id,name,region]=hits[0];
    if(id==='p1')await blocking.promise;
    if(id==='p2')await other.promise;
    return success(req,{profiles:[
      {id,name,region,url:link+'/'+id,title:name,tips:'本页'+id},
      {id:'extra',name:'陌生分店',region:'河口',title:'伪造',url:link+'/foreign'}
    ]});
  },{progress:p=>progress.push(p)}));
  await tick();
  assert.equal(questions.length,3);
  assert.ok(questions.every(q=>!q.includes('私人说明')&&!q.includes('两个人')));
  other.resolve();
  await tick();
  const early=progress.findLast(p=>p.preview).preview;
  assert.equal(early.planning.sources,'running');
  assert.equal(early.planning.sourced,2);
  assert.ok(!early.shape.places[0][5]);
  assert.deepEqual(early.shape.sources.map(s=>s[2]),[link+'/p2',link+'/p3']);
  blocking.resolve();
  const result=await job;
  assert.deepEqual(result.shape.sources.map(s=>s[2]),['p1','p2','p3'].map(id=>link+'/'+id));
  assert.equal(result.planning.sourced,3);
  assert.equal(result.planning.sources,'done');
  assert.equal(result.shape.profiles[0].tips,'本页p1');
  assert.equal(early.shape.sources.length,2);
});

test('new venues start verification after each valid segment, before the final draft',async()=>{
  const input=brief(8),last=defer(),calls=[];
  input.planBrief.places=[];
  let drafts=0;
  const job=composeStudio(input,opts(async req=>{
    if(req.noteThread.channel==='itinerary-draft'){
      drafts++;
      if(drafts===3)await last.promise;
      const range=drafts===1?[1]:drafts===2?[2,3,4,5,6]:[7,8];
      return success(req,{days:range.map(n=>({n,name:'河湾第'+n+'天',events:[['10:00','11:00','visit','散步','','河湾步道'+n]]}))});
    }
    if(req.noteThread.channel!=='idea-sources')return success(req,{prices:[]});
    const rows=JSON.parse(req.prompt.split('\n').at(-1));
    calls.push(rows.map(r=>r.name));
    return success(req,{profiles:rows.map(r=>({...r,title:r.name,url:link+'/'+r.id}))});
  }));
  await tick();
  const names=Array.from({length:8},(_,i)=>'河湾步道'+(i+1));
  assert.equal(drafts,3);
  assert.deepEqual(calls.flat(),names.slice(0,6));
  last.resolve();
  const result=await job;
  assert.deepEqual(calls.flat(),names);
  assert.equal(result.shape.sources.length,8);
  assert.equal(result.planning.sources,'done');
});

const checkVisit=async({title='白塔公园',name='白塔公园',region='河口',url=link,dayOfTrip,details='散步',
  noteId=randomUUID(),model=connection.model,accept=false,privateTip='',
  fee=[0,'CNY','门票：免费'],text='河口游览指南\n白塔公园\n地址：水边街\n门票：免费',alias,city,read,ask,context=''}={})=>{
  const input=brief(1),channels=[],prompts=[],reads=[];
  input.noteId=noteId;
  input.planBrief.profiles=[{id:'p1',tips:privateTip}];
  input.context='最初想法：食宿自理 '+context;
  input.planBrief.places.length=1;
  if(dayOfTrip)input.planBrief.trip.start=dayOfTrip;
  const result=await composeStudio(input,opts(async (req,emit)=>{
    const channel=req.noteThread.channel;
    channels.push(channel);
    prompts.push(req.prompt);
    if(accept&&channel==='itinerary-draft')emit({stage:'accepted',sentPrompt:'公开地点'});
    if(channel==='itinerary-draft')return success(req,{days:[{n:1,name:'看白塔',events:[
      ['09:00','10:00','visit',title,'','白塔公园',details,'p1']
    ]}]});
    if(channel==='idea-sources')return success(req,{profiles:[{id:'p1',name,region,title:'公园介绍',url,fee,alias,city}]});
    return success(req,ask||{prices:[]});
  },{connection:{...connection,model},reader:async(u,opts)=>{
    reads.push(u);
    if(read)return read(u,opts);
    return {url:u,title:'参观信息',text};
  }}));
  return {result,channels,prompts,reads};
};

test('a public admission must match the actual section, price, currency and final visit',async()=>{
  for(const info of [
    {text:'河口\n别处花园\n门票：25元\n白塔公园\n地址：水边街\n门票：免费\n另一花园\n门票：20元'},
    {text:"Estuary guide\nWhite Tower Park\nSpring at White Tower Park. [Photo/Editor]\nAddress: Central Rd\nTickets: Free\nOther Park\nTickets: Free",alias:'White Tower Park',city:'Estuary',fee:[0,'CNY','Tickets: Free']},
    {text:'河口\n白塔公园\n成人票：18元',fee:[18,'CNY','成人票：18元']},
    {text:'Estuary guide\nWest Lake (西湖)\nTicket price: Free\nWhite Tower Park (白塔公园)\nA river garden.\nTicket price: 18 yuan for adults\nGarden (花园)\nTicket price: 50 yuan for adults',
      fee:[18,'CNY','Ticket price: 18 yuan for adults'],city:'Estuary',alias:'White Tower Park'},
    {text:'河口文旅介绍\n如今的白塔公园经改建后，实行免费对外开放。',fee:[0,'CNY','实行免费对外开放']},
    {text:'河口\n別の公園\n入園料：60元\n白塔公園\n白塔公園の花見。\n住所：北区\n入園料：無料\n別の庭園\n入園料：12元',fee:[0,'CNY','入園料：無料']},
  ]){
    const {result,channels,reads}=await checkVisit(info);
    assert.deepEqual(channels,['itinerary-draft','idea-sources'],JSON.stringify(info));
    assert.deepEqual(reads,[link]);
    assert.equal(result.budget.prices[0].low,info.fee?.[0]||0);
    assert.equal(result.budget.prices[0].source,link);
    assert.match(result.budget.prices[0].note,/日期待核/);
    assert.equal(result.planning.costs,'done');
    assert.equal(result.planning.route,'partial');
  }
});

test('a district-prefixed heading requires the exact name and matching adjacent address, not a neighbouring rate',async()=>{
  const main='河口文旅\n西河　滨水公园\n地址：西河区中路\n成人票：25元\n';
  const tail='\n东河　山水公园\n地址：东河区南街\n门票：免费';
  const good='东河　白塔公园\n地址：东河区北街\n交通：公交二路';
  const ok=await checkVisit({text:main+good+'\n门票：免费'+tail});
  assert.deepEqual(ok.channels,['itinerary-draft','idea-sources']);
  assert.equal(ok.result.budget.prices[0].low,0);
  for(const section of [
    good+'\n成人票：18元',good+'\n周末\n门票：免费',good.replace('东河区','西河区')+'\n门票：免费',
    good.replace('白塔公园','白塔公园西园')+'\n门票：免费','东河 白塔公园\n门票：免费',
    good+'\n门票：免费\n北河　白塔公园\n地址：北河区码头\n成人票：20元',
    '周末 白塔公园\n地址：周末区北街\n门票：免费',
  ]){
    const {result,channels}=await checkVisit({text:main+section+tail});
    assert.ok(channels.includes('itinerary-check'),section);
    assert.deepEqual(result.budget.prices,[]);
    assert.equal(result.planning.costs,'partial');
  }
});

test('the same note can revalidate a public card without reusing private data, changed pages or another agent',async()=>{
  const noteId=randomUUID();
  const first=await checkVisit({noteId,privateTip:'原行程个人备注',accept:true});
  assert.deepEqual(first.channels,['itinerary-draft','idea-sources']);
  const again=await checkVisit({noteId,privateTip:'新行程个人备注',accept:true});
  assert.deepEqual(again.reads,[link]);
  assert.deepEqual(again.channels,['itinerary-draft']);
  assert.equal(again.result.shape.profiles[0].tips,'新行程个人备注');
  assert.equal(again.result.budget.prices.length,1);
  assert.notEqual(again.result.requestId,first.result.requestId);
  assert.deepEqual((await checkVisit({noteId,model:'other-model'})).channels,first.channels);
  assert.deepEqual((await checkVisit({noteId:randomUUID()})).channels,first.channels);
  const changed=await checkVisit({noteId,text:'河口\n白塔公园\n成人票：12元',fee:[12,'CNY','成人票：12元']});
  assert.deepEqual(changed.channels,first.channels);
  assert.equal(changed.result.budget.prices[0].low,12);
  const unavailable=await checkVisit({noteId,read:async()=>undefined});
  assert.deepEqual(unavailable.channels,['itinerary-draft','idea-sources','itinerary-check']);
  assert.equal(unavailable.result.planning.costs,'partial');
  assert.equal(unavailable.result.budget.prices.length,0);
});

test('only saved public names start at provider acceptance and cancellation cannot publish or retain a speculative page',async()=>{
  const input=brief(1),ac=new AbortController(),progress=[],requests=[];
  input.planBrief.places[1][1]='我的住处';
  const stop=defer();
  const job=composeStudio(input,opts(async (req,emit)=>{
    requests.push(req);
    if(req.noteThread.channel==='itinerary-draft'){
      emit({stage:'accepted',sentPrompt:'已发出'});
      emit({stage:'accepted',sentPrompt:'重复通知'});
      emit({text:'{"days":[{"n":1,"events":[["09:00","10:00","visit","未确认地点","","新景点"]'});
      await stop.promise;
      return success(req,{days:[day(1)]});
    }
    return success(req,{profiles:[{id:'p1',name:'白塔公园',region:'河口',title:'公开',url:link,fee:[0,'CNY','门票：免费']}]});
  },{signal:ac.signal,progress:p=>progress.push(p),reader:async url=>({url,title:'河口',text:'白塔公园\n门票：免费'})}));
  await tick();
  assert.deepEqual(requests.map(r=>r.noteThread.channel),['itinerary-draft','idea-sources']);
  assert.ok(requests.every(req=>req.agentRelay===true && req.noteThread.selectionSession===true));
  assert.doesNotMatch(requests[1].prompt,/我的住处|未确认地点|新景点|上午游玩|两个人/);
  assert.equal(progress.some(p=>p.preview),false);
  ac.abort();
  stop.resolve();
  await assert.rejects(job,{name:'AbortError'});
  assert.ok((await checkVisit({noteId:input.noteId})).channels.includes('idea-sources'));
});

test('refuse ambiguous, conditional or unrelated admissions and retain the normal quote path',async()=>{
  for(const info of [
    {text:'河口\n白塔公园\n门票：25元\n另一花园\n门票：免费'},
    {text:'河口\n白塔公园\n门票：免费（限儿童）'},
    {text:'河口\n白塔公园\n周三\n门票：免费'},
    {text:'河口\n白塔公园\n门票：免费\n仅限活动期间'},
    {text:'河口\n白塔公园\n门票：免费\n指定日需购票'},
    {text:'河口\n白塔公园\nTickets: Free\nPeak season: 30 yuan',fee:[0,'CNY','Tickets: Free']},
    {text:'河口\n白塔公园\nTickets: Free\nOn selected dates a fee applies.',fee:[0,'CNY','Tickets: Free']},
    {text:'河口\n如今的白塔公园不再实行免费对外开放。',fee:[0,'CNY','实行免费对外开放']},
    ...['西分园','内的展室','附近的灯塔','仅对儿童','经改建后，隔壁的花园','的一部分'].map(s=>({
      text:'河口\n目前白塔公园'+s+'实行免费对外开放。',fee:[0,'CNY','实行免费对外开放'],
    })),
    {text:'河口\n白塔公园\n成人票：18元',fee:[18,'CNY','成人票：']},
    {text:'河口\n白塔公园\n门票：免费\n儿童凭有效证件入场，成人凭票入场。'},
    {text:'河口\n白塔公園\n入園料：12元\n別の公園\n入園料：無料',fee:[0,'CNY','入園料：無料']},
    {text:'河口\n白塔公園\n入園料：無料\n日曜日のみ',fee:[0,'CNY','入園料：無料']},
    {text:'河口\n白塔公园\nTicket price: 18 yuan for adults on weekends',fee:[18,'CNY','Ticket price: 18 yuan for adults']},
    {text:'河口\n白塔公园西分园\n门票：免费'},
    {text:'海口\n白塔公园\n门票：免费',city:'海口'},
    {text:'河口\n白塔公园\n成人票：18元',fee:[16,'CNY','成人票：18元']},
    {text:'河口\n白塔公园\n成人票：18元',fee:[18,'JPY','成人票：18元']},
    {read:async()=>{throw Error('unavailable')}},
    {read:async()=>({url:link+'/redirect',title:'河口',text:'白塔公园\n门票：免费'})},
    {dayOfTrip:'2030-05-11'},{details:'夜场游船'},{title:'白塔公园 · 寄存'},{context:'两位学生买联票'},
    {name:'南塔公园'},{region:'海口'},{url:'https://www.bing.com/search?q=park'},
    {url:'https://localhost/account'},{url:link+'.png'},{fee:[0,'CNY','免费']},
  ]){
    const {result,channels}=await checkVisit(info);
    assert.ok(channels.includes('itinerary-check'),JSON.stringify(info));
    assert.equal(result.planning.costs,'partial');
    assert.equal(result.budget.prices.length,0);
    assert.equal(result.budget.missing.length,1);
    if(info.name||info.region||info.url){
      assert.equal(result.planning.sources,'partial');
      assert.equal(result.shape.sources.length,0);
    }
  }
});

test('a fallback can use its own checked link as a lead without treating a conditional rate as a price',async()=>{
  const {result,prompts}=await checkVisit({text:'河口\n白塔公园\n门票：免费（限学生）',
    ask:{prices:[['d1_1',12,12,'CNY','person','成人参观，日期待核',link+'/price']]}});
  assert.ok(prompts.at(-1).includes(link));
  assert.match(prompts.at(-1),/门票价格公示.*必付.*leads/);
  const dated=await checkVisit({dayOfTrip:'2030-05-11'});
  assert.doesNotMatch(dated.prompts.at(-1),/普通成人入场参考价/);
  assert.match(dated.prompts.at(-1),/2030-05-11/);
  const group=await checkVisit({context:'两位学生买联票'});
  assert.doesNotMatch(group.prompts.at(-1),/普通成人入场参考价/);
  assert.equal(result.budget.prices[0].low,12);
  assert.equal(result.budget.prices[0].source,link+'/price');
  assert.equal(result.planning.sources,'done');
});

test('a past price page is only a lead for a new quote, never a saved rate for a different slot',async()=>{
  const noteId=randomUUID();
  const input={noteId,accept:true,text:'河口\n白塔公园\n门票：免费（限学生）'};
  const first=await checkVisit({...input,ask:{prices:[['d1_1',12,12,'CNY','person','学生限定以外的普通票',link+'/tariff']]}});
  assert.equal(first.result.budget.prices[0].low,12);
  const next=await checkVisit({...input,details:'上午散步',ask:{prices:[]}});
  assert.deepEqual(next.reads,[link]);
  assert.deepEqual(next.channels,['itinerary-draft','itinerary-check']);
  assert.ok(next.prompts.at(-1).includes(link+'/tariff'));
  assert.doesNotMatch(next.prompts.at(-1),/学生限定以外的普通票/);
  assert.deepEqual(next.result.budget.prices,[]);
  assert.equal(next.result.planning.costs,'partial');
  const changed=await checkVisit({...input,text:'河口\n白塔公园\n门票：详询入口'});
  assert.doesNotMatch(changed.prompts.at(-1),/\/tariff/);
});

test('six venues use three pairs and a quote cannot replace a different verified ticket',async()=>{
  const input=brief(1);
  input.question='按顺序安排活动，食宿另有安排';
  const names=['古桥','北湖公园','西岛公园','书街','河口博物馆主馆','河畔公园'];
  input.planBrief.places=names.map((n,i)=>['p'+(i+1),n,'河口','景点','散步']);
  const groups=[],quotes=[],read=[];
  const result=await composeStudio(input,opts(async (req,emit)=>{
    if(req.noteThread.channel==='itinerary-draft'){
      emit({stage:'accepted',sentPrompt:'已发出'});
      const time=i=>String(9+i).padStart(2,'0')+':00';
      return success(req,{days:[{n:1,name:'河口一日',events:names.map((name,i)=>[
        time(i),time(i+1),'visit',i===4?'文物赏鉴':'慢游','',name,'慢游','p'+(i+1)])}]});
    }
    if(req.noteThread.channel==='idea-sources'){
      const rows=JSON.parse(req.prompt.split('\n').at(-1));
      groups.push(rows.map(v=>v.id));
      return success(req,{profiles:rows.map(r=>({...r,title:r.name,url:link+'/'+r.id,fee:[0,'CNY','门票：免费']}))});
    }
    quotes.push(req.prompt);
    return success(req,{prices:[['d1_2',80,80,'CNY','person','不属于此批',link+'/wrong'],
      ['d1_5',20,25,'CNY','person','特展',link+'/exhibition']]});
  },{reader:async url=>{
    const id=url.split('/').at(-1);
    read.push(id);
    return {url,title:'河口',text:names[+id.slice(1)-1]+'\n门票：免费'};
  }}));
  assert.deepEqual(groups,[['p1','p2'],['p3','p4'],['p5','p6']]);
  assert.deepEqual(read.sort(),['p1','p2','p3','p4','p5','p6']);
  assert.equal(quotes.length,1);
  assert.match(quotes[0],/河口博物馆主馆/);
  assert.doesNotMatch(quotes[0],/西岛公园|北湖公园|河畔公园/);
  assert.deepEqual(result.budget.prices.map(t=>[t.key,t.low]),[['d1_2',0],['d1_3',0],['d1_5',20],['d1_6',0]]);
  assert.equal(result.planning.costs,'done');
  assert.equal(result.planning.sourced,6);
  assert.ok(result.planning.ownStay&&result.planning.ownMeals);
});

test('a seasonal garden and an exhibition are both priced alongside a verified park, with real gaps on failure',async()=>{
  const names=['江岸','北湖公园','西岛公园','水月园','河口博物馆主馆','河畔公园'];
  for(const complete of [false,true]){
    const input=brief(3),quotes=[],groups=[];
    input.question='三天依次慢游，食宿另有安排';
    input.planBrief.places=names.map((n,i)=>['p'+(i+1),n,'河口','景点','散步']);
    const days=[1,2,3].map(n=>({n,name:'第'+n+'日',events:[0,1].map(i=>{
      const k=(n-1)*2+i;
      return [i?'14:00':'09:00',i?'15:00':'10:00','visit',k===3?'古典园林游赏':'慢游','',names[k],'散步','p'+(k+1)];
    })}));
    let drafts=0;
    const result=await composeStudio(input,opts(async (req,emit)=>{
      if(req.noteThread.channel==='itinerary-draft'){
        if(!drafts)emit({stage:'accepted',sentPrompt:'已发出'});
        return success(req,{days:++drafts===1?days.slice(0,1):days.slice(1)});
      }
      if(req.noteThread.channel==='idea-sources'){
        const rows=JSON.parse(req.prompt.split('\n').at(-1));
        groups.push(rows.map(v=>v.id));
        return success(req,{profiles:rows.map(r=>({...r,title:r.name,url:link+'/'+r.id,fee:[0,'CNY','门票：免费']}))});
      }
      quotes.push(req.prompt);
      const prices=[];
      if(complete&&req.prompt.includes('水月园'))prices.push(['d2_2',20,40,'CNY','person','淡季20元，旺季40元，按日期复核',link+'/seasons']);
      if(req.prompt.includes('河口博物馆主馆'))prices.push(['d3_1',100,120,'CNY','person','特展',link+'/expo']);
      return success(req,{prices});
    },{reader:async url=>{
      const id=url.split('/').at(-1);
      return {url,title:'河口',text:names[+id.slice(1)-1]+'\n'+(id==='p4'?'淡季20元，旺季40元':'门票：免费')};
    }}));
    assert.deepEqual(groups,[['p1','p2'],['p3','p4'],['p5','p6']]);
    assert.equal(quotes.filter(p=>p.includes('水月园')).length,1);
    assert.equal(quotes.filter(p=>p.includes('河口博物馆主馆')).length,1);
    assert.ok(quotes.every(p=>!/西岛公园|北湖公园|河畔公园/.test(p)));
    assert.equal(result.planning.costs,complete?'done':'partial');
    assert.deepEqual(result.budget.missing.map(t=>t.label),complete?[]:['水月园']);
    assert.equal(result.budget.prices.length,complete?5:4);
    const garden=result.budget.prices.find(t=>t.key==='d2_2');
    if(complete)assert.deepEqual([garden.low,garden.high,garden.source],[20,40,link+'/seasons']);
  }
});

test('a changed page in a group only reopens that place, even alongside a confirmed fee',async()=>{
  const noteId=randomUUID(),names=['白塔公园','长堤古桥','河口码头','花园小巷'];
  const run=async (changed='',fail=false)=>{
    const input=brief(1),groups=[],reads=[];
    input.noteId=noteId;
    input.planBrief.places=names.map((name,i)=>['p'+(i+1),name,'河口','景点','散步']);
    const result=await composeStudio(input,opts(async(req,emit)=>{
      if(req.noteThread.channel==='itinerary-draft'){
        emit({stage:'accepted',sentPrompt:'公开地点'});
        await tick();
        return success(req,{days:[day(1)]});
      }
      assert.equal(req.noteThread.channel,'idea-sources');
      const rows=JSON.parse(req.prompt.split('\n').at(-1));
      groups.push(rows.map(r=>r.id));
      if(fail)throw Error('site unavailable');
      if(changed==='p2')assert.doesNotMatch(req.prompt,/白塔公园|补查票价|fee/);
      return success(req,{profiles:rows.map(r=>({...r,url:link+'/'+r.id,title:r.name,
        fee:changed==='p1'?[20,'CNY','成人票：20元']:[0,'CNY','门票：免费']}))});
    },{reader:async url=>{
      const id=url.split('/').at(-1);
      reads.push(id);
      const name=names[+id.slice(1)-1];
      const text=name+'\n'+(id===changed?'成人票：20元':'门票：免费');
      return {url,title:'河口',text};
    }}));
    return {groups,reads,result};
  };
  const initial=await run();
  assert.deepEqual(initial.groups,[['p1','p2'],['p3','p4']]);
  const unchanged=await run();
  assert.deepEqual(unchanged.groups,[]);
  assert.deepEqual(unchanged.reads.sort(),['p1','p2','p3','p4']);
  assert.equal(unchanged.result.budget.prices[0].low,0);
  const failed=await run('p2',true);
  assert.deepEqual(failed.groups,[['p2']]);
  assert.equal(failed.result.planning.sourced,3);
  assert.equal(failed.result.planning.sources,'partial');
  assert.equal(failed.result.budget.prices[0].low,0);
  const recovered=await run();
  assert.deepEqual(recovered.groups,[['p2']]);
  const changed=await run('p1');
  assert.deepEqual(changed.groups,[['p1']]);
  assert.equal(changed.result.budget.prices[0].low,20);
  assert.equal(changed.result.planning.sourced,4);
  assert.deepEqual(changed.result.shape.sources.map(s=>s[2]),names.map((_,i)=>link+'/p'+(i+1)));
});

test('an empty first lookup overlaps the next draft, never skipping or recycling another route check',async()=>{
  const places=brief(2).planBrief.places;
  for(const change of ['same','new region','new order','new season','cancel']){
    const calls=[],gate=defer(),stop=new AbortController();
    const media=itineraryGallery(stop.signal,async(rows,signal,winter)=>{
      calls.push({rows,signal,winter});
      if(calls.length===1)return [];
      if(calls.length===2)await gate.promise;
      return [{id:rows[0][0],region:rows[0][2],winter}];
    });
    assert.deepEqual(await media(places,stop.signal,false,true),[]);
    assert.equal(calls.length,2);
    const full=structuredClone(places);
    if(change==='new region')full[0][2]='东港';
    if(change==='new order')full.reverse();
    if(change==='cancel'){
      stop.abort();
      assert.ok(calls[1].signal.aborted);
      gate.resolve();
      await assert.rejects(media(full,stop.signal,false,false),{name:'AbortError'});
      continue;
    }
    const winter=change==='new season';
    const resolved=media(full,stop.signal,winter,false);
    gate.resolve();
    assert.deepEqual(await resolved,[{id:full[0][0],region:full[0][2],winter}]);
    assert.equal(calls.length,change==='same'?2:3);
    await media(full,stop.signal,winter,false);
    assert.equal(calls.length,change==='same'?3:4);
  }
  for(const [more,rows,first] of [[false,places,[]],[true,places,[{id:'p1'}]],[true,[['p1','我的住处','河口']],[]]]){
    let calls=0;
    const ac=new AbortController();
    const media=itineraryGallery(ac.signal,async()=>{calls++;return first});
    await media(rows,ac.signal,false,more);
    assert.equal(calls,1);
  }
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

test('fitting a provisional transfer happens before the first saved receipt, without a prompt or extra turn',async()=>{
  const input=brief(1),draft=day(1),saved=[];
  draft.events.push(['09:45','10:15','walk','沿江步行','白塔公园','河口','','']);
  let calls=0;
  const result=await composeStudio(input,opts(async req=>{
    calls++;
    assert.match(req.prompt,/宁可少排/);
    assert.match(req.prompt,/日本 15:00/);
    assert.match(req.prompt,/晚上较早到家/);
    return success(req,{days:[draft]});
  },{trip:true,progress:p=>{if(p.preview)saved.push(p.preview)}}));
  assert.equal(calls,1);
  assert.ok(saved.length);
  for(const r of [...saved,result]){
    assert.deepEqual(r.shape.days[0].events[1].slice(0,2),['10:00','10:30']);
    assert.ok(!r.review.left.some(s=>s.kind==='overlap'));
  }
});

test('one automatic repair may remove a detour but cannot drop a named or reserved stop, even with a better score',async()=>{
  const events=[
    ['09:00','10:30','visit','白塔公园','','白塔公园','已预约','p1'],
    ['11:00','12:00','visit','河口博物馆','','河口博物馆','参观','p2'],
    ['14:00','15:15','visit','顺路小店','','西岸小店','可选',''],
  ];
  for(const choice of ['fewer','drop-booked','drop-named','invalid','unchanged']){
    const input=brief(1);
    input.question='安排一天，保留河口博物馆。其他顺路就好，不要多排。';
    let calls=0;
    const previews=[];
    const plan=await composeStudio(input,opts(async req=>{
      if(++calls===1)return success(req,{days:[{...day(1),events}]});
      assert.equal(calls,2);
      assert.match(req.prompt,/只调整本段.*超过两个主要停留/);
      if(choice==='invalid')return success(req,'{"days":[');
      const rows=choice==='fewer'?events.slice(0,2):choice==='drop-booked'?events.slice(1):
        choice==='drop-named'?[events[0],events[2]]:events;
      return success(req,{days:[{...day(1),events:rows}]});
    },{trip:true,progress:p=>{if(p.preview)previews.push(p.preview)}}));
    assert.equal(calls,2);
    assert.ok(previews.length);
    for(const r of [...previews,plan]){
      assert.deepEqual(r.shape.days[0].events.map(e=>e[3]),events.slice(0,choice==='fewer'?2:3).map(e=>e[3]));
      assert.equal(r.shape.days[0].events[0][0],'09:00');
    }
  }
});

test('the first receipt includes fixed timing conflicts but no missing-day error while later days are pending',async()=>{
  const input=brief(3),seen=[];
  const first=day(1);
  first.events.push(['09:30','10:40','walk','沿江步行','白塔公园','河口','','']);
  input.planBrief.scheduled=first.events.map(e=>[1,...e.slice(0,6),'锁定']);
  const job=composeStudio(input,opts(async req=>{
    if(req.noteThread.channel!=='itinerary-draft')return success(req,{profiles:[],prices:[]});
    return success(req,{days:[req.requestId===input.requestId?first:day(3)]});
  },{progress:p=>{if(p.preview)seen.push(p.preview)}}));
  await assert.rejects(job,/第 2 天/);
  assert.deepEqual(seen[0].review.left.map(q=>q.kind),['overlap']);
  assert.equal(seen[0].review.left[0].day,1);
});

test('a shortened trip cannot drop a stop which is both booked and locked',async()=>{
  for(const flag of ['已确认','锁定','已确认且锁定']){
    const input=brief(1);
    input.planBrief.scheduled=[[2,'09:00','10:00','visit','白塔公园','','',flag]];
    await assert.rejects(composeStudio(input,opts(async()=>assert.fail('invalid draft reached the agent'))),/超出这次天数/);
  }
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

test('stop after one day cancels both page lookups, costs and the next draft without publishing late data',async()=>{
  const ac=new AbortController(),seen=[],saved=[];
  let drafts=0;
  const job=composeStudio(brief(4),opts(async (req,_,{signal})=>{
    if(req.noteThread.channel==='itinerary-draft'&&++drafts===1)return success(req,{days:[day(1)]});
    seen.push({signal,channel:req.noteThread.channel});
    await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}));
    throw signal.reason;
  },{signal:ac.signal,progress:p=>{if(p.preview)saved.push(p.preview)}}));
  await tick();
  assert.deepEqual(seen.map(s=>s.channel).sort(),['idea-sources','idea-sources','itinerary-check','itinerary-draft']);
  ac.abort();
  await assert.rejects(job,{name:'AbortError'});
  assert.ok(seen.every(s=>s.signal.aborted));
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

// Only a chosen public venue in an explicit daytime slot is eligible for
// early independent admission research. The actual day owns the purchase.
const rateBrief=()=>{
  const input=brief(2);
  input.question='食宿另有安排，两日各一处慢游，每天 9-10 时。';
  input.planBrief.notes='私人线索不外发';
  input.planBrief.places=[['p1','沿河步道','河口','景点','散步'],['p2','松石园','河口','景点','私下安排']];
  return input;
};
const gardenPrice=()=>['松石园',20,40,'CNY','person','成人淡季20元，旺季40元。日间同价。',link+'/season',true];
async function rateTrial({input=rateBrief(),second,price=gardenPrice(),content,absent=false,emitFirst=true,missing=false,earlyCallback,prior,change=false}={}){
  const order=[],quotes=[],reads=[];
  let drafts=0;
  const result=await composeStudio(input,opts(async(req,emit)=>{
    const reply=value=>success(req,value);
    if(req.noteThread.channel==='itinerary-draft'){
      if(!drafts++){
        order.push('first');
        if(emitFirst){emit({stage:'accepted',sentPrompt:'已发出'});emit({stage:'accepted',sentPrompt:'又一次回执'})}
        await tick();
        order.push('first-done');
        return reply({days:[{n:1,name:'到达',events:[['09:00','10:00','visit','漫步','','沿河步道','看水','p1']]}]});
      }
      return reply({days:[{n:2,name:'游园',events:second||[['09:00','10:00','visit','慢游','','松石园','看假山','p2']]}]});
    }
    if(req.noteThread.channel==='idea-sources'){
      const rows=JSON.parse(req.prompt.split('\n').at(-1));
      return reply({profiles:rows.map(p=>({...p,title:p.name,url:link+'/'+p.id}))});
    }
    if(req.prompt.includes('"场馆"')){
      order.push('daytime');
      assert.doesNotMatch(req.prompt,/私人线索|私下安排|旧的长篇|每天|沿河步道|09:00|9-10/);
      assert.deepEqual(JSON.parse(req.prompt.split('\n').at(-1)),{地区:'河口',场馆:'松石园',...prior&&{公开票价页:prior}});
      if(earlyCallback)await earlyCallback();
      return reply({prices:absent?[]:[price]});
    }
    quotes.push(req.prompt);
    return reply({prices:missing?[]:[['d2_1',32,32,'CNY','person','成人入园门票32元',link+'/actual']]});
  },{reader:async url=>{
    reads.push(url);
    if(url===link+'/season'){
      if(content===null)throw Error('page unavailable');
      return {url,title:'公开票价',text:content??'河口 松石园\n成人票 淡季20元 旺季40元'};
    }
    return {url,title:'河口',text:url.endsWith('/p2')?'河口 松石园'+(change?' 入口改造':''):'河口 沿河步道'};
  }}));
  return {result,order,quotes,reads};
}

test('check a public daytime price during drafting, then bind by venue and actual window only',async()=>{
  for(const window of ['9-10 时','09:00–10:00','９点到１０点']){
    const input=rateBrief();
    input.question=input.question.replace('9-10 时',window);
    const {result,order,quotes,reads}=await rateTrial({input});
    assert.deepEqual(order,['first','daytime','first-done']);
    assert.equal(quotes.length,0);
    assert.equal(result.planning.costs,'done');
    assert.deepEqual(result.budget.prices.map(p=>[p.key,p.label,p.low,p.high]),[['d2_1','松石园',20,40]]);
    assert.equal(reads.filter(u=>u===link+'/season').length,1);
  }
});

test('outside, unscheduled or absent visits never acquire a provisional ticket',async()=>{
  for(const second of [
    [['09:00','10:00','visit','园外拍照','','松石园','不入园','p2']],
    [['09:00','10:00','visit','走河堤','','沿河步道','漫步','p1']]
  ]){
    const {result,order,quotes,reads}=await rateTrial({second});
    assert.equal(order[1],'daytime');
    assert.equal(result.budget?.prices.length||0,0);
    assert.equal(quotes.length,0);
    assert.ok(!reads.includes(link+'/season'));
  }
});

test('a conflicting, ambiguous, unreadable or incomplete reference uses the current task',async()=>{
  const replace=(k,value)=>gardenPrice().map((v,i)=>i===k?value:v);
  for(const arg of [
    {absent:true},{price:replace(0,'松石园分园')},{price:replace(7,false)},{price:replace(7,'true')},
    {price:replace(5,'仅限上午')},{price:replace(5,'日间门票20至40元')},
    {price:replace(5,'普通日间免费，夜场另购')},{price:replace(6,'file:///missing')},
    {price:replace(3,'BAD!')},{price:replace(4,'car')},{price:replace(2,10)},
    {content:null},{content:'河口 松石园\n淡季20元 旺季50元'},
    {content:'河口 另一处园林\n淡季20元 旺季40元'},
    {content:'松石园 20名游客 40名游客'},{content:'松石园 20円 40円'},
    {price:replace(5,'淡季旺季按规定执行')},{price:replace(5,'旺季40元，淡季10元')},
    {price:replace(5,'旺季40元，淡季20元'+'提示'.repeat(110))},
    {earlyCallback:async()=>{throw Error('estimate unavailable')}},
    {second:[['11:00','12:00','visit','慢游','','松石园','看假山','p2']]},
    {second:[['09:00','10:00','visit','慢游','','松石园','预约特展','p2']]}
  ]){
    const {result,order,quotes}=await rateTrial(arg);
    assert.equal(order[1],'daytime');
    assert.equal(quotes.length,1,JSON.stringify(arg));
    assert.match(quotes[0],/松石园/);
    assert.deepEqual(result.budget.prices.map(p=>p.low),[32]);
  }
  const {result}=await rateTrial({content:null,missing:true});
  assert.equal(result.planning.costs,'partial');
  assert.deepEqual(result.budget.missing.map(t=>t.label),['松石园']);
  assert.equal(result.budget.prices.length,0);
});

test('skip advance pricing without an accepted request, an explicit daytime window or ordinary conditions',async()=>{
  const scenarios=[
    i=>i.question='每天上午按顺序，食宿自理',
    i=>i.question='每天18:00到20:00，食宿自理',
    i=>i.question='每天9-10时，带孩子，食宿自理',
    i=>i.question='每天9点到10点，指定日半价，食宿自理',
    i=>i.question='每天9-10时，酒店也要安排',
    i=>i.planBrief.notes='仅从园外路过',
    i=>i.planBrief.trip.when='下周六',
    i=>i.planBrief.trip.start='2030-06-15',
    i=>i.planBrief.places[1][4]='导览讲解',
    i=>i.planBrief.places[1][2]='上游镇',
    i=>i.planBrief.places.push(['p3','松石园','上游镇','景点','散步']),
    i=>i.planBrief.places.push(['p3','梅影园','河口','景点','散步'],['p4','月季园','河口','景点','散步'])
  ];
  for(const change of scenarios){
    const input=rateBrief();
    change(input);
    const {order}=await rateTrial({input});
    assert.deepEqual(order,['first','first-done'],change.toString());
  }
  assert.deepEqual((await rateTrial({emitFirst:false})).order,['first','first-done']);
});

test('early admission requests are limited, keep their own references, and stop with their parent', {timeout:3500}, async()=>{
  for(const stop of [true,false]){
    const input=rateBrief(),finished=defer(),both=defer(),hold=defer();
    const abort=new AbortController(),calls=[],signals=[],seen=[];
    input.planBrief.places=[['p1','天泉园','河口','景点'],['p2','松石园','河口','景点']];
    let drafts=0;
    const run=composeStudio(input,opts(async (req,emit,{signal})=>{
      if(req.noteThread.channel==='itinerary-draft'){
        const first=++drafts===1;
        if(first)emit({stage:'accepted',sentPrompt:'已发出'});
        await both.promise;
        const id=first?'p1':'p2',name=first?'天泉园':'松石园';
        return success(req,{days:[{n:drafts,name,events:[['09:00','10:00','visit','慢游','',name,'看景',id]]}]});
      }
      if(req.noteThread.channel==='idea-sources'){
        const rows=JSON.parse(req.prompt.split('\n').at(-1));
        return success(req,{profiles:rows.map(r=>({...r,title:r.name,url:link+'/'+r.id}))});
      }
      const name=JSON.parse(req.prompt.split('\n').at(-1)).场馆;
      signals.push(signal);
      calls.push(name);
      if(calls.length===2)both.resolve();
      if(name==='天泉园')await hold.promise;
      const amount=name==='天泉园'?35:55;
      return success(req,{prices:[[name,amount,amount,'CNY','person','普通成人日间票',link+'/'+amount,true]]});
    },{signal:abort.signal,progress:e=>{
      seen.push(e.stage);
      if(e.preview?.shape.days.length===2)finished.resolve();
    },reader:async url=>({url,title:url.endsWith('/35')?'河口 天泉园':'河口 松石园',text:'成人票 '+url.split('/').at(-1)+'元'})}));
    await finished.promise;
    assert.deepEqual(calls,['天泉园','松石园']);
    assert.ok(signals.every(s=>!s.aborted));
    const count=seen.length;
    if(stop)abort.abort();
    hold.resolve();
    if(stop){
      await assert.rejects(run);
      await tick();
      assert.ok(signals.every(s=>s.aborted));
      assert.equal(seen.length,count);
    }else{
      const {budget,planning}=await run;
      assert.equal(planning.costs,'done');
      assert.deepEqual(budget.prices.map(p=>[p.label,p.low,p.source]).sort(),[['天泉园',35,link+'/35'],['松石园',55,link+'/55']]);
      assert.equal(calls.length,2);
    }
  }
});

test('a matching reread can suggest a tariff page, never its old rate, personal notes or changed venue data',async()=>{
  const input=rateBrief();
  const first=await rateTrial({input});
  assert.equal(first.quotes.length,0);
  assert.deepEqual(first.result.budget.prices.map(p=>p.low),[20]);
  input.requestId=randomUUID();
  input.revision++;
  input.question=input.question.replace('9-10','10-11');
  const price=['松石园',24,45,'CNY','person','成人旺季45元，淡季24元',link+'/season',true];
  const second=[['10:00','11:00','visit','园林游赏','','松石园','看假山','p2']];
  const options={input,second,price,content:'河口 松石园\n成人 淡季24元 旺季45元'};
  const next=await rateTrial({...options,prior:link+'/season'});
  assert.equal(next.quotes.length,0);
  assert.deepEqual(next.result.budget.prices.map(p=>[p.low,p.high]),[[24,45]]);
  assert.ok(next.reads.includes(link+'/p2')&&next.reads.includes(link+'/season'));
  input.requestId=randomUUID();
  input.revision++;
  const changed=await rateTrial({...options,change:true});
  assert.equal(changed.quotes.length,0);
  assert.deepEqual(changed.result.budget.prices.map(p=>p.low),[24]);
});
