import assert from 'node:assert/strict';
import test from 'node:test';
import { createCanvasMethodRunner, readGoogleMethod, transitSegments } from './app/canvas-method.mjs';

const profile={tool:'codex',connectionId:'test'};
const lookup='https://www.google.com/search?q=fixture';
const guide='https://example.org/guide';
const request={boardId:'board',nodeId:'node'};
const fakeAgent=output=>async job=>({...job,sourceSessionId:'fixture',contextPolicy:'new-isolated-session',toolPolicy:'read-only-isolated',output});
const answer={findings:[{ref:guide,quote:'每日上午九时开放',text:'案内处上午九时开放。'}],missing:''};
function run(options={}) {
  return createCanvasMethodRunner({plan:()=>({settings:{tool:'google-search',query:'fixture',output:'开放时间'},lookup,inputs:[]}),
    google:async()=>({links:[guide]}),readWeb:async url=>({url,text:'案内处每日上午九时开放，周二休息。',title:'案内处'}),
    readAttachment:()=>Buffer.from(''),readConfigured:()=>[profile],connections:()=>[profile],assist:fakeAgent(answer),...options})(request);
}
test('method reads Google targets before asking Agent and only keeps grounded findings',async()=>{
  const calls=[];
  const result=await run({google:async url=>{calls.push(url);return {links:[guide]};},
    readWeb:async url=>{calls.push(url);return {url,text:'每日上午九时开放',title:'官方案内'};},
    assist:async req=>{calls.push('agent');assert.match(req.prompt,/每日上午九时开放/);return fakeAgent(answer)(req);}});
  assert.deepEqual(calls,[lookup,guide,'agent']);assert.deepEqual(result.sources,[guide]);assert.equal(result.by,'agent');
  for(const patch of [{ref:'https://example.org/invented'},{quote:'十时开门'}]){
    await assert.rejects(run({assist:fakeAgent({...answer,findings:[{...answer.findings[0],...patch}]})}),/原文/);
  }
});
test('transit live text validates times, unavailable dynamic pages stay uncompleted',async()=>{
  const route='https://www.google.com/maps/dir/?api=1&origin=Osaka&destination=Kyoto&travelmode=transit';
  const config={plan:()=>({settings:{tool:'google-transit',origin:'Osaka',destination:'Kyoto',output:'发车时间'},lookup:route,inputs:[]}),
    google:async()=>({url:route,text:'Train 10:45 → 11:30 (45 min)',title:'路线'} )};
  const findings=[{text:'10:45 发车',quote:'Train 10:45',ref:route}];
  assert.equal((await run({...config,assist:fakeAgent({findings,missing:''})})).text,'10:45 发车');
  await assert.rejects(run({...config,assist:fakeAgent({findings:[{...findings[0],text:'11:55 发车'}],missing:''})}),/时刻/);
  await assert.rejects(run({...config,google:async()=>{throw Error('请打开地图核对');}}),/打开地图/);
});
test('changed source or unconfigured Agent cannot report a successful run',async()=>{
  let seq=0;
  await assert.rejects(run({plan:()=>({settings:{tool:'google-search',query:String(++seq),output:'案内'},inputs:[],lookup})}),/已变更/);
  await assert.rejects(run({readConfigured:()=>[]}),/连接 Agent/);
});
test('custom method reads only its upstream rows, attachment bytes and prior results',async()=>{
  const inputs=[{id:'card-a',title:'资料',read:'站名',urls:[],attachments:[{id:'txt',name:'sample.txt',size:9}],methodOutput:{text:'大阪駅'}}];
  const result=await run({plan:()=>({settings:{tool:'custom',output:'站名',query:'提取首站'},inputs}),readAttachment:()=>Buffer.from('OSAKA HDR'),
    assist:job=>{assert.match(job.prompt,/OSAKA HDR/);assert.match(job.prompt,/大阪駅/);return fakeAgent({findings:[{ref:'node:card-a',quote:'大阪駅',text:'首站是大阪。'}],missing:''})(job);}});
  assert.deepEqual(result.sources,['node:card-a']);
});
test('Google reader opens only known HTTPS pages and disposes browsing state after reading',async()=>{
  const events=[];
  class Window {
    constructor(settings){assert.equal(settings.webPreferences.nodeIntegration,false);assert.equal(settings.webPreferences.sandbox,true);}
    webContents={setWindowOpenHandler:()=>{},executeJavaScript:async()=>({links:[guide],body:''})};
    async loadURL(url){events.push(url);}
    isDestroyed(){return false;}
    destroy(){events.push('destroy');}
  }
  const session={fromPartition:()=>({setPermissionRequestHandler(){},setPermissionCheckHandler(){},on(){},webRequest:{onBeforeRequest(){}},async clearStorageData(){events.push('cleared');}})};
  assert.deepEqual(await readGoogleMethod(lookup,'google-search',{BrowserWindow:Window,session}),{links:[guide]});
  assert.deepEqual(events,[lookup,'destroy','cleared']);
  await assert.rejects(readGoogleMethod('https://example.org/search','google-search',{BrowserWindow:Window,session}),/地址/);
});

test('only route cards with duration and a departure–arrival interval count as transit evidence',()=>{
  assert.deepEqual(transitSegments(['立即出发 03:45 04:00 04:15 04:30','倒计时 5 分钟']),[]);
  const trip='46 分钟\n05:00 - 05:46\n东海道线\n05:00从大阪站发车';
  assert.deepEqual(transitSegments([trip,trip+'\n详细信息','选择时间 05:00']),[trip+'\n详细信息']);
});

import { createCanvasWorkflowRunner } from './app/canvas-workflow.mjs';
function boardFixture() {
  return {
    id:'default',title:'流程验收',
    cards:[{noteId:'a',idea:{title:'地图数据'},dataset:{sources:[{id:'s',kind:'structured',format:'csv',text:'项,值\n1,最后单元格'}]}},
      {noteId:'b',methodCall:{tool:'custom',steps:['核对顺序','输出末值'],query:'',output:'按顺序输出'}},
      {noteId:'c',idea:{title:'独立卡',detail:'也要随运行提供'}},
      {noteId:'d',resultCard:{expectation:'中文结果'}}],
    links:[{from:'a',to:'b',label:'先输入',detail:'正向说明',reverseDetail:'反向说明'}],
    notes:[{id:'memo',title:'笔记',body:'最后一段原文'}],
    files:[{id:'file',name:'memo.txt',type:'text/plain',size:5}],
    targets:[{id:'d',title:'结果',expectation:'中文结果'}],
  };
}
function workflow(overrides={}) {
  return createCanvasWorkflowRunner({
    plan:()=>boardFixture(),readConfigured:()=>[profile],connections:()=>[profile],readAttachment:()=>Buffer.from('tails'),
    google:async()=>{throw Error('unexpected search');},readWeb:async()=>{throw Error('unexpected webpage');},
    assist:fakeAgent({outputs:[{target:0,text:'真实答复',sources:['node:a']}],missing:''}),
    save:(_id,expected,results)=>({expected,results}),...overrides,
  });
}
test('canvas workflow sends full cards, disconnected notes, ordered steps, both edge descriptions and attachment bytes',async()=>{
  const received=await workflow({assist:async job=>{
    assert.equal(job.kind,'canvas-workflow');
    const data=JSON.parse(job.prompt.split('\n').at(-1));
    assert.equal(data.cards[0].dataset.sources[0].text,'项,值\n1,最后单元格');
    assert.deepEqual(data.cards[1].methodCall.steps,['核对顺序','输出末值']);
    assert.equal(data.cards[2].idea.detail,'也要随运行提供');
    assert.equal(data.links[0].reverseDetail,'反向说明');
    assert.equal(data.notes[0].body,'最后一段原文');
    assert.equal(data.files[0].text,'tails');
    assert.equal(Buffer.from(data.files[0].base64,'base64').toString(),'tails');
    assert.equal(data.targets[0].expectation,'中文结果');
    return fakeAgent({outputs:[{target:0,text:'完整回复',sources:['node:a']}],missing:''})(job);
  }})({boardId:'default'});
  assert.equal(received.results[0].text,'完整回复');
});
test('canvas keeps prior results on omitted targets, invented sources, unreadable files or oversized input',async()=>{
  const save=()=>{assert.fail('failed input must not write');};
  for(const output of [{outputs:[],missing:'资料不足'},{outputs:[{target:0,text:'x',sources:['https://unknown.example/']}]}])
    await assert.rejects(workflow({save,assist:fakeAgent(output)})({boardId:'default'}));
  await assert.rejects(workflow({save,readAttachment:()=>Buffer.from('short-input-is-wrong-size')})({boardId:'default'}),/附件/);
  const plan=boardFixture();plan.cards[0].dataset.sources[0].text='x'.repeat(1100000);
  await assert.rejects(workflow({save,plan:()=>plan,assist:()=>assert.fail('oversize input must not dispatch')})({boardId:'default'}),/容量/);
});
test('custom hotel search resolves a Maps short link and gives the Agent verified place results; inaccessible Maps cannot fabricate a list',async()=>{
  const plan=boardFixture();const url='https://maps.app.goo.gl/short';const resolved='https://www.google.com/maps/place/airport/@34.42,135.23,12z';
  plan.cards[0].dataset.sources=[{kind:'link',url}];plan.cards[1].methodCall={tool:'custom',query:'',steps:['搜索酒店'],output:'酒店清单，至少5个'};
  const places=Array.from({length:5},(_,i)=>({ref:'https://www.google.com/maps/place/h'+i,title:'测试旅馆'+i,text:'测试旅馆'+i+' 评价 4.5'}));
  const options={plan:()=>plan,readWeb:async()=>{throw Object.assign(Error('互动地图'),{mapUrl:resolved});},
    google:async (target,tool)=>{assert.equal(tool,'google-maps');assert.match(target,/@34.42,135.23,14z/);return {places};},
    assist:async job=>{assert.ok(places.every(place=>job.prompt.includes(place.text)));assert.ok(job.prompt.includes(url));
      return fakeAgent({outputs:[{target:0,text:places.map(p=>p.title).join('、'),sources:places.map(p=>p.ref)}],missing:''})(job);}};
  const reply=await workflow(options)({boardId:'default'});assert.equal(reply.results[0].sources.length,5);
  const unavailable=await workflow({...options,google:async()=>{throw Error('offline');},assist:()=>assert.fail()})({boardId:'default'});
  assert.equal(unavailable.results[0].status,'blocked');
  assert.match(unavailable.results[0].text,/酒店/);
  await assert.rejects(workflow({...options,assist:fakeAgent({outputs:[{target:0,text:'测试旅馆0',sources:[places[0].ref]}]})})({boardId:'default'}),/5 家/);
});
test('duplicate board run is blocked until success or failure releases it',async()=>{
  let release;
  const pending=new Promise(done=>{release=done;});
  const run=workflow({assist:async job=>{await pending;return fakeAgent({outputs:[{target:0,text:'结果',sources:[]}]})(job);}});
  const first=run({boardId:'default'});
  await assert.rejects(run({boardId:'default'}),/正在运行/);
  release();await first;await run({boardId:'default'});
});

test('multi-sheet Excel sources keep the final cell, original formula and complete original file in the Agent request',async()=>{
  const plan=boardFixture();
  const bytes=Buffer.from('fixture workbook bytes');
  const file={id:'xlsx',name:'places.xlsx',size:bytes.length,type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'};
  plan.files=[file];
  plan.cards[0].dataset.sources=[{id:'sheet',kind:'file',file,sheets:[
    {name:'开始',rows:[{number:1,cells:[{ref:'A1',text:'7'}]}]},
    {name:'最后',rows:[{number:87,cells:[{ref:'C87',text:'9',formula:'7+2'}]}]},
  ]}];
  await workflow({plan:()=>plan,readAttachment:()=>bytes,assist:async job=>{
    const data=JSON.parse(job.prompt.split('\n').at(-1));
    assert.deepEqual(data.cards[0].dataset.sources[0].sheets,plan.cards[0].dataset.sources[0].sheets);
    assert.ok(bytes.equals(Buffer.from(data.files[0].base64,'base64')));
    return fakeAgent({outputs:[{target:0,text:'9',sources:['node:a']}],missing:''})(job);
  }})({boardId:'default'});
});

const hotelCriteria = [
  {field:'每晚价格（人民币）',operator:'lte',value:2000},
  {field:'温泉',operator:'isTrue'}, {field:'含早餐',operator:'isTrue'},
];
function filterBoard(sources) {
  const plan=boardFixture();
  plan.cards[0].idea.title='关西机场地图'; plan.cards[0].dataset.sources=sources;
  plan.cards[1].methodCall={tool:'custom',query:'',steps:['输入“住宿”','查看Google Map结果'],output:'酒店清单，至少5个'};
  plan.links=[{from:'a',to:'b',label:'使用google map',detail:'',conditions:hotelCriteria},{from:'b',to:'d'}];
  plan.files=[];plan.notes=[];
  return plan;
}
test('named location initiates a real Maps lookup, and inaccessible results save an actionable receipt',async()=>{
  const plan=filterBoard([]);
  let calls=0;
  const result=await workflow({plan:()=>plan,assist:()=>assert.fail('no verified places'),
    google:async(url,tool)=>{calls++;assert.equal(tool,'google-maps');assert.match(decodeURIComponent(url),/关西机场 附近酒店/);throw Error('offline');}})({boardId:'default'});
  assert.equal(calls,1);assert.equal(result.results[0].status,'blocked');assert.equal(result.results[0].inputId,'a');
  assert.equal(result.results[0].filtered.total,0);
  plan.links[0].label='读取资料';plan.cards[1].methodCall.steps=['列出酒店'];
  const noSource=await workflow({plan:()=>plan,google:()=>assert.fail('no map intent'),assist:()=>assert.fail()})({boardId:'default'});
  assert.match(noSource.results[0].text,/数据集尚未添加/);
});
test('verified place names alone remain pending and verified hotel attributes are inclusive at the price limit',async()=>{
  const plan=filterBoard([]);
  const docs=[
    ['边界','每晚 CNY 2,000\n天然温泉\n免费早餐'],
    ['过高','每晚 CNY 2001\n天然温泉\n免费早餐'],
    ['只有名称','关西机场附近'],
    ['仅日元','每晚 JPY 1800\n天然温泉\n免费早餐'],
    ['总价','总价 CNY 1800\n天然温泉\n免费早餐'],
    ['另收费','每晚 CNY 1500\n天然温泉\n早餐另收费'],
    ['只含早餐字样','每晚 CNY 1600\n天然温泉\n早餐'],
  ];
  const places=docs.map(([title,text],i)=>({title,text,ref:'https://www.google.com/maps/place/test'+i}));
  const r=(await workflow({plan:()=>plan,google:async()=>({places}),assist:()=>assert.fail()})({boardId:'default'})).results[0];
  assert.equal(r.status,'partial');assert.deepEqual(r.filtered.items.map(v=>v.name),['边界']);
  assert.equal(r.filtered.unknown,4);assert.equal(r.filtered.total,7);
  assert.deepEqual(r.filtered.pendingItems.find(p=>p.name==='只有名称').facts,['每晚价格（人民币）','温泉','含早餐']);
  assert.equal(r.filtered.pendingItems[0].source,places[2].ref);
});
test('typed edge filter reads the full table, applies AND locally, and isolates sibling targets',async()=>{
  const plan=filterBoard([{kind:'structured',format:'csv',text:'酒店名称,每晚价格（人民币）,温泉,含早餐\n边界,2000,是,是\n贵,2001,是,是\n无温泉,1500,否,是\n不详,1900,是,\n合适,1750,是,是'}]);
  plan.links[0].label='传递数据';plan.cards[1].methodCall.steps=['筛选酒店'];plan.cards[1].methodCall.output='酒店清单';
  plan.cards.push({noteId:'otherSource',dataset:{sources:[{kind:'structured',format:'json',text:'[{"名称":"独立记录","评分":99}]'}]}});
  plan.cards.push({noteId:'otherResult',resultCard:{expectation:'分数'}});
  plan.links.push({from:'otherSource',to:'otherResult',conditions:[{field:'评分',operator:'gte',value:90}]});
  plan.targets.push({id:'otherResult',title:'分数',expectation:'分数'});
  const {results}=await workflow({plan:()=>plan,google:()=>assert.fail(),assist:()=>assert.fail()})({boardId:'default'});
  assert.deepEqual(results.map(r=>r.filtered.total),[5,1]);
  assert.deepEqual(results[0].filtered.items.map(r=>r.name),['边界','合适']);
  assert.deepEqual(results[0].filtered.pendingItems,[{name:'不详',facts:['含早餐'],source:'node:a',fields:{酒店名称:'不详',每晚价格人民币:'1900',温泉:'是',含早餐:''}}]);
  assert.deepEqual(results[1].filtered.items.map(r=>r.name),['独立记录']);
});
test('downstream custom calculations receive only admitted rows and their result stays on the card',async()=>{
  const plan=filterBoard([{kind:'structured',format:'json',text:'[{"name":"保留","数量":4},{"name":"拒绝","数量":2}]'}]);
  plan.links[0]={from:'a',to:'b',conditions:[{field:'数量',operator:'gte',value:4}]};
  plan.cards[1].methodCall={tool:'custom',steps:['将通过筛选的数量乘二'],query:'',output:'计算结果'};
  let calls=0;
  const {results}=await workflow({plan:()=>plan,assist:job=>{
    calls++;assert.match(job.prompt,/保留/);assert.match(job.prompt,/乘二/);assert.doesNotMatch(job.prompt,/拒绝/);
    return fakeAgent({outputs:[{target:0,text:'数量乘二是 8。',sources:['node:a']}],missing:''})(job);
  }})({boardId:'default'});
  assert.equal(calls,1);assert.equal(results[0].text,'数量乘二是 8。');assert.equal(results[0].by,'agent');
});

test('a known nonmatch is empty; unknown units, ambiguous breakfast or conflicting currencies do not pass',async()=>{
  const data=[
    {'name':'高价','每晚价格（人民币）':2100,'温泉':true,'含早餐':true},
    {'name':'总价',priceCny:1500,unit:'total','温泉':true,'含早餐':true},
    {'name':'误标币种','每晚价格（人民币）':1500,currency:'GBP','温泉':true,'含早餐':true},
    {'name':'报价未注明每晚',priceCny:1200,'温泉':true,'含早餐':true},
    {'name':'仅供应早餐','每晚价格（人民币）':1000,'温泉':true,'早餐':'提供'},
    {'name':'起价','每晚价格（人民币）':'1500 元起','温泉':true,'含早餐':true},
  ];
  const plan=filterBoard([]);
  plan.cards[0].dataset.sources=[{kind:'structured',format:'json',text:JSON.stringify(data)}];
  plan.links[0].label='筛选';plan.cards[1].methodCall.steps=['筛选酒店'];
  const run=workflow({plan:()=>plan,google:()=>assert.fail(),assist:()=>assert.fail()});
  let receipt=(await run({boardId:'default'})).results[0];
  assert.equal(receipt.status,'partial');assert.equal(receipt.filtered.unknown,5);assert.equal(receipt.filtered.matched,0);
  plan.cards[0].dataset.sources[0].text=JSON.stringify(data.slice(0,1));
  receipt=(await run({boardId:'default'})).results[0];
  assert.equal(receipt.status,'empty');assert.equal(receipt.filtered.unknown,0);
});
test('two offers cannot supply each other’s missing facts and count as one property',async()=>{
  const plan=filterBoard([{kind:'structured',format:'json',text:JSON.stringify([
    {name:'同名','每晚价格（人民币）':1600,'含早餐':true}, {name:'同名','温泉':true}
  ])}]);
  plan.links[0].label='筛选';plan.cards[1].methodCall.steps=['筛选酒店'];
  const r=(await workflow({plan:()=>plan,google:()=>assert.fail(),assist:()=>assert.fail()})({boardId:'default'})).results[0];
  assert.deepEqual([r.filtered.matched,r.filtered.unknown,r.filtered.total],[0,1,1]);
});

test('map listing metadata outside the link wrapper is read from one hotel at a time',async()=>{
  const {googleMapResultCards}=await import('./app/canvas-method.mjs');
  function element(text, parentElement, attributes={}) {
    return {innerText:text,parentElement,...attributes,getAttribute(key){return this[key];},matches(){return Boolean(this.article);}};
  }
  const feed=element('酒店一和酒店二',null);
  const wrapper=element('两家酒店的全部内容',feed);
  const a=element('酒店一\n每晚 CNY 2000\n免费早餐',wrapper,{article:true});
  const b=element('酒店二\n无免费早餐',wrapper);
  const linkA=element('',element('',element('',a)),{href:'https://www.google.com/maps/place/A','aria-label':'酒店一'});
  const linkB=element('',element('',b),{href:'https://www.google.com/maps/place/B','aria-label':'酒店二'});
  feed.querySelectorAll=()=>[linkA,linkB];
  const rows=googleMapResultCards({querySelectorAll:()=>[feed]});
  assert.deepEqual(rows.map(r=>r.text),[a.innerText,b.innerText]);
  assert.ok(!rows[1].text.includes('CNY'));
});

test('local rows filter offline; an independent Agent target can be blocked without discarding local results',async()=>{
  const plan=filterBoard([{kind:'structured',format:'json',text:'[{"name":"边界","每晚价格（人民币）":2000,"温泉":true,"含早餐":true}]'}]);
  plan.cards[1].methodCall.steps=['筛选酒店'];plan.links[0].label='筛选';plan.cards[1].methodCall.output='酒店列表';
  const run=workflow({plan:()=>plan,readConfigured:()=>[],connections:()=>[],assist:()=>assert.fail(),google:()=>assert.fail()});
  assert.equal((await run({boardId:'default'})).results[0].filtered.matched,1);
  plan.cards.push({noteId:'sibling',resultCard:{expectation:'分析'}});
  plan.targets.push({id:'sibling',title:'分析',expectation:'分析'});
  const receipt=await run({boardId:'default'});
  assert.equal(receipt.results[0].status,'complete');
  assert.equal(receipt.results[1].status,'blocked');assert.match(receipt.results[1].text,/连接/);
});

test('partial multi-target agent receipt preserves valid targets; all-blocked and stale runs cannot replace old results',async()=>{
  const plan=boardFixture();
  plan.targets.push({id:'second',title:'另一项',expectation:'结果'});
  const result=(await workflow({plan:()=>plan,assist:fakeAgent({outputs:[{target:1,text:'有效结果',sources:['node:a']}],missing:'第一项缺少资料'})})({boardId:'default'})).results;
  assert.deepEqual(result.map(r=>r.text),['第一项缺少资料','有效结果']);assert.equal(result[0].status,'blocked');
  const save=()=>assert.fail('nothing may replace prior deliveries');
  await assert.rejects(workflow({plan:()=>plan,save,assist:async()=>{throw Error('服务断开');}})({boardId:'default'}),/服务断开/);
  await assert.rejects(workflow({plan:()=>plan,save,assist:async()=>{plan.cards[0].displayTitle='已变更';throw Error('服务断开');}})({boardId:'default'}),/运行期间.*变更/);
});
