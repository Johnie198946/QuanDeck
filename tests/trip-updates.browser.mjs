import assert from 'node:assert/strict';
import {readIdeas} from '../desktop/app/travel-ideas.mjs';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';

const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({channel:'chrome',headless:true});
const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const key='quandeck.personal-knowledge.v1';
const page=await browser.newPage({viewport:{width:1440,height:852},locale:'zh-CN'});
page.setDefaultTimeout(10500);
page.setDefaultNavigationTimeout(60000);
const problems=[],requests=[];
page.on('pageerror',e=>problems.push(e.message));
const shot=async n=>{
  if(!process.env.QUANDECK_UI_OUTPUT)return;
  await page.evaluate(async()=>{
    await document.fonts.ready;
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    await Promise.allSettled(document.getAnimations().filter(a=>a.effect?.getComputedTiming().endTime<700).map(a=>a.finished));
  });
  await page.screenshot({animations:'disabled',path:process.env.QUANDECK_UI_OUTPUT+'/updates-'+n+'.png'});
};
const button=(n,where=page)=>where.getByRole('button',{name:n,exact:typeof n==='string'}).first();
const panel=page.locator('#qds-article');
const tab=n=>page.getByRole('tab',{name:n,exact:true}).click();
const read=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes.find(n=>n.id==='trip-check'),key);
const open=async()=>{
  await button('帮你记',page.getByRole('navigation',{name:'主导航'})).click();
  await button('海湾三站').click();
  await page.getByRole('tablist',{name:'笔记视图'}).waitFor();
};
const selection=panel.locator('[data-scope=explore]');
const inbox=page.locator('.qr-reply-inbox');
const trigger=page.locator('.qds-inbox');
let finish,block=false,fail=false,missing=false;
const release=()=>{assert.ok(finish);finish();finish=undefined};
const waitCall=async n=>{
  const timeout=Date.now()+8000;
  while(requests.length<n&&Date.now()<timeout)await new Promise(r=>setTimeout(r,30));
  assert.equal(requests.length,n);
};
const initial=readIdeas({area:'海湾',answer:'沿岸走一走',picks:[
  ['海湾灯塔','看海景','北岸','景点','Bay Lighthouse'],
  ['晴空公园','看落日','南岸','公园','Sun Park'],
  ['青禾小馆','吃面条','南岸','餐厅','Green Kitchen']
]});
for(const p of initial.profiles)Object.assign(p,{hours:'08:00–16:00',fee:'免费',booking:'无需预约',address:'滨海路'});
const newIdeas=readIdeas({area:'海湾',answer:'再给你一处新的地点',picks:[
  ['海湾灯塔','看海景','北岸','景点','Bay Lighthouse'],
  ['银沙小岛','沙滩散步','东岛','海岛','Sand Island']
]});
const initialRides=readTravelReceipt({answer:'海湾车次',legs:[['10:20','11:00','train','滨海快车','北站','南站','直达','','s','reference','20 元']]});
const baselineFlight=readTravelReceipt({answer:'航班',flights:[['海湾航空','BL003','北港','南港','2031-06-01','09:40','11:10','票价待核','s']]});
const mock=async()=>{
  await page.evaluate(k=>{
    window.quandeckDesktop={readKnowledge:async()=>localStorage.getItem(k),
      compareKnowledge:async(a,b)=>{if(localStorage.getItem(k)!==a)return false;localStorage.setItem(k,b);return true},
      onNoteAnswerProgress:()=>()=>{},composeStudio:input=>window.tripResponse(input),notePlaceGuide:async()=>({photos:[]})};
  },key);
};
try{
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await page.exposeFunction('tripResponse',async input=>{
    const {noteId,revision,requestId,mode,operation}=input;
    requests.push(input);
    if(block)await new Promise(r=>{finish=r});
    if(fail)throw Error('没有收到公开资料');
    const scope=operation?.focus?.scope;
    const facts=scope==='transport'||scope==='flights'?[[1,'出发','10:35','s1'],[1,'抵达','11:15','s1']]:
      operation?.focus?.keys.flatMap((_,i)=>[[i+1,'营业时间',i?'08:00–16:00':'09:00–17:00','s1'],[i+1,'费用','免费','s1'],[i+1,'预约','无需预约','s1'],[i+1,'地址','滨海路','s1']]);
    const raw={answer:'按现有信息核对完成。',facts,check:operation?.kind==='review'?['留出换乘时间']:[],
      sources:missing?[]:[['s1','营业公告','https://example.org/open']]};
    const shape=mode==='ideas'||mode==='explore'?newIdeas:operation?.kind==='transport'&&input.question.includes('推荐')?initialRides:readTravelReceipt(raw);
    return {mode,noteId,revision,requestId,shape,raw:JSON.stringify(raw),at:new Date().toISOString(),sourceIds:[noteId+'@'+revision],stats:[]};
  });
  await page.goto(origin);
  await page.getByRole('navigation',{name:'主导航'}).waitFor();
  await page.evaluate(async({k,initial,baselineFlight})=>{
    if(window.quandeckDesktop||JSON.parse(localStorage.getItem(k)||'{}').notes?.length)throw Error('Only use an empty browser profile');
    const {localDataSource}=await import('/src/data/repository.ts');
    const {newTripDay,newTripItem}=await import('/src/data/tripPlan.ts');
    const {newStudio}=await import('/src/data/studioStore.ts');
    const {projectId}=await localDataSource.createProject({name:'海岸出发'});
    const at=new Date().toISOString(),id='trip-check';
    const turn=(id2,mode,shape)=>({at,id:id2,mode,question:'私人对话不应进入核对',result:{at,requestId:id2,revision:1,noteId:id,mode,
      sourceIds:[id+'@1'],stats:[],raw:'',shape}});
    const note={id,title:'海湾三站',body:'私人行前备忘',revision:1,attachments:[],history:[],expansions:[],createdAt:at,updatedAt:at,
      studio:{...newStudio('海湾',true),trip:{destination:'海湾',days:1,when:'六月',companions:'私人朋友'},
        turns:[turn('initial','ideas',initial),turn('flight','flights',baselineFlight)],work:{owner:{project:projectId},refs:[]}},
      projectTripPlan:{title:'海湾三站',revision:2,ideas:[],days:[{...newTripDay('出发'),items:[
        {...newTripItem('保留这一站'),timeLocked:true,visitTime:{start:'09:00',minutes:30}},
        {...newTripItem('已订的午餐'),category:'food',confirmedBooking:true,visitTime:{start:'12:00',minutes:50}}
      ]}],schedule:{startDate:'2031-06-01',dayCount:1,heldIdeaIds:[],automaticIds:[]}}};
    localStorage.setItem(k,JSON.stringify({schema:1,decisions:[],notes:[note]}));
  },{k:key,initial,baselineFlight});
  await page.reload();await open();await mock();
  const before=(await read()).projectTripPlan;
  await trigger.click();await inbox.getByText(/还没有动态/).waitFor();await page.keyboard.press('Escape');
  await tab('探索');await shot('start');
  block=true;
  await button(/^核对地点/,selection).click();await waitCall(1);
  await selection.getByText(/正在查找公开来源/).waitFor();
  assert.ok(await button(/^正在核对/,selection).isDisabled());
  assert.equal(await panel.locator('.qds-tile').count(),3);
  assert.equal(requests[0].operation.focus.keys.length,3);
  assert.doesNotMatch(requests[0].context,/私人|已订的午餐|保留这一站/);
  assert.ok(!requests[0].pictures&&!requests[0].workspace);
  await shot('busy');
  await tab('日历');block=false;release();
  await trigger.getByText('1',{exact:true}).waitFor();
  assert.equal(await page.getByRole('tab',{name:'日历'}).getAttribute('aria-selected'),'true');
  assert.deepEqual((await read()).projectTripPlan,before);
  await trigger.click();await inbox.getByText(/1 项有差异/).waitFor();await shot('inbox');
  await inbox.getByRole('listitem').first().getByRole('button').click();
  await page.locator('.qds-turn:focus').waitFor();
  await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes.find(n=>n.id==='trip-check').readReceiptIds?.length===1,key);
  await tab('探索');
  const report=selection.getByRole('region',{name:'地点核对结果'});
  const fold=report.locator('.qds-report-fold>summary');
  await report.getByText('营业时间推迟 1 小时',{exact:true}).waitFor();
  assert.equal(await report.locator('.qds-report-old').innerText(),'原记录 08:00–16:00');
  assert.equal(await report.locator('.qds-check-lead .qd-sr-only').textContent(),'09:00–17:00');
  assert.equal(await report.locator('.qds-report-source').getAttribute('href'),'https://example.org/open');
  assert.equal(await report.locator('.qds-report-source').innerText(),'营业公告');
  assert.equal(await report.getAttribute('data-arrived'),null);
  assert.equal(await selection.locator('[data-status=different]').count(),1);
  assert.equal(await selection.locator('[data-status=same]').count(),11);
  assert.equal(await selection.locator('a:visible').count(),1);
  const unchanged=selection.locator('[data-status=same]');
  assert.equal(await unchanged.first().isVisible(),false);
  assert.ok(await selection.locator('[data-status=different]').isVisible());
  await shot('compare');
  await fold.press('Enter');
  await unchanged.first().waitFor();
  assert.equal(await selection.locator('[data-status=same]:visible').count(),11);
  assert.equal(await report.locator('.qds-report-matches li').count(),3);
  assert.equal(await selection.locator('a:visible').count(),4);
  for(const link of await selection.locator('a:visible').all())assert.equal(await link.getAttribute('href'),'https://example.org/open');
  await shot('details');
  await fold.press('Space');
  await unchanged.first().waitFor({state:'hidden'});
  assert.equal(await selection.locator('a:visible').count(),1);
  assert.equal(await report.locator('summary:focus').count(),1);
  const replay=button('回放时间变化',report);
  await replay.click();
  await report.locator('.qds-dial-hour').waitFor();
  assert.deepEqual(await report.evaluate(el=>[...new Set(el.getAnimations({subtree:true}).map(a=>a.animationName))]
    .filter(name=>['qds-dial-shift','qds-digit-change'].includes(name)).sort()),['qds-dial-shift','qds-digit-change']);
  assert.equal(requests.length,1);
  await page.emulateMedia({reducedMotion:'reduce'});
  await replay.waitFor({state:'detached'});
  assert.equal(await report.evaluate(el=>el.getAnimations({subtree:true}).length),0);
  await page.emulateMedia({reducedMotion:'no-preference'});
  await replay.waitFor();
  assert.equal(await report.getAttribute('data-arrived'),null);
  block=true;
  await button(/^重新核对/,selection).click();await waitCall(2);
  await report.getByText('上次结果').waitFor();
  assert.equal(await report.locator('.qds-report-source').count(),1);
  block=false;release();
  await selection.getByText('12 项与上次一致',{exact:true}).waitFor();
  assert.match(await selection.locator('.qds-check-lead').innerText(),/原记录/);
  assert.doesNotMatch(await selection.locator('.qds-check-lead').innerText(),/→/);
  assert.equal(await replay.count(),0);
  assert.equal(await report.getAttribute('data-tone'),'change');
  await shot('repeat');
  assert.equal(await trigger.locator('[data-new=true]').count(),0);
  await button('筛选已找到的地点',panel).click();await panel.getByLabel('在结果中找').fill('晴空');
  await button(/^核对地点.*1 处/,selection).waitFor();
  missing=true;await button(/^核对地点/,selection).click();await waitCall(3);
  await selection.getByText('4 项待核实',{exact:true}).waitFor();
  assert.equal(await report.getAttribute('data-tone'),'pending');
  assert.equal(await report.locator('a').count(),0);
  assert.equal(await replay.count(),0);
  assert.match(requests[2].context,/晴空/);assert.doesNotMatch(requests[2].context,/海湾灯塔|青禾/);
  missing=false;
  await tab('预订');await button('餐饮',panel).click();await button(/^核对餐厅/,panel).click();await waitCall(4);
  await panel.locator('[data-scope=food] .qds-check-result>details>summary').waitFor();assert.equal(requests[3].operation.focus.scope,'food');
  await button('交通',panel).click();
  await button('推荐交通',panel).click();await waitCall(5);await button(/选择方案 · 滨海快车/,panel).waitFor();
  fail=true;await button('重新推荐',panel).click();await waitCall(6);await panel.getByText(/保留上次的方案/).waitFor();
  assert.ok(await button(/选择方案 · 滨海快车/,panel).isVisible());fail=false;
  await button(/^核对班次/,panel).click();await waitCall(7);
  await panel.locator('[data-scope=transport] .qds-check-result>details>summary').waitFor();await shot('transport');
  assert.equal(requests[6].operation.focus.scope,'transport');
  await button('按原方案预填 · 滨海快车',panel).waitFor();
  await panel.locator('.qds-ride-choice').getByText(/核对有差异.*10:35/).waitFor();
  assert.equal(await panel.locator('.qds-ride-choice').getByText('选这班',{exact:true}).count(),0);
  await page.locator('.qds-time-choices').getByText('按原方案预填',{exact:true}).first().waitFor();
  if(baselineFlight.flights.length){
    await button(/^核对航班时刻/,panel).click();await waitCall(8);await panel.locator('[data-scope=flights] .qds-check-result>details>summary').waitFor();
    assert.equal(requests[7].operation.focus.scope,'flights');
  }
  await tab('行程');await button('核对行程',panel).click();await panel.getByText('1 项待确认',{exact:true}).first().waitFor();
  assert.equal(requests.at(-1).operation.kind,'review');
  await tab('地图');await button('核对路线',panel).click();await panel.locator('.qds-plan-recheck').getByText('查看结果').waitFor();
  assert.equal(requests.at(-1).operation.day,1);await shot('map');
  assert.deepEqual((await read()).projectTripPlan,before);
  await tab('想法');
  const recommend=panel.locator('.qds-trip-start .qds-more-ideas');
  await recommend.waitFor();
  assert.equal(await panel.locator('.qds-more-ideas').count(),1);
  await shot('more');
  await recommend.click();
  await panel.getByText('新增 1 处地点',{exact:true}).waitFor();await shot('ideas');
  assert.deepEqual((await read()).projectTripPlan,before);
  await tab('预订');await button('餐饮',panel).click();block=true;
  const count=requests.length;
  await button(/重新核对|核对餐厅/,panel.locator('[data-scope=food]')).click();await waitCall(count+1);
  await button('首页',page.getByRole('navigation',{name:'主导航'})).click();
  const back=button(/海湾三站.*餐厅核对/,page.getByRole('navigation',{name:'继续处理笔记'}));
  await back.waitFor();block=false;release();await back.getByText('查看回复').waitFor();await shot('home');
  await back.click();await panel.locator('[data-scope=food] .qds-check-result>details>summary').waitFor();
  assert.equal(await page.getByRole('tab',{name:'预订'}).getAttribute('aria-selected'),'true');
  assert.equal(await button('餐饮',panel).getAttribute('aria-pressed'),'true');
  await page.setViewportSize({width:920,height:600});await page.emulateMedia({reducedMotion:'reduce'});
  await shot('narrow');
  assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+2));
  await trigger.click();await button(/全部记录/,inbox).click();await shot('all');
  assert.equal(await inbox.locator('li em').count(),0);
  assert.ok(await inbox.locator('ul').evaluate(ul=>ul.scrollWidth<=ul.clientWidth&&
    [...ul.children].filter(row=>row.getBoundingClientRect().bottom<=ul.getBoundingClientRect().bottom).length>=5));
  await button('全部标为已读',inbox).click();
  await trigger.locator('[data-new=true]').waitFor({state:'detached'});
  await inbox.locator('header button:focus').waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.qds-inbox:focus').count(),1);
  await page.reload();await open();
  assert.equal(await trigger.locator('[data-new=true]').count(),0);
  await trigger.click();await inbox.getByText(/素材识别|地点核对/).first().waitFor();await page.keyboard.press('Escape');
  await tab('探索');
  await button('筛选已找到的地点',panel).click();
  await panel.getByLabel('在结果中找').fill('青禾');
  await button(/^核对地点.*1 处/,selection).waitFor();
  assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+2));
  await shot('narrow-filter');
  await page.setViewportSize({width:860,height:480});
  const chat=button('对话',page.locator('.qds-trip-nav'));
  await chat.waitFor();
  const position=await panel.evaluate(el=>{el.scrollTop=80;return el.scrollTop});
  assert.ok(position>0);
  await chat.click();
  await panel.waitFor({state:'hidden'});
  await tab('地图');
  const mapTabs=panel.getByRole('group',{name:'选择地图日期'});
  await mapTabs.getByRole('button',{name:'地点',pressed:true}).waitFor();
  await chat.click();
  await panel.waitFor({state:'hidden'});
  await tab('地图');
  await mapTabs.getByRole('button',{name:'地点',pressed:true}).waitFor();
  await tab('探索');
  await button(/^核对地点.*1 处/,selection).waitFor();
  assert.equal(await panel.getByLabel('在结果中找').inputValue(),'青禾');
  assert.equal(await panel.evaluate(el=>el.scrollTop),position);
  await page.setViewportSize({width:1440,height:852});
  await chat.waitFor({state:'detached'});
  assert.equal(await page.getByRole('tablist',{name:'笔记视图'}).count(),1);
  assert.equal(await page.getByRole('tab',{name:'探索',selected:true}).count(),1);
  await mock();
  await page.emulateMedia({reducedMotion:'no-preference'});
  block=true;
  const currentCount=requests.length;
  await button(/^核对地点.*1 处/,selection).click();await waitCall(currentCount+1);
  await selection.locator('.qds-place-wait').getByText('青禾小馆',{exact:true}).waitFor();
  // Check both compositing layers. An opaque highlight can hide a fully
  // visible tile, and replacing the tile animation can restart its entrance.
  const sample=panel.locator('.qds-tile').first().evaluate(el=>new Promise(resolve=>{
    const deadline=performance.now()+5000;
    const next=()=>{
      if(performance.now()>deadline)return resolve('No highlight');
      if(el.dataset.updated!=='change')return requestAnimationFrame(next);
      const animation=el.getAnimations({subtree:true}).find(a=>'animationName' in a&&a.animationName==='qds-found-row');
      const backdrop=getComputedStyle(el,'::after').backgroundColor;
      if(!animation)return resolve({backdrop});
      animation.finished.then(()=>requestAnimationFrame(()=>resolve({backdrop,opacity:getComputedStyle(el).opacity,
        running:el.getAnimations().some(a=>a.playState==='running')})),()=>resolve('Highlight was cancelled'));
    };
    next();
  }));
  block=false;release();
  assert.deepEqual(await sample,{backdrop:'rgba(0, 0, 0, 0)',opacity:'1',running:false});
  assert.equal(await report.locator('.qds-report-heading b').innerText(),'青禾小馆');
  await page.setViewportSize({width:320,height:780});
  assert.ok(await report.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await button('查看核对回复',report).click();
  await page.locator('.qds-turn:focus').waitFor();
  assert.deepEqual((await read()).projectTripPlan,before);
  assert.deepEqual(problems,[]);
  console.log('PASS visible scope, actual new count, repeat, pending evidence, comparisons, failed transport refresh, route, schedule, inbox, keyboard and restart',requests.length);
}catch(e){
  if(finish)release();
  await shot('failure');console.error(problems,requests.map(r=>r.operation?.focus?.scope||r.operation?.kind||r.mode),(await page.locator('body').innerText()).slice(-1150));throw e;
}finally{await browser.close()}
