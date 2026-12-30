import assert from 'node:assert/strict';
import {confirmTravelProject} from './fixtures/confirm-travel-project.mjs';
import {readIdeas} from '../desktop/app/travel-ideas.mjs';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';
import {reservationLink} from '../desktop/app/travel-gallery.mjs';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const key='quandeck.personal-knowledge.v1';
await withIsolatedPage({viewport:{width:1440,height:868},locale:'zh-CN'},async page=>{
const requests=[],errors=[];
let noLighthouse=false;
page.setDefaultTimeout(11000);
page.on('pageerror',e=>errors.push(e.message));
const shot=async name=>{if(process.env.QUANDECK_UI_OUTPUT)await page.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/booking-'+name+'.png',animations:'disabled'})};
const button=(target,name)=>target.getByRole('button',{name,exact:true});
const tab=name=>page.getByRole('tab',{name,exact:true}).click();
const read=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0],key);
const items=async()=> (await read()).projectTripPlan.days.flatMap(d=>d.items);
const send=async question=>{const box=page.getByLabel('继续梳理',{exact:true});await box.fill(question);await box.press('Enter')};
const right=page.locator('#qds-article'),booking=right.locator('.qds-bookings');
const editor=page.getByRole('dialog',{name:'安排到哪天'});
const stored=async()=>{await editor.getByRole('button',{name:/^(保存调整|加入行程|保存并调整)/}).click();await editor.waitFor({state:'hidden'})};
const width=async()=>assert.ok(await right.evaluate(n=>n.scrollWidth<=n.clientWidth+2),'booking panel should fit');
const sights=[['海湾灯塔','在堤岸看日出','海湾','景点','Bay Lighthouse'],['新港公园','沿河散步','新港','公园','Harbour Park']];
const tour=readTravelReceipt({answer:'沿海岸玩两天。',title:'海湾两日',area:'海湾',start:'2030-05-03',
  places:sights.map(([name,play,region,kind,local],i)=>['p'+(i+1),name,region,kind,play,'',local]),
  days:[{name:'海湾岸边',base:'海湾',events:[
    ['09:00','10:30','visit','海湾灯塔','','Bay Lighthouse','看海','p1'],
    ['12:00','13:00','visit','午餐','','Bay Lighthouse','附近用餐','p1'],
    ['14:30','15:30','train','前往新港','海湾站','新港站','时间待查'],
    ['16:00','16:30','car','前往住宿区','新港站','住宿区','出租车'],
    ['17:00','17:30','visit','入住酒店','','住宿区','待选']]},
  {name:'新港漫步',base:'新港',events:[
    ['09:30','11:00','visit','新港公园','','Harbour Park','散步','p2'],
    ['12:10','13:20','visit','午餐','','新港','用餐'],
    ['16:00','16:30','walk','返回住宿区','新港公园','住宿区','散步']]}]});
const dining=readIdeas({area:'新港',answer:'公园出来后在河边用餐。',picks:[
  ['青禾小馆','尝青蔬汤面','新港','餐厅','Green Kitchen','逛完新港公园，按你喜欢的清淡素食挑选','D2 12:10'],
  ['南岸食堂','尝本地豆腐','海湾','食堂','South Cafe','看完灯塔再用餐','D1 12:00'],
  ['风帆甜品店','点一份果冻','海湾','甜品店','Sail Pudding','沿堤岸散步时歇脚','D1']]});
const store='https://green-kitchen.example.org/green';
dining.sources=[['s','青禾小馆',store]];
Object.assign(dining.profiles[0],{sources:'s',reservation:reservationLink({page:store,html:'<a href="/tables">Book a table</a>'},'餐厅',['Green Kitchen'])});
dining.profiles[1].photos=[1,2].map(n=>({url:'https://example.org/broken'+n+'.jpg',page:store,caption:'南岸食堂',credit:'食堂'}));
const stay=readIdeas({area:'新港',answer:'第二天在公园附近出发。',picks:[
  ['白帆旅馆','提前确认寄存','新港','住宿','Harbour Inn','早晨去公园方便','D1 17:00']]});
const rides=readTravelReceipt({answer:'午餐后出发，预留进站时间。',sources:[['s','城际列车购票','https://example.org/tickets']],
  legs:[['14:20','15:20','train','海湾快线','海湾站','新港站','直达','','s','reference','单程票价待核'],
    ['14:40','15:45','bus','城际客车','海湾站','新港站','步行到东口','','','plan']]});
async function fixtures(){
  await page.evaluate(k=>{
    window.framesSeen=[];window.links=[];
    document.addEventListener('click',e=>{const a=e.target.closest('a[target="_blank"]');if(a){e.preventDefault();window.links.push(a.href)}},true);
    window.quandeckDesktop={
      readKnowledge:async()=>localStorage.getItem(k),
      compareKnowledge:async(a,b)=>{if(localStorage.getItem(k)!==a)return false;localStorage.setItem(k,b);return true},
      onNoteAnswerProgress:()=>()=>{},composeStudio:input=>window.answerFixture(input),
      notePlaceGuide:async input=>{
        if(input.coverOnly&&input.wikiOnly&&input.label==='Bay Lighthouse'&&input.lat===22&&input.lon===112)
          return {title:input.label,items:[],photos:[{url:'https://upload.wikimedia.org/wikipedia/commons/example.jpg',
            credit:'公开示例',source:'https://commons.wikimedia.org/wiki/File:Example.jpg'}]};
        throw Error('no public match');
      },
      travelPicture:async()=>'',googleNoteMapFrame:async request=>{
        window.framesSeen.push(request);
        const url=new URL('/__location',location.origin);
        url.searchParams.set('kind',request.purpose||'map');
        url.searchParams.set('label',request.from.label);
        url.searchParams.set('n',request.stops?.length||1);
        return url.href;
      }
    };
  },key);
}
try{
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await page.route('**/__location?*',route=>{
    const q=new URL(route.request().url()).searchParams;
    const label=q.get('label');
    if(noLighthouse&&label==='Bay Lighthouse'&&q.get('kind')==='guide')
      return route.fulfill({contentType:'text/html',body:'<script>parent.postMessage({guideError:"Google Maps 暂未匹配到这个地点。"},"*")</script>'});
    const pins=Array.from({length:Number(q.get('n'))},(_,i)=>[112+i*.01,22+i*.01]);
    const messages=q.get('kind')==='guide'?[{guide:{title:label,summaryProvider:'Google Maps',items:[],
      photos:[{url:'https://lh3.googleusercontent.com/'+encodeURIComponent(label),credit:'示例摄影者',authors:[{name:'示例摄影者'}],source:'https://maps.google.com/'}]}}]:
      [{mapReady:true},{drawing:{pins,journeys:[]}}];
    return route.fulfill({contentType:'text/html',body:'<script>for(const x of '+JSON.stringify(messages)+')parent.postMessage(x,"*")</script>'});
  });
  await page.route(/^https:\/\/(?:lh3\.googleusercontent\.com|upload\.wikimedia\.org)\//,r=>r.fulfill({contentType:'image/svg+xml',
    body:'<svg xmlns="http://www.w3.org/2000/svg" width="420" height="290"><rect width="420" height="290" fill="#b1cfbe"/></svg>'}));
  await page.exposeFunction('answerFixture',input=>{
    const {mode,noteId,requestId,revision,question}=input;
    requests.push(input);
    const shape=mode==='plan'?tour:/住宿/.test(question)&&mode==='ideas'?stay:/餐饮|餐厅/.test(question)?dining:
      mode==='consult'?rides:readIdeas({area:'海湾',answer:'看看海湾灯塔。',picks:sights});
    const ground=shape.places[0]?.[6]==='Bay Lighthouse'?{media:[{id:'p1',precise:true,xy:[112,22],
      matched:'Bay Lighthouse',reference:'https://en.wikipedia.org/wiki/Example'}]}:undefined;
    return {mode,noteId,requestId,revision,sourceIds:[noteId+'@'+revision],at:new Date().toISOString(),shape,ground,stats:[],raw:'合成回执'};
  });
  await page.goto(origin,{timeout:60000});
  const start=page.getByLabel('写下想法',{exact:true});
  await start.waitFor();
  assert.ok(await page.evaluate(k=>!window.quandeckDesktop&&!JSON.parse(localStorage.getItem(k))?.notes.length,key));
  await fixtures();
  await start.fill('我想去海湾');await start.press('Enter');
  const first=await confirmTravelProject(page,key,requests);
  assert.equal(first.studio.turns[0].dialogue,true);
  assert.equal(await page.evaluate(()=>window.framesSeen.filter(f=>f.coverOnly).length),0);
  // This booking fixture exercises recovery of Maps covers from a historical
  // recommendations turn. New native conversations use only supplied images.
  await page.evaluate(async()=>{
    const {mutateKnowledge}=await import('/src/data/knowledgeStore.ts');
    await mutateKnowledge(lib=>{delete lib.notes[0].studio.turns[0].dialogue});
  });
  await right.locator('.qds-tile img[data-ready]').nth(1).waitFor();
  await button(right,'查看海湾灯塔').locator('img[data-ready][src*="googleusercontent.com"]').waitFor();
  assert.equal(await page.evaluate(()=>window.framesSeen.filter(r=>r.purpose==='guide'&&r.coverOnly&&r.from.label==='Bay Lighthouse').length),1);
  await button(right,'想去 · 海湾灯塔').click();
  await button(right,'想去 · 新港公园').click();
  await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes[0].studio.favorites.length===2,key);
  await send('我喜欢清淡素食，玩两天');
  await page.locator('.qds-answer').nth(1).waitFor();
  await send('帮我生成行程');
  await page.locator('.qds-thread .qds-receipt').last().click();
  assert.equal(await right.locator('.qds-proposal,.qds-trip-outline').count(),0);
  await button(page,'采用到行程').click();
  await page.waitForFunction(k=>!!JSON.parse(localStorage.getItem(k)).notes[0].projectTripPlan,key);
  const before=await read();
  const lunch=before.projectTripPlan.days[1].items[1];
  const legs=before.projectTripPlan.days[0].items;
  await tab('预订');await booking.waitFor();
  assert.equal(await button(booking,'标记已订').count(),0);
  assert.doesNotMatch(await booking.innerText(),/返回住宿区|前往住宿区/);
  await send('按照我的行程，给我餐饮推荐');
  await page.locator('.qds-thread .qds-suggestion button[title=青禾小馆]').last().waitFor();
  assert.equal(await page.locator('.qds-suggestions .qds-text').count(),0);
  assert.equal(requests.at(-1).mode,'ideas');
  assert.match(requests.at(-1).context,/新港公园/);
  assert.match(requests.at(-1).context,/D2.*12:10.*午餐/);
  assert.match(requests.at(-1).context,/清淡素食/);
  await tab('想法');
  const newest=right.getByRole('region',{name:'最新推荐'});
  await newest.locator('img[data-ready]').nth(2).waitFor();
  assert.equal(await newest.locator('.qds-photo-credit').count(),3);
  assert.match(await newest.innerText(),/示例摄影者/);
  assert.match(await newest.innerText(),/05\/04 12:10.*逛完新港公园/);
  assert.deepEqual((await read()).studio.favorites,before.studio.favorites);
  assert.deepEqual((await read()).projectTripPlan,before.projectTripPlan);
  await shot('ideas');
  await button(newest,'在地图上看').press('Enter');
  await page.waitForFunction(k=>Object.values(JSON.parse(localStorage.getItem(k)).notes[0].travelSnapshots?.maps||{}).some(m=>Object.keys(m.pins).length===3),key);
  const route=await page.evaluate(()=>window.framesSeen.filter(f=>!f.purpose||f.purpose==='map').at(-1));
  assert.deepEqual(route.stops.map(p=>p.label),['Green Kitchen','South Cafe','Sail Pudding']);
  assert.deepEqual(route.legs,[]);
  assert.doesNotMatch(JSON.stringify(route),/清淡素食|推荐理由/);
  await page.locator('.qds-unmapped').waitFor({state:'hidden'});
  await button(right,'下一站').click();
  assert.match(await right.locator('.qds-map-card').innerText(),/南岸食堂/);
  await button(right,'全部推荐').click();
  await page.waitForFunction(()=>window.framesSeen.some(f=>f.stops?.length===5&&f.legs?.length===0));
  await tab('预订');
  await button(booking,'餐饮').click();
  await button(booking,'选这家 · 青禾小馆').waitFor();
  await width();await shot('dining');
  await button(booking,'选这家 · 青禾小馆').press('Enter');
  const slot=editor.getByLabel('使用原行程时段');
  assert.equal(await slot.inputValue(),lunch.id);
  await slot.selectOption(legs[1].id);await editor.getByText(/将「午餐」换成/).waitFor();
  await page.keyboard.press('Escape');
  assert.deepEqual((await read()).projectTripPlan,before.projectTripPlan);
  await button(booking,'选这家 · 青禾小馆').click();
  await shot('pick');await stored();
  const chosen=booking.locator('.qds-booking').filter({hasText:'青禾小馆'});
  await chosen.getByRole('link',{name:'去订座'}).click();
  assert.equal(await page.evaluate(()=>window.links.at(-1)),'https://green-kitchen.example.org/tables');
  const visits=await items();
  assert.equal(visits.length,8);
  const saved=visits.find(i=>i.id===lunch.id);
  assert.equal(saved.title,'青禾小馆');assert.deepEqual(saved.visitTime,lunch.visitTime);assert.ok(!saved.confirmedBooking);
  assert.equal(saved.map.from.label,'Green Kitchen');
  await button(chosen,'标记已订').click();
  await button(chosen,'已订').waitFor();
  assert.ok((await items()).find(i=>i.id===lunch.id).confirmedBooking);
  await button(chosen,'已订').press('Enter');await button(chosen,'标记已订').waitFor();
  await button(chosen,'标记已订').click();await button(chosen,'已订').waitFor();
  await tab('日历');await right.getByText('青禾小馆',{exact:true}).first().waitFor();
  await tab('行程');await right.getByText('青禾小馆',{exact:true}).first().waitFor();
  await tab('预订');await button(booking,'住宿').click();
  await button(booking,'推荐住宿').click();
  await button(booking,'选这家 · 白帆旅馆').click();
  assert.equal(await slot.inputValue(),legs[4].id);
  await stored();
  const hotel=booking.getByRole('link',{name:'去 Booking.com 查房'});
  assert.match(new URL(await hotel.getAttribute('href')).searchParams.get('ss'),/Harbour Inn 新港/);
  await button(booking,'交通').click();
  await button(booking,'推荐交通').click();
  await button(booking,'选择方案 · 海湾快线').waitFor();
  const original=(await read()).studio.turns.at(-1);
  const retry=button(page.locator('.qds-turn').last(),'重新生成');
  await retry.click();
  await page.waitForFunction(([k,first])=>{
    const t=JSON.parse(localStorage.getItem(k)).notes[0].studio.turns.at(-1);
    return t.id!==first&&t.result;
  },[key,original.id]);
  const again=(await read()).studio.turns.at(-1);
  assert.deepEqual(again.bookingFor,original.bookingFor);
  assert.equal(again.mode,'consult');
  await width();await shot('rides');
  await button(booking,'选择方案 · 海湾快线').click();await stored();
  await booking.getByRole('link',{name:'查看购票来源'}).waitFor();
  const ride=(await items()).find(i=>i.id===legs[2].id);
  assert.equal(ride.title,'海湾快线');assert.equal(ride.visitTime.start,'14:20');
  assert.equal(ride.journey.turn,again.id);
  assert.equal(ride.journey.basis,'reference');
  assert.equal((await items()).length,8);
  assert.equal(await booking.locator('.qds-ride-choice').count(),0);
  await retry.click();
  await page.getByText(/行程或条件已变化，请在预订中/).first().waitFor();
  assert.equal((await read()).studio.turns.at(-1).id,again.id);
  await page.setViewportSize({width:1000,height:820});
  await width();await shot('narrow');
  await page.setViewportSize({width:1440,height:868});
  const savedNote=await read();
  const mirrored=await page.evaluate(async k=>{
    const {readTripPlan}=await import('/ui/workbench/tripPlanStore.ts');
    const data=JSON.parse(localStorage.getItem(k));
    return readTripPlan(data,data.notes[0].studio.work.owner.project,'海湾');
  },key);
  assert.deepEqual(mirrored.days,savedNote.projectTripPlan.days);
  assert.doesNotMatch(JSON.stringify(savedNote),/googleusercontent\.com|示例摄影者/);
  noLighthouse=true;
  await page.reload();
  await page.getByRole('navigation',{name:'主导航'}).waitFor();
  await fixtures();
  assert.deepEqual((await read()).projectTripPlan,savedNote.projectTripPlan);
  if(!await page.locator('.qds-work').count()){
    await button(page.getByRole('navigation',{name:'主导航'}),'帮你记').click();
    await page.getByText(savedNote.title,{exact:true}).first().click();
  }
  await tab('想法');
  await button(right,'查看海湾灯塔').locator('img[data-ready][src*="wikimedia.org"]').waitFor();
  const historical=page.locator('.qds-suggestions').first();
  await historical.scrollIntoViewIfNeeded();await historical.locator('img[data-ready][src*="wikimedia.org"]').first().waitFor();
  await historical.locator('img[data-ready][src*="googleusercontent.com"]').first().waitFor();
  await tab('预订');
  await booking.locator('.qds-booking').filter({hasText:'青禾小馆'}).getByText('已订').waitFor();
  assert.deepEqual(errors,[]);
  console.log('Trip bookings passed from first idea through itinerary, preferences, historical photos, map, slots, external handoff, rail, calendar, project and reload.');
}catch(e){
  console.error('Requests',requests.map(r=>r.mode),errors);
  console.error((await page.locator('body').innerText()).slice(-1150));
  await shot('failed');throw e;
}
});
