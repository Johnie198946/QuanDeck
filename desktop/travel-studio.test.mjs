import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {randomUUID} from 'node:crypto';
import {composeStudio} from './app/travel-studio.mjs';
import {readIdeas} from './app/travel-ideas.mjs';
import {discoveryAlbums,gatherIdeaCovers,loadIdeaAlbum} from './app/travel-idea-photos.mjs';
import {namedCovers} from './app/travel-albums.mjs';
import {readTravelReceipt,publicLink,previewSources,previewIdeas} from './app/travel-receipt.mjs';
import {publicStops,selectPublicPoint} from './app/travel-locations.mjs';
import {pagePhotos,pictureCandidates,gatherGalleries,checkCandidates,displayCheck,probePictures} from './app/travel-gallery.mjs';
import {planAudit,requestedDays,mergeReview,assess} from './app/travel-review.mjs';
import {shapePictures} from './app/travel-sight.mjs';
import {photoWindow} from './app/travel-window.mjs';
import {regionalTitle,japanStation,sameGallerySubject} from './app/travel-evidence.mjs';
import {unpack,outputGuide} from './app/travel-contract.mjs';

const input=(mode='consult',question='找个能看星星的地方')=>({mode,requestId:randomUUID(),noteId:randomUUID(),revision:11,question});
const connection={tool:'codex',connectionId:'chosen-connection'};
const success=(req,value)=>({projectId:req.projectId,requestId:req.requestId,connectionId:connection.connectionId,
  tool:'codex',contextPolicy:'new-agent-session',toolPolicy:'agent-defaults',sourceSessionId:'synthetic',
  output:{answer:typeof value==='string'?value:JSON.stringify(value)}});
const evidence=async()=>({media:[],windows:[],rail:[],holidays:[]});
const deps=(assist,overrides={})=>({connection,signal:new AbortController().signal,assist,current:()=>true,
  evidence,photos:async()=>[],shuttles:async()=>[],...overrides});
const event=(start,end,mode='visit',title='海岸慢游',detail='步行至海边')=>
  [start,end,mode,title,'A駅','B駅',detail,'','s1','reference','',''];
const day=(name='海边',events=[event('09:15','10:15')])=>({name,base:'镇上',events});
const link='https://example.org/park';
const base={answer:'乘公交到观景台',title:'周末安排',start:'2030-04-02',days:[day()],sources:[['s1','官网',link]]};

test('direct chat sends the complete original message once, without a synthetic selection, project or travel contract',async()=>{
  const text='  看看这句话。\n\n第二行照发  ', request={...input('note',text),direct:true};
  const answer=JSON.stringify({answer:'任意',route:'travel',document:'无意修改',places:[['a','港口']],detail:'长'.repeat(6400)});
  const sent=[],events=[];
  const config=deps((req,emit)=>{
    sent.push(req);
    emit({stage:'accepted',sentPrompt:req.prompt});
    emit({stage:'responding',text:'正在准备'});
    return success(req,answer);
  },{trip:true,projectMemory:'never include me',progress:e=>events.push(e),photos:assert.fail,evidence:assert.fail});
  const reply=await composeStudio(request,config);
  assert.equal(sent.length,1);
  assert.equal(sent[0].agentRelay,true);
  assert.equal(sent[0].prompt,text);
  assert.equal(sent[0].outputSchema,undefined);
  assert.equal(sent[0].noteThread.channel,'direct');
  assert.equal(reply.shape.answer,answer);
  assert.equal(reply.shape.document,'');
  assert.deepEqual(reply.shape.places,[]);
  assert.ok(events.some(e=>e.sent?.text===text));
  assert.ok(events.some(e=>e.text==='正在准备'));
  for(const extra of [{channel:'travel'},{work:{action:'talk'}},{context:'extra'},{interpret:{scope:'note'}},{mode:'plan'},{workspace:{}},{pictures:[]}]){
    await assert.rejects(composeStudio({...request,...extra},config),/直接对话/);
  }
  assert.equal(sent.length,1);
});

test('typed discovery after tickets streams the original first pick, without a classification turn',async()=>{
  const q={...input('ideas','老港的晨光落在哪里最美？'),interpret:{scope:'trip',previous:'flights'}};
  const picks=[['钟楼码头','看旧船卸货','港区','码头','Clock Pier']];
  const calls=[],seen=[];
  const result=await composeStudio(q,deps((req,emit)=>{
    calls.push(req.noteThread.channel);
    if(calls.length>1){
      assert.equal(seen.length,1);
      assert.doesNotMatch(req.prompt,/"route"|老港的晨光/);
      return success(req,{profiles:[]});
    }
    assert.ok(req.prompt.includes(q.question));
    assert.match(req.prompt,/"route"/);
    assert.match(req.prompt,/先用已有知识.*资料核对和实景图由后台另办/);
    emit({text:'{"picks":[["钟楼码头","看旧船'});
    assert.equal(seen[0][3],'看旧船');
    return success(req,{picks,area:'港区',answer:'清晨出发'});
  },{progress:e=>{if(e.ideas?.length)seen.push(e.ideas[0])}}));
  assert.deepEqual(calls,['travel-ideas','idea-sources']);
  assert.equal(result.requestId,q.requestId);
  assert.equal(result.shape.places[0][1],'钟楼码头');
  assert.equal(result.shape.days.length,0);
});

test('both the typed idea route and booking picker use the itinerary without copying it into source lookups',async()=>{
  for(const interpret of [undefined,{scope:'trip',previous:'plan'}]){
    const context='D2 12:30 午餐 14:00 蓝帆车站\n偏好清淡素食';
    const q={...input('ideas','按照我的行程，给我餐饮推荐'),context,interpret};
    const answer=['海风食堂','点汤面','银港','餐厅','Sea Breeze Kitchen','蓝帆车站附近，适合清淡素食','D2 12:30'];
    let checked=false;
    const reply=await composeStudio(q,deps(req=>{
      if(req.noteThread.channel==='idea-sources'){
        checked=true;
        assert.doesNotMatch(req.prompt,/清淡素食|蓝帆车站|12:30/);
        assert.match(req.prompt,/Sea Breeze Kitchen/);
        return success(req,{profiles:[]});
      }
      assert.match(req.prompt,/清淡素食/);
      assert.match(req.prompt,/D2 12:30 午餐/);
      assert.match(req.prompt,/顺路或偏好理由/);
      return success(req,{picks:[answer],answer:'下一站出发前可用餐。',area:'银港'});
    }));
    assert.ok(checked);
    assert.deepEqual(reply.shape.profiles[0].fit,{day:2,start:'12:30',reason:answer[5]});
    assert.deepEqual(reply.shape.days,[]);
  }
});

test('an explicit travel recheck accepts only scoped rows and cannot install suggested plans or extra search results',async()=>{
  const focus={scope:'explore',keys:['one|bay'],stamp:'a'.repeat(64)};
  const query={...input('consult','核对一处地点'),context:'[1,"灯塔","北岸",{"费用":""}]',operation:{kind:'facts',placeOnly:true,focus}};
  const calls=[];
  const facts=[[1,'费用','免费','s1']];
  const services=deps(req=>{
    calls.push(req);
    return success(req,{...base,facts,places:[['p1','灯塔','北岸','景点','看海','','']],alternatives:[{day:1,changes:[{row:1,start:'12:00',end:'13:00'}]}]});
  },{trip:true,projectMemory:'不相关的项目记忆',evidence:async()=>assert.fail('no second lookup')});
  const out=await composeStudio(query,services);
  assert.equal(calls.length,1);
  assert.match(calls[0].prompt,/"facts"/);
  assert.doesNotMatch(calls[0].prompt,/不相关的项目记忆|one\|bay/);
  assert.equal(out.shape.days.length,0);
  assert.equal(out.shape.places.length,0);
  assert.equal(out.alternatives,undefined);
  assert.equal(out.shape.sources[0][2],link);
  assert.deepEqual(JSON.parse(out.raw).facts,facts);
  for(const change of [{scope:'workspace'},{stamp:'incomplete'},{keys:[]},{keys:['a','a']},{keys:Array.from('1234567')},{extra:'instruction'}]){
    await assert.rejects(composeStudio({...query,operation:{...query.operation,focus:{...focus,...change}}},services),/不匹配/);
  }
  await assert.rejects(composeStudio({...query,operation:{...query.operation,kind:'photos'}},services),/不匹配/);
  assert.equal(calls.length,1);
});
test('interpretation may select a contract, never tools, local scope or an arbitrary prompt',async()=>{
  const q={...input('ideas','让几个人接力做完这个展览'),interpret:{scope:'trip',previous:'flights'}};
  const decide=(value,req=q)=>composeStudio(req,deps(r=>success(r,value),{photos:assert.fail,evidence:assert.fail}));
  const result=await decide({route:'management',draft:true,reuse:true});
  assert.equal(result.requestId,q.requestId);
  assert.notEqual(result.stats[0].requestId,q.requestId);
  assert.deepEqual(result.sourceIds,[q.noteId+'@'+q.revision]);
  assert.equal(result.route,'management');
  assert.equal(result.draft,true);
  assert.equal(result.reuse,true);
  assert.equal(result.raw,undefined);
  for(const value of [{route:'deleteNote'},{route:'__proto__'},{route:'flights',action:'book'},{route:'plan',draft:true},
    {route:'plan',context:'other'},{route:'note',reuse:'yes'},{route:'flights',picks:[['p','x','a']]},
    {route:'ideas'},{picks:[]},'untrusted prose {"route":"plan"}','{"route":"plan"}{"route":"note"}'])
    await assert.rejects(decide(value),/回答方式/);
  await assert.rejects(decide({route:'research'},{...q,interpret:{scope:'travel'}}),/回答方式/);
  for(const extra of [{interpret:{scope:'unknown'}},{interpret:{scope:'trip',previous:'toString'}},
    {channel:'briefing'},{work:{action:'draft'}},{workspace:{}},{flight:{}},{mode:'plan'},{mode:'flights'}])
    await assert.rejects(composeStudio({...q,...extra},deps(assert.fail)),/范围无效/);
  const simple={...input('ideas','不清楚请只答未知'),interpret:{scope:'note'}};
  const literal=await composeStudio(simple,deps(r=>success(r,'未知')));
  assert.equal(literal.shape.answer,'未知');
  for(const invalid of ['{"route":"delete"}','Prose {"route":"plan"}','<context>other</context>']){
    await assert.rejects(composeStudio(simple,deps(r=>success(r,invalid))),/回答方式/);
  }
  const prompt={...input('note'),interpret:{scope:'work'}};
  const clarification=await composeStudio(prompt,deps(r=>{
    assert.equal(r.noteThread.channel,'studio-intent');
    assert.doesNotMatch(r.prompt,/"picks"/);
    return success(r,{ask:'这次要交给谁看？'});
  }));
  assert.equal(clarification.shape.answer,'这次要交给谁看？');
  assert.equal(clarification.clarification,true);
  assert.equal(clarification.shape.document,'');
  assert.equal(clarification.raw,clarification.shape.answer);
  await assert.rejects(composeStudio({...prompt,context:'not for selection'},deps(assert.fail)),/范围无效/);
  const stopped=new AbortController();
  await assert.rejects(composeStudio(q,deps(r=>{stopped.abort();return success(r,{route:'plan'})},
    {signal:stopped.signal})),/abort/i);
});
test('unbound intake permits a literal project lookup hint and a single clarification, never a model-supplied target',async()=>{
  const q={...input('ideas','下周又要讲北岸了，有点乱'),interpret:{scope:'note'}};
  const decide=(value,req=q)=>composeStudio(req,deps(r=>success(r,value),{photos:assert.fail,evidence:assert.fail}));
  const decision=await decide({route:'briefing',draft:false,quandeck_lookup:'北岸'});
  assert.equal(decision.route,'briefing');
  assert.equal(decision.lookup,'北岸');
  const question=await decide({ask:'这次要给谁讲？',quandeck_lookup:'北岸'});
  assert.equal(question.lookup,'北岸');
  assert.equal(question.clarification,true);
  const hint={question:q.question,ask:question.shape.answer};
  const next={...input('ideas','面向业务团队'),interpret:{scope:'note',clarification:hint}};
  const answer=await composeStudio(next,deps(r=>{
    assert.match(r.prompt,/下周又要讲北岸了/);
    assert.match(r.prompt,/这次要给谁讲/);
    return success(r,{route:'briefing',draft:false,reuse:false});
  }));
  assert.equal(answer.route,'briefing');
  for(const extra of [{quandeck_lookup:'虚构分组'},{quandeck_lookup:'北'},{quandeck_lookup:['北岸']},
    {quandeck_lookup:'北岸',projectId:'x'},{quandeck_lookup:'北岸',tool:'create'}, {quandeck_lookup:{query:'北岸'}}])
    await assert.rejects(decide({ask:'哪一份？',...extra}),/回答方式/);
  await assert.rejects(decide({answer:'收到',quandeck_lookup:'北岸'},next),/回答方式/);
  await assert.rejects(decide({ask:'哪个项目？',quandeck_lookup:'北岸'},{...q,interpret:{scope:'trip'}}),/回答方式/);
  for(const clarification of [{...hint,other:'extra'},{...hint,ask:''},{...hint,question:'x'.repeat(601)}])
    await assert.rejects(composeStudio({...next,interpret:{scope:'note',clarification}},deps(assert.fail)),/范围无效/);
});
const place=['v1','星辰公园','北町','公园','看星空','s1','星辰公園'];
const pic=(i=0)=>({url:'https://img.example.org/star-'+i+'.jpg',page:link,caption:'星空',credit:'公园'});
const geo=(name,state,id,xy,type='station')=>({geometry:{coordinates:xy},
  properties:{name,state,osm_value:type,osm_id:id,osm_type:'N',countrycode:'JP'}});

test('the selected agent receives the original question, scoped history and cancellation/approval channels',async()=>{
  const q={...input('write','保留原话，整理成分节的文章'),context:'用户已有结论'};
  const ac=new AbortController(),approve=()=>false,events=[];
  let changed=false;
  const out=await composeStudio(q,deps(async(req,progress,opts)=>{
    assert.equal(req.connectionId,connection.connectionId);
    assert.match(req.prompt,/保留原话/);assert.match(req.prompt,/用户已有结论/);
    assert.equal(opts.signal,ac.signal);assert.equal(opts.askAgentPermission,approve);
    progress({text:'{"answer":"正在整理","days":[{"name":"第一天"}'});
    changed=true;
    return success(req,{answer:'写好了',document:'## 结论'});
  },{signal:ac.signal,askAgentPermission:approve,progress:e=>events.push(e),
    current:(id,rev,initial)=>id===q.noteId&&rev===11&&(!initial||!changed)}));
  assert.deepEqual(out.sourceIds,[q.noteId+'@11']);assert.equal(out.requestId,q.requestId);
  assert.equal(out.stats[0].policy,'agent-defaults');assert.equal(out.shape.document,'## 结论');
  assert.ok(events.some(e=>e.text==='正在整理'&&e.outline[0]==='第一天'));
});
test('one writing channel per note turn, retaining original evidence without importing travel cards',async()=>{
  const guides={research:'研究范围',briefing:'汇报对象',management:'前置依赖'};
  for(const [channel,label] of Object.entries(guides)){
    const q={...input('write','对照三张表格'),channel};
    const receipt=await composeStudio(q,deps(req=>{
      assert.equal(req.noteThread.channel,'studio-'+channel);
      assert.ok(req.prompt.includes(q.question));
      for(const hint of Object.values(guides))assert.equal(req.prompt.includes(hint),hint===label);
      return success(req,{...base,places:[place],document:'整理后的正文'});
    }));
    assert.equal(receipt.shape.sources.length,1);
    assert.equal(receipt.shape.document,'整理后的正文');
    assert.deepEqual(receipt.shape.places,[]);
    assert.deepEqual(receipt.shape.days,[]);
    assert.match(receipt.raw,/星辰公园/);
    assert.equal(receipt.stats.length,1);
  }
  await assert.rejects(composeStudio({...input('note'),channel:'other'},deps(()=>assert.fail())),/类型无效/);
  await composeStudio({...input('consult'),channel:'research'},deps(req=>{
    assert.doesNotMatch(req.prompt,/研究范围/);
    assert.notEqual(req.noteThread?.channel,'studio-research');
    return success(req,{answer:'等你补充时间。'});
  }));
});

test('native writing preserves excerpts and keeps source identifiers out of the agent prompt',async()=>{
  const workspace={notes:[{id:'other-note-key'}],projects:[{id:'project-key'}],summary:'本周共 2 条',records:['样品已送到北门','待办仍未勾选']};
  const q={...input('note','根据以前的记录补充汇报'),context:'正在编辑的正文，保留选段',workspace};
  let checked=0;
  await composeStudio(q,deps(req=>{
    assert.match(req.prompt,/本周共 2 条/);
    assert.match(req.prompt,/样品已送到北门/);
    assert.match(req.prompt,/正在编辑的正文，保留选段/);
    assert.doesNotMatch(req.prompt,/other-note-key|project-key/);
    checked++;
    return success(req,'补充建议。');
  }));
  assert.ok(checked);
});
test('wrong or deleted sources and provider mismatches cannot deliver a result',async()=>{
  const q=input('note');
  await assert.rejects(composeStudio(q,deps(()=>assert.fail(),{current:()=>false})),/更改或移除/);
  await assert.rejects(composeStudio(q,deps(req=>({...success(req,'reply'),requestId:randomUUID()}))));
  let present=true;
  await assert.rejects(composeStudio(q,deps(req=>{present=false;return success(req,'reply')},{current:()=>present})),/移除/);
  await assert.rejects(composeStudio(q,deps(()=>assert.fail(),{connection:undefined})),/默认 Agent/);
  const ac=new AbortController();
  await assert.rejects(composeStudio(q,deps(req=>{ac.abort();return success(req,'ok')},{signal:ac.signal})),/abort/i);
});
test('a follow-up itinerary needs the selected agent and a matching full-plan receipt',async()=>{
  const q={...input('plan','结合收藏生成两天行程'),context:'已选日期 2030-04-02 起 2 天\n用户想去（尚未预订）：星辰公园'};
  const attempts=[];
  const offline=deps(async req=>{attempts.push(req);throw Error('测试连接不可用')});
  await assert.rejects(composeStudio(q,offline),/测试连接不可用/);
  assert.equal(attempts.length,1);
  const [req]=attempts;
  assert.equal(req.agentRelay,true);
  assert.equal(req.noteThread.channel,'idea');
  assert.equal(req.connectionId,connection.connectionId);
  assert.ok(req.prompt.includes(q.question));
  assert.match(req.prompt,/星辰公园/);
  assert.match(req.prompt,/"days"/);
  assert.doesNotMatch(req.prompt,/"picks"/);
  const draft={...base,days:[day('星辰公园'),day('海岸步道')]};
  const out=await composeStudio({...q,requestId:randomUUID()},deps(r=>({...success(r,draft),effectiveModel:'selected-model',modelSource:'codex-account-default'})));
  assert.equal(out.stats[0].model,'selected-model');
  assert.equal(out.stats[0].modelSource,'codex-account-default');
  assert.equal(out.stats[0].policy,'agent-defaults');
  assert.deepEqual(out.shape.days.map(d=>d.name),draft.days.map(d=>d.name));
});
test('unstructured replies remain readable, never invent an itinerary',async()=>{
  const out=await composeStudio(input('plan'),deps(req=>success(req,'没有查到适用的班次。')));
  assert.equal(out.unstructured,true);assert.equal(out.shape.days.length,0);
  assert.match(out.shape.answer,/没有查到/);
  assert.equal(unpack('```json\n{"answer":"ok"}\n```').answer,'ok');
  assert.match(outputGuide('explore','2030-04-01'),/至少六处/);
});
test('a scoped album looks up illustrated pages on the travel channel before filling missing images',async()=>{
  const q=input('explore','只为这些地点补实景，按原名和地区更新原卡片。海岸县 南浜（缺图）。');
  const calls=[];
  await composeStudio(q,deps(req=>{calls.push(req);return success(req,{answer:'未能核对照片'})},{trip:true}));
  assert.equal(calls.length,1);
  assert.equal(calls[0].noteThread.channel,'travel-consult');
  assert.match(calls[0].prompt,/客户端会从专页取图/);
  assert.match(calls[0].prompt,/海岸县 南浜/);
  assert.doesNotMatch(calls[0].prompt,/至少六处|逐日画图|returnSegments/);
  assert.match(outputGuide('explore','2030-04-01','海岸县还有哪些地方好玩'),/至少六处/);
  assert.doesNotMatch(outputGuide('plan','2030-04-01',q.question),/本轮只核对指定地点/);
});
test('a consultation streams only complete public references without switching to quick suggestions',async()=>{
  const events=[],answer='核对入场方式',sources=[['s1','开放信息',link]];
  const result=await composeStudio(input('consult','再看看海湾公园的开放时间'),deps(async(req,emit)=>{
    assert.notEqual(req.noteThread.channel,'travel-ideas');
    assert.match(req.prompt,/开放时间/);
    const text=JSON.stringify({answer,sources});
    emit({text:text.slice(0,-4)});
    assert.deepEqual(events.at(-1).sources,[]);
    emit({text});emit({text});
    assert.deepEqual(events.at(-1).sources,sources);
    assert.equal(events.filter(e=>e.sources?.length).length,1);
    return success(req,{answer,sources});
  },{progress:e=>events.push(e)}));
  assert.equal(result.shape.answer,answer);
  assert.equal(result.mode,'consult');
});
test('idea previews reveal only the public name and play as they arrive, including split escapes',()=>{
  const start='{"picks":[["';
  assert.deepEqual(previewIdeas(start).ideas,[]);
  assert.deepEqual(previewIdeas(start+'山').ideas,[['p1','山','','']]);
  const play=start+'山顶花园","沿';
  for(const suffix of ['','\\','\\u','\\u6','\\u6cb','\\ud83d','\ud83d']){
    assert.deepEqual(previewIdeas(play+suffix).ideas,[['p1','山顶花园','','沿']]);
  }
  const rest=play+'\\u6cb3看\\"花\\"\\ud83d\\udcf7","北区","公园","Garden"],["白塔古城","登塔';
  const ideas=[['p1','山顶花园','北区','沿河看"花"📷'],['p2','白塔古城','','登塔']];
  assert.deepEqual(previewIdeas(rest),{sources:[],ideas});
  assert.deepEqual(previewIdeas('\x60\x60\x60json\n'+rest).ideas,ideas);
  assert.deepEqual(previewIdeas('{"other":'+rest).ideas,[]);
  assert.deepEqual(previewIdeas('{"picks":[{"name":"山"}]}').ideas,[]);
  assert.equal(unpack(rest,'ideas'),null);
  const picks=[['山顶花园','看花','北区'],['江边公园','漫步','南区'],['白塔古城','登塔','古城'],['第四处','散步','东区']];
  const snapshot=JSON.stringify({picks});
  assert.equal(previewIdeas(snapshot).ideas.length,3);
  assert.equal(unpack(snapshot,'plan'),null);
  const kept=readIdeas(unpack(snapshot,'ideas'));
  assert.equal(kept.places.length,3);
  assert.match(kept.answer,/山顶花园.*看花/);
  assert.deepEqual(readIdeas({picks:[['半行'],null,['旧城','','城区']]}).places,[]);
});

test('one foreground turn streams three plays before admitting a validated batch and launching background work',async()=>{
  const picks=[['山顶花园','走小径赏花','北区','公园','Hill Garden'],['江边公园','漫步','南区','公园','Riverside Park'],
    ['白塔古城','登塔看全景','古城','景点','White Tower']];
  const data={picks,area:'海湾',answer:'傍晚光线柔和。',sources:base.sources,profiles:[{id:'p1',sources:'s1'}],days:base.days};
  const raw=JSON.stringify(data),events=[],calls=[];
  let admitted=false;
  const result=await composeStudio(input('ideas'),deps(async(req,emit)=>{
    calls.push(req.noteThread.channel);
    if(calls.length===1){
      for(const [i,[name,play]] of picks.entries()){
        for(const end of [raw.indexOf(name)+1,raw.indexOf(play)+1,raw.indexOf(play)+play.length]){
          emit({text:raw.slice(0,end)});
          assert.equal(events.at(-1).ideas.length,i+1);
          assert.equal(events.at(-1).ideas[i][3],play.slice(0,Math.max(0,end-raw.indexOf(play))));
          assert.ok(events.every(e=>!e.preview&&!e.text));
          assert.equal(admitted,false);
        }
      }
      admitted=true;
      return success(req,data);
    }
    assert.ok(admitted);
    assert.doesNotMatch(req.prompt,/小径赏花|看全景|傍晚光线/);
    return success(req,{profiles:[]});
  },{progress:e=>events.push(e),photos:async()=>[],
    evidence:async(...args)=>{assert.ok(admitted);args[5].onMedia([]);return evidence()}}));
  assert.deepEqual(calls,['travel-ideas','idea-sources']);
  assert.deepEqual(result.shape.places.map(r=>r.slice(0,7)),picks.map(([name,play,region,kind,local],i)=>
    ['p'+(i+1),name,region,kind,play,'',local]));
  assert.deepEqual(result.shape.sources,[]);
  assert.equal(result.shape.days.length,0);
  assert.equal(result.shape.answer,data.answer);
  assert.equal(result.shape.area,data.area);
});

test('a direct idea is usable before source research, native photos and map pins finish in either order',async()=>{
  const row=['p1','星辰公园','北町','公园','看星空','','星辰公園'];
  const quick={answer:'星辰公园适合看星空',area:'海岸',places:[row],days:[day()]};
  const profile={id:'p1',name:row[1],region:row[2],title:'公园官网',url:link,tips:'沿北岸小径散步',
    address:'北町公园路',hours:'日落前',transport:'从北门进',fee:'未核对的票价'};
  const q={...input('ideas','夏天去哪儿'),context:'本次旅行 · 北町 · 用户私人偏好'};
  const controller=new AbortController(),approve=()=>false;
  for(const pageFirst of [true,false]){
    const pages=Promise.withResolvers(),gallery=Promise.withResolvers(),started=Promise.withResolvers();
    const preview=Promise.withResolvers(),calls=[],events=[],reads=[];
    const run=composeStudio(q,deps(async(req,emit,opts)=>{
      calls.push(req);
      if(calls.length===1)assert.equal(opts.signal,controller.signal);
      else{
        assert.notEqual(opts.signal,controller.signal);
        assert.equal(opts.signal.aborted,false);
      }
      assert.equal(opts.askAgentPermission,approve);
      if(calls.length===1){
        const raw=JSON.stringify(quick);
        emit({text:raw.slice(0,raw.indexOf('星辰公園'))});
        emit({text:raw});
        return success(req,quick);
      }
      emit({text:JSON.stringify({answer:'后台原稿不能替换推荐',sources:base.sources})});
      await pages.promise;
      return success(req,{profiles:[profile],places:[place],days:[day()]});
    },{signal:controller.signal,askAgentPermission:approve,
      evidence:async (shape,signal,progress,winter,previous,options)=>{
        options.onMedia([]);
        return {...await evidence(),points:[]};
      },
      photos:async (shape,media,signal,report)=>{
        reads.push({sources:shape.sources.map(s=>s[2]),photos:shape.profiles[0].photos.length});
        started.resolve();
        await gallery.promise;
        if(shape.sources.length)return [{id:'p1',photos:[pic(1),pic(2)]}];
        report(1,'p1',pic(1));
        return [{id:'p1',photos:[pic(1)]}];
      },
      locate:async()=>[],
      progress:e=>{
        events.push(structuredClone(e));
        if(e.details&&(pageFirst?e.preview.shape.sources.length:e.preview.shape.profiles[0].photos.length))
          preview.resolve(structuredClone(e.preview));
      }
    }));
    await started.promise;
    assert.equal(calls.length,2);
    assert.match(calls[0].prompt,/已有知识/);
    assert.equal(calls[0].noteThread.channel,'travel-ideas');
    assert.match(calls[0].prompt,/点名城市或地区/);
    assert.doesNotMatch(calls[0].prompt,/HTTPS|搜集|查找官网|来源链接|profiles|sources/);
    assert.match(calls[0].prompt,/用户私人偏好/);
    assert.equal(calls[1].noteThread.channel,'idea-sources');
    assert.ok(calls.every(req=>req.agentRelay===true && req.noteThread.selectionSession===true));
    assert.match(calls[1].prompt,/星辰公园/);
    assert.doesNotMatch(calls[1].prompt,/用户私人偏好|夏天去哪儿|看星空/);
    assert.notEqual(calls[0].requestId,calls[1].requestId);
    assert.deepEqual(events.find(e=>e.ideas?.length).ideas,[['p1',row[1],row[2],row[4]]]);
    assert.deepEqual(events.find(e=>e.preview).preview.shape.sources,[]);
    assert.equal(events.some(e=>e.text?.includes('后台原稿')),false);
    (pageFirst?pages:gallery).resolve();
    const interim=await preview.promise;
    assert.equal(interim.shape.sources.length,pageFirst?1:0);
    assert.equal(interim.shape.profiles[0].photos.length,pageFirst?0:1);
    (pageFirst?gallery:pages).resolve();
    const out=await run;
    assert.equal(out.shape.answer,quick.answer);
    assert.equal(out.shape.days.length,0);
    assert.equal(out.requestId,q.requestId);
    assert.deepEqual(out.shape.places[0].slice(0,5),row.slice(0,5));
    assert.deepEqual(out.shape.sources,[[out.shape.places[0][5],profile.title,link]]);
    assert.equal(out.shape.profiles[0].tips,profile.tips);
    assert.equal(out.shape.profiles[0].hours,profile.hours);
    assert.equal(out.shape.profiles[0].address,profile.address);
    assert.equal(out.shape.profiles[0].transport,profile.transport);
    assert.equal(out.shape.profiles[0].fee,'');
    assert.deepEqual(out.shape.profiles[0].photos,[pic(1)]);
    assert.deepEqual(reads,[{sources:[],photos:0}]);
    assert.equal(events.filter(e=>e.coversReady).length,1);
    assert.equal(out.stats.length,2);
    assert.equal(calls.length,2);
  }
});
test('source failure, mismatched places, unsafe URLs and unverified facts cannot replace the suggestion',async()=>{
  const row=['p1','星辰公园','北町','公园','看星空','','星辰公園',55,22,pic().url,link];
  const quick={answer:'去公园看星星',places:[row],profiles:[{id:'p1',hours:'全日开放',photos:[pic(3)]}]};
  for(const failed of ['error','wrong','invalid']){
    const out=await composeStudio(input('ideas'),deps(req=>{
      if(req.noteThread.channel!=='idea-sources')return success(req,quick);
      if(failed==='error')throw Error('offline');
      const item={id:'p1',name:row[1],region:row[2],url:link,title:'信息',tips:'错误资料'};
      if(failed==='wrong')return {...success(req,{profiles:[item]}),requestId:randomUUID()};
      return success(req,{profiles:[{...item,region:'南町'},{...item,name:'另一分店'},
        {...item,url:'https://127.0.0.1/test'},{...item,id:'p2'}]});
    }));
    assert.deepEqual(out.shape.sources,[]);
    assert.deepEqual(out.shape.places[0].slice(7),[null,null,'','']);
    assert.equal(out.shape.profiles[0].tips,'');
    assert.equal(out.shape.profiles[0].hours,'');
    assert.deepEqual(out.shape.profiles[0].photos,[]);
    assert.match(out.shape.check.join(''),/尚未核对.*星辰公园/);
  }
});
test('private labels and already sourced profiles never start another source request',async()=>{
  const rows=[['p1','我的住所','北町','住宿','休息','',''],
    ['p2','海湾公园','北町','公园','散步','','Bay Park']];
  const calls=[];
  const out=await composeStudio(input('ideas'),deps(req=>{
    calls.push(req);
    return success(req,{places:rows,sources:base.sources,profiles:[{id:'p2',sources:'s1'}]});
  }));
  assert.equal(calls.length,1);
  assert.deepEqual(out.shape.places.map(r=>[r[0],r[5]]),[['p2','s1']]);
  assert.deepEqual(out.shape.profiles.map(p=>p.id),['p2']);
  assert.match(out.raw,/我的住所/);
});
test('exact gallery articles can supply evidence independently when a lookup has no results',async()=>{
  const data={answer:'沿海散步',places:[['p1','海湾公园','北町','公园','看海','','Bay Park'],
    ['p2','旧城街','北町','街道','散步','','Old Town St']]};
  const out=await composeStudio(input('ideas'),deps(req=>success(req,req.noteThread.channel==='idea-sources'?{profiles:[]}:data),{
    evidence:async (shape,signal,progress,winter,prev,{onMedia})=>{
      onMedia([{id:'p1',matched:'Bay Park',reference:link,precise:true},
        {id:'p2',matched:'Old Town',reference:link+'/other',precise:true}]);
      return evidence();
    }}));
  assert.deepEqual(out.shape.sources,[[out.shape.places[0][5],'Bay Park',link]]);
  assert.equal(out.shape.profiles[0].sources,out.shape.places[0][5]);
  assert.equal(out.shape.places[1][5],'');
});
test('ideas stream public sources, verify the receipt before showing places and load covers alongside map pins',async()=>{
  const q={...input('ideas','想去海边看星星，玩十二天'),context:'本次旅行 · 海边 · 夏季 · 两个人 · 12 天'};
  const events=[],requests=[],checks=[];
  const data={...base,places:[place],profiles:[{id:'v1',photos:[pic()]}],
    flights:[['A','B']],legs:[event('11:00','11:20')],document:'不应成文'};
  const options=deps((req,progress)=>{
    requests.push(req);
    progress({text:JSON.stringify(data).slice(0,-1)});
    progress({text:JSON.stringify(data)});
    assert.deepEqual(events.at(-1).sources,base.sources);
    assert.equal(events.filter(e=>e.sources?.length).length,1);
    assert.ok(!events.some(e=>e.preview||e.outline||e.expectedDays));
    return success(req,data);
  },{
    progress:e=>events.push(structuredClone(e)),
    evidence:async (shape,signal,progress,winter,previous,{placesOnly,onMedia})=>{
      checks.push([events.at(-1).stage,placesOnly,shape.days.length,shape.legs.length,shape.flights.length]);
      onMedia([{id:'v1'}]);
      checks.push(['map',events.at(-1).photoCount]);
      return evidence();
    },
    photos:async (shape,media,signal,progress)=>{
      checks.push(['photos',media]);
      progress(1);
      return [{id:'v1',photos:[pic(1)]}];
    },
    probe:async links=>links.map(()=>false),
    shuttles:async()=>{checks.push('unexpected shuttle check');return []},
  });
  const out=await composeStudio(q,options);
  assert.deepEqual(checks,[['checking',true,0,0,0],['photos',[{id:'v1'}]],['map',1]]);
  assert.deepEqual(events.find(e=>e.stage==='checking').preview.shape.places.map(p=>p[0]),['v1']);
  assert.equal(requests.length,1);
  assert.match(requests[0].prompt,/想去海边看星星，玩十二天/);
  assert.match(requests[0].prompt,/两个人/);
  assert.match(requests[0].prompt,/实景/);
  assert.match(requests[0].prompt,/3 处未看过/);
  assert.match(requests[0].prompt,/\{"picks":\[\["中文地名","一句话说清去哪儿做什么".+"answer":/);
  assert.doesNotMatch(requests[0].prompt,/班次|航站楼|逐日|换乘|接驳|通票|"days"|"events"|5 至 8/);
  assert.ok(outputGuide('ideas','2030-01-01').length<outputGuide('consult','2030-01-01').length/3);
  assert.equal(out.shape.document,'');
  assert.equal(out.shape.days.length+out.shape.legs.length+out.shape.flights.length,0);
  assert.deepEqual(out.shape.profiles[0].photos,[pic(1)]);
  assert.equal(out.stats.length,1);
  assert.equal(out.review,undefined);
  assert.equal(out.budget,undefined);
  assert.ok(!events.some(e=>['rechecking','reconciling','costs','supplement'].includes(e.stage)));
  assert.match(out.raw,/不应成文/);
});
test('partial or private source rows stay hidden and a rejected response cannot provide usable places',async()=>{
  const row=['s1','含 ] 和 " 的标题',link];
  const text=JSON.stringify({sources:[row,['s1','重复',link],['s2','私有','https://127.0.0.1/a'],
    ['s3','令牌',link+'?token=private'],['s4','图集',link+'/album']]});
  assert.deepEqual(previewSources(text.slice(0,text.indexOf(link)+5)),[]);
  assert.deepEqual(previewSources(text.slice(0,-4)),[row]);
  assert.deepEqual(previewSources(text),[row,['s4','图集',link+'/album']]);
  assert.deepEqual(previewSources(undefined),[]);
  const events=[];
  await assert.rejects(composeStudio(input('ideas'),deps((req,progress)=>{
    const reply=JSON.stringify({...base,places:[place]});
    progress({text:reply});
    return {...success(req,reply),requestId:randomUUID()};
  },{progress:e=>events.push(e)})));
  assert.ok(!events.some(e=>e.preview));
});
test('ideas do not ask the Agent for missing photos, schedule transport or make a second call for a plain response',async()=>{
  for(const value of ['还需要知道你喜欢什么。',{answer:'未找到来源'},{...base,places:[place]}]){
    const calls=[];
    const out=await composeStudio(input('ideas'),deps(req=>{calls.push(req);return success(req,value)}));
    assert.equal(calls.length,1);
    assert.equal(out.shape.days.length,0);
    assert.equal(out.shape.profiles.flatMap(p=>p.photos).length,0);
  }
});
test('ideas show sourced text rows as they close and only publish a verified cover for each matching place',async()=>{
  const row=['v2','海湾公园','北町','公园','傍晚看"海"与 ] 日落','s1','海湾公園'];
  const data={answer:'先去海边',sources:base.sources,places:[place,row,['v3','缺少原页','','','尚未确认','unknown']]};
  const text=JSON.stringify(data);
  const part=text.slice(0,text.indexOf('海湾公園'));
  assert.deepEqual(previewIdeas(part).ideas,[['v1',place[1],place[2],place[4]]]);
  assert.equal(previewIdeas(text).ideas.length,2);
  assert.deepEqual(previewIdeas(text).ideas[1],['v2',row[1],row[2],row[4]]);
  assert.deepEqual(previewIdeas(text.replace(link,'https://127.0.0.1/')).ideas,[]);
  assert.deepEqual(previewIdeas(' '.repeat(16000)+text).ideas,[]);
  const events=[];
  const result=await composeStudio(input('ideas'),deps((req,emit)=>{
    emit({text:part});emit({text:part});emit({text});
    return success(req,data);
  },{
    progress:e=>events.push(structuredClone(e)),
    photos:async(shape,media,signal,progress)=>{
      progress(1,'unknown',pic(5));
      progress(2,'v1',{...pic(),url:'https://127.0.0.1/pic.jpg'});
      progress(3,'v1',pic(1));progress(4,'v1',pic(2));progress(5,'v2',pic(1));progress(6,'v2',pic(3));
      return [{id:'v1',photos:[pic(2),pic(1)]},{id:'v2',photos:[pic(3)]}];
    },
  }));
  assert.deepEqual(events.filter(e=>e.ideas).map(e=>e.ideas.length),[1,2]);
  const covers=events.filter(e=>e.covers);
  assert.deepEqual(covers.map(e=>e.photoCount),[3,6]);
  assert.deepEqual(covers[1].covers,[{id:'v1',photo:pic(1)},{id:'v2',photo:pic(3)}]);
  assert.deepEqual(result.shape.profiles[0].photos,[pic(1)]);
  assert.equal(result.stats.length,1);
});
test('one verified cover per place stops further reads, including while another place is stalled',async()=>{
  const wait=Promise.withResolvers(),ready=Promise.withResolvers(),requests=[],published=[];
  const second=['v2','海湾公园','北町','公园','散步','s1','Bay Park'];
  const shape=readTravelReceipt({...base,places:[place,second],profiles:[
    {id:'v1',photos:[pic(1),pic(2)]},{id:'v2',photos:[pic(3),pic(4)]}]});
  const work=gatherIdeaCovers(shape,[],new AbortController().signal,(n,id,photo)=>{
    published.push([n,id,photo.url]);ready.resolve();
  },{picture:async url=>{requests.push(url);if(url===pic(1).url)await wait.promise;return url},
    page:async()=>{requests.push('extra page')},alternate:async()=>{requests.push('extra source');return []}});
  await ready.promise;
  assert.deepEqual(published,[[1,'v2',pic(3).url]]);
  wait.resolve();
  const output=await work;
  assert.deepEqual(requests,[pic(1).url,pic(3).url]);
  assert.deepEqual(output.map(x=>x.photos.length),[1,1]);
  assert.deepEqual(published[1],[2,'v1',pic(1).url]);
});
test('bad images, duplicates, unrelated pages and private URLs fall through to another public source',async()=>{
  const shape=readTravelReceipt({...base,places:[place],profiles:[{id:'v1',photos:[pic(1),pic(2)]}]});
  const reads=[];
  const output=await gatherIdeaCovers(shape,[],new AbortController().signal,undefined,{
    known:[pic(3)],nativeImage:{createFromDataURL:data=>({getSize:()=>({width:data===pic(2).url?90:600,height:300})})},
    picture:async url=>{reads.push(url);if(url===pic(1).url)throw Error('404');return url},
    page:async url=>{reads.push(url);return {page:url,html:'<title>同城的另一个公园</title><img src="/unrelated.jpg">'}},
    alternate:async row=>{reads.push(row[6]);return [pic(3),{...pic(),url:'https://127.0.0.1/p.jpg'},pic(4),pic(5)]}
  });
  assert.deepEqual(reads,[pic(1).url,pic(2).url,link,place[6],pic(4).url]);
  assert.equal(output[0].photos[0].url,pic(4).url);
});
test('a cover search asks for a small exact public label and only keeps attested licensed images',async()=>{
  const urls=[],row=['p1','海湾公园','北町','公园','私人描述','','Bay Park'];
  const file=name=>({title:'File:'+name+'.jpg',imageinfo:[{width:900,height:600,
    descriptionurl:'https://commons.wikimedia.org/wiki/File:'+name+'.jpg',
    thumburl:'https://upload.wikimedia.org/wikipedia/commons/'+name+'.jpg',
    extmetadata:{Artist:{value:'Park archive'},LicenseShortName:{value:'CC BY 4.0'}}}]});
  const absent=file('Bay_Park_2');
  delete absent.imageinfo[0].extmetadata.Artist;
  const photos=await namedCovers(row,[],async url=>{
    urls.push(new URL(url));return {query:{pages:[file('Harbor'),absent,file('Bay_Park_1')]}};
  },new AbortController().signal);
  assert.equal(urls.length,1);
  assert.equal(urls[0].searchParams.get('gsrsearch'),'"Bay Park" filetype:bitmap');
  assert.equal(urls[0].searchParams.get('gsrlimit'),'5');
  assert.deepEqual(photos.map(p=>p.credit),['Park archive']);
});
test('new official source is tried only for a place still without a cover and before any display probe',async()=>{
  const rows=[['a','星辰公园','北町','公园','看星空','','Star Park'],['b','海湾公园','北町','公园','散步','','Bay Park']];
  const release=Promise.withResolvers(),map=Promise.withResolvers(),reads=[],calls=[];
  const work=composeStudio(input('ideas'),deps(async req=>{
    calls.push(req);
    if(req.noteThread.channel!=='idea-sources')return success(req,{places:rows});
    await release.promise;
    return success(req,{profiles:rows.map(([id,name,region])=>({id,name,region,title:name,url:link+id,alias:'North Bay Gardens'}))});
  },{evidence:async(s,sig,progress,winter,prior,{onMedia})=>{onMedia([]);await map.promise;return evidence()},
    photos:async (shape,media,signal,progress,opts)=>{
      reads.push(shape.places.map(r=>r[0]));
      if(!opts.late){progress(1,'a',pic(1));release.resolve();return [{id:'a',photos:[pic(1)],candidates:[pic(5)]}]}
      return gatherIdeaCovers(shape,media,signal,progress,{...opts,
        page:async url=>{reads.push(url);return {page:url,html:'<title>North Bay Gardens</title><meta property="og:image" content="/gardens.jpg">'}},
        picture:async url=>url,alternate:async()=>[]});
    },locate:async()=>[],probe:async()=>{reads.push('probe');return []}}));
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(reads,[['a','b'],['b'],link+'b']);
  map.resolve();
  const result=await work;
  assert.deepEqual(result.shape.profiles.map(p=>p.photos[0].url),[pic(1).url,'https://example.org/gardens.jpg']);
  assert.equal(result.shape.profiles.some(p=>p.candidates),false);
  assert.equal(calls.length,2);
});
test('a discovery album is limited to the original window and cannot shadow a deleted or saved note',async()=>{
  const {noteId,requestId:turnId,revision}=input('ideas');
  const request={requestId:randomUUID(),turnId,noteId,placeId:'v1'};
  const shape=readTravelReceipt({...base,places:[place],profiles:[{id:'v1',photos:[pic(1)]}]});
  const albums=discoveryAlbums(),sender={},library={notes:[]};
  albums.keep(sender,{mode:'ideas',shape,requestId:turnId,revision,noteId,sourceIds:[noteId+'@'+revision]});
  const opts={signal:new AbortController().signal,readNote:id=>albums.read(sender,id,library),
    lookup:async()=>[],collect:async()=>[{id:'v1',photos:[pic(2)]}],probe:async()=>[true]};
  assert.equal(albums.read({},noteId,library),undefined);
  assert.equal(albums.read(sender,noteId,{...library,deletedNoteIds:[noteId]}),undefined);
  const saved={id:noteId};
  assert.equal(albums.read(sender,noteId,{notes:[saved]}),saved);
  assert.equal(albums.read(sender,noteId,{notes:[{...saved,archivedAt:'now'}]}),undefined);
  albums.close(sender,'another');
  assert.equal((await loadIdeaAlbum(request,opts)).photos.length,1);
  albums.close(sender,turnId);
  await assert.rejects(loadIdeaAlbum(request,opts),/移除/);
});
test('opening one saved idea limits the album to that place, skips its cover and rejects stale or deleted records',async()=>{
  const {noteId,requestId:turnId,revision}=input('ideas');
  const request={requestId:randomUUID(),turnId,noteId,placeId:'v1'};
  const shape=readTravelReceipt({...base,places:[place,['v2','海湾公园']],profiles:[{id:'v1',photos:[pic(1)]},{id:'v2',photos:[pic(3)]}]});
  const result={mode:'ideas',shape,requestId:turnId,revision,noteId,sourceIds:[noteId+'@'+revision]};
  const turn={id:turnId,mode:'ideas',candidates:result};
  const note={id:noteId,studio:{turns:[turn]}};
  const controller=new AbortController(),read=[];
  const opts={signal:controller.signal,readNote:()=>note,lookup:async rows=>{read.push(rows.map(r=>r[0]));return []},
    collect:async (subset,media,signal,progress,{rank,perPlace})=>{
      read.push(subset.profiles.map(p=>[p.id,p.photos.length]));
      assert.equal(perPlace,7);
      return [{id:'v1',photos:rank([pic(1),pic(2),pic(3)]),candidates:[pic(4),pic(5)]}];
    },probe:async links=>{read.push(links.length);return [false,true]}};
  const reply=await loadIdeaAlbum(request,opts);
  assert.deepEqual(read,[['v1'],[['v1',0]],2]);
  assert.deepEqual(reply,{...request,photos:[pic(2),pic(5)]});
  assert.equal(shape.profiles[0].photos.length,1);
  for(const wrong of [{noteId:'another'},{turnId:'another'},{placeId:'unknown'}])
    await assert.rejects(loadIdeaAlbum({...request,...wrong},opts),/移除/);
  assert.equal(read.length,3);
  await assert.rejects(loadIdeaAlbum(request,{...opts,collect:async()=>{shape.places[0][2]='别区';return []}}),/移除/);
  await assert.rejects(loadIdeaAlbum(request,{...opts,collect:async()=>{note.archivedAt='now';return []}}),/移除/);
  controller.abort();
  await assert.rejects(loadIdeaAlbum(request,opts),{name:'AbortError'});
});
test('an alternate gallery pass runs only for undersupplied places and carries the chosen connection',async()=>{
  const q=input('explore'),requests=[];
  const data={...base,days:[],places:[place],profiles:[{id:'v1',fee:'免费'}]};
  const out=await composeStudio(q,deps(req=>{
    requests.push(req);
    if(requests.length===1)return success(req,data);
    assert.match(req.prompt,/星辰公園/);
    return success(req,{profiles:[{id:'v1',photos:Array.from({length:requests.length===2?2:7},(_,i)=>pic(i))},
      {id:'foreign',photos:[pic(100)]}]});
  }));
  assert.equal(requests.length,3);assert.equal(new Set(requests.map(r=>r.requestId)).size,3);
  assert.ok(requests.every(r=>r.connectionId===connection.connectionId));
  assert.equal(out.shape.profiles.length,1);
  assert.equal(out.shape.profiles[0].candidates.length,7);
  assert.equal(out.shape.profiles[0].fee,'免费');
  assert.equal(out.shape.profiles[0].photos.length,0);
});
test('only public album pages for this place survive, without increasing its photo count',async()=>{
  let step=0;
  const album='https://blog.example.org/park',other='https://other.example.org/park';
  const out=await composeStudio(input('explore'),deps(req=>{
    if(++step===1)return success(req,{...base,days:[],places:[place],profiles:[{id:'v1',links:[['游记',other]]}]});
    return success(req,{profiles:[
      {id:'v1',albums:step===2?[album,'file:///x','https://127.0.0.1/']: [album,other,'https://img.example.org/fake.jpg']},
      {id:'foreign',albums:['https://blog.example.org/wrong']}]});
  }));
  const p=out.shape.profiles[0];
  assert.deepEqual(p.links,[['游记',other],['图集 · blog.example.org',album]]);
  assert.equal(p.photos.length,0);
  assert.equal(p.albums,undefined);
});

test('alternate sources depend on displayed photos rather than the number of URLs',async()=>{
  const q=input('explore'),asked=[],seen=[];
  const data={...base,days:[],places:[place,['v2','石滩','海湾','景区','看海','s1','石浜']],
    profiles:[{id:'v1',photos:Array.from({length:7},(_,i)=>pic(i))},
      {id:'v2',photos:Array.from({length:5},(_,i)=>pic(40+i))}]};
  const out=await composeStudio(q,deps(req=>{
    asked.push(req);
    if(asked.length===1)return success(req,data);
    assert.doesNotMatch(req.prompt,/石浜/);
    assert.match(req.prompt,/unavailable/);
    assert.match(req.prompt,/star-1\.jpg/);
    if(asked.length===3){
      assert.match(req.prompt,/star-11\.jpg/);
      assert.match(req.prompt,/"need":5/);
      return success(req,{profiles:[{id:'v1',photos:[pic(1),pic(10),pic(11),pic(21),pic(22),pic(23)]}]});
    }
    return success(req,{profiles:[{id:'v1',photos:Array.from({length:7},(_,i)=>pic(10+i))}]});
  },{probe:async links=>{
    assert.ok(links.every(pair=>pair.length===2&&pair[1]===link));
    seen.push(links.map(([url])=>url));
    return links.map(([url])=>/star-(?:0|10|21|4\d)\.jpg$/.test(url));
  }}));
  assert.deepEqual(seen.map(x=>x.length),[12,7,3]);
  assert.deepEqual(seen[2],[21,22,23].map(i=>pic(i).url));
  assert.equal(asked.length,3);
  assert.deepEqual(out.shape.profiles.map(p=>p.photos.length),[3,5]);
  assert.equal(out.shape.profiles[0].candidates,undefined);
  assert.deepEqual(out.shape.profiles[0].photos.map(p=>p.url),[0,10,21].map(i=>pic(i).url));
  assert.doesNotMatch(JSON.stringify(out.shape.profiles),/star-(?:1|11)\.jpg/);
  assert.equal(out.shape.profiles[1].candidates,undefined);
});
test('enough confirmed images skip another request and a cancelled photo check cannot save or resend',async()=>{
  const q=input('plan','我只想看海，去一天'),calls=[];
  const data={...base,places:[place],profiles:[{id:'v1',photos:Array.from({length:7},(_,i)=>pic(i))}]};
  const assist=req=>{calls.push(req);return success(req,data)};
  const ok=await composeStudio(input('explore'),deps(assist,{probe:async links=>links.map((_,i)=>i<5)}));
  assert.equal(calls.length,1);
  assert.equal(ok.shape.profiles[0].photos.length,5);
  assert.match(outputGuide(q.mode,'2030-04-01'),/只能列为备选/);
  const ac=new AbortController();
  await assert.rejects(composeStudio(input('explore'),deps(assist,{signal:ac.signal,probe:async()=>{
    ac.abort();return [];
  }})),/abort/i);
  assert.equal(calls.length,2);
});
test('photo probes are one-use and preserve the final display fallback on close, timeout or invalid receipt',async()=>{
  const replies=[],ac=new AbortController();
  const connect=()=>{
    const one=new EventEmitter();
    one.close=()=>{replies.push('closed');one.emit('close')};
    one.start=()=>{};
    return {port1:one,port2:{send:data=>one.emit('message',{data}),close:()=>one.emit('close')}};
  };
  const result=await displayCheck(connect(),port=>{port.send([true,false]);port.send([false,true])},ac.signal);
  assert.deepEqual(result,[true,false]);assert.equal(replies.length,1);
  assert.equal(await displayCheck(connect(),port=>port.close(),ac.signal),undefined);
  assert.equal(await displayCheck(connect(),()=>{},ac.signal,5),undefined);
  assert.equal(await displayCheck(connect(),()=>ac.abort(),ac.signal),undefined);
  assert.equal(replies.length,4);
  const p={id:'v1',photos:[],candidates:[pic(50),pic(51)]},failures=new Map();
  await checkCandidates([p],async()=>[true],failures);
  await checkCandidates([p],async()=>{throw Error('unavailable')},failures);
  assert.equal(p.candidates.length,2);assert.equal(p.photos.length,0);
  await checkCandidates([p],async()=>['true',false],failures);
  assert.deepEqual(p.candidates,[pic(50)]);assert.deepEqual(failures.get('v1'),[pic(51)]);
});
test('structured receipt keeps local evidence references and rejects unsafe links, coordinates and calendar dates',()=>{
  const hostile=['https://127.0.0.1/file','https://x.example.org/?token=private','javascript:alert(1)','https://name:password@example.org/','file:///etc/config'];
  for(const u of hostile)assert.equal(publicLink(u),'');
  const e=event('10:00','11:00');e[7]='__proto__';e[8]='bad';e[9]='dated';
  const data=readTravelReceipt({...base,days:[day('晴天',[e])],start:'2030-02-30',sources:[...base.sources,['s1','x',link],['bad','x',hostile[0]]],
    places:[[...place,181,100],place],profiles:[{id:'v1',photos:[pic(),[hostile[2],link,'x']]}]});
  assert.equal(data.start,'');assert.equal(data.sources.length,1);assert.equal(data.places.length,1);
  assert.deepEqual(data.places[0].slice(7,9),[null,null]);assert.deepEqual(data.days[0].events[0].slice(7,10),['','','plan']);
  assert.equal(data.profiles[0].photos.length,1);
  assert.equal(readTravelReceipt(data).profiles[0].photos[0].url,pic().url);
});
test('admit only attributable photographs and discard tracking, navigation, repeats and duplicate payloads',async()=>{
  const html='<title>星辰公园</title><nav><img src="/other.jpg"></nav><main><img alt="星辰公园" src="night.jpg"><img src="/logo.png"><img src="/day.jpg"><img width="72" src="/tiny.jpg"></main>';
  const list=pagePhotos({html,page:link},place);
  assert.deepEqual(list.map(x=>x.url),['https://example.org/night.jpg','https://example.org/day.jpg']);
  assert.equal(pagePhotos({html:html.replace('星辰公园','旅游概览'),page:link},place).length,1);
  assert.equal(pictureCandidates([pic(),pic(),{...pic(),url:'https://lh3.googleusercontent.com/temporary'}]).length,1);
  assert.equal(pictureCandidates(['__1024_682','__599_399'].map(size=>({...pic(),url:'https://example.org/coast'+size+'.jpg'}))).length,1);
  const verified=[];
  const result=await gatherGalleries(readTravelReceipt({...base,places:[place]}),[],AbortSignal.timeout(3000),(...args)=>verified.push(args),
    {page:async()=>({html,page:link}),picture:async()=>Buffer.from('same'),commons:async()=>new Map()});
  assert.equal(result[0].photos.length,1);
  assert.deepEqual(verified,[[1,'v1',result[0].photos[0]]]);
});
test('whole duration differs from time set aside for one experience or a follow-up about a single day',()=>{
  for(const [s,n] of [['十一天，最后留两天购物',11],['看雪，留个一天去东京购物，过年去11天。',11],
    ['请三天年假凑够至少十二天，奈良留两天',12],['请3天年假，留两天购物',0],['至少住两天',0],
    ['第11天安排',0],['玩六天，拍车两天',6],['腾一天逛街',0],['有2天拍照，全程九天',9],
    ['全程7天\n已选日期 2030-01-01 起 5 天\n留2天去看海',5],['共7天\n改成三天',3],['一日游',1]])assert.equal(requestedDays(s),n,s);
});
test('the progress preview uses the requested duration separately from a longer first draft',async()=>{
  const events=[];
  const raw={...base,days:[day('抵达'),day('参观'),day('返程')]};
  await composeStudio(input('plan','全程2天'),deps(req=>success(req,raw),
    {progress:e=>events.push(e)}));
  assert.equal(events.find(e=>e.stage==='searching')?.expectedDays,2);
  assert.equal(events.find(e=>e.preview)?.preview.shape.days.length,3);
  assert.ok(events.some(e=>e.stage==='rechecking'));
});
test('daily review patches have to account for the return day and preserve the original',()=>{
  const original={...base,days:[day('起点'),day('旧地'),day('回家')]};
  const issues=planAudit(original,'全程2天');
  assert.ok(issues.some(x=>x.kind==='count'));
  assert.equal(mergeReview(original,{dayCount:2,patches:[[1,day()]]},2),null);
  const changed=mergeReview(original,{dayCount:2,patches:[[2,day('返程')]]},2);
  assert.equal(changed.days.length,2);assert.equal(changed.days[1].name,'返程');assert.equal(original.days.length,3);
  assert.equal(mergeReview(original,{dayCount:4,patches:[[2,day('任意')]]},4),null);
  assert.ok(assess(issues,planAudit(changed,'全程2天')));
  assert.ok(planAudit(changed,'已选日期 2030-04-06 起 2 天').some(x=>x.kind==='start'));
});
test('a morning transfer cannot be counted as a full day of shopping; overlaps, short connections and unavailable trains stay visible',()=>{
  const goal='留一天去购物';
  const eventList=[event('08:05','10:30','train'),event('10:35','11:30','bus'),event('11:15','18:40','visit','购物')];
  const issues=planAudit({...base,days:[day('购物',eventList)]},goal,{rail:[{checkedRoute:true,dep:'08:05',arr:'10:30',serviceDay:'unlisted',i:0,k:0,train:'R'}]});
  for(const t of ['wholeDay','overlap','calendar','change'])assert.ok(issues.some(q=>q.kind===t),t);
  assert.ok(!planAudit({...base,days:[day('购物',[event('10:00','17:45','visit','全天购物')])]},goal).some(q=>q.kind==='wholeDay'));
  assert.ok(photoWindow('下行约 09:10 过桥','10:00','11:00')?.warn);
});
test('public map lookup disambiguates a rail station, keeps exact pin provenance and never sends pending lodging or addresses',async()=>{
  const a=geo('広野','甲県',1,[140,37],'station'),b=geo('広野','乙県',2,[135,34],'station');
  const bus=geo('広野駅','甲県',3,[140,37],'bus_stop');
  const q={name:'広野駅',area:'甲県',japan:true,rail:true};
  assert.equal(selectPublicPoint([bus,a,b],q).reference,'https://www.openstreetmap.org/node/1');
  assert.equal(selectPublicPoint([a,b],{...q,area:''}),undefined);
  assert.equal(selectPublicPoint([bus],q),undefined);
  assert.equal(selectPublicPoint([geo('星川橋梁','甲県',8,[139,35],'bridge')],{...q,rail:false,name:'星川橋梁ビューポイント'}),undefined);
  const e=event('08:20','08:55','train');e[4]='広野駅';e[5]='机场待定';
  const seen=[];
  const points=await publicStops({...base,days:[day('铁路',[e])],places:[],profiles:[{address:'甲県'}],legs:[]},[],true,japanStation,
    AbortSignal.timeout(2500),async word=>{seen.push(word);return [bus,a,b]});
  assert.deepEqual(seen,['広野駅']);assert.equal(points.length,1);assert.equal(points[0].matched,'広野');
  assert.equal(regionalTitle('公園','北町',['公園 (北町)','公園 (西町)']),'公園 (北町)');
});
test('reserve weather alternatives instead of spending whole days on packing unless rest was requested',()=>{
  const idle=day('收拾',[event('10:00','12:00','visit','整理照片'),event('13:00','17:00','visit','确认返程信息')]);
  const candidate={...base,days:[idle,day(),idle,idle]};
  const gaps=goal=>planAudit(candidate,goal).filter(x=>x.kind==='idle').map(x=>x.day);
  assert.deepEqual(gaps('海边住四天，只看日落'),[3]);
  assert.deepEqual(gaps('留一天自由活动'),[]);
  candidate.days[2]=day('城市慢游',[event('10:00','17:00','visit','北川自由活动')]);
  assert.deepEqual(gaps('去北川拍雪，预留天气备选'),[3]);
  assert.deepEqual(gaps('不用整天自由活动，去北川拍雪'),[3]);
  assert.deepEqual(gaps('我想在北川自由活动'),[]);
  candidate.days[2]=idle;
  candidate.days[2].events.push(event('17:30','19:00','visit','拍落日'));
  assert.deepEqual(gaps('海边住四天，只看日落'),[]);
});

test('shuttle bookings need a usable cutoff or a stated uncertainty with an alternative',()=>{
  const check=(text,tip='',alternative='',title='接送到温泉')=>{
    const pickup=event('10:00','10:15','car',title,text);
    pickup[11]=alternative;
    const d={...day('山里',[event('08:59','09:23','train','上山列车'),pickup,event('15:30','15:45','car','返回车站','送站')]),tip};
    return planAudit({...base,days:[d]},'温泉').filter(s=>s.kind==='booking');
  };
  assert.equal(check('提前致电确认，开门以后再接车').length,1);
  assert.match(check('免费接送需提前 2 天确认')[0].why,/2030-03-31/);
  assert.equal(check('往返接送提前两天联系','最迟 3 月 31 日预约接送').length,0);
  assert.equal(check('免费接送','往返接送预约截止时间未公布','未确认就留在旅馆').length,1);
  assert.equal(check('需接送','接送需提前 2 天约，最迟 2030-03-31 联系').length,0);
  const single=(title,text,backup='')=>{
    const move=event('10:00','10:15','car',title,text);move[11]=backup;
    return planAudit({...base,days:[day('海岸',[move])]},'温泉').some(x=>x.kind==='booking');
  };
  assert.equal(single('免费接车','预约期限未公布','改坐公交'),false);
  assert.equal(single('免费接车','预约期限未公布'),true);
  assert.equal(single('酒店接送','无需提前预约'),false);
  assert.equal(single('出租车','司机在接车区等候'),false);
  assert.equal(single('自驾','去海滩'),false);
});

test('a timetable photo must be intentionally attached with a supported provider, valid header and bounded count',()=>{
  const data='data:image/png;base64,iVBORw0KGgo=';
  assert.deepEqual(shapePictures([data],'codex'),[data]);
  assert.equal(shapePictures([data],'claude'),null);
  assert.equal(shapePictures([data,data,data,data,data],'codex'),null);
  assert.equal(shapePictures(['data:image/png;base64,dGV4dA=='],'codex'),null);
});

test('airport formalities are a visit, not an outbound flight; a correction cannot leave a new tight connection unchecked',async()=>{
  const train=event('07:45','08:10','train','市区列车','核实线路，停运改乘出租车');
  const checkin=event('09:20','11:20','flight','出发大厅','办理值机，航班起飞时间待查');
  checkin[4]=checkin[5]='机场';
  assert.ok(planAudit({...base,days:[day('出发',[train,checkin])]},'去机场').some(x=>x.kind==='flightWindow'));
  const ride=start=>event(start,'09:00','bus','机场巴士','参考运营方，停运改乘出租车');
  const q=input('plan','安排返程机场接驳');
  const progress=[];
  let step=0;
  const out=await composeStudio(q,deps(req=>{
    step++;
    if(step===1)return success(req,{...base,days:[day('出发',[train,ride('08:05'),checkin])]});
    const head=event('09:20','11:20','visit','出发大厅','办理值机，航班待查');
    if(step===3)assert.match(req.prompt,/只修改以下仍有冲突的日子/);
    return success(req,{answer:'接驳预案',patches:[[1,day('出发',[train,ride(step===2?'08:10':'08:25'),head])]]});
  },{progress:v=>progress.push(v),evidence:async(_shape,_signal,report)=>{
    report('timetables',1);return evidence();
  }}));
  assert.equal(progress.filter(v=>v.counts?.timetables).length,1);
  assert.equal(progress.filter(v=>v.stage==='reconciling').length,2);
  assert.equal(step,3);
  assert.deepEqual(out.review.changed,[1]);
  assert.equal(out.shape.days[0].events[1][0],'08:25');
  assert.equal(out.review.left.filter(x=>x.level>=3).length,0);
});

test('a transfer station and a cafe in its building remain separate, including on an uncited connecting train',async()=>{
  const transfer=event('08:00','09:30','train');transfer[4]='広野駅';transfer[5]='私人停留地 / 10-9';transfer[8]='';
  const ground=geo('広野','甲県',1,[140,37]),other=geo('広野','乙県',2,[137,35]);
  const shop=geo('広野駅カフェ','甲県',3,[140,37],'cafe');
  const query=[];
  const sites=await publicStops({area:'甲县',places:[['shop','広野駅カフェ','甲县','车站咖啡馆','','s1','広野駅カフェ']],
    profiles:[],days:[{events:[transfer]}],legs:[]},[],true,japanStation,new AbortController().signal,async (name,rail)=>{
    query.push([name,rail]);return [ground,other,shop];
  });
  assert.deepEqual(query,[['広野駅カフェ',false],['広野駅',true]]);
  assert.deepEqual(sites.map(p=>p.matched),['広野駅カフェ','広野']);
});

test('a branch redirect cannot import the parent company photos or coordinates',async()=>{
  assert.equal(sameGallerySubject('港町百貨','百貨','港町'),false);
  assert.equal(sameGallerySubject('陶芸館','陶芸館 (北町)','北町'),true);
  assert.equal(sameGallerySubject('陶芸館','陶芸館 (南町)','北町'),false);
  assert.equal(sameGallerySubject('North Quay','North_Quay'),true);
  const p=['v1','港町百貨','港町','商店','购物','s1','港町百貨'];
  const data=readTravelReceipt({...base,places:[p]});
  const result=await gatherGalleries(data,[{id:'v1',matched:'百貨',precise:true,image:pic().url,credit:{page:link}}],
    AbortSignal.timeout(2000),()=>{},{page:async()=>({html:'',page:link}),picture:async()=>Buffer.from('data'),
      commons:async sites=>{assert.deepEqual(sites,[]);return new Map()}});
  assert.deepEqual(result[0].photos,[]);
});

test('verified station fallback retains terminal number, rejects ambiguous names and does not send arbitrary destinations',async()=>{
  const e=event('08:30','09:00','train');e[4]='浜町駅';e[5]='東空港第3ターミナル駅';e[8]='s1';
  const b=event('10:00','10:15','train');b[4]='甲駅';b[5]='自宅';
  const route={area:'福岛县',days:[day('测试',[e,b])],places:[],profiles:[],legs:[]};
  const calls=[];
  const read=async href=>{
    const u=new URL(href);
    assert.equal(u.origin,'https://www.wikidata.org');
    const name=u.searchParams.get('search');
    if(name){
      calls.push(name);
      const row=(id,description)=>({id,description,label:name});
      if(name==='甲駅')return {search:[row('Q4','北海道の駅'),row('Q5','京都府の駅')]};
      if(name==='浜町駅')return {search:[row('Q1','奈良県の駅'),row('Q2','福島県の駅')]};
      return {search:[row('Q3','東京都の駅')]};
    }
    assert.equal(u.searchParams.get('ids'),'Q2|Q3');
    const claim=value=>[{mainsnak:{datavalue:{value}}}];
    const entry=value=>({labels:{ja:{value}},claims:{P17:claim({id:'Q17'}),P625:claim({globe:'https://www.wikidata.org/entity/Q2',longitude:140,latitude:36})}});
    return {entities:{Q2:entry('浜町駅'),Q3:entry('東空港第3ターミナル駅')}};
  };
  const pins=await publicStops(route,[],true,japanStation,AbortSignal.timeout(4000),async()=>[],read);
  assert.deepEqual(pins.map(p=>p.region),['福島県','東京都']);
  assert.deepEqual(calls,['浜町駅','東空港第3ターミナル駅','甲駅']);
  assert.deepEqual(pins.map(v=>v.reference),['https://www.wikidata.org/wiki/Q2','https://www.wikidata.org/wiki/Q3']);
  assert.equal(regionalTitle('東山温泉','福岛县会津若松市',['東山温泉 (岐阜県)','東山温泉 (福島県)']),'東山温泉 (福島県)');
});

test('a street alias needs a matching city, facility type and official alternate label',async()=>{
  const q='青木坂',name='青樹坂';
  const shape={...base,places:[['p',q,'青野市','历史街道','','s1',q]],profiles:[],legs:[],days:[]};
  async function lookup(description,registered=true){
    const read=async href=>{
      const u=new URL(href);
      if(u.searchParams.get('action')==='wbsearchentities'){
        return {search:[{id:'Q8',label:name,description,match:{type:'alias',language:'ja',text:q}}]};
      }
      const prop=value=>[{mainsnak:{datavalue:{value}}}];
      return {entities:{Q8:{labels:{ja:{value:name}},aliases:{ja:registered?[{value:q}]:[]},claims:{
        P17:prop({id:'Q17'}),P625:prop({globe:'https://www.wikidata.org/entity/Q2',longitude:140,latitude:36})}}}};
    };
    return await publicStops(shape,[],true,japanStation,AbortSignal.timeout(2000),async()=>[],read);
  }
  assert.equal((await lookup('青野市にある坂'))[0]?.matched,name);
  assert.equal((await lookup('緑野市にある坂')).length,0);
  assert.equal((await lookup('青野市にある商店')).length,0);
  assert.equal((await lookup('青野市にある坂',false)).length,0);
});

test('local spellings resolve a numbered terminal, station exit and inn without borrowing nearby markers',async()=>{
  const airport='星野空港第3ターミナル',area='青海県浜辺市',hotel='星丘INN浜辺駅前',exit='浜辺駅東口';
  const q={name:airport,area,japan:true};
  const t=geo('第3旅客ターミナル','青海県',1,[139.2,35.5],'terminal');
  t.properties.locality='星野空港';
  const station=geo(airport+'駅','青海県',2,[139.1,35.6],'station');
  const west=geo('浜辺駅;西口','青海県',3,[139.3,35.5],'footway');
  const east=geo('浜辺駅;東口','青海県',4,[139.4,35.5],'footway');
  const inn=geo('星丘イン浜辺駅前','青海県',5,[139.3,35.5],'hotel');
  assert.equal(selectPublicPoint([t,station],q)?.matched,t.properties.name);
  assert.equal(selectPublicPoint([t],{...q,name:'星野空港第2ターミナル'}),undefined);
  assert.equal(selectPublicPoint([t],{...q,name:'松山空港第3ターミナル'}),undefined);
  assert.equal(selectPublicPoint([west,station],{...q,name:exit}),undefined);
  assert.equal(selectPublicPoint([inn],{...q,name:'星丘INN浜辺駅西口'}),undefined);
  assert.equal(selectPublicPoint([inn],{...q,name:hotel,area:'緑川県'}),undefined);
  const e=event('09:30','09:50','walk');e[4]=exit;e[5]=hotel;
  const shape={...base,places:[[1,airport,area,'航站楼','','s1',airport],[2,hotel,area,'旅馆','','s1',hotel]],
    profiles:[],legs:[],days:[day('非公开的话',[e])]};
  const seen=[];
  const pins=await publicStops(shape,[],true,japanStation,AbortSignal.timeout(2000),async name=>{
    seen.push(name);return [west,east,t,inn,station];
  });
  assert.deepEqual(seen,['星野空港 第3旅客ターミナル','星丘イン浜辺駅前','浜辺駅 東口']);
  assert.equal(pins.find(p=>p.name===exit)?.reference,'https://www.openstreetmap.org/node/4');
  assert.equal(pins.length,3);
});

test('terminal, station and hotel branch require separate, typed building matches',async()=>{
  const terminal='青海空港第2ターミナル',train=terminal+'駅',hotel='星ホテル〈北浜〉Premier',shrine='北浜神社';
  const leg=(mode,a,b)=>{const e=event('08:00','08:15',mode);e[4]=a;e[5]=b;return e};
  const places=[['h',hotel,'青海市','ホテル','','s1',hotel],['s',shrine,'青海市','神社','','s1',shrine]];
  const shape={...base,places,profiles:[],legs:[],days:[day('非公开备注',[
    leg('walk',hotel,shrine),leg('train','初駅',train),leg('visit',terminal,terminal)])]};
  const source=[geo(train,'甲県',1,[139.011111,36.12432]),geo(shrine,'甲県',2,[138.987345,35.36789],'place_of_worship')];
  const facility={type:'way',id:11,tags:{aeroway:'terminal',full_name:'青海空港第2旅客ターミナル'},center:{lon:139.012,lat:36.125}};
  const branch={type:'way',id:22,tags:{tourism:'hotel',name:'星ホテル',branch:'北浜'},center:{lon:138.986,lat:35.367}};
  const wrong=[{...branch,id:23,tags:{...branch.tags,branch:'東浜'}},
    {...facility,id:24,tags:{aeroway:'terminal',full_name:'青海空港第1旅客ターミナル'}},
    {...branch,id:30,center:{lon:139.012,lat:36.125}},
    {...facility,id:31,tags:{...facility.tags,aeroway:'aerodrome'}}];
  const batch=[];
  const check=async(d,src=source,request=shape)=>publicStops(request,[],true,japanStation,AbortSignal.timeout(4000),
    async()=>src,async value=>{
      const u=new URL(value);
      if(u.hostname!=='overpass.private.coffee')return {};
      batch.push(u.searchParams.get('data'));
      if(!d)throw Error('no network');
      return d;
    });
  const ok=await check({elements:[...wrong,branch,facility]});
  assert.deepEqual(ok.map(p=>p.name).sort(),[shrine,train,terminal,hotel].sort());
  assert.equal(ok.find(p=>p.name===hotel).reference,'https://www.openstreetmap.org/way/22');
  assert.equal(ok.find(p=>p.name===terminal).reference,'https://www.openstreetmap.org/way/11');
  assert.equal(batch.length,1);
  assert.match(batch[0],/36\.12,139\.01/);assert.match(batch[0],/35\.37,138\.99/);
  assert.doesNotMatch(batch[0],/[^\x20-\x7e]|139\.011111|35\.36789|08:00/);
  for(const data of [null,{elements:wrong},{elements:[branch,facility],remark:'timeout'},
       {elements:[branch,facility,{...branch,id:32},{...facility,id:33}]}]){
    assert.deepEqual((await check(data)).map(p=>p.name).sort(),[train,shrine].sort());
  }
  batch.length=0;
  assert.deepEqual(await check({elements:[branch,facility]},[]),[]);
  assert.equal(batch.length,0);
  const q={name:terminal,japan:true,area:'甲県'};
  assert.equal(selectPublicPoint([geo(train,'甲県',3,[139,36],'station')],q),undefined);
  assert.equal(selectPublicPoint([geo('青海空港第2旅客ターミナル','甲県',4,[139,36],'terminal')],q).matched,'青海空港第2旅客ターミナル');
  assert.equal(selectPublicPoint([geo('星ホテル〈東浜〉Premier','甲県',5,[139,36],'hotel')],{...q,name:hotel}),undefined);
  assert.equal(selectPublicPoint([geo('星ホテル北浜','甲県',6,[139,36],'hotel')],{...q,name:hotel}).matched,'星ホテル北浜');
  assert.match(outputGuide('plan','2031-01-01'),/航站楼与同名车站/);
  const keep=await publicStops(shape,[],true,japanStation,AbortSignal.timeout(3000),async()=>[],undefined,ok);
  assert.deepEqual(keep.find(p=>p.name===terminal)?.xy,[139.012,36.125]);
  const changed=structuredClone(shape);
  changed.places[0][6]='星ホテル〈東浜〉Premier';
  const next=await publicStops(changed,[],true,japanStation,AbortSignal.timeout(3000),async()=>[],undefined,ok);
  assert.equal(next.find(p=>p.id==='h'),undefined);
});

test('service-day rules compare an actual restriction with the selected day, not a backup',()=>{
 const bus=event('11:00','12:00','bus','山间巴士','周末及节假日运行，临时取消请另查。');
 bus[11]='若停运，留在车站。';
 const flagged=(start='2027-02-14')=>planAudit({...base,start,days:[day('出行',[bus])]},'去看雪')
   .some(r=>r.kind==='holiday');
 assert.ok(!flagged());
 bus[6]='周日停运。';
 assert.ok(flagged());
 assert.ok(!flagged('2027-02-13'));
 bus[6]='仅工作日运行。';
 assert.ok(flagged('2027-02-13'));
 assert.ok(!flagged('2027-02-15'));
});

test('train photography checks distinguish a station from a bridge, tomorrow and a bath',()=>{
  const audit=(title,detail,point='雪浜駅')=>{
    const photo=event('10:00','10:50','visit',title,detail);
    photo[4]=photo[5]=point;
    return planAudit({...base,days:[day('看雪',[photo])]},'拍火车').map(v=>v.kind);
  };
  assert.deepEqual(audit('温泉休息','住客泡汤。次日要拍桥梁列车，记得预约车辆。','宿'),[]);
  assert.deepEqual(audit('拍车','上行 10:17 到，10:19 发。只供站内拍车参考，不是桥梁通过时间。'),[]);
  assert.deepEqual(audit('拍站房','站前拍摄不等于桥梁拍摄。'),[]);
  assert.deepEqual(audit('站房摄影','拍站房及雪景；此段不预设拍摄列车。'),[]);
  assert.deepEqual(audit('拍车站建筑','只拍入口和站内建筑；此段不安排拍车。'),[]);
  assert.deepEqual(audit('拍火车站外观','在广场摄影。'),[]);
  assert.deepEqual(audit('拍车站内列车','找好角度。'),['stationPhoto']);
  assert.deepEqual(audit('站外短拍雪景','仅拍站房和雪景；不进站台拍车，也不以停站列车为拍摄目标。'),[]);
  assert.deepEqual(audit('站外短拍雪景','不进站台拍车，但要从站外拍进站的火车。'),['stationPhoto']);
  assert.deepEqual(audit('站房摄影','还要拍进站的火车。'),['stationPhoto']);
  assert.deepEqual(audit('车站列车摄影','列车 11:01 到站。'),['stationPhoto']);
  assert.deepEqual(audit('站内拍车','10:10 咖啡店开门，列车时间待核。'),['stationPhoto']);
  assert.deepEqual(audit('拍列车','10:07 到站。','山中桥梁机位'),['passage']);
  assert.deepEqual(audit('拍列车','上行 10:22 过桥。','山中桥梁机位'),[]);
  assert.deepEqual(audit('室内查资料与查看机位信息','确认入口安全和列车运行，此段不拍列车。','观光馆'),[]);
  assert.deepEqual(audit('查看机位信息后拍车','到场确认列车运行。','桥梁'),['passage']);
  assert.deepEqual(audit('拍桥与上行列车','上行约10:23经过雪山川铁路桥。','大桥'),[]);
  assert.deepEqual(audit('拍下行河谷列车','按旧表下行约10:32通过河谷景观段，下月待核。','河谷'),[]);
  assert.deepEqual(audit('拍桥上列车','10:20通过车站入口，下车后步行。','铁桥'),['passage']);
  assert.deepEqual(audit('拍摄大桥与列车','下行 10:04 过桥。','观景台'),['shootSetup']);
  assert.deepEqual(audit('拍摄大桥与列车','上行 10:55 过桥。','观景台'),['passage']);
  const exposed=event('10:30','14:00','visit','拍桥上列车','上行 12:45 过桥，最迟 13:40 下山。');
  exposed[4]=exposed[5]='远山桥梁机位';
  const cold=()=>planAudit({...base,days:[day('拍摄',[exposed])]},'拍火车、看雪').some(v=>v.kind==='outdoor');
  assert.ok(cold());exposed[6]+=' 暖房取暖后再上山，折返步行 45 分钟。';assert.ok(!cold());
  const again=event('11:30','12:30','visit','拍摄列车过桥','待核');
  again[5]='桥梁机位';
  assert.deepEqual(planAudit({...base,days:[day('第一天',[again]),day('重拍',[again])]},'拍火车').filter(v=>v.kind==='passage').map(v=>v.day),[1,2]);
});

test('a department store alias requires category, matching district and locality, never an in-store business',async()=>{
  const name='北野花星',alias='花星北野店';
  const shape={...base,places:[['s',name,'晴県野市','百货店','','s1',name]],profiles:[{id:'s',address:'晴県野市北野2-1-1'}],days:[],legs:[]};
  const point=(name,city,locality,type='department_store')=>{
    const r=geo(name,'晴県',55,[139,35],type);Object.assign(r.properties,{city,locality});return r;
  };
  const seen=[],run=(row)=>publicStops(shape,[],true,japanStation,AbortSignal.timeout(500),async word=>{
    seen.push(word);return word===alias?[row]:[point('商场内咖啡','野市','北野','cafe')];
  });
  const target={name,area:'晴県野市',kind:'百货店',japan:true};
  assert.equal(selectPublicPoint([point(name+'内コーヒー','野市','北野','cafe')],target),undefined);
  assert.equal(selectPublicPoint([point(name,'野市','北野','museum')],target),undefined);
  assert.equal(selectPublicPoint([point(name,'野市','北野')],target).matched,name);
  const result=await run(point(alias,'野市','北野二丁目'));
  assert.deepEqual(seen,[name,alias]);
  assert.equal(result[0]?.matched,alias);assert.equal(result[0]?.name,name);
  assert.deepEqual(await run(point(alias,'野市','北野','museum')),[]);
  assert.deepEqual(await run(point(alias,'野市','南野')),[]);
  assert.deepEqual(await run(point(alias,'明市','北野')),[]);
  assert.deepEqual(await run(point('花星北野店地下','野市','北野')),[]);
});

test('chain stores need a matching public branch record, with bounded numeric lookups and a nearby station for a station hotel',async()=>{
  const cafe='丘の珈琲店 晴浜南通り店',hotel='星空INN晴浜駅森町北口',area='青明県晴浜市';
  const shape={...base,places:[['x',cafe,area,'咖啡店','','s1',cafe],['y',hotel,area,'酒店','','s1',hotel],['t','晴浜駅',area,'车站','','s1','晴浜駅']],
    profiles:[{id:'y',address:'青明県晴浜市森町2-3-3'}],days:[],legs:[]};
  const coffee=geo('丘の珈琲店','青明県',40,[139,36],'cafe');
  const inn=geo('星空INN','青明県',51,[139.001,36.001],'hotel');
  inn.properties.city=coffee.properties.city='晴浜市';
  const rail=geo('晴浜駅','青明県',31,[139,36],'station');
  const a={type:'node',id:40,tags:{name:'丘の珈琲店',branch:'晴浜南通り店',amenity:'cafe'}};
  const b={type:'node',id:51,tags:{name:'星空INN',branch:'森町北口',tourism:'hotel'}};
  const reads=[],words=[];
  const run=(records,station=rail)=>publicStops(shape,[],true,japanStation,AbortSignal.timeout(500),async w=>{
    words.push(w);
    return w==='晴浜駅'?[station]:w==='星空INN 森町'?[inn]:w==='丘の珈琲店 晴浜'?[coffee]:[];
  },async url=>{
    if(url.includes('wikidata'))return {};
    reads.push(new URL(url).searchParams.get('data'));
    return records;
  });
  const confirmed=await run({elements:[b,a]});
  assert.equal(confirmed.length,3);
  assert.equal(confirmed.find(p=>p.id==='x').matched,'丘の珈琲店 晴浜南通り店');
  assert.equal(confirmed.find(p=>p.id==='y').reference,'https://www.openstreetmap.org/node/51');
  assert.equal(reads.length,1);
  assert.ok(reads[0].includes('node(40);node(51);'));
  assert.doesNotMatch(reads[0],/晴|宿|星|珈|森|県|2-3-3/);
  assert.ok(!words.some(x=>x.includes('2-3-3')));
  for(const result of [{elements:[a,b],remark:'timeout'},{elements:[b]},{elements:[a,a]},{elements:[{...a,tags:{...a.tags,branch:'西通り店'}},{...b,tags:{...b.tags,branch:'森町南口'}}]}]){
    assert.deepEqual((await run(result)).map(p=>p.id),['t']);
  }
  assert.deepEqual((await run({elements:[a]},geo('晴浜駅','青明県',31,[139.5,36.4],'station'))).map(p=>p.id),['t','x']);
});

test('the same large JPEG published twice is filtered within one place, without keeping a global listener',async()=>{
  let listener=null,filter;
  const sender={id:18,session:{webRequest:{onCompleted(f,l){listener=l||null;filter=f}}}};
  const photos=i=>({url:'https://example.org/album/'+i+'.JPG',page:'https://example.org/park',
    caption:i===1?'冬季积雪中的东城海岸公园':'冬季的东城海岸公园'});
  const p={id:'p',photos:[],candidates:[1,2,3,4,5].map(photos)};
  p.candidates[4].caption='东城海岸公园游客中心外观';
  const probe=links=>probePictures(sender,links,async()=>{
    assert.deepEqual(filter,{urls:['https://example.org/*'],types:['image']});
    for(const [i,[url]] of links.entries()){
      listener({url,resourceType:'image',webContentsId:i===2?98:18,statusCode:200,
        responseHeaders:{'content-type':['image/jpeg'],'content-length':[i===3?'405005':'405200']}});
    }
    return links.map(()=>true);
  });
  await checkCandidates([p],probe,new Map());
  assert.deepEqual(p.photos.map(v=>v.url),[1,3,4,5].map(i=>photos(i).url));
  assert.equal(listener,null);
  await assert.rejects(probePictures(sender,[[photos(1).url]],async()=>{throw Error('closed')}));
  assert.equal(listener,null);
});

test('a compound bath requires an exact local name, city and prefecture. Trail markers do not merge with the entrance',()=>{
  const inn='海岸温泉山の湯',area='海岸県松川市',q={japan:true,name:inn,kind:'温泉住宿',area};
  const row=geo(inn,'海岸県',7,[139,35],'public_bath');row.properties.city='松川市';
  assert.equal(selectPublicPoint([row],q)?.matched,inn);
  assert.equal(selectPublicPoint([row],{...q,area:'海岸県山川市'}),undefined);
  assert.equal(selectPublicPoint([row],{...q,name:'新'+inn}),undefined);
  const name='第一雪山橋梁ビューポイント';
  const pin=(suffix,type='viewpoint')=>geo(name+suffix,'海岸県',8,[139,35],type);
  const point={...q,name:name+'C地点',kind:'铁道摄影'};
  assert.equal(selectPublicPoint([pin('A地点')],point),undefined);
  assert.equal(selectPublicPoint([pin('C地点')],point)?.matched,point.name);
  assert.equal(selectPublicPoint([pin('C地点','bridge')],point),undefined);
  assert.equal(selectPublicPoint([pin('入口')],{...point,name:name+'入口'}),undefined);
  assert.equal(selectPublicPoint([pin('入口','trailhead')],{...point,name:name+'入口'})?.matched,name+'入口');
});

test('a single cost follow-up only sees the missing nights and never totals a floor rate or duplicates a price',async()=>{
  const q=input('plan','3天散步'),seen=[];
  const inn='海星旅館';
  const data={...base,places:[['h',inn,'北町','旅馆','看海','s1',inn]],
    profiles:[{id:'h',photos:Array.from({length:5},(_,i)=>pic(i))}],
    days:[{...day('北岸'),base:inn},{...day('南岸'),base:inn},day('返程')]};
  const out=await composeStudio(q,deps(req=>{
    seen.push(req.prompt);
    if(seen.length===1)return success(req,data);
    if(req.prompt.includes('只核查以下缺价')){
      assert.doesNotMatch(req.prompt,/3天散步/);
      assert.match(req.prompt,/d2_stay/);
      return success(req,{prices:[['d1_stay',7100,8300,'JPY','room','单人房含税参考',link],
        ['d2_stay',7600,7600,'JPY','room','单人房7600円起',link]],
        leads:[['d2_stay','单人房 7600 日元起，未给上限',link]]});
    }
    return success(req,{prices:[]});
  }));
  assert.equal(seen.filter(s=>s.includes('只核查以下缺价')).length,1);
  assert.deepEqual(out.budget.prices.map(p=>p.key),['d1_stay']);
  assert.deepEqual(out.budget.missing.map(p=>[p.key,p.lead,p.leadUrl]),[['d2_stay','单人房 7600 日元起，未给上限',link]]);
});

test('same-publisher view gallery uses the named position, matching month and credited originals only',async()=>{
  const site='https://example.org',root=site+'/guide.html',requests=[];
  const index='<title>雪川鉄橋ビューポイント案内</title><a href="https://unrelated.org/live.html">現在の状況</a>'+
    '<a href="/private.html?token=x">現在の状況</a><a href="/live.html"><span>現在の状況</span></a>';
  const guide='<h1>雪川鉄橋</h1><img alt="ビューポイントA地点からの眺め" src="/wrong.jpg">'+
    '<img alt="ビューポイントＢ地点から列車通過の画像" src="/pass.jpg">'+
    '<img alt="ビューポイントB地点へ向かう階段" src="/stairs.jpg">'+
    '<a href="/old.html">2020年1月～3月</a><a href="/winter.html">2025年1月～3月</a><a href="/summer.html">2025年7月</a>';
  const archive='<title>雪川鉄橋の眺め</title><img alt="ビューポイントB地点からの眺めの画像" src="/snow.jpg">';
  const place=['v','雪川铁桥 B 点','山川','摄影点','','s','雪川鉄橋ビューポイント B地点'];
  const data={start:'2030-02-05',sources:[['s','Guide',root]],places:[place],profiles:[{id:'v',sources:'s',photos:[],links:[]}]};
  const ops={page:async page=>{requests.push(page);return {page,html:page===root?index:page===site+'/live.html'?guide:archive}},
    picture:async url=>Buffer.from(url),commons:async()=>new Map()};
  const run=()=>gatherGalleries(data,[],AbortSignal.timeout(3000),()=>{},ops);
  const item=(await run())[0];
  assert.deepEqual(requests,[root,site+'/live.html',site+'/winter.html']);
  assert.deepEqual(item.photos.map(v=>v.url),[site+'/pass.jpg',site+'/snow.jpg']);
  assert.equal(item.photos[1].page,site+'/winter.html');
  assert.match(item.photos[0].caption,/列车驶过/);
  place[6]='北町鉄橋ビューポイント B地点';
  requests.length=0;
  assert.equal((await run())[0].photos.length,0);
  assert.deepEqual(requests,[root]);
});

test('same month photo records preserve the viewpoint, date, trailhead and publisher',async()=>{
  const {tourismArticle}=await import('./app/travel-evidence.mjs');
  for(const url of ['https://www.town.mishima.fukushima.jp/site/kankou/123.html?q=4',
     'https://www.town.mishima.fukushima.jp/elsewhere/123.html','https://example.com/site/kankou/12.html'])
    assert.equal(await tourismArticle(url,AbortSignal.abort()),undefined);
  const shape={start:'2030-02-06',sources:[['s','Guide','https://example.org/guide.html']],
    places:[['v','观景台','北县','摄影点','','s','雪川鉄橋ビューポイント B地点'],
      ['e','山脚','北县','登山口','','s','雪川鉄橋ビューポイント入口']],
    profiles:['v','e'].map(id=>({id,sources:'s',photos:[],links:[]}))};
  const guide='<h1>雪川鉄橋</h1><p>2029年1月5日</p><img alt="ビューポイントＢ地点からの眺めの画像1" src="/jan.jpg">'+
    '<p>2029年2月11日</p><img alt="ビューポイントＢ地点からの眺めの画像1" src="/feb11.jpg">'+
    '<img alt="ビューポイント入口の画像" src="/base.jpg"><img alt="ビューポイントＢ地点への階段の画像" src="/wrong.jpg">'+
    '<p>2029年2月8日</p><img alt="ビューポイントＢ地点からの眺めの画像1" style="height:400px; width:600px" src="/feb8.jpg">'+
    '<img alt="ビューポイントC地点からの眺めの画像" src="/other.jpg">';
  const [spot,trail]=await gatherGalleries(shape,[],AbortSignal.timeout(1000),()=>{},
    {page:async page=>({page,html:guide}),picture:async url=>Buffer.from(url),commons:async()=>new Map()});
  assert.deepEqual(spot.photos.map(p=>p.url.split('/').at(-1)),['feb8.jpg','feb11.jpg','jan.jpg']);
  assert.match(spot.photos[0].caption,/2029 年 2 月 8 日/);
  assert.doesNotMatch(spot.photos[0].caption,/雪景|列车/);
  assert.deepEqual(trail.photos.map(p=>p.url),['https://example.org/base.jpg']);
  assert.deepEqual(pagePhotos(undefined,shape.places[0]),[]);
});

test('retail entity categories cannot fill a gallery with public fixtures and vehicles',async()=>{
  const {subjectPhotos}=await import('./app/travel-albums.mjs');
  const shop=['x','山上百货','西口','购物','','s','山上百貨店'];
  const pic=title=>({page:'https://commons.wikimedia.org/wiki/File:'+encodeURIComponent(title)+'.jpg',
    url:'https://example.org/img.jpg',caption:'山上百货'});
  const list=['Town_Tower','山上百貨店前のトイレ','山上百貨店北口','Toilet_wall','Jrbuskanto_01','平和の日','Town_Tower_2','MY SHOP Entrance'].map(pic);
  assert.deepEqual(subjectPhotos(list,shop,['My Shop'],true),[list[0],list[2],list[7]]);
  assert.deepEqual(subjectPhotos(list,shop),[list[2]]);
  assert.equal(pictureCandidates([pic('Restroom'),pic('トイレ')]).length,0);
});

test('geocoding day baths requires the facility and the municipality, not the nearest namesake car park',async()=>{
 const facility=(city,id,kind,name='冬の湯')=>{
   const point=geo(name,'福島県',id,[138+id/100,36],kind);
   point.properties.city=city;
   return point;
 };
 const q={name:'冬の湯',area:'福岛县青葉市',kind:'日归温泉',japan:true};
 const wrong=facility('南町市',11,'public_bath'),park=facility('青葉市',12,'parking');
 const exact=facility('青葉市',13,'public_bath','旅の日帰り施設;冬の湯');
 assert.equal(selectPublicPoint([wrong,park],q),undefined);
 assert.equal(selectPublicPoint([wrong,park,exact],q)?.reference,'https://www.openstreetmap.org/node/13');
 assert.equal(selectPublicPoint([facility('青葉市',14,'public_bath','冬の湯別館')],q),undefined);
 const terms=[];
 const pins=await publicStops({area:'甲',places:[['p',q.name,q.area,q.kind,'','r',q.name]],days:[],
   profiles:[{id:'p',address:'福島県青葉市私有通り1号'}]},[],true,japanStation,AbortSignal.timeout(2000),
   async term=>{terms.push(term);return [wrong,park,exact]});
 assert.deepEqual(terms,['青葉市 冬の湯']);
 assert.equal(pins[0].reference,'https://www.openstreetmap.org/node/13');
});

test('station-front buses require a distinct nearby terminal in the named municipality',async()=>{
 const name='青葉若松バスターミナル',site='青葉若松駅';
 const row=(id,name,x,type,city='青葉若松市')=>({properties:{countrycode:'JP',osm_id:id,osm_type:'N',
   name,city,state:'雪山県',osm_value:type},geometry:{coordinates:[x,36]}});
 const terminal=row(85,'青葉バスターミナル',140.001,'bus_station');
 const run=async stops=>{
   const shape={area:'雪山県青葉若松市',profiles:[],places:[],days:[{events:[
    ['07:00','08:00','bus','前往山里',name,'山の茶屋','','','ref'],
    ['09:00','10:00','train','返程',site,'青葉中央駅','','','ref']
   ]}]};
   const pins=await publicStops(shape,[],true,japanStation,AbortSignal.timeout(1200),
     async q=>q===site?[row(24,site,140,'station')]:q===name?stops:[]);
   return pins.find(p=>p.name===name);
 };
 assert.equal((await run([terminal])).reference,'https://www.openstreetmap.org/node/85');
 assert.equal(await run([row(1,name,140.001,'bus_stop')]),undefined);
 assert.equal(await run([row(2,'青葉バスターミナル',140.35,'bus_station')]),undefined);
 assert.equal(await run([row(3,'青葉バスターミナル',140.001,'bus_station','他市')]),undefined);
 assert.equal(await run([terminal,row(4,name,140.002,'bus_station')]),undefined);
});
test('restaurant map pins need an exact, attributed business, floor, address and coordinates',async()=>{
 const {diningPoint}=await import('./app/travel-directory.mjs');
 const page='https://example.com/',name='中華料理 青葉';
 const place=['p',name,'雪山県青葉市','餐厅','','r',name],p={address:'雪山県青葉市駅前町5-25 旅ホテル3階'};
 const source=[['r',name,page]],info={'@type':'Restaurant',name,url:'https://example.com',
   address:{addressCountry:'JP',addressRegion:'雪山県',addressLocality:'青葉市',streetAddress:'青葉市駅前町5-25 旅ホテル 3階'},
   geo:{'@type':'GeoCoordinates',latitude:36,longitude:140}};
 const run=(patch={},url=page,refs=source)=>diningPoint(place,p,refs,new Map([[page,{page:url,
   html:'<script type="application/ld+json">'+JSON.stringify({...info,...patch})+'</script>'}]]));
 assert.deepEqual(run()?.xy,[140,36]);
 assert.equal(run({name:name+'別館'}),undefined);
 assert.equal(run({'@type':'Hotel'}),undefined);
 assert.equal(run({address:{...info.address,streetAddress:'駅前町5-25 旅ホテル 1階'}}),undefined);
 assert.equal(run({address:{...info.address,addressLocality:'別市'}}),undefined);
 assert.equal(run({},page+'redirect'),undefined);
 assert.equal(run({},page,[]),undefined);
 assert.equal(run({url:page+'other'}),undefined);
});


test('linked single stay plans distinguish room from adult, tax, meal, size and plan revisions',async()=>{
 const {publishedNight,checkRoomPlans}=await import('./app/travel-room-rates.mjs');
 const {readRoomPlan}=await import('./app/travel-albums.mjs');
 const page='https://hotel.travel.rakuten.co.jp/PLAN/12345/123456';
 const label='星川ホテル';
 const row={label,category:'stay',lead:'禁烟 15 平方米单人房，1 人入住，素泊每人每晚 13,200 至 14,700 日元',leadUrl:page};
 const body='<title>星川ホテル 【プラン】</title><h6 data-locate="roomType-name">青葉【禁煙】</h6>'+
   '<span data-locate="roomType-Info">15m²</span>'+
   '<span data-locate="roomType-option-meal"><strong>食事</strong> 朝食なし 夕食なし</span>'+
   '<span data-locate="roomType-option-people"><strong>人数</strong> 1人〜2人</span>'+
   '<li data-locate="roomType-chargeByPerson-1"><dt>1名利用時 <span>12,600円/人</span> (消費税込14,200&#126;15,000円/人)</dt>'+
   '<li data-locate="roomType-chargeByPerson-2"><dt>2名利用時 (消費税込7,500円/人)</dt>';
 const one=publishedNight(page,body,row);
 assert.deepEqual([one.low,one.high,one.unit],[14200,15000,'person']);
 const dated=body.replace('<h6','<h4>一般料金</h4>【期間】2029年12月25日〜2030年1月5日<h6');
 for(const day of ['2029-12-24','2030-01-06',''])assert.equal(publishedNight(page,dated,{...row,day}),undefined);
 const jan={...row,day:'2030-01-05'};
 assert.deepEqual(publishedNight(page,dated,jan),one);
 assert.equal(publishedNight(page,dated.replace('一般料金','会員限定'),jan),undefined);
 assert.equal(publishedNight(page,dated.replace('2030年','未定'),jan),undefined);
 for(const [from,to] of [['15m','16m'],['ホテル ','ホテル別館 '],['朝食なし','朝食あり'],['禁煙','喫煙'],['消費税込','税別'],['1名利用時','2名利用時']])
   assert.equal(publishedNight(page,body.replace(from,to),row),undefined);
 assert.equal(publishedNight(page,body+body,row),undefined);
 assert.equal(publishedNight(page,body,{...row,lead:'会员专用'+row.lead}),undefined);
 const room=body.replace('1人〜2人','1人').replace('roomType-chargeByPerson-1','chareByRoom').replace('1名利用時','1室利用時')
   .replace('14,200&#126;15,000円/人','13,200円/室');
 const list='https://hotel.travel.rakuten.co.jp/hotelinfo/plan/12345';
 const offer={...row,leadUrl:list,lead:'单人房，1 人入住，素泊每人每晚 13,200 日元'};
 assert.equal(publishedNight(list,room.replace('13,200','17,200'),offer),undefined);
 const rows=[{...offer},{...offer},{...row,category:'meal'},{...row,leadUrl:page+'?room=1'}],calls=[];
 await checkRoomPlans(rows,AbortSignal.timeout(400),async url=>{calls.push(url);return {page:url,html:room}});
 assert.deepEqual(calls,[list]);
 assert.deepEqual(rows.slice(0,2).map(v=>v.nightly.unit),['room','room']);
 assert.match(rows[0].lead,/每室每晚 13200/);
 const fail=[{...offer,nightly:one}];
 await checkRoomPlans(fail,AbortSignal.timeout(400),async()=>{throw Error('unavailable')});
 assert.match(fail[0].lead,/不计入试算/);
 assert.equal(fail[0].nightly,undefined);
 const request=async()=>{throw Error('unexpected request')};
 for(const link of [page+'?x=y',page+'#image',page.replace('.jp/','.jp.invalid/'),page.replace('123456','../../')])
   await assert.rejects(readRoomPlan(link,undefined,request),/链接无效/);
});

test('repeated walking days need a different stop or an explicit retry, not just a renamed photo',()=>{
  const outing=(name,reason='',time='09:45',where='雪浜駅')=>{
    const shot=event(time,'11:00','visit',name,reason);
    const bath=event('11:15','13:35','visit','泡汤与午餐','店内用餐');
    shot[4]=shot[5]=where;bath[4]=bath[5]='松原温泉';
    return day(name,[shot,bath]);
  };
  const check=(again,want='拍火车、看雪和泡汤')=>planAudit({...base,days:[day(),outing('站房摄影'),day(),again,day()]},want)
    .filter(x=>x.kind==='repeatWalk').map(x=>x.day);
  assert.deepEqual(check(outing('站外雪景构图','换个广角镜头。')),[4]);
  assert.deepEqual(check(outing('站外雪景构图','仅在前次未拍到雪景时补拍。')),[]);
  assert.deepEqual(check(outing('站外雪景构图','','09:45','山中駅')),[]);
  assert.deepEqual(check(outing('站外雪景构图','','07:00')),[]);
  assert.deepEqual(check(outing('站外雪景构图'),'每天都去站前拍火车'),[]);
  assert.deepEqual(check(outing('站外雪景构图'),'在温泉慢慢休息'),[]);
});

test('general lookout albums preserve camera labels and keep entrances distinct from viewpoints',async()=>{
  const origin='https://example.org',url=origin+'/guide.html';
  const data={sources:[['s','Guide',url]],places:[['v','雪川鉄橋ビューポイント','山川','摄影点','','s','雪川鉄橋ビューポイント']],
    profiles:[{id:'v',photos:[],links:[],sources:'s'}]};
  const html='<title>雪川鉄橋の様子</title><h3>2025年2月7日</h3>'+
    '<img alt="ビューポイントＢ地点からの眺め" src="/scene.jpg"><img alt="ビューポイントD地点の画像" src="/platform.jpg">'+
    '<img alt="ビューポイント入口の画像" src="/entry.jpg"><img alt="ビューポイントB地点からの階段" src="/stairs.jpg">'+
    '<img alt="ビューポイントＡ地点の画像" src="https://example.net/no.jpg">';
  const [x]=await gatherGalleries(data,[],AbortSignal.timeout(3000),()=>{},{page:async page=>({page,html}),
    picture:async src=>Buffer.from(src),commons:async()=>new Map()});
  assert.deepEqual(x.photos.map(p=>p.url),['scene','platform','entry'].map(k=>origin+'/'+k+'.jpg'));
  assert.match(x.photos[0].caption,/B 点.*2025 年 2 月/);
  assert.match(x.photos[2].caption,/入口/);
  assert.equal(x.photos.some(p=>p.caption.includes('列车驶过')),false);
});

test('bus area lookup uses a cited public name and city, never arbitrary event text or a road',async()=>{
  const stop=(name,id,xy,city='湖都市')=>{
    const p=geo(name,'海岸県',id,xy,'bus_stop');Object.assign(p.properties,{city,osm_key:'highway'});return p;
  };
  const shape={area:'湖都市',profiles:[],places:[],sources:[['s','市公交','https://example.org/bus']],
    days:[{events:[
      ['12:10','12:30','bus','不要传出去','湖畔前バス停','山坂バス停','私有备注','','s'],
      ['12:30','12:40','bus','非引用','東山バス停','西河バス停','','','missing']
    ]}]};
  const queries=[];
  const pins=await publicStops(shape,[],true,japanStation,AbortSignal.timeout(2000),async word=>{
    queries.push(word);
    return word.includes('湖畔')?[geo('湖畔前','海岸県',4,[139,35],'attraction'),stop('湖畔前',5,[138,35],'另一市'),
      stop('湖畔前',6,[139,35]),stop('湖畔前',7,[139.0002,35])]:
      [stop('山坂',8,[139,35]),stop('山坂',9,[138,35])];
  });
  assert.deepEqual(queries,['湖都市 湖畔前','湖都市 山坂']);
  assert.equal(pins.length,1);
  assert.ok(pins[0].busArea);
  assert.equal(pins[0].name,'湖畔前バス停');
  assert.equal(pins[0].reference,'https://www.openstreetmap.org/node/6');
});

test('ground access is not a placeholder visit, and checking in is not a flight',()=>{
 const intake=event('10:00','11:00','visit','入境与取行李');
 const transfer=['11:00','12:30','visit','机场至旅馆','入境机场待定','海滨旅馆','路线待查'];
 const back=['10:00','11:10','visit','前往机场','海滨旅馆','出发机场待定','航班待查'];
 const check=(events,request='去海边')=>planAudit({...base,days:events.map(items=>day('出行',items))},request)
   .filter(v=>v.kind==='airportAccess').map(v=>v.day);
 assert.deepEqual(check([[intake,transfer],[back]]),[1,2]);
 assert.deepEqual(check([[intake,transfer]],'不用安排机场交通'),[]);
 assert.deepEqual(check([[intake,['11:00','11:45','train','快线','西机场站','东站']]]),[]);
 assert.deepEqual(check([[['08:00','10:00','visit','值机与出境','国际机场','国际机场']]]),[]);
});

test('restaurant album excludes foreign namesakes before filling slots or sending confirmations',async()=>{
  const {namedPhoto,subjectPhotos}=await import('./app/travel-albums.mjs');
  const {separateAlbums}=await import('./app/travel-gallery.mjs');
  const venue=['q','Rivers','北市','咖啡店・午餐','','s1','喫茶リバーズ'];
  const files=['Rivers_County_Water_Tower','Rivers_County_Line','Rivers_Family','Rivers_Interstate_37','Rivers_Cafe_in_California','喫茶リバーズのサンドイッチ'];
  const pics=files.map((t,i)=>({url:'https://thumb.wikimedia.org/wikipedia/commons/'+i+'.jpg',
    page:'https://commons.wikimedia.org/wiki/File:'+encodeURIComponent(t)+'.jpg',caption:'Rivers'}));
  const file=i=>({title:'File:'+files[i]+'.jpg',imageinfo:[{width:800,height:600,thumburl:pics[i].url,descriptionurl:pics[i].page,extmetadata:{Artist:{value:'A'},LicenseShortName:{value:'CC0'}}}]});
  assert.equal(namedPhoto(file(0),venue,['Rivers']),undefined);
  assert.equal(namedPhoto(file(2),venue,['Rivers']),undefined);
  assert.equal(namedPhoto(file(4),venue,['Rivers']),undefined);
  assert.ok(namedPhoto(file(5),venue,['喫茶リバーズ']));
  const town={url:'https://sample.org/food.jpg',page:'https://sample.org/rivers',caption:'咖啡和点心'};
  assert.deepEqual(subjectPhotos([...pics,town],venue),[pics[5],town]);
  const shape={places:[venue],profiles:[{id:'q',photos:[...pics,town]}]};
  separateAlbums(shape);
  assert.deepEqual(shape.profiles[0].photos,[pics[5],town]);
  const station=['q','駅','北市','车站'];
  assert.deepEqual(subjectPhotos(['旧駅舎','駅前の代行バス'].map(t=>({...pics[1],page:'https://commons.wikimedia.org/wiki/File:'+t+'.jpg'})),station),[]);
});

test('an exact name never relocates a lunch to a different prefecture or to a non-restaurant',()=>{
  const q={japan:true,area:'北海市 北海県北海市海岸町32',name:'コーナー',kind:'餐饮・候车休息'};
  const hit=geo(q.name,'南海県',1,[137,39],'restaurant');
  hit.properties.city='北海市';
  assert.equal(selectPublicPoint([hit],q),undefined);
  hit.properties.state='北海県'; hit.properties.city='沿岸区';
  assert.equal(selectPublicPoint([hit],q),undefined);
  hit.properties.city='北海市';hit.properties.osm_value='school';
  assert.equal(selectPublicPoint([hit],q),undefined);
  hit.properties.osm_value='cafe';
  assert.equal(selectPublicPoint([hit],q)?.matched,q.name);
});
test('unprofiled train changes retain a bounded public lookup even when all 24 cards are used',async()=>{
  const transfer=event('08:00','09:30','train');transfer[4]='北山駅';transfer[5]='東沢駅';transfer[8]='';
  const places=Array.from({length:24},(_,i)=>['p'+i,'史跡'+i,'東山県','公園','','s1','史跡'+i]);
  const query=[];
  await publicStops({area:'東山県',places,profiles:[],days:[{events:[transfer]}],legs:[]},[],true,japanStation,
    new AbortController().signal,async(name,rail)=>{if(rail)query.push(name);return []});
  assert.deepEqual(query,['北山駅','東沢駅']);
});

test('a temporary discovery reaches the adapter without a durable note binding',async()=>{
  const requests=[];
  await composeStudio({...input('ideas','古镇怎么玩'),revision:1,discovery:true,dialogue:true},deps(async req=>{
    requests.push(req);
    return success(req,{area:'古镇',picks:[['夜市','散步','古镇','市集','Night Market']]});
  },{trip:true}));
  assert.ok(requests.length);
  assert.ok(requests.every(row=>row.noteThread.temporary===true));
});

test('More sends the user request once and leaves research, card count and order to the same Agent',async()=>{
  const q={...input('ideas','再推荐一些没看过的地点。'),dialogue:true,context:'私人快照：早期兴趣与当次收藏',
    expandIdeas:{seen:[['水岸寺','海湾','Wat River']]}};
  const requests=[],events=[];
  const result=await composeStudio(q,deps(async req=>{
    requests.push(req);
    return success(req,{area:'海湾',picks:[['夜市','散步','海湾','市集','Night Market']]});
  },{trip:true,projectMemory:'本项目的已确认约束',progress:e=>events.push(e),
    evidence:async()=>{throw Error('意外发起地点核验')},photos:async()=>{throw Error('意外发起相册补查')}}));
  assert.equal(requests.length,1);
  assert.equal(requests[0].noteThread.channel,'travel-dialogue');
  assert.match(requests[0].prompt,/私人快照/);
  assert.match(requests[0].prompt,/本项目的已确认约束/);
  assert.ok(requests[0].prompt.includes(q.question));
  assert.doesNotMatch(requests[0].prompt,/独立候选组|只返回候选/);
  assert.equal(result.stats.length,1);
  assert.equal(result.requestId,q.requestId);
  assert.deepEqual(result.shape.places.map(row=>row[1]),['夜市']);
  assert.equal(events.some(e=>e.stage==='checking'||e.stage==='photos'),false);
});

test('More cannot recycle a superseded trip or save results arriving after cancellation',async()=>{
  for(const scenario of ['cancel','changed']){
    const started=Promise.withResolvers(),gate=Promise.withResolvers(),controller=new AbortController();
    let current=true,count=0,previews=0;
    const run=composeStudio({...input('ideas'),dialogue:true,expandIdeas:{seen:[]}},deps(async req=>{
      if(++count===1)started.resolve();
      await gate.promise;
      return success(req,{picks:[['海岸集市','散步','南城','市集','Market']]});
    },{trip:true,signal:controller.signal,current:()=>current,progress:e=>{if(e.preview)previews++}}));
    await started.promise;
    if(scenario==='cancel')controller.abort();else current=false;
    gate.resolve();
    await assert.rejects(run);
    assert.equal(count,1);
    assert.equal(previews,0);
  }
});

test('project memory is bounded to the current subproject and confirmed knowledge',async()=>{
  const {travelMemoryPacket}=await import('./app/note-project-research.mjs');
  const scope={project:'trip-a',sub:'first'};
  const discussion={id:'trip-a',ledger:{project:{id:'trip-a',name:'海湾行程',workspace:'/private/omit'},
    subprojects:[{id:'first',name:'出行安排'}],
    tasks:[{key:'a',title:'预留车程',subproject:{id:'first'}},{key:'b',title:'其他活动',subproject:{id:'else'}}],
    notebook:{quotes:[{text:'适合清早',noteId:'shared'}],chat:[{text:'本地私聊'}],savedFlights:[{text:'其他航班'}]},
    lessons:['candidate','confirmed','withdrawn'].map((status,i)=>({noteId:String(i),projectId:'trip-a',status,
      source:{taskKey:'a'},action:'经验'+i}))},
    blackboard:{tasks:[{key:'a',next:'查看行程'},{key:'b',next:'其他进展'}],confirmedDecisions:[{taskKey:'a',text:'只住一处'}]}};
  const packet=travelMemoryPacket(discussion,scope,'note-a');
  for(const allowed of ['海湾行程','预留车程','查看行程','经验1','适合清早','只住一处'])assert.ok(packet.includes(allowed));
  assert.doesNotMatch(packet,/其他|私聊|private|经验0|经验2/);
  assert.throws(()=>travelMemoryPacket(discussion,{project:'else'},'note-a'));
  assert.throws(()=>travelMemoryPacket(discussion,{...scope,sub:'b'},'note-a'));
});

test('temple honorifics preserve the place identity, unlike another branch or town',()=>{
  assert.equal(sameGallerySubject('Wat Arun Ratchawararam Ratchawaramahawihan','Wat Arun','曼谷'),true);
  assert.equal(sameGallerySubject('Wat Arun Ratchawararam Riverside','Wat Arun','曼谷'),false);
  assert.equal(sameGallerySubject('Wat Arun Hotel','Wat Arun','曼谷'),false);
  assert.equal(sameGallerySubject('Wat Arun Ratchawararam','Wat Pho','曼谷'),false);
});

test('an existing trip can classify an edit in one call without inheriting a research or write contract',async()=>{
  const route={route:'consult',operation:{kind:'adjust',day:1,target:'水岸花园',shift:20}};
  const q={...input('ideas','把第一天水岸花园推迟20分钟'),interpret:{scope:'trip',itinerary:true},context:'第一天 09:00 水岸花园'};
  const calls=[];
  const alone=deps(req=>{calls.push(req);return success(req,route)},
    {trip:true,evidence:assert.fail,photos:assert.fail,lookup:assert.fail});
  const reply=await composeStudio(q,alone);
  assert.equal(calls.length,1);
  assert.match(calls[0].prompt,/操作与查证/);
  assert.doesNotMatch(calls[0].prompt,/不同角度|温泉|换乘方案|多角度|5 至 8 张/);
  assert.deepEqual(reply.operation,route.operation);
  assert.equal(reply.raw,JSON.stringify(route));
  assert.equal(reply.requestId,q.requestId);
  for(const replacement of [{route:'plan'}, {operation:{...route.operation,id:'untrusted'}},
    {operation:{...route.operation,day:0}},{operation:{...route.operation,start:'09:10'}},
    {operation:{kind:'option',index:1,source:'other'}},{operation:{...route.operation,date:'2031-02-29'}}]){
    await assert.rejects(composeStudio(q,deps(req=>success(req,{...route,...replacement}),{trip:true})),/回答方式/);
  }
  await assert.rejects(composeStudio({...q,interpret:{scope:'trip'}},alone),/回答方式/);
  await assert.rejects(composeStudio({...input(),operation:route.operation},alone),/旅行操作/);
});

test('day advice, a chosen option, external facts, transport and galleries keep distinct output and downstream work',async()=>{
  for(const kind of ['review','option','facts','transport']){
    const query={...input('consult','按当前第一天核对'),operation:{kind,day:1,...kind==='option'&&{source:'source',index:0}},context:'#1 09:00 园区'};
    const calls=[],updates=[],alternative={day:1,title:'上午出发',changes:[{row:1,start:'10:00',end:'11:00'}]};
    const config=deps((req,emit)=>{
      calls.push(req);emit({stage:'responding',commentary:'正在核对第一天'});
      emit({text:'{"answer":"查看第一天","sources":[["s1","官网","https://example.org/park"]]'});
      return success(req,{...base,alternatives:[alternative],places:[['p1','其他地点']],profiles:[{}],
        legs:[event('10:20','10:50','bus','海湾巴士')],document:'不能自动改正文'});
    },{trip:true,progress:e=>updates.push(e),projectMemory:'不相关的其他任务',readAlternatives:a=>a,
      evidence:assert.fail,photos:assert.fail,lookup:assert.fail,locate:assert.fail,shuttles:assert.fail});
    const r=await composeStudio(query,config);
    assert.equal(calls.length,1);
    assert.ok(updates.some(v=>v.update==='正在核对第一天'));
    assert.match(calls[0].prompt,/水?园区/);
    assert.doesNotMatch(calls[0].prompt,/不相关的其他任务|温泉|查找每个具体地点|多角度|实景图|albums|profiles/);
    assert.equal(calls[0].noteThread.channel,'travel-consult');
    assert.equal(r.shape.days.length+r.shape.profiles.length+r.shape.places.length,0);
    assert.equal(r.shape.document,'');
    assert.equal(r.shape.legs.length,kind==='transport'?1:0);
    assert.deepEqual(r.alternatives,[alternative]);
    if(kind==='review'||kind==='option'){
      assert.equal(r.shape.sources.length,0);
      assert.ok(!updates.some(e=>e.sources?.length));
      assert.doesNotMatch(calls[0].prompt,/查找|运营方|实际查|亲自核对|搜索/);
    }else assert.equal(r.shape.sources.length,1);
    for(const invalid of [{mode:'plan'},{channel:'travel'},{direct:true},{pictures:[]},{workspace:{}},{work:{}}]){
      await assert.rejects(composeStudio({...query,...invalid},config),/旅行操作/);
    }
    assert.equal(calls.length,1);
  }
  assert.doesNotMatch(outputGuide('consult','2031-06-01','检查时间'),/查找每个具体地点/);
  assert.match(outputGuide('consult','2031-06-01','补查', {kind:'photos'}),/查找每个具体地点/);
  const facts=await composeStudio({...input('consult','查开放时间与费用'),operation:{kind:'facts',placeOnly:true}},
    deps(req=>{
      assert.doesNotMatch(req.prompt,/实景|相册|照片|alternatives|班次比价/);
      return success(req,{...base,alternatives:[{}]});
    },{trip:true,evidence:assert.fail,photos:assert.fail,lookup:assert.fail,readAlternatives:assert.fail}));
  assert.equal(facts.alternatives,undefined);
  assert.ok(facts.shape.sources.length);
});

test('the originating calendar note outranks other appointments and never sends sibling, private or direct context',async()=>{
  const {studioWritingMemory,travelMemoryPacket}=await import('./app/note-project-research.mjs');
  const q=input('note','结合这个项目的安排，下一步核对什么？');
  const owner={project:'fair',sub:'east'},subproject={id:owner.sub,name:'东区'};
  const appointment={noteId:q.noteId,todoId:'proof',association:{projectId:'fair',subprojectId:'east'},sub:'east',
    title:'核对展架样稿',scheduledAt:'2031-04-09T16:00:00.000Z',scheduled:'2031-04-09 全天',dayEnd:true,done:false};
  const project={id:'fair',ledger:{project:{id:'fair',name:'春季展览',timeZone:'Asia/Shanghai'},subprojects:[subproject],
    tasks:[{key:'real',subproject}],appointments:[
      ...Array.from({length:13},(_,i)=>({...appointment,noteId:'other',todoId:'other-'+i,title:'另一日程'+i})),
      {...appointment,title:'不可见的西区事项',sub:'west'},
      {...appointment,title:'已移除任务',association:{projectId:'fair',taskId:'missing'}},
      {...appointment,title:'其他项目事项',association:{projectId:'different'}},
      appointment,
    ]},blackboard:{tasks:[]}};
  const sent=[];
  for(const direct of [false,true]){
    const reply=await composeStudio({...q,direct},deps(req=>{
      sent.push(req);
      return success(req,direct?'仅原话答复':{answer:'对照预约时间核对。'});
    },{scopedWriting:!direct,projectMemory:direct?assert.fail:async()=>studioWritingMemory(project,owner,q.noteId)}));
    assert.equal(reply.requestId,q.requestId);
  }
  assert.equal(sent.length,2);
  const {prompt,noteThread}=sent[0];
  assert.equal(noteThread.scopedWriting,true);
  assert.match(prompt,/关联日程.*本篇日程.*核对展架样稿.*2031-04-09 全天.*proof/);
  assert.ok(prompt.indexOf('核对展架样稿')<prompt.indexOf('另一日程'));
  assert.match(prompt,/未列出的日程数":2/);
  assert.doesNotMatch(prompt,/西区事项|已移除任务|其他项目事项|2031-04-10/);
  assert.doesNotMatch(sent[1].prompt,/春季展览|核对展架样稿|另一日程/);
  assert.doesNotMatch(travelMemoryPacket(project,owner,q.noteId),/核对展架样稿|另一日程/);
});

test('saved acceptance details outrank prior drafts in both document and structured writing',async()=>{
  const {studioWritingMemory}=await import('./app/note-project-research.mjs');
  const subproject={id:'east'},owner={project:'fair',sub:'east'};
  const project={id:'fair',ledger:{project:{id:'fair'},subprojects:[subproject],
    tasks:[{key:'t',subproject},{key:'other',subproject}]},blackboard:{tasks:[]},
    writingTasks:{t:{matched:true,requirements:{cards:[{detail:'主题是智能制造。\n2. 一共六块屏幕：保留原展项。'}]},
      answer:'建议分四块屏幕。',confirmed:true},other:{requirements:{cards:[{detail:'一共两块屏幕。'}]}}}};
  const first='通过四块屏幕讲清楚故事。',fixed='共 6 块屏幕，保留原展项。';
  const run=async({structured=false,question='按验收说明撰写工作汇报',drafts=[first,fixed],direct=false}={})=>{
    const calls=[],events=[];
    const q={...input(direct||structured?'note':'write',question),...structured&&{work:{action:'briefing'}},...direct&&{direct:true}};
    const reply=await composeStudio(q,deps(async req=>{
      const text=drafts[calls.length];
      calls.push(req);
      if(text instanceof Error)throw text;
      return success(req,direct?text:{answer:'这是新稿。',...structured?{blocks:[{type:'h',title:'布展'},{type:'p',text}]}:{document:text}});
    },{scopedWriting:!direct,projectMemory:direct?assert.fail:async()=>studioWritingMemory(project,owner,q.noteId),
      progress:e=>events.push(e),parseWorkAnswer:v=>({...v,links:[],updates:[],used:[]})}));
    return {reply,calls,events};
  };
  for(const structured of [false,true]){
    const {reply,calls,events}=await run({structured});
    assert.equal(calls.length,2);
    assert.ok(events.some(e=>e.stage==='rechecking'));
    assert.equal(reply.stats.length,2);
    for(const req of calls)assert.match(req.prompt,/当前任务要求.*六块屏幕.*任务材料.*四块屏幕/);
    assert.match(calls[1].prompt,/验收说明写的是“六块屏幕”，稿件写成了“四块屏幕”/);
    assert.equal(structured?reply.work.blocks[1].text:reply.shape.document,fixed);
    for(const failed of [first,'保留原来的安排。',Error('disconnected')]){
      const result=await run({structured,drafts:[first,failed]});
      assert.equal(result.calls.length,2);
      assert.match(result.reply.shape.answer,/六块屏幕.*四块屏幕.*原文已保留/);
      assert.equal(result.reply.shape.document,'');
      if(structured)assert.match(result.reply.work.issue,/原文已保留/);
    }
  }
  for(const draft of [fixed,'第四块屏幕。','其中四块屏幕。','三至四块屏幕。','原计划四块屏幕。','共四台样机。','其中使用四块屏幕。']){
    assert.equal((await run({drafts:[draft]})).calls.length,1,draft);
  }
  assert.equal((await run({question:'这一次改用四块屏幕。'})).reply.shape.document,first);
  assert.equal((await run({direct:true})).reply.shape.answer,first);
  project.writingTasks.other.matched=true;
  assert.equal((await run()).calls.length,1,'two equally relevant tasks do not establish a total');
  project.writingTasks.t.linked=true;
  assert.equal((await run()).calls.length,2,'an explicit link wins over a generic match');
});

test('confirmed writing sends one scoped copy request for the complete edition',async()=>{
  const {studioMemoryPacket}=await import('./app/note-project-research.mjs');
  const owner={project:'show',sub:'primary'};
  const discussion={id:'show',ledger:{project:{id:'show',name:'下一届',workspace:'/local-only'},
    subprojects:[{id:'primary',name:'公开演示'},{id:'other',name:'未选'}],
    tasks:[{key:'1',title:'核实发布时间',subproject:{id:'primary'},deadline:'2032-09-15 10:30',
      schedule:[{date:'2032-09-15',start:'10:15',reminder:true,minutes:15}]},
      {key:'2',title:'别组任务',subproject:{id:'other'},schedule:[{date:'2032-09-16',start:'07:46'}]}],
    notebook:{quotes:[],chat:[{status:'answered',question:'问预算',answer:'还未确认'},{status:'pending',answer:'暂存答复'}],
      conversations:[{request:'按三批推进',suggestion:'可以考虑合并',review:true},{sub:'other',request:'跨组讨论'}],
      deliverables:[{sub:'primary',goal:'确定开放节奏',format:'html',archived:{revision:1}},{sub:'other',goal:'另一份材料'}]}},
    blackboard:{tasks:[],confirmedDecisions:[{text:'保留三批'},{taskKey:'2',text:'别组决定'}]}};
  const busy=structuredClone(discussion);
  discussion.writingTasks={'1':{linked:true,answer:'原建议只安排四块屏幕。',confirmed:true,
    requirements:{cards:[{original:'按计划布展',summary:'展示安排',detail:'六块屏幕展示 Token Factory，2 月 12 日发车前完成配置。',tags:['布展']}],
      plan:'一段话，限一分钟'}},'2':{requirements:{cards:[{detail:'别组验收细节'}]}}};
  const featured='列出后续待核实的问题，费用由谁最终批准？';
  busy.writingTasks={'1':{matched:true,answer:featured},'2':{matched:true,answer:'别组内容'}};
  for(let n=0;n<25;n++){
    const key='other-'+n;
    busy.ledger.tasks.unshift({key,subproject:{id:'primary'},title:'其他任务'});
    busy.writingTasks[key]={answer:'备选内容'.repeat(60)};
  }
  const scoped=studioMemoryPacket(busy,owner,'report');
  assert.ok(scoped.includes(featured));
  assert.doesNotMatch(scoped,/别组内容/);
  const memory=studioMemoryPacket(discussion,owner,'report');
  for(const expected of ['按三批推进','未确认建议','待核对','确定开放节奏','保留三批','问预算','核实发布时间','2032-09-15 10:30','"提醒":"10:15"','"预留分钟":15'])assert.ok(memory.includes(expected),expected);
  assert.doesNotMatch(memory,/local-only|别组|跨组|暂存答复|另一份材料|07:46/);
  assert.throws(()=>studioMemoryPacket(discussion,{project:'detached'},'report'));
  for(const action of ['briefing','management','study']){
    const request={...input('note','帮我写一份进展汇报 HTML'),work:{action,...action==='study'&&{studyPhase:'write'}},context:'五分钟，先说明当前卡点'};
    const data={answer:'有一处尚待确认。',blocks:[{type:'h',title:'演示排期'},{type:'p',text:'发布日期待确认。'}]};
    if(action==='study')data.blocks.push({type:'illustration',title:'示意图'});
    const calls=[],events=[];
    const answer=await composeStudio(request,deps(async(req,tick)=>{
      calls.push(req);
      tick({text:JSON.stringify(data)});tick({text:JSON.stringify(data)});
      return success(req,data);
    },{progress:e=>events.push(e),scopedWriting:true,projectMemory:memory,
      parseWorkAnswer:v=>({...v,links:[],updates:[],used:[]})}));
    assert.equal(calls.length,1);
    assert.equal(calls[0].noteThread.scopedWriting,true);
    assert.match(calls[0].prompt,/当前任务要求.*六块屏幕展示 Token Factory.*发车前完成配置.*一段话，限一分钟.*已确认回复非验收.*四块屏幕/);
    assert.match(calls[0].prompt,/不能覆盖用户要求/);
    assert.doesNotMatch(calls[0].prompt,/别组验收细节/);
    for(const expected of [request.question,'五分钟','保留三批','无需另写页面源码'])assert.ok(calls[0].prompt.includes(expected),expected);
    assert.equal(events.filter(e=>e.outline?.[0]==='演示排期').length,1);
    assert.equal(events.some(e=>e.stage==='rechecking'),false);
    assert.equal(answer.work.issue,undefined);
    assert.equal(answer.work.blocks.length,action==='study'?3:2);
  }
});

test('repairing a saved recommendation requests one cover by identity, never a full album, and respects stop',async()=>{
  const {noteId,requestId:turnId,revision}=input('ideas');
  const request={requestId:randomUUID(),turnId,noteId,placeId:'v1',coverOnly:true};
  const shape=readTravelReceipt({...base,places:[place,['v2','海湾公园']],profiles:[{id:'v1'},{id:'v2',photos:[pic(3)]}]});
  const result={mode:'ideas',shape,requestId:turnId,revision,noteId,sourceIds:[noteId+'@'+revision]};
  const turn={id:turnId,mode:'ideas',result};
  const opts={signal:new AbortController().signal,readNote:()=>({id:noteId,studio:{turns:[turn]}}),
    collect:()=>assert.fail('unexpected full album'),probe:()=>assert.fail('unexpected full album probe'),
    lookup:()=>assert.fail('unexpected album lookup'),
    cover:async (subset,media,signal,progress,{known})=>{
      assert.deepEqual(subset.places.map(row=>row[0]),['v1']);
      assert.equal(known.length,1);
      return [{id:'v1',photos:[pic(3),pic(2),pic(4)]}];
    }};
  const reply=await loadIdeaAlbum(request,opts);
  assert.deepEqual(reply.photos,[pic(2)]);
  assert.equal(shape.profiles[0].photos.length,0);
  await assert.rejects(loadIdeaAlbum(request,{...opts,cover:async()=>{turn.stopped=true;return []}}),/移除/);
  await assert.rejects(loadIdeaAlbum(request,opts),/移除/);
});

test('saved public visits can borrow a preview only, bound to their own published page and current identity',async()=>{
  for(const mode of ['plan','explore','consult']){
    const {noteId,requestId:turnId,revision}=input(mode);
    const request={requestId:randomUUID(),turnId,noteId,placeId:'v1',coverOnly:true};
    const row=['v1','河畔夜市','海湾','夜市','','s1','Riverside Night Market'];
    const shape=readTravelReceipt({...base,places:[row],profiles:[{id:'v1'}],
      sources:[...base.sources,['s2','他处','https://example.org/another']]});
    const result={mode,shape,requestId:turnId,revision,noteId,sourceIds:[noteId+'@'+revision]};
    const turn={id:turnId,mode,result};
    const note={id:noteId,studio:{kind:'travel',activePlanId:turnId,turns:[turn]}};
    const before=structuredClone(note);
    let calls=0;
    const opts={signal:AbortSignal.timeout(2000),readNote:()=>note,
      searchCovers:async(place,signal,known,verify,sources)=>{
        calls++;
        assert.deepEqual(sources,[link]);
        return verify([pic(1)],signal);
      },probe:async()=>[true],collect:()=>assert.fail('unexpected gallery'),cover:()=>assert.fail('unexpected fallback')};
    const reply=await loadIdeaAlbum(request,opts);
    assert.equal(reply.previewOnly,true);
    assert.deepEqual(reply.photos,[pic(1)]);
    assert.deepEqual(note,before);
    await assert.rejects(loadIdeaAlbum({...request,coverOnly:false},opts),/移除/);
    await assert.rejects(loadIdeaAlbum(request,{...opts,probe:async()=>{shape.sources[0][2]=link+'/changed';return [true]}}),/移除/);
    shape.places[0][1]='我的住处';
    await assert.rejects(loadIdeaAlbum(request,opts),/移除/);
    assert.equal(calls,2);
  }
});
test('a browser cover uses the first decodable publisher and never waits for a stalled sibling or a full album',async()=>{
  const {noteId,requestId:turnId,revision}=input('ideas');
  const request={requestId:randomUUID(),turnId,noteId,placeId:'v1',coverOnly:true};
  const shape=readTravelReceipt({...base,places:[place],profiles:[{id:'v1'}]});
  const result={mode:'ideas',shape,requestId:turnId,revision,noteId,sourceIds:[noteId+'@'+revision]};
  const turn={id:turnId,mode:'ideas',candidates:result};
  const images=[1,2,3,4].map(i=>({...pic(i),credit:'host'+i}));
  const probes=[];
  const options={
    signal:AbortSignal.timeout(2500),readNote:()=>({id:noteId,studio:{turns:[turn]}}),
    searchCovers:async(row,signal,known,verify)=>{
      assert.equal(row[0],place[0]);
      return verify(images,signal);
    },
    probe:async ([[src]])=>{
      probes.push(src);
      if(src===images[0].url)return new Promise(()=>{});
      return [src===images[2].url];
    },
    collect:()=>assert.fail('unexpected full album'),cover:()=>assert.fail('unexpected fallback'),
  };
  assert.deepEqual((await loadIdeaAlbum(request,options)).photos,[images[2]]);
  assert.deepEqual(probes,images.slice(0,3).map(p=>p.url));
  await assert.rejects(loadIdeaAlbum(request,{...options,probe:async()=>{
    turn.candidates={...result,revision:revision+1,sourceIds:[noteId+'@'+(revision+1)]};
    return [true];
  }}),/移除/);
});

test('trip material recognition only receives a reviewed excerpt and a single optional image',async()=>{
  const data='data:image/png;base64,iVBORw0KGgo=';
  const q={...input('ideas','提取选段中的地点'),recognizeOriginal:true,context:'节选，钟楼码头可以看船',pictures:[data]};
  const calls=[];
  const options=deps(req=>{
    calls.push(req);
    return success(req,calls.length===1?{picks:[['钟楼码头','看船','港区','码头','Clock Pier']],area:'港区',answer:'看船'}:{profiles:[]});
  },{trip:true,projectMemory:'private memory'});
  const result=await composeStudio(q,options);
  assert.match(calls[0].prompt,/钟楼码头可以看船/);
  assert.match(calls[0].prompt,/无从确认时返回空/);
  assert.doesNotMatch(calls[0].prompt,/private memory/);
  assert.equal(calls[0].noteImages?.length,1);
  assert.ok(!calls.slice(1).some(req=>req.noteImages?.length||req.prompt.includes('钟楼码头可以看船')));
  assert.equal(result.shape.places[0][1],'钟楼码头');
  assert.equal(result.shape.days.length,0);
  await assert.rejects(composeStudio({...q,mode:'plan'},options),/素材/);
  await assert.rejects(composeStudio({...q,pictures:[data,data]},options),/读图/);
});

test('trip map albums query a public name, without address or private notes, and recheck identity',async()=>{
  const noteId=randomUUID(),turnId='map:'+randomUUID();
  const request={requestId:randomUUID(),turnId,noteId,placeId:'m001',coverOnly:true};
  const p={turn:turnId,key:turnId,name:'海湾古寺',local:'海湾古寺',point:{label:'海湾古寺'},region:'港区',
    profile:{id:'m001',photos:[],address:'私人地址'},added:{lookup:true}};
  const note={id:noteId,body:'私人安排',studio:{kind:'travel',userPlaces:[p],turns:[]}};
  const opts={readNote:()=>note,signal:AbortSignal.timeout(3000),searchCovers:async(row,signal,known,verify,sources)=>{
    assert.doesNotMatch(JSON.stringify(row),/私人/);assert.equal(row[1],p.name);assert.deepEqual(sources,[]);
    return verify([pic(2)],signal);
  },probe:async()=>[true],cover:assert.fail};
  assert.deepEqual((await loadIdeaAlbum(request,opts)).photos,[pic(2)]);
  await assert.rejects(loadIdeaAlbum(request,{...opts,probe:async()=>{p.added.hidden=true;return [true]}}),/移除/);
  p.added.hidden=false;p.point.personalPin=true;
  await assert.rejects(loadIdeaAlbum(request,opts),/移除/);
});

test('note signals carry no raw events and a preview never becomes a receipt',async()=>{
 const events=[],calls=[];
 const request={...input('note','核实开场白'),work:{action:'review'}};
 const data={answer:'改成主动语态。',changes:[{index:1,text:'我们开始联调。'}]};
 const answer=await composeStudio(request,deps(async(req,tick)=>{
   calls.push(req);
   tick({stage:'restoring',detail:'not-public'});
   tick({stage:'accepted',sentPrompt:'in-memory preview'});
   tick({stage:'accepted'});
   tick({stage:'reconnecting',issue:'network',detail:'not-public'});
   tick({stage:'reconnecting',transport:'https'});
   tick({stage:'responding',commentary:'not-public'});
   tick({stage:'responding',text:'{"changes":[{"index":1,"text":"第一版'});
   tick({stage:'responding',text:'{"changes":[{"index":1,"text":"第一版'});
   tick({stage:'responding',text:JSON.stringify(data)});
   return success(req,data);
 },{progress:e=>events.push(e),scopedWriting:true,
   parseWorkAnswer:v=>({...v,links:[],blocks:[],updates:[],used:[]})}));
 assert.equal(calls.length,1);
 assert.equal(calls[0].noteThread.inApp,true);
 assert.deepEqual(events.filter(e=>e.source).map(e=>e.source),['restoring','accepted','reconnecting','https','responding','output']);
 assert.equal(events.filter(e=>e.sent).length,1);
 assert.doesNotMatch(JSON.stringify(events),/not-public/);
 assert.equal(events.filter(e=>e.excerpt?.text==='第一版').length,1);
 assert.equal(answer.work.changes[0].text,data.changes[0].text);
 assert.doesNotMatch(JSON.stringify(answer),/第一版|in-memory preview|not-public/);
});

test('note paste attaches only the admitted originals in order, without mixing other turns, note images or trip timetables',async()=>{
  const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+y4eUAAAAASUVORK5CYII=','base64');
  const data='data:image/png;base64,'+bytes.toString('base64');
  for(const extra of [{direct:true},{},{work:{action:'talk'}}]){
    const q={...input('note','请核对这两张图'),...extra,imageIds:['b','a']};
    const turn={id:q.requestId,question:q.question,mode:'note',direct:q.direct,media:{imageIds:q.imageIds}};
    const note={id:q.noteId,revision:q.revision,studio:{turns:[turn]},
      attachments:['a','b','unrelated'].map(id=>({id,name:id+'.png',size:bytes.length,type:'image/png'}))};
    const reads=[],sent=[];
    const env=deps(req=>{sent.push(req);return success(req,{answer:'已核对'})},{
      readLibrary:()=>({notes:[note]}),readAttachment:async id=>{reads.push(id);return bytes},
      parseWorkAnswer:()=>({answer:'已核对',blocks:[],links:[],used:[]})
    });
    await composeStudio(q,env);
    assert.deepEqual(reads,['b','a']);assert.equal(sent.length,1);assert.deepEqual(sent[0].noteImages,[data,data]);
    if(q.direct)assert.equal(sent[0].prompt,q.question);
    for(const change of [{revision:q.revision+1},{requestId:randomUUID()},{question:'另一个问题'},
      {imageIds:['unrelated']},{imageIds:['a','a']},{imageIds:['a','b']},{imageIds:[]}]){
      await assert.rejects(composeStudio({...q,...change},env),/图片或对话/);
    }
    await assert.rejects(composeStudio(q,{...env,connection:{...connection,tool:'other'}}),/Codex/);
    await assert.rejects(composeStudio(q,{...env,readAttachment:async()=>Buffer.from('changed')}),/不一致/);
    turn.stopped=true;
    await assert.rejects(composeStudio(q,env),/图片或对话/);
    assert.equal(sent.length,1);assert.deepEqual(reads,['b','a']);
  }
});

test('note impact sends one scoped check and accepts advice without creating an editable draft',async()=>{
  const request={...input('note','检查修改影响'),context:'更改预算 8 万元 → 9 万元。结论仍写 8 万元。'};
  const approval=()=>{};
  const calls=[];
  const result=await composeStudio(request,deps((task,emit,options)=>{
    calls.push(task);
    assert.equal(options.askAgentPermission,approval);
    return success(task,{answer:'请核对结论中的 8 万元。',document:'不应写入',days:[day()],updates:[{state:'done'}]});
  },{impactCheck:true,projectMemory:'其他项目内容',askAgentPermission:approval,photos:assert.fail,evidence:assert.fail}));
  assert.equal(calls.length,1);
  assert.match(calls[0].prompt,/相同数字/);
  assert.match(calls[0].prompt,/指标、对象、时间和单位/);
  assert.match(calls[0].prompt,/依赖旧前提.*没有重复/);
  assert.ok(calls[0].prompt.includes(request.context));
  assert.doesNotMatch(calls[0].prompt,/其他项目内容/);
  assert.equal(result.shape.answer,'请核对结论中的 8 万元。');
  assert.equal(result.shape.document,'');
  assert.equal(result.shape.days.length,0);
  assert.equal(result.work,undefined);
  assert.ok(result.sourceIds.includes(request.noteId+'@'+request.revision));
  for(const conflict of [{work:{action:'draft'}},{mode:'write'},{direct:true},{interpret:{scope:'note'}},{context:''}])
    await assert.rejects(composeStudio({...request,...conflict},deps(assert.fail,{impactCheck:true})),/检查修改影响/);
});

test('the automatic source deadline starts after suggestions and detaches even a non-cooperative provider',async()=>{
  const early=Promise.withResolvers(),late=Promise.withResolvers(),events=[];
  const parent=new AbortController();
  const picks=[['星光码头','沿湖散步','北町','公园','Starlight Quay']];
  let sourceSignal;
  const run=composeStudio(input('ideas'),deps(async(req,emit,options)=>{
    if(req.noteThread.channel==='travel-ideas'){
      await early.promise;
      return success(req,{picks});
    }
    sourceSignal=options.signal;
    emit({stage:'accepted'});
    await late.promise;
    emit({stage:'responding',text:'过时回执'});
    return success(req,{profiles:[{id:'p1',name:picks[0][0],region:'北町',title:'无效回执',url:link}]});
  },{signal:parent.signal,ideaReviewMs:35,progress:e=>events.push(e),
    photos:async (shape,media,signal,report)=>{
      report(1,'p1',pic(1));
      return [{id:'p1',photos:[pic(1)]}];
    }}));
  await new Promise(resolve=>setTimeout(resolve,55));
  assert.equal(sourceSignal,undefined);
  early.resolve();
  const result=await run;
  assert.equal(result.reviewTimedOut,true);
  assert.equal(result.stats.length,2);
  assert.equal(result.stats[1].interrupted,true);
  assert.equal(sourceSignal.aborted,true);
  assert.equal(parent.signal.aborted,false);
  assert.equal(result.shape.places.length,1);
  assert.deepEqual(result.shape.profiles[0].photos,[pic(1)]);
  assert.deepEqual(result.shape.sources,[]);
  const before=structuredClone(result),count=events.length;
  late.resolve();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(events.length,count);
  assert.deepEqual(result,before);
});

test('a stalled page cannot delay or invalidate a peer with independently checked facts',async()=>{
  const slow=Promise.withResolvers(),matched=Promise.withResolvers();
  const picks=[['暮色楼','看看江景','北町','古迹','Dusk Tower'],['银色塔','看看夕阳','北町','古迹','Silver Tower']];
  const quote='Climb the stairs for a view of the river';
  const profiles=picks.map(([name,,region,,title],i)=>({
    id:'p'+(i+1),name,region,title,url:link+i,quote,highlight:'塔顶视野开阔',play:'沿台阶登高看河景',
    fee:'成人 80 THB',hours:'08:00–16:00'
  }));
  let requestSignal;
  const run=composeStudio(input('ideas'),deps(async(req,emit,options)=>{
    if(req.noteThread.channel==='travel-ideas')return success(req,{picks});
    requestSignal=options.signal;
    assert.doesNotMatch(req.prompt,/每处都返回 photo|图集|backup|srcset/);
    return success(req,{profiles});
  },{ideaReviewMs:90,progress:e=>{
    if(e.details&&e.preview?.shape.profiles[1].fee)matched.resolve(e.preview);
  },page:async url=>{
    const i=Number(url.at(-1));
    if(i===0)await slow.promise;
    return {page:url,html:'<title>'+profiles[i].title+'</title><main>'+quote+' 80 THB 08:00–16:00</main>'};
  }}));
  const first=await Promise.race([matched.promise,run]);
  assert.ok(!first.reviewTimedOut);
  assert.equal(first.shape.profiles[1].fee,profiles[1].fee);
  assert.equal(first.shape.profiles[0].fee,'');
  const result=await run;
  assert.equal(result.reviewTimedOut,true);
  assert.ok(requestSignal.aborted);
  assert.ok(result.shape.profiles[1].ideaProof.matched);
  assert.equal(result.shape.profiles[1].hours,profiles[1].hours);
  assert.equal(result.shape.profiles[0].fee,'');
  assert.equal(result.stats.length,2);
  const before=structuredClone(result);
  slow.resolve();
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(result,before);
});

test('stop during an automatic place check still cancels the whole turn and prevents publication',async()=>{
  const ready=Promise.withResolvers(),controller=new AbortController();
  const picks=[['东塔','登塔','曼谷','古迹','East Tower']];
  let sent=0;
  const work=composeStudio(input('ideas'),deps(async(req,emit,{signal})=>{
    if(req.noteThread.channel==='travel-ideas')return success(req,{picks});
    ready.resolve(signal);
    return new Promise(()=>{});
  },{signal:controller.signal,ideaReviewMs:2000,publicTrip:{topics:[{city:'曼谷',key:'a'.repeat(64)}],
    catalog:{search:async()=>({items:[]}),publish:async()=>{sent++;return {saved:1}}}}}));
  const signal=await ready.promise;
  controller.abort();
  await assert.rejects(work,{name:'AbortError'});
  assert.equal(signal.aborted,true);
  assert.equal(sent,0);
});

test('a chosen notebook Agent receives current project memory and actual conversation, never on verbatim turns',async()=>{
  const sent=[];
  const options=deps(req=>{sent.push(req);return success(req,{answer:'好，继续草稿。'})},
    {projectMemory:async()=>'同一子项目的最新目标',handoff:'上轮草稿第二节'});
  await composeStudio({...input('note','请继续'),agentConnectionId:connection.connectionId},options);
  assert.equal(sent[0].connectionId,connection.connectionId);
  assert.match(sent[0].prompt,/同一子项目的最新目标/);
  assert.match(sent[0].prompt,/上轮草稿第二节/);
  await composeStudio({...input('note','照发原话'),direct:true,agentConnectionId:connection.connectionId},options);
  assert.equal(sent.at(-1).prompt,'照发原话');
});
