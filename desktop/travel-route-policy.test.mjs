import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {composeStudio} from './app/travel-studio.mjs';
import {outputGuide} from './app/travel-contract.mjs';
import {buffer} from './app/travel-connections.mjs';
import {prepareDraft} from './app/travel-draft-fit.mjs';
import {planAudit} from './app/travel-review.mjs';
import {routePriorities} from './app/travel-timing.mjs';
import {corridorHint,groundJourneys,proposedRoute,routeAudit,routeConflict} from './app/travel-route-policy.mjs';

const link=(start,end,from,to,mode='train',detail='')=>[start,end,mode,'区域交通',from,to,detail,''];
const stop=(start,end,title)=>[start,end,'visit',title,'','','',''];
const stops=names=>names.map((name,i)=>({name,day:i+1}));
const northern=['大阪','京都','敦賀','金沢','新高岡','小牧港','大牧温泉','小牧港','高冈','富山',
  '飛騨高山','平湯温泉','新穂高','平汤温泉','高山','下呂温泉','岐阜','名古屋','新大阪'];
const crossing=['大阪','京都','高山','平汤温泉','大牧温泉','大阪'];
const circuit=['大阪','京都','金泽','大牧温泉','富山','高山','平汤温泉','高山','下吕','岐阜','名古屋','大阪'];

test('compare both orientations and keep ferry and mountain access spurs',()=>{
  for(const path of [northern,circuit,['大阪','京都','金泽','高山','名古屋','大阪']]){
    for(const order of [path,[...path].reverse()]){
      assert.equal(routeConflict(stops(order)),undefined);
      assert.deepEqual(routeAudit(order.map(base=>({base,events:[]}))),[]);
    }
  }
  const line='我建议走 **海港 → '+crossing.join(' → ')+' → 海港**，分段停留。';
  const warning=routeConflict(proposedRoute(line));
  assert.match(warning.why,/敦贺.*金泽.*富山.*高山.*下吕.*岐阜.*名古屋.*新大阪/);
  assert.match(warning.why,/船班.*预约/);
  for(const gate of ['关西机场','关西国际机场','関西空港駅','KIX']){
    assert.match(corridorHint(gate+'往返，高山和富山'),/高山本线/);
    const line='建议走法：'+gate+' → 京都 → 高山 → 富山 → '+gate;
    assert.match(routeConflict(proposedRoute(line)).why,/北陆和飞驒之间折返/);
    assert.equal(routeConflict(proposedRoute('推荐的主线是 '+gate+' → 京都 → 富山 → 高山 → 名古屋 → 新大阪')),undefined);
  }
  const days=crossing.slice(1).map((to,i)=>({events:[link('08:00','09:00',crossing[i],to)]}));
  assert.equal(routeAudit(days)[0].kind,'backtrack');
  assert.ok(planAudit({start:'2030-01-01',days},'乘铁路旅行').some(q=>q.kind==='backtrack'&&q.level>=3));
  assert.ok(planAudit({start:'2030-01-01',days},'按指定路线，顺序不变').some(q=>q.kind==='backtrack'&&q.level<3));
  assert.equal(routeConflict(stops(['京都','高山','富山'])),undefined);
  assert.equal(routeConflict(stops(['大阪','京都','高山','大阪'])),undefined);
  for(const prefix of ['原路线：','> ','不推荐','旧方案','避免','“','例如','我不建议走']){
    assert.deepEqual(proposedRoute(prefix+crossing.join(' → ')),[]);
  }
  assert.deepEqual(proposedRoute('建议先游山。\n'+line),[]);
  assert.equal(corridorHint('东京都去高山植物园'),'');
  assert.equal(corridorHint('全程自驾，大阪到高山'),'');
  assert.match(corridorHint('大阪往返，平汤温泉'),/高山往返/);
  assert.doesNotMatch(corridorHint('大阪往返，平汤温泉'),/大牧/);
  for(const mode of ['consult','plan'])assert.ok(outputGuide(mode,'2030-01-01').includes(routePriorities));
});

test('a repeated trunk is different from two separate excursions or disconnected legs',()=>{
  const back=['海城','河港','西城','山村','西城','河港','海城'];
  assert.match(routeConflict(stops(back)).why,/重复去程/);
  assert.equal(routeConflict(stops(['海城','河港','海城','东湾','海城'])),undefined);
  assert.equal(routeConflict(stops(['海城','河港','西城','东湾','海城'])),undefined);
  assert.equal(routeConflict(stops(['海城','河港','海城'])),undefined);
  const days=back.map(base=>({base}));
  assert.equal(routeAudit(days)[0].day,6);
  const parts=[['海城','河港'],['东港','西城'],['西城','东港'],['河港','海城']];
  assert.deepEqual(routeAudit(parts.map(([from,to])=>({events:[link('08:00','09:00',from,to)]}))),[]);
});

test('compare door-to-door time and transfers, never include an afternoon visit, air leg or overnight gap',()=>{
  const chain=[link('07:45','08:00','旅店','南站','walk'),stop('08:00','08:15','取票'),
    link('08:15','09:00','南站','东港'),stop('09:00','09:15','换乘缓冲'),
    link('09:30','10:00','东港','古镇','bus'),link('10:20','10:55','古镇','东岛','boat')];
  const [journey]=groundJourneys(chain);
  assert.equal(journey.end-journey.start,190);
  assert.equal(journey.changes,2);
  assert.match(routeAudit([{events:chain}])[0].why,/3 小时 10 分.*换乘 2 次.*移动日/);
  assert.match(routeAudit([{events:[link('08:00','12:00','海城','雪谷')]}])[0].why,/4 小时/);
  const through=[link('08:00','09:00','海城','湖口'),link('09:00','10:00','湖口','东湾','train','无需下车'),
    link('10:00','11:00','东湾','山村','train','同车直通')];
  assert.deepEqual(routeAudit([{events:through}]),[]);
  const out=link('08:00','09:00','海城','河港'),back=link('15:00','16:00','河港','海城');
  for(const middle of [[],[stop('09:00','15:00','河岸展馆')],[['09:00','15:00','walk','古道徒步游']],
    [link('09:00','15:00','海湾','南湾','flight')],[link('','',undefined,undefined)]]){
    assert.deepEqual(routeAudit([{events:[out,...middle,back]}]),[]);
  }
  const ferry=link('08:00','08:30','东岛','石港','boat'),coach=link('11:20','12:35','石港','西站','bus');
  assert.match(routeAudit([{events:[ferry,coach]}])[0].why,/4 小时 35 分.*换乘 1 次/);
  assert.deepEqual(routeAudit([{events:[ferry,stop('09:00','10:00','港口博物馆'),coach]}]),[]);
  const total=routeAudit([{events:[link('07:00','10:00','海城','北镇'),stop('10:00','14:00','温泉'),
    link('14:00','17:00','北镇','海城')]}]);
  assert.match(total[0].why,/合计 6 小时/);
  assert.deepEqual(routeAudit([{events:[out]},{events:[back]}]),[]);
});

test('a local bus after a ferry gets the full boarding margin without moving either published service',()=>{
  const ferry=link('08:30','09:00','河湾','石港','boat');
  for(const [start,safe] of [['09:05',false],['09:10',false],['09:15',true],['09:30',true]]){
    const bus=link(start,'10:45','石港','东站','bus');
    assert.equal(buffer(ferry,bus),15);
    assert.equal(buffer(ferry,bus,true),30);
    const days=[{n:1,name:'小岛返程',base:'西站',events:[ferry,bus]}],before=structuredClone(days[0].events);
    const material={shape:{days:[],places:[]},planning:{area:'海湾',total:1},scheduled:[]};
    assert.equal(!prepareDraft(days,material,''),safe);
    assert.deepEqual(days[0].events,before);
  }
});

const route=path=>'[[qd:route]]\n建议路线：'+path.join(' → ')+'。';
const connection={tool:'codex',connectionId:'chosen'};
const receipt=(req,answer)=>({projectId:req.projectId,requestId:req.requestId,connectionId:connection.connectionId,
  tool:'codex',contextPolicy:'new-agent-session',toolPolicy:'agent-defaults',sourceSessionId:'synthetic',output:{answer}});
function dialogue(answers,extra={},overrides={}){
  const calls=[],updates=[];
  const input={mode:'ideas',dialogue:true,requestId:randomUUID(),noteId:'trip',revision:1,
    context:'最初想法：大阪进出，要去京都和高山\n已收藏：平汤温泉',
    question:'加上大牧温泉，乘铁路，安排行程',...extra};
  const result=composeStudio(input,{connection,trip:true,current:()=>true,signal:new AbortController().signal,
    progress:u=>updates.push(u),assist:async(req,onProgress)=>{
      const answer=answers[calls.length];
      calls.push(req);
      if(typeof answer==='function')return answer(req);
      onProgress({text:answer});
      return receipt(req,answer);
    },...overrides});
  return {result,calls,updates};
}
test('a route turn gets one bounded comparison before any conflicting outline can be used',async()=>{
  const {result,calls,updates}=dialogue([route(crossing),route(circuit)],{},{
    handoff:'本次对话补充：每天九点后出发。',projectMemory:'本项目约束：行李只在住宿地寄存。'
  });
  const r=await result;
  assert.equal(calls.length,2);
  assert.notEqual(calls[0].requestId,calls[1].requestId);
  for(const call of calls){
    assert.ok(call.prompt.includes(routePriorities));
    assert.match(call.prompt,/小牧港/);
    assert.match(call.prompt,/每天九点后出发/);
    assert.match(call.prompt,/行李只在住宿地寄存/);
    assert.equal(call.noteThread.channel,'travel-dialogue');
  }
  assert.match(calls[1].prompt,/仅复核路线/);
  assert.ok(updates.some(u=>u.stage==='rechecking'));
  assert.ok(!updates.some(u=>u.text?.includes('京都 → 高山')));
  assert.match(r.shape.answer,/京都 → 金泽 .*富山 → 高山/);
  assert.equal(r.review,undefined);
  assert.equal(r.stats.length,2);
});

test('a text-only request for an itinerary checks the loop without generating cards or broadening the conversation',async()=>{
  const question='想去大牧温泉，帮我设计一个行程';
  const bad='我建议走 **'+crossing.join(' → ')+'**，分段停留。';
  const ok='建议主线：'+circuit.join(' → ')+'。';
  const {result,calls,updates}=dialogue([bad,ok],{question});
  const r=await result;
  assert.equal(calls.length,2);
  assert.ok(calls.every(req=>req.prompt.includes(routePriorities)));
  assert.doesNotMatch(calls[1].prompt,/\[\[qd:route\]\]/);
  assert.equal(r.shape.answer,ok);
  assert.deepEqual(r.shape.places,[]);
  assert.equal(r.catalog,undefined);
  assert.ok(!updates.some(p=>p.text?.includes('京都 → 高山')));
  const unchanged=dialogue([bad,bad],{question});
  assert.match((await unchanged.result).shape.answer,/待调整/);
  const saved=dialogue(['已记录。'],{question:'只记下想法，大阪进出，想去高山和大牧温泉。'});
  await saved.result;
  assert.equal(saved.calls.length,1);
  assert.doesNotMatch(saved.calls[0].prompt,/小牧港|高山本线/);
});

test('an undated sightseeing question checks plain answers without starting a place search on retry',async()=>{
  const question='帮我看看岐阜县的游览路线怎么走';
  const bad='高山 → 下吕 → 岐阜 → 下吕 → 高山',good='高山 → 下吕 → 岐阜 → 郡上八幡 → 高山';
  for(const tag of ['','[[qd:answer]]\n']){
    for(const retry of [tag+good,'[[qd:places|岐阜县]]\n'+good]){
      let reads=0;
      const {result,calls,updates}=dialogue([tag+bad,retry],{question,context:''},{
        discovery:{question,area:'日本',catalog:{search(){reads++;return {items:[]}}}}});
      const r=await result;
      assert.equal(calls.length,2);
      if(retry===tag+good)assert.equal(r.shape.answer,good);
      else assert.match(r.shape.answer,/待调整/);
      assert.ok(updates.every(u=>!u.text?.includes(bad)));
      assert.deepEqual(r.shape.places,[]);
      assert.equal(reads,0);
    }
  }
});

test('unchanged, incomplete, lost-stop and failed revisions remain warnings, never a second lookup or an outline',async()=>{
  const bad=route(crossing)+'\n'+String.fromCharCode(96).repeat(3)+'quandeck-travel\n'+
    JSON.stringify({area:'日本',picks:[['东山公园','赏花','日本·东山','公园','','早起游玩','D1']]})+'\n'+String.fromCharCode(96).repeat(3);
  for(const other of [bad,'[[qd:route]]\n重新考虑一下。',route(circuit.filter(s=>s!=='大牧温泉')),
    route(circuit.slice(1)),()=>{throw Error('comparison unavailable')},'[[qd:places|日本]]\n新地点']){
    let reads=0;
    const {result,calls}=dialogue([bad,other],{},{route:{days:1,catalog:{search(){reads++}}}});
    const r=await result;
    assert.equal(calls.length,2);
    assert.match(r.shape.answer,/待调整/);
    assert.doesNotMatch(r.shape.answer,/京都 → 高山/);
    assert.match(r.raw,/京都 → 高山/);
    assert.equal(r.shape.places.length,1);
    assert.equal(r.review.left[0].kind,'backtrack');
    assert.equal(r.catalog?.outline,undefined);
    assert.equal(reads,0);
  }
});

test('fixed orders, non-route replies and scoped context never authorize an automatic comparison',async()=>{
  for(const [question,answer] of [['保持顺序不变',route(crossing)],['按我的路线，解释换乘',route(crossing)],
    ['只想自驾',route(crossing)],['只回答历史问题','[[qd:answer]]\n'+crossing.join(' → ')],['重新排',route(circuit)]]){
    const {result,calls}=dialogue([answer],{question});
    assert.equal((await result).review,undefined);
    assert.equal(calls.length,1);
  }
  const {result,calls}=dialogue(['[[qd:answer]]\n沿海步道。'],{question:'在海湾散步',context:'附件：大阪、平汤温泉\n此前回答：高山'});
  await result;
  assert.doesNotMatch(calls[0].prompt,/高山本线|小牧港/);
  const abort=new AbortController();
  const stale=dialogue([route(crossing),req=>{abort.abort();return receipt(req,route(circuit))}],{},{signal:abort.signal});
  await assert.rejects(stale.result,e=>e.name==='AbortError');
});

test('a light draft compares a long first transfer once before saving, without extra web or price tasks',async()=>{
  for(const [question,count,booked] of [['沿海安排一天',2],['顺序不变，安排一天',1],
    ['沿海安排一天，保留预约',2,true]]){
    const accept=count===2&&!booked;
    const input={mode:'plan',question,noteId:'trip',requestId:randomUUID(),revision:2,
      planBrief:{trip:{days:1,destination:'北湾'},notes:'',places:[],profiles:[],sources:[],scheduled:[]}};
    const calls=[],saved=[];
    const result=await composeStudio(input,{connection,trip:true,current:()=>true,signal:new AbortController().signal,
      progress:u=>{if(u.preview)saved.push(u.preview)},assist:async req=>{
        calls.push(req);
        assert.equal(req.noteThread.channel,'itinerary-draft');
        // A faster alternative dropping a reservation must never reach a saved preview.
        const activity=booked&&calls.length===1?'已订博物馆':'观景台';
        const events=[link('08:00',calls.length===1?'12:15':'09:35','东城','北湾'),stop('13:00','14:00',activity)];
        return receipt(req,JSON.stringify({days:[{n:1,events,name:'海边',base:'北湾'}]}));
      }});
    assert.equal(calls.length,count);
    if(count===2)assert.match(calls[1].prompt,/重新比较全程走法.*4 小时 15 分/);
    assert.ok(saved.length);
    for(const {shape} of [result,...saved]){
      assert.equal(shape.days[0].events[0][1],accept?'09:35':'12:15');
      if(booked)assert.deepEqual(shape.days[0].events[1].slice(0,4),['13:00','14:00','visit','已订博物馆']);
    }
    assert.equal(result.review.left.some(q=>q.kind==='transitLoad'),!accept);
  }
});
