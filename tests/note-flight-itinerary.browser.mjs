// Both entry points must retain the same flight, including its connection, after reopening.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const origin=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const out=process.env.QUANDECK_UI_OUTPUT;
if(out)await mkdir(out,{recursive:true});
await withIsolatedPage({viewport:{width:1440,height:920},deviceScaleFactor:1,serviceWorkers:'block'},async page=>{
await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
page.setDefaultTimeout(20000);
const nav=name=>page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name,exact:true});
const dialog=()=>page.getByRole('dialog',{name:'查航班',exact:true});
const title='航班记录回归';
const projectName='机场行程检查';
const shelf='quandeck.personal-knowledge.v1';
const travelDate=new Date(Date.now()+45*86400_000).toISOString().slice(0,10);
const segments=[['HKG','ICN',travelDate+'T07:30',travelDate+'T12:05','QA101'],['ICN','KIX',travelDate+'T15:15',travelDate+'T17:05','QA102']];
async function fillTicket() {
 const modal=dialog();
 await modal.getByRole('button',{name:'录入已确认航班'}).click();
 for(const [i,[from,to,leave,land,no]] of segments.entries()){
   if(i)await modal.getByRole('button',{name:'添加航段'}).click();
   const leg=modal.locator('.qfc-manual-leg').nth(i);
   for(const [label,value] of Object.entries({'出发机场':from,'到达机场':to,'起飞时间':leave,'抵达时间':land,'航空公司':'回归测试航司','航班号':no}))await leg.getByLabel(label,{exact:true}).fill(value);
 }
 await modal.getByRole('button',{name:'加入行程'}).click();
 await modal.waitFor({state:'hidden'});
}
async function openNote(){await nav('帮你记').click();await page.getByRole('button',{name:title,exact:true}).click();}
async function openProject(name){
 await nav('帮你管').click();await page.getByRole('button',{name:'打开项目：'+name,exact:true}).click();
 await page.getByRole('button',{name:name===projectName?'行程攻略':'成果笔记',exact:true}).click();
}
async function confirmed(){
 const card=page.getByRole('region',{name:'航班行程',exact:true});
 await card.waitFor();const raw=await card.textContent();
 for(const val of ['HKG','KIX','17:05','07:30'])assert.ok(raw.includes(val),val+' missing');
 return card;
}
function assertSnapshot(fields){
 const saved=JSON.parse(fields.itinerary);
 assert.equal(saved.version,1);
 assert.deepEqual(saved.outbound.segments.map(s=>[s.from,s.to,s.departure.replace(' ','T'),s.arrival.replace(' ','T'),s.number]),segments);
 assert.equal(saved.outbound.segments[0].airline,'回归测试航司');
 assert.equal(fields.source,'自行核对');
}
try{
 await page.goto(origin,{timeout:60000});await nav('帮你管').waitFor();
 const genericName='普通项目航班回归';
 const id=await page.evaluate(async({title,projectName,genericName,shelf})=>{
   const {localDataSource:api}=await import('/src/data/repository.ts');
   const {projectId}=await api.createProject({name:projectName,outcomeNoteTemplate:'travel'});
   const {projectId:generic}=await api.createProject({name:genericName,outcomeNoteTemplate:'notebook'});
   const {analysisNoteId}=await import('/src/data/projectAnalysisIdentity.ts');
   const {blankNote}=await import('/src/components/knowledge/noteDraft.ts');
   const {emptyTripPlan,newTripDay}=await import('/src/data/tripPlan.ts');
   const {mutateKnowledge}=await import('/src/data/knowledgeStore.ts');
   const plan=emptyTripPlan(projectName);plan.days.push(newTripDay());plan.revision=1;
   // In a general notebook the flight section is shown only once a search
   // or itinerary has been saved. Start with a cached reference, then add
   // a separate manually confirmed flight and verify both survive reopening.
   const sourceUrl='https://hk.trip.com/flights/showfarefirst?dcity=HKG&acity=KIX';
   const query={kind:'flights',from:'HKG',to:'KIX',date:'2035-02-03',adults:1,cabin:1,
     offers:[{source:'trip-mcp',airline:'测试航空',flightNumber:'QA590',departure:'07:30',arrival:'12:00',stops:0,
       price:2140,currency:'HKD',priceBasis:'每人单程',sourceUrl}]};
   await mutateKnowledge(l=>l.notes.push({...blankNote(analysisNoteId(generic)),title:genericName,projectFlights:[
     {id:'reference',revision:'1',fields:{category:'航班',from:query.from,to:query.to,date:query.date,flightReference:JSON.stringify(query)}}
   ]}));
   await mutateKnowledge(l=>l.notes.push({...blankNote(analysisNoteId(projectId)),title:projectName,projectTripPlan:plan},{...blankNote('flight-qa'),title,body:'出发安排\n\n转机备忘\n\n---\n\n核对起飞时间'}));
   return analysisNoteId(projectId);
 },{title,projectName,genericName,shelf});
 await page.reload({timeout:60000});
 await openNote();await page.getByRole('button',{name:'添加组件',exact:true}).click();
 await page.locator('.qnb-menu').getByRole('button',{name:'航班',exact:true}).click();
 const modal=dialog();await modal.waitFor();
 for(const [name,value] of Object.entries({'出发机场':'HKG','到达机场':'KIX','出发日期':travelDate}))await modal.getByLabel(name,{exact:true}).fill(value);
 const search=modal.getByRole('button',{name:'搜索航班',exact:true});
 assert.doesNotMatch(await modal.innerText(),/Google Flights|KAYAK|供应商报价设置|SerpApi|演示/);
 await search.click();
 await modal.getByRole('alert').filter({hasText:'请在 QuanDeck 桌面端搜索航班。'}).waitFor();
 assert.equal(page.context().pages().length,1);
 await page.evaluate(()=>{
   window.flightQueries=[];
   window.quandeckDesktop={lookupFlightReferences:async (query,progress)=>{
     window.flightQueries.push(query);
     const preview={kind:'flights',...query,offers:[{airline:'测试航空',flightNumber:'UO8201',departure:'08:00',arrival:'13:00',stops:0,priceBasis:'计划时刻 · 余票待核实'}]};
     if(window.flightQueries.length===1){
       window.latePreview=()=>progress(preview);
       progress({...preview,from:'ZZZ'});
     }
     if(window.flightQueries.length===1)return new Promise(resolve=>{window.finishOldSearch=()=>resolve({message:'上一轮查询结果'});});
     if(window.flightQueries.length===2)return {message:'两位旅客的票价仍需核实。'};
     progress(preview);
     if(window.flightQueries.length===3){
       await new Promise(resolve=>{window.releaseFare=resolve});
       const price={...preview.offers[0],currency:'HKD',price:1234,priceBasis:'1 人单程总价',
         sourceUrl:'https://www.google.com.hk/travel/flights/search'};
       progress({...preview,offers:[price]});
       await new Promise(resolve=>{window.releaseOtherFare=resolve});
       progress({...preview,offers:[price,{...price,price:1320,flightNumber:'UO8202',departure:'09:00',arrival:'14:00'}]});
       await new Promise(resolve=>{window.finishQuotes=resolve});
     }
     const offer={airline:'回归测试航司',departure:'08:00',arrival:'13:00',arrivalDayOffset:0,stops:0,sourceUrl:'https://example.org/fare'};
     return {message:'查到 **两个班次**，其中一个提供参考价。',card:{kind:'flights',...query,offers:[
       {...offer,flightNumber:'QA501',currency:'HKD',price:1234},
       {...offer,flightNumber:'QA502',departure:'14:00',arrival:'19:00',
         referenceFare:{price:32850,currency:'JPY',priceBasis:'每人单程',sourceUrl:'https://example.org/departures'}},
     ]}};
   }};
 });
 await search.press('Enter');
 await modal.getByRole('status').filter({hasText:'正在查询航班'}).waitFor();
 assert.equal(await modal.locator('.qfc-inline-preview').count(),0);
 await modal.getByLabel('人数',{exact:true}).selectOption('2');
 await search.click();
 await modal.getByText('两位旅客的票价仍需核实。').waitFor();
 await page.evaluate(()=>{window.latePreview();window.finishOldSearch()});
 assert.equal(await modal.locator('.qd-flight-row').count(),0);
 await modal.getByLabel('人数',{exact:true}).selectOption('1');
 await search.click();
 await modal.locator('.qfc-inline-preview').getByText(/余票待核实/).first().waitFor();
 assert.match(await modal.locator('.qfc-search-route').innerText(),/香港.*大阪.*1 个去程航班/s);
 assert.equal(await modal.locator('.qfc-search-logo img').count(),1);
 assert.equal(await modal.getByRole('button',{name:'选这班'}).count(),0);
 await page.evaluate(()=>window.releaseFare());
 const preview=modal.locator('.qfc-inline-preview');
 await preview.getByText('HKD 1,234').waitFor();
 assert.match(await preview.innerText(),/单程总价.*Google Flights/);
 await page.evaluate(()=>window.releaseOtherFare());
 await preview.getByText('HKD 1,320').waitFor();
 assert.equal(await preview.locator('.qd-flight-row').count(),2);
 assert.equal(await modal.locator('.qfc-tag,.qfc-advice').count(),0);
 assert.equal(await preview.getByRole('button',{name:'选这班'}).count(),0);
 await page.evaluate(()=>window.finishQuotes());
 await modal.getByText('两个班次',{exact:true}).waitFor();
 assert.equal(await modal.locator('.qd-flight-row').count(),2);
 assert.match(await modal.innerText(),/QA502/);
 const referenceRow=modal.locator('.qd-flight-row').filter({hasText:'QA502'});
 assert.match(await referenceRow.innerText(),/JPY 32,850.*每人单程参考价/s);
 assert.doesNotMatch(await referenceRow.innerText(),/价格待核对|最低价/);
 await referenceRow.locator('summary').press('Enter');
 assert.equal(await referenceRow.getByRole('button',{name:'选这班'}).count(),0);
 assert.equal(await referenceRow.getByRole('link').getAttribute('href'),'https://example.org/departures');
 await referenceRow.locator('summary').click();
 assert.doesNotMatch(await modal.innerText(),/上一轮查询结果|两位旅客/);
 const expected={from:'HKG',to:'KIX',date:travelDate,adults:1,cabin:1,nonstop:false};
 assert.deepEqual(await page.evaluate(()=>JSON.parse(JSON.stringify(window.flightQueries))),[expected,{...expected,adults:2},expected]);
 assert.equal(page.context().pages().length,1);
 const fareRow=modal.locator('.qd-flight-row').filter({hasText:'QA501'});
 await fareRow.locator('summary').click();
 await fareRow.getByRole('button',{name:'选这班',exact:true}).click();
 await modal.getByRole('button',{name:'核对行程'}).click();
 await modal.getByRole('region',{name:'行程与费用确认'}).waitFor();
 await modal.getByRole('button',{name:'返回票价'}).click();
 await modal.getByRole('button',{name:'返回航班'}).click();
 await page.evaluate(()=>{delete window.quandeckDesktop;});
 if(out)await modal.screenshot({path:out+'/find-flights.png'});
 await modal.getByRole('button',{name:'保存查询到笔记'}).click();await modal.waitFor({state:'hidden'});
 await openNote();
 const savedSearch=page.locator('.qd-writer-content').getByRole('region',{name:'查航班',exact:true});
 await savedSearch.getByText('两个班次',{exact:true}).waitFor();
 assert.equal(await savedSearch.locator('.qd-flight-row').count(),2);
 assert.match(await savedSearch.innerText(),/JPY 32,850.*参考价/s);
 await savedSearch.getByRole('button',{name:'查航班',exact:true}).click();
 assert.equal(await modal.getByLabel('出发机场',{exact:true}).inputValue(),'HKG');
 await modal.getByText('两个班次',{exact:true}).waitFor();
 await modal.getByLabel('人数',{exact:true}).selectOption('2');
 assert.equal(await modal.getByText('两个班次',{exact:true}).count(),0);
 assert.equal(await modal.locator('.qd-flight-row').count(),0);
 await fillTicket();
 await openNote();
 const ncard=await confirmed();if(out)await ncard.screenshot({path:out+'/note-itinerary.png'});
 // A divider consumes a source line, while a saved flight renders many labels.
 // Receipts and line actions must continue to anchor to the user's own paragraph.
 const indexed=await page.evaluate(async shelf=>{
   const {writerLines}=await import('/src/components/knowledge/noteEditorLines.ts');
   const editor=document.querySelector('.qd-writer-content');
   const seed=editor.closest('.qd-note-edit').querySelector('[data-note-source]');
   const body=JSON.parse(localStorage.getItem(shelf)).notes.find(n=>n.id==='flight-qa').body;
   return writerLines(editor,seed,body).map(line=>[line.lineIndex,line.text]);
 },shelf);
 assert.deepEqual(indexed,[[0,'出发安排'],[2,'转机备忘'],[6,'核对起飞时间']]);
 const note=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).notes.find(n=>n.id==='flight-qa').body,shelf);
 const block=JSON.parse(note.split('\n').find(l=>l.startsWith('{"id"')));
 assertSnapshot(block.fields);
 await openProject(projectName);await page.getByRole('tab',{name:'每日行程'}).click();
 await page.getByRole('button',{name:'找航班',exact:true}).click();await page.getByRole('dialog',{name:'选择航班所属日期'}).getByRole('button',{name:'Day 2',exact:true}).click();
 await fillTicket();
 const pcard=await confirmed();if(out)await pcard.screenshot({path:out+'/project-itinerary.png'});
 await page.reload({timeout:60000});await openProject(projectName);await page.getByRole('tab',{name:'每日行程'}).click();
 await confirmed();
 const days=await page.evaluate(({key,id})=>JSON.parse(localStorage.getItem(key)).notes.find(n=>n.id===id).projectTripPlan.days,{key:shelf,id});
 assert.equal(days[0].items.length,0);assert.equal(days[1].items.length,1);assertSnapshot(days[1].items[0].flight);
 await nav('首页').click();await openProject(genericName);await page.getByRole('button',{name:'找航班',exact:true}).click();await fillTicket();await confirmed();
 await page.reload({timeout:60000});await openProject(genericName);await confirmed();
 const reference=page.getByRole('region',{name:'项目航班'}).locator('.qd-flight-row').filter({hasText:'QA590'});
 await reference.waitFor();
 assert.match(await reference.innerText(),/HKD 2,140.*Trip\.com 缓存参考价/s);
 await reference.locator('summary').press('Enter');
 assert.equal(await reference.getByRole('button',{name:'选这班'}).count(),0);
 // Reopening a saved search shows its options in the note itself. A different
 // date must never inherit the price from another flight search.
 await page.evaluate(async date=>{
   const {saveReceiptFlightInBody}=await import('/src/data/flightSearchContext.ts');
   const {blankNote}=await import('/src/components/knowledge/noteDraft.ts');
   const {mutateKnowledge}=await import('/src/data/knowledgeStore.ts');
   const fields={category:'航班',from:'HKG',to:'KIX',date,directOnly:'true'};
   const offer={airline:'测试航司',departure:'08:00',arrival:'13:00',stops:0,currency:'HKD',price:1234,sourceUrl:'https://example.org/fare'};
   const flightReference=JSON.stringify({kind:'flights',from:'HKG',to:'KIX',date,offers:[
     {...offer,flightNumber:'QA101'},{...offer,flightNumber:'QA102',departure:'14:00',arrival:'19:00'},{...offer,flightNumber:'QA103',stops:1},
   ]});
   const body=saveReceiptFlightInBody('', 'inline-quote', {...fields,flightReference});
   const nextDate=new Date(Date.parse(date)+86400_000).toISOString().slice(0,10);
   const searches=saveReceiptFlightInBody(body,'different-date',{...fields,date:nextDate,flightReference});
   const legacy={category:'航班',from:'DXB',to:'HKG',airline:'阿联酋航空',departure:date+'T10:40',arrival:date+'T21:55'};
   await mutateKnowledge(l=>l.notes.push({...blankNote('saved-flight-qa'),title:'已存航班查询回归',
     body:saveReceiptFlightInBody(searches,'legacy-itinerary',legacy)}));
 },travelDate);
 await page.reload({timeout:60000});await nav('帮你记').click();await page.getByRole('button',{name:'已存航班查询回归',exact:true}).click();
 const savedCards=page.locator('.qd-writer-content').getByRole('region',{name:'查航班',exact:true});
 await savedCards.nth(1).waitFor();
 const shown=savedCards.first().locator('.qd-flight-row');assert.equal(await shown.count(),2);
 for(const [i,no] of ['QA101','QA102'].entries()) {
   assert.match(await shown.nth(i).textContent(),new RegExp(no));assert.match(await shown.nth(i).textContent(),/HKD\s*1,234/);
   await shown.nth(i).locator('summary').click();
   assert.equal(await shown.nth(i).locator('a').getAttribute('href'),'https://example.org/fare');
 }
 assert.equal(await savedCards.nth(1).locator('.qd-flight-row').count(),0);
 await savedCards.first().getByRole('button',{name:'查航班',exact:true}).click();
 assert.equal(await dialog().getByRole('region',{name:'参考航班'}).locator('.qd-flight-row').count(),2);
 const returnDate=new Date(Date.parse(travelDate)+4*86400_000).toISOString().slice(0,10);
 await modal.getByLabel('行程',{exact:true}).selectOption('round');
 await modal.getByLabel('返程日期',{exact:true}).fill(returnDate);
 await modal.getByLabel('舱等',{exact:true}).selectOption('3');
 await page.evaluate(()=>{
   window.quandeckDesktop={lookupFlightReferences:async query=>{
     window.returnQuery=query;
     const {from,to,returnDate}=query;
     const returning={airline:'测试航司',number:'QA32',from:to,to:from,departure:returnDate+'T16:00',arrival:returnDate+'T19:00'};
     const outbound={airline:'测试航司',flightNumber:'QA31',departure:'07:00',arrival:'12:00',arrivalDayOffset:0,stops:0,
       price:2300,currency:'HKD',priceBasis:'往返合计',sourceUrl:'https://example.org/fare',returnSegments:[returning]};
     return {card:{kind:'flights',...query,directOnly:query.nonstop,offers:[outbound]}};
   }};
 });
 await search.click();
 await modal.getByText(/QA31/).waitFor();
 assert.deepEqual(await page.evaluate(()=>window.returnQuery),{...expected,returnDate,nonstop:true,cabin:3});
 await modal.locator('.qd-flight-row summary').click();
 await modal.getByRole('button',{name:'选这班',exact:true}).click();
 await modal.locator('.qd-flight-row').filter({hasText:'QA32'}).locator('summary').click();
 await modal.getByRole('button',{name:'选这班',exact:true}).click();
 await modal.getByRole('button',{name:'核对行程'}).click();
 const summary=modal.getByRole('region',{name:'行程与费用确认'});
 await summary.waitFor();
 assert.match(await summary.innerText(),/HKD\s*2,300/);
 assert.equal(await summary.locator('.qd-flight-itinerary-row').count(),2);
 await modal.getByRole('button',{name:'关闭航班窗口'}).click();
 await page.evaluate(()=>{delete window.quandeckDesktop;});
 const ticket=page.getByRole('region',{name:'航班行程',exact:true});
 for(const width of [1440,390]){
   await page.setViewportSize({width,height:920});
   await ticket.scrollIntoViewIfNeeded();
   await ticket.getByText('阿联酋航空',{exact:true}).first().waitFor();
   const departure=await ticket.getByText('10:40',{exact:true}).boundingBox();
   const arrival=await ticket.getByText('21:55',{exact:true}).boundingBox();
   assert.ok(departure && arrival && Math.abs(departure.y-arrival.y)<=1,'Flight times must share a baseline in the note');
   const fits=await ticket.evaluate(el=>{
     const available=el.closest('[data-qd-block]').getBoundingClientRect().width;
     return Math.abs(el.getBoundingClientRect().width-Math.min(available,640))<=1 && el.scrollWidth<=el.clientWidth;
   });
   assert.ok(fits,'The ticket should use the available reading column without overflowing');
   const logo=ticket.getByRole('img',{name:'阿联酋航空 标志'}).first();
   assert.equal(await logo.evaluate(el=>getComputedStyle(el).objectFit),'contain');
 }
 console.log('PASS check flight: saved/reopened search, personal note, travel project Day 2, ordinary project, manual HKG–ICN–KIX segments Agent responses with and without prices, and round-trip selection.');
}catch(e){console.error((await page.locator('body').innerText()).slice(-2300));if(out)await page.screenshot({path:out+'/failure.png'});throw e;}
});
