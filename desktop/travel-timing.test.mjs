import test from 'node:test';
import assert from 'node:assert/strict';
import {dayTiming,fitsWindow,readTiming,serviceDeadline,timeHints,timeRefs,timingOn} from './app/travel-timing.mjs';
import {planAudit} from './app/travel-review.mjs';
import {routeQuery} from './app/travel-query.mjs';
import {queryPlaces} from './app/travel-search.mjs';
import {placeAdviceGuide,searchPlaces} from './app/travel-outline.mjs';
import {fixtureCatalog} from '../tests/fixtures/atlas/catalog.mjs';

const question='东京-群马县-岩手县一线有哪些好玩的？';
const source='https://example.org/open',checked=Math.floor(Date.now()/1000)-10;
const visit={scope:'庭园',low:40,high:60,source};
const winter={from:'11-01',to:'03-31',open:'09:00',close:'16:30',last:'16:20',cutoff:'ticket'};
const summer={...winter,from:'04-01',to:'10-31',close:'17:00',last:'16:50'};
const gate={scope:'庭园',closed:['12-31'],source,periods:[winter,summer]};
const notice={from:'2027-01-06',to:'2027-02-28',text:'食堂需要预约',source};
const access=[{mode:'walk',from:'入口',to:'庭园',minutes:15,source}];
const timing={checked,gate,visit,notice,access};
const validate=row=>readTiming(row,s=>s,(s,n)=>s.length<=n?s:'');
const stop=(title,at,length,extra={})=>({title,at,length,id:title,place:title,...extra});

test('the whole route is public, ordered, bounded and explicit',()=>{
  for(const q of [question,'東京都→群馬県→岩手県沿途玩什么？','从东京经群马县到岩手县沿线有哪些景点？'])
    assert.deepEqual(routeQuery(q),['东京','群马','岩手'],q);
  assert.deepEqual(routeQuery('岩手县→群马县→东京沿途玩什么？'),['岩手','群马','东京']);
  assert.deepEqual(routeQuery('东京→群马→东京沿线怎么玩'),['东京','群马','东京']);
  for(const text of ['请改写“'+question+'”','不要去'+question,question+'\n历史聊天','东京-同事住址-岩手一路玩什么',
    '东京-群马-岩手-京都-大阪沿途有哪些景点','东京-东京沿途玩什么','东京-群马县-岩手县安排七天',
    '东京-群马-岩手-三井家一线有哪些好玩的？','东京-群马，订周五18点的车票'])
    assert.equal(routeQuery(text),undefined,text);
});

test('one public round trip, ordered first row, no alternate source, no forged evidence',async()=>{
  const requests=[];
  const input={question,noteId:'n',requestId:'t',mode:'ideas',revision:1};
  const catalog={search(keys,signal,page){
    requests.push(keys);
    const data=fixtureCatalog.search(keys,signal,page);
    data.items.forEach(r=>{r.timing=r.key===keys[0]?{...timing,visit:{...visit,source:'file:///secret'}}:timing});
    return data;
  }};
  const preview=await searchPlaces(input,{question,area:'旧行程中的私人地址',catalog},new AbortController().signal);
  assert.equal(requests.length,1);
  assert.equal(requests[0].length,3);
  assert.ok(requests[0].every(k=>/^[0-9a-f]{64}$/.test(k)));
  assert.deepEqual(preview.shape.places.slice(0,3).map(r=>r[1]),['浅草寺','富冈制丝厂','中尊寺']);
  assert.equal(preview.shape.profiles[0].timing,undefined);
  assert.deepEqual(preview.shape.profiles[1].timing,timing);
  assert.equal(preview.shape.sources.filter(s=>s[2]===source).length,1);
  assert.doesNotMatch(JSON.stringify(preview),/secret|私人地址/);
  const guide=placeAdviceGuide(preview,{});
  assert.match(guide,/40–60 分钟/);assert.match(guide,/换乘/);assert.match(guide,/没日期/);
  const subset={search(keys,sig,p){
    const data=catalog.search(keys,sig,p);return {items:data.items.filter(r=>r.key!==keys[1])};
  }};
  const partial=await queryPlaces(subset,{question});
  assert.deepEqual(partial.missing,['群马']);
  assert.deepEqual(partial.route,['东京','群马','岩手']);
  const local={search:()=>({...fixtureCatalog.search(requests[0]),local:true})};
  assert.deepEqual(await queryPlaces(local,{question}),{rows:[],unavailable:true});
  const stop=new AbortController();stop.abort();
  await assert.rejects(queryPlaces(catalog,{question},stop.signal),{name:'AbortError'});
  assert.equal(requests.length,2);
});

test('reject bad or stale time extensions without spoiling the base place',()=>{
  assert.deepEqual(validate({...timing,extra:'ignored'}),timing);
  assert.deepEqual(timeRefs(timing),[source]);
  for(const patch of [{checked:1},{checked:checked+6000},{visit:{...visit,low:0}},
    {gate:{...gate,periods:[winter,winter]}},{gate:{...gate,periods:[{...winter,last:'17:00'}]}},
    {gate:{...gate,closed:['02-31']}},{notice:{...notice,to:'2025-12-30'}},
    {access:[{...access[0],minutes:-1}]},{sailing:{}},{visit:{...visit,source:'http://example.org/unsafe'}}]){
    assert.equal(validate({...timing,...patch}),undefined);
    assert.deepEqual(timeHints({...timing,...patch}),[]);
  }
  assert.doesNotThrow(()=>timeHints({checked,gate:{}}));
  assert.equal(timingOn(timing,'2027-02-29').hours,undefined);
  assert.equal(timingOn(timing,'2028-02-29').hours.last,'16:20');
  assert.equal(timingOn(timing,'2027-04-01').hours.last,'16:50');
  assert.equal(timingOn(timing,'2027-03-01').notice,undefined);
  assert.equal(timingOn(timing,'2027-01-06').notice.text,notice.text);
  assert.equal(timingOn(timing,'2026-12-31').closed,true);
  assert.equal(timingOn(timing,'').hours,undefined);
  assert.equal(fitsWindow(timingOn(timing,'2027-01-01'),16*60,45),false);
});

test('the ledger separates travel, stops, gaps, food and sleep without claiming free time',()=>{
  const rows=[stop('乘车','08:00',60,{mode:'train',reference:true}),stop('入口','09:15',10),
    stop('庭园','09:30',45,{timing}),stop('午饭','11:00',35),stop('等车','11:45',20),
    stop('前往旅馆','12:10',45,{mode:'bus',margin:12}),stop('入住','13:00',15)];
  const ledger=dayTiming(rows,'2027-02-05');
  assert.deepEqual(ledger.minutes,{road:105,visit:55,meal:35,hotel:15,wait:20,gap:85});
  assert.equal(Object.values(ledger.minutes).reduce((a,b)=>a+b),ledger.end-ledger.first);
  assert.equal(ledger.reference,1);
  assert.equal(ledger.alerts.find(a=>a.code==='connect').delta,7);
  assert.equal(ledger.alerts.find(a=>a.code==='access').delta,10);
  assert.equal(ledger.alerts.find(a=>a.code==='route').id,'午饭');
  assert.equal(ledger.alerts.find(a=>a.code==='arrival').id,'入住');
  assert.ok(ledger.alerts.some(a=>a.code==='notice'));
  const reverse=dayTiming([stop('庭园','08:00',30,{timing}),stop('入口','08:50',10)]);
  assert.equal(reverse.unlinked,1);
  assert.ok(reverse.alerts.some(a=>a.code==='calendar'));
  assert.ok(reverse.alerts.some(a=>a.code==='short'));
  assert.ok(!reverse.alerts.some(a=>a.code==='access'));
  const pending=dayTiming([stop('抵达','18:20',339,{pending:true}),stop('未安排','25:10',50)]);
  assert.equal(pending.missingTimes,2);assert.equal(pending.blocks.length,0);
});

test('seasonal last entry, closing, rest days and sailing times are distinct',()=>{
  const first=(at,minutes,date='2027-02-05',info=timing)=>
    dayTiming([stop('庭园',at,minutes,{timing:info})],date).alerts[0];
  assert.equal(first('08:40',40).code,'early');
  assert.equal(first('16:05',40).code,'close');
  assert.equal(first('16:25',45).code,'cutoff');
  assert.equal(first('12:00',40,'2026-12-31').code,'closed');
  assert.equal(first('16:05',40,'2027-06-01'),undefined);
  const boat={checked,sailing:{source,scope:'游船',closed:[],periods:[
    {from:'12-01',to:'02-28',departures:['09:30','14:00','15:00']}]}};
  assert.equal(first('14:05',90,'2027-01-05',boat).code,'departure');
  assert.equal(first('16:00',90,'2027-01-05',boat).code,'last');
  assert.equal(first('15:00',90,'2027-01-05',boat),undefined);
  assert.equal(first('14:35',90,'2027-06-05',boat).code,'calendar');
});

test('only explicit, relevant deadlines constrain a meal or check-in',()=>{
  assert.equal(serviceDeadline('meal','晚餐最晚 18：00 到店'),1080);
  assert.equal(serviceDeadline('hotel','酒店入住截止时间为 19:30'),1170);
  assert.equal(serviceDeadline('hotel','请 19:30 前办理入住'),1170);
  for(const text of ['原定最迟 19:30 入住','已取消 19:30 前入住','17:00–19:30 入住','提醒我19:30前入住',
    '建议 19:30 前入住','酒店最晚 11:00 退房','最晚 118:30 入住','可延后入住，备用时间为19:30','19:30 开始入住'])
    assert.equal(serviceDeadline('hotel',text),undefined,text);
  assert.equal(serviceDeadline('visit','19:00 前入住'),undefined);
  const row=stop('晚餐','18:25',30,{detail:'最迟 18:00 入席'});
  assert.equal(dayTiming([row]).alerts[0].delta,25);
  const events=[['15:00','18:25','visit','参观','馆','馆','参观','a','s1','plan','',''],
    ['18:25','19:00','visit','晚餐','店','店',row.detail,'b','s2','plan','','']];
  const warnings=planAudit({start:'2027-02-03',days:[{name:'市内',events}]},'安排一天');
  assert.ok(warnings.some(w=>w.kind==='serviceWindow'&&/25 分钟/.test(w.why)));
  assert.ok(warnings.some(w=>w.kind==='missingTransfer'&&w.level<3));
});

test('show the shortest service margin first, separate from the time between stops',()=>{
  const dinner=stop('晚餐','17:45',60,{place:undefined,detail:'最晚 18:00 入席'});
  const inn=stop('办理入住','18:55',30,{place:undefined,detail:'前台最迟 19:00 入住'});
  const result=dayTiming([dinner,inn]);
  assert.equal(result.minutes.gap,10);
  assert.equal(result.minutes.road,0);
  assert.deepEqual(result.alerts.map(a=>a.delta),[-5,-15]);
  assert.equal(result.alerts[0].from,dinner.id);
  assert.match(result.alerts[0].text,/晚餐 → 办理入住 间隔 10 分钟，路程待核。距 19:00 入住截止仅余 5 分钟/);
  const same=dayTiming([dinner,inn].map(s=>({...s,place:'同一旅馆'})));
  assert.doesNotMatch(same.alerts[0].text,/路程待核/);
  assert.equal(dayTiming([dinner,{...inn,at:'19:05'}]).alerts[0].level,'late');
  assert.equal(dayTiming([dinner,{...inn,at:'18:25'}]).alerts[0].code,'overlap');
  assert.equal(dayTiming([dinner,{...inn,detail:'已取消最晚 19:00 入住'}]).alerts.length,1);
  assert.equal(dayTiming([{...dinner,detail:'最晚 17:45 入席'},inn]).alerts[0].id,dinner.id);
});

test('reviewed legs join in the published direction and never supply a return or a room',()=>{
  const leg=(from,to,minutes,mode='train')=>({from,to,minutes,mode,source});
  const a=stop('古寺','15:00',90,{country:'甲国',timing:{checked,access:[leg('古寺','甲站',20,'walk'),leg('甲站','乙站',80)]}});
  const b=stop('海滩','19:00',60,{country:'甲国',timing:{checked,access:[leg('乙站','丙站',110),leg('丙站','海滩',20,'bus')]}});
  const between=dayTiming([a,b]).alerts[0];
  assert.equal(between.code,'access');assert.equal(between.level,'late');assert.equal(between.delta,80);
  assert.match(between.text,/3 小时 50 分.*未计等车和换乘/);
  const second=dayTiming([{...b,at:'09:00'}],'2027-02-03',undefined,a);
  assert.equal(second.alerts[0].code,'overnight');assert.match(second.alerts[0].text,/住宿地点和次日/);
  assert.equal(second.minutes.road,0);assert.equal(second.minutes.visit,60);
  for(const prior of [b,{...a,country:'乙国'},{...a,pending:true},{...a,mode:'train'},
    {...a,timing:{...a.timing,checked:1}},stop('入住','18:00',10)]){
    assert.equal(dayTiming([b],'2027-02-03',undefined,prior).alerts.length,0);
  }
  assert.equal(dayTiming([b,{...a,at:'21:00'}]).alerts[0].code,'route');
  assert.equal(dayTiming([a,stop('已排铁路','16:45',80,{mode:'train'}),b]).alerts.length,0);
  assert.equal(dayTiming([a,b],'',Date.now()+91*86400000).alerts[0].code,'route');
  assert.equal(timingOn({checked,access:[{...leg('古寺','海滩',10),source:'javascript:void(0)'}]}),undefined);
  assert.equal(timingOn({checked,access:[leg('古寺','<script>',10)]}),undefined);
});

test('a meal clause is not a hotel deadline and questions do not fix a time',()=>{
  for(const s of ['晚餐最晚 18:00 到店','不用最晚 19:00 入住','不需要 18:00 前入住','最迟 19:00 入住吗？','是否要 19:00 前入住？'])
    assert.equal(serviceDeadline('hotel',s),undefined,s);
  assert.equal(serviceDeadline('meal','旅馆最晚 19:00 到店入住'),undefined);
  assert.equal(serviceDeadline('hotel','晚餐最晚 18:00 到店。最晚 20:30 入住'),1230);
});
