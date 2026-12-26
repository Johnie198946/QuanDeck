import assert from 'node:assert/strict';
import {composeStudio} from '../desktop/app/travel-studio.mjs';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';
import {farePage,flightCards} from '../desktop/app/ego-flights.mjs';
import {googleFarePage} from '../desktop/app/google-flights.mjs';

const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({channel:'chrome',headless:true});
const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const page=await browser.newPage({viewport:{width:1440,height:960},locale:'zh-CN',serviceWorkers:'block'});
const key='quandeck.personal-knowledge.v1',requests=[],errors=[];
const shot=async name=>{
  if(process.env.QUANDECK_UI_OUTPUT)await page.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/'+name+'.png',animations:'disabled'});
};
page.on('pageerror',e=>errors.push(e.message));
page.setDefaultTimeout(10000);
const button=name=>page.getByRole('button',{name,exact:true});
const chat=page.locator('.qds-chat'),field=chat.getByLabel('继续梳理',{exact:true});
const ask=async(q,keyboard=true)=>{
  await field.fill(q);
  if(keyboard)await field.press('Enter');
  else await chat.getByRole('button',{name:'发送',exact:true}).click();
};
const checkWidth=async()=>{
  const overflow=await chat.locator('.qfc-ticket,.qd-flight-row,summary,.qd-flight-time').evaluateAll(list=>
    list.filter(el=>el.offsetWidth&&el.scrollWidth>el.clientWidth+3).map(el=>[el.className,el.clientWidth,el.scrollWidth]));
  assert.deepEqual(overflow,[]);
};
const read=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0],key);
const jobs=new Map();
let releaseList,releaseReturn,releaseMore,releasePrice,releasePair,searches=0;
const holdList=new Promise(r=>{releaseList=r}),holdReturn=new Promise(r=>{releaseReturn=r});
const holdMore=new Promise(r=>{releaseMore=r});
const holdPrice=new Promise(r=>{releasePrice=r}),holdPair=new Promise(r=>{releasePair=r});
try{
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  await page.exposeFunction('cancelStudio',id=>jobs.get(id)?.abort());
  await page.exposeFunction('localStudio',async input=>{
    const {noteId,requestId,revision,mode}=input;
    requests.push(input);
    if(mode!=='flights'){
      const answer=requests.length===1?'先看看海湾，私人偏好仅用于推荐。':'可以去古城散步。';
      return {noteId,requestId,revision,mode,at:new Date().toISOString(),shape:readTravelReceipt({answer}),
        sourceIds:[noteId+'@'+revision],raw:answer,stats:[{provider:'codex'}]};
    }
    const controller=new AbortController();
    jobs.set(requestId,controller);
    let sent=Promise.resolve();
    try{
      const note=await read();
      const result=await composeStudio(input,{
        previousFlights:(id,turnId)=>note.id===id?note.studio.turns.find(t=>t.id===turnId)?.result?.shape.flightCards:undefined,
        current:(id,rev)=>noteId===id&&revision===rev,signal:controller.signal,findBrowser:async()=>'ego-browser',
        assist:()=>assert.fail('unexpected model call'),progress:studio=>{
          sent=sent.then(()=>page.evaluate(event=>window.emit?.(event),{noteId,requestId,stage:'responding',studio}));
        },
        lookup:async(q,{progress,signal})=>{
          searches++;
          if(q.departureHours){
            assert.deepEqual(q.departureHours,[18,24]);
            assert.deepEqual(q.returnHours,[12,18]);
            const out={from:'HKG',to:'BKK',airline:'香港航空',number:'HX7100',stop:'直航',
              departure:q.date+'T22:30',arrival:'2035-12-31T00:30',minutes:180,round:true,total:1200};
            const inbound={...out,from:'BKK',to:'HKG',number:'HX7101',departure:q.returnDate+'T14:00',
              arrival:q.returnDate+'T18:00',total:2190};
            const transfer={...out,airline:'Fixture Air',number:undefined,stop:'1 stop',via:'AAA',total:1450,
              airlineLogo:'https://www.gstatic.com/flights/airline_logos/70px/HU.png'};
            const cards=flightCards(q,[out,transfer],[[{...inbound,departure:q.returnDate+'T06:00',total:1200},inbound]],
              new Date().toISOString(),googleFarePage);
            return {cards,url:googleFarePage(q),message:''};
          }
          if(searches>2)return await new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('stopped')),{once:true}));
          await holdList;
          const out={airline:'测试航空',number:'QA120',from:'HKG',to:'BKK',departure:q.date+'T08:25',arrival:q.date+'T10:25',
            minutes:180,round:true,stop:'直航',total:400};
          const early={...out,number:'QA121',from:'BKK',to:'HKG',departure:q.returnDate+'T11:20',arrival:q.returnDate+'T15:05',minutes:165,total:2400};
          const late={...early,number:'QA123',departure:q.returnDate+'T15:40',arrival:q.returnDate+'T19:25',total:2760};
          const now=new Date().toISOString();
          if(searches===2){
            const names=['香港快运','国泰航空','香港航空','泰国国际航空','大湾区航空','泰国狮航'];
            const flights=['UO','CX','HX','TG','HB','SL'].map((code,i)=>({
              ...out,airline:names[i],number:code+(8000+i),to:i===5?'DMK':'BKK',
              departure:q.date+'T'+(10+i)+':15',arrival:q.date+'T'+(12+i)+':15',
            }));
            const paired=flights.map((row,i)=>[{...early,airline:row.airline,number:row.number.slice(0,2)+(9000+i),
              from:row.to,total:i===2?2110:2400+i*25}]);
            const batch=count=>flightCards(q,flights,paired.slice(0,count),now,googleFarePage);
            progress(batch(0));
            await holdPrice;
            progress(batch(1));
            await holdPair;
            progress(batch(2));
            await holdMore;
            return {cards:batch(flights.length),url:googleFarePage(q),message:''};
          }
          progress(flightCards(q,[out],undefined,now));
          await holdReturn;
          return {cards:flightCards(q,[out],[[early,late]],now),url:farePage(q),message:''};
        }
      });
      await sent;
      return result;
    }finally{jobs.delete(requestId)}
  });
  await page.goto(origin);
  const nav=page.getByRole('navigation',{name:'主导航'});
  const notes=nav.getByRole('button',{name:'帮你记',exact:true});
  await notes.click();
  const prompt=page.getByLabel('写下想法',{exact:true});
  await prompt.waitFor();
  await page.evaluate(key=>{
    if(window.quandeckDesktop||localStorage.getItem(key)&&JSON.parse(localStorage.getItem(key)).notes.length)throw Error('Use a fresh test context');
    window.quandeckDesktop={
      readKnowledge:async()=>localStorage.getItem(key),compareKnowledge:async(before,after)=>{
        if(localStorage.getItem(key)!==before)return false;
        localStorage.setItem(key,after);return true;
      },
      onNoteAnswerProgress:handler=>{window.emit=handler;return ()=>{window.emit=undefined}},
      composeStudio:input=>window.localStudio(input),stopAssistant:id=>window.cancelStudio(id),
    };
  },key);
  await prompt.fill('我想去曼谷玩');
  await button('整理成').click();
  await button('规划旅行').click();
  const setup=page.getByRole('dialog',{name:'旅行条件'});
  await setup.getByRole('button',{name:/出行日期/}).click();
  await setup.getByLabel('出行日期',{exact:true}).fill('2035年12月29日');
  await setup.getByLabel('共几天').fill('12');
  await setup.getByRole('button',{name:/同行人/}).click();
  await setup.getByRole('button',{name:'稍后决定',exact:true}).click();
  await setup.getByText('开始梳理').click();
  await chat.getByText(/先看看海湾/).first().waitFor();
  await ask('帮我查机票');
  await chat.getByText('从哪个城市或机场出发？',{exact:true}).waitFor();
  assert.equal(searches,0);
  await ask('从香港出发，2人，直飞',false);
  await chat.getByText(/HKG → BKK\/DMK.*2035-12-29.*2036-01-09/).waitFor();
  assert.equal(searches,1);
  assert.deepEqual(requests.map(r=>r.mode),['ideas','flights','flights']);
  assert.doesNotMatch(requests.at(-1).context,/私人偏好|海湾/);
  assert.deepEqual(requests.at(-1).flight,{from:['HKG'],to:['BKK','DMK'],date:'2035-12-29',returnDate:'2036-01-09',
    round:true,adults:2,cabin:1,nonstop:true});
  const arrived=performance.now();
  releaseList();
  const firstPreview=chat.locator('.qfc-inline-preview .qd-flight-row').first();
  await firstPreview.getByText('HKD 400',{exact:true}).waitFor();
  assert.match(await firstPreview.innerText(),/往返参考价.*返程未选.*Trip\.com/s);
  assert.equal(await firstPreview.getByRole('button',{name:'选这班'}).count(),0);
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
  console.log('Fixture results ready to first painted card (ms)',Math.round(performance.now()-arrived));
  assert.doesNotMatch(await chat.innerText(),/正在查找旅行资料|2,400/);
  await shot('flight-preview');
  releaseReturn();
  const rows=chat.locator('.qds-answer .qd-flight-row');
  await rows.nth(1).waitFor();
  assert.match(await rows.first().innerText(),/11:20–15:05/);
  assert.match(await rows.nth(1).innerText(),/15:40–19:25/);
  assert.match(await rows.first().innerText(),/2,?400/);
  await shot('flight-result');
  await checkWidth();
  const summary=rows.first().locator('summary');
  await summary.press('Enter');
  assert.match(await rows.first().innerText(),/QA121/);
  assert.equal(await rows.first().getByRole('link',{name:/查看来源/}).getAttribute('href'),farePage(requests.at(-1).flight));
  await rows.first().getByRole('button',{name:'选这班'}).click();
  await page.getByRole('dialog').last().waitFor();
  await shot('flight-detail');
  assert.match(await page.getByRole('dialog').last().innerText(),/QA120|QA121/);
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').last().waitFor({state:'hidden'});
  await summary.click();
  await page.getByRole('tab',{name:'预订'}).click();
  await page.getByText('交通与航班',{exact:true}).waitFor();
  assert.equal(await page.locator('.qd-flight-row:visible').count(),4);
  await button('核对交通').click();
  await page.getByText('交通衔接',{exact:true}).first().waitFor();
  assert.equal(await page.locator('.qd-flight-row:visible').count(),4);
  await page.setViewportSize({width:1090,height:820});
  await checkWidth();
  await shot('flight-narrow');
  await page.setViewportSize({width:1440,height:960});
  await ask('返程晚一点');
  await chat.getByText(/刚才查到的方案里/).waitFor();
  assert.equal(searches,1);
  const latest=chat.locator('.qds-answer').last();
  assert.equal(await latest.locator('.qd-flight-row').count(),2);
  assert.match(await latest.locator('.qd-flight-row').first().innerText(),/15:40–19:25/);
  assert.match(await latest.locator('.qfc-advice').innerText(),/返程.*最晚/);
  await ask('重新查一下机票');
  const processView=chat.locator('.qds-progress');
  await processView.getByText('1 条航线 · 6 家航司').waitFor();
  const route=processView.locator('.qfc-search-route').first();
  assert.match(await route.innerText(),/香港 ⇄ 曼谷.*6 个去程航班/s);
  assert.equal(await route.locator('.qfc-search-extra').innerText(),'+2');
  assert.equal(await route.locator('img').count(),4);
  await page.waitForFunction(()=>[...document.querySelectorAll('.qds-progress .qfc-search-route img')]
    .filter(img=>img.complete&&img.naturalWidth>0).length===4);
  assert.equal(await processView.locator('[data-slot="web-search-skeleton"]').count(),0);
  const topVisible=async view=>page.waitForFunction(selector=>{
    const row=document.querySelector('.qds-turn:last-child '+selector+' .qd-flight-row');
    if(!row)return false;
    const box=row.getBoundingClientRect();
    const rect=row.closest('.qds-chat').getBoundingClientRect();
    return box.top>=rect.top&&box.bottom<=document.querySelector('.qds-chat [aria-label="继续梳理"]').getBoundingClientRect().top;
  },view);
  await topVisible('.qds-progress');
  await shot('flight-logo-stack');
  const toggle=processView.locator('[data-slot="web-search-trigger"]');
  await toggle.press('Enter');
  await processView.locator('.qd-web-summary .qfc-search-logo').first().waitFor();
  await toggle.press('Enter');
  await route.waitFor();
  const preview=processView.locator('.qd-flight-row');
  assert.equal(await preview.count(),1);
  assert.match(await preview.first().innerText(),/HKD 400 起.*2 人往返.*Google Flights/s);
  assert.equal(await processView.locator('.qfc-advice,.qfc-tag').count(),0);
  await preview.first().locator('summary').press('Enter');
  assert.equal(await preview.first().getByRole('button',{name:'选这班'}).count(),0);
  await preview.first().locator('summary').press('Enter');
  releasePrice();
  await processView.getByText(/已核对 1 个往返总价/).waitFor();
  assert.equal(await preview.count(),1);
  assert.match(await preview.first().innerText(),/UO9000.*HKD 2,400.*2 人往返总价/s);
  assert.equal(await processView.locator('.qfc-advice,.qfc-tag').count(),0);
  releasePair();
  await processView.getByText(/已核对 2 个往返总价/).waitFor();
  assert.equal(await preview.count(),2);
  assert.match(await preview.first().innerText(),/UO9000/);
  assert.match(await preview.nth(1).innerText(),/CX9001/);
  assert.equal(await processView.locator('.qfc-advice,.qfc-tag').count(),0);
  await topVisible('.qds-progress');
  await shot('flight-priced-progress');
  releaseMore();
  await latest.getByText(/我推荐 HX8002/).waitFor();
  await topVisible('.qds-answer');
  assert.equal(await latest.locator('.qd-flight-row').count(),5);
  assert.match(await latest.locator('.qd-flight-row').first().innerText(),/推荐.*HX8002/s);
  assert.match(await latest.locator('.qfc-advice').innerText(),/HKD 290/);
  await shot('flight-many');
  await latest.getByRole('button',{name:'再看 1 个方案'}).click();
  assert.equal(await latest.locator('.qd-flight-row').count(),6);
  await latest.getByRole('button',{name:'收起航班'}).press('Enter');
  assert.equal(await latest.locator('.qd-flight-row').count(),5);
  await latest.getByRole('button',{name:'筛选与排序'}).click();
  const filterPage=page.getByRole('dialog').last();
  await filterPage.getByLabel('航班排序').selectOption('price');
  assert.match(await filterPage.locator('.qd-flight-row').first().innerText(),/最低价.*HX8002/s);
  assert.equal(await filterPage.locator('.qfc-advice').count(),0);
  await filterPage.getByLabel('航班排序').selectOption('best');
  await filterPage.getByText(/我推荐 HX8002/).waitFor();
  await page.keyboard.press('Escape');
  await filterPage.waitFor({state:'hidden'});
  await checkWidth();
  await ask('只看单程');
  await processView.getByText(/上次去程时刻/).first().waitFor();
  assert.doesNotMatch(await processView.innerText(),/2,110|2,400/);
  await button('停止生成').click();
  await button('发送').waitFor();
  assert.equal(requests.at(-1).flight.returnDate,undefined);
  assert.ok((await read()).studio.turns.at(-1).stopped);
  await ask('推荐几个古城景点');
  await chat.getByText(/可以去古城散步/).first().waitFor();
  assert.equal(requests.at(-1).mode,'ideas');
  assert.equal(requests.at(-1).flight,undefined);
  await ask('机票查一下');
  await latest.getByText('从哪个城市或机场出发？',{exact:true}).waitFor();
  await ask('2035年12月30日晚香港去曼谷，1月6日下午回');
  await latest.getByText(/HX7101/).first().waitFor();
  assert.equal(searches,4);
  assert.equal(requests.at(-1).flight.returnDate,'2036-01-06');
  assert.match(await latest.innerText(),/14:00–18:00.*HKD 2,190/s);
  assert.doesNotMatch(await latest.innerText(),/1,200|06:00/);
  assert.match(await latest.locator('.qd-flight-row').filter({hasText:'Fixture Air'}).innerText(),/1,450.*参考价.*返程不限时段/s);
  assert.doesNotMatch(await latest.locator('.qd-flight-row').filter({hasText:'HX7101'}).innerText(),/1,450|返程不限时段/);
  const logo=latest.locator('.qd-flight-row').filter({hasText:'Fixture Air'}).locator('img.qfc-airline-logo:visible').first();
  await logo.waitFor();
  assert.ok(await logo.evaluate(async el=>{await el.decode();return el.naturalWidth>0&&!el.src.startsWith('https:')}));
  await shot('flight-timed');
  const saved=await read();
  assert.equal(saved.studio.turns[2].result.shape.flightCards[0].offers.length,2);
  // Simulate the previous version's saved envelope with no decoded cards.
  // Opening it must neither send a new search nor write the recovered data.
  const count=requests.length;
  await page.evaluate(key=>{
    const lib=JSON.parse(localStorage.getItem(key));
    const turn=lib.notes[0].studio.turns.at(-1),r=turn.result;
    const card=r.shape.flightCards[0],leg=card.offers[0].segments[0];
    const rows=[leg,{...leg,airline:'国泰航空',number:'CX7200',departure:card.date+'T23:00',arrival:'2035-12-31T01:00'}];
    const offers=rows.map(l=>({segments:[l],returnSegments:[],sourceUrl:'https://example.org/'+l.number}));
    const answer=['仅核对到两班去程。','','| 航班 | 起飞 |','| --- | --- |','| HX7100 | 22:30 |','| CX7200 | 23:00 |'].join('\n');
    r.raw=[answer,'```quandeck-travel',JSON.stringify({version:1,cards:[{...card,offers}]}),'```'].join('\n');
    r.shape.answer=answer;
    r.shape.sources=[];
    delete r.shape.flightCards;
    r.stats=[{provider:'codex'}];
    turn.flight.assisted=true;
    delete turn.flight.departurePeriod;
    delete turn.flight.returnPeriod;
    localStorage.setItem(key,JSON.stringify(lib));
  },key);
  await page.reload();
  await nav.waitFor();
  if(!await chat.isVisible()){
    await notes.click();
    if(!await chat.isVisible())await page.getByText(saved.title,{exact:true}).first().click();
  }
  await rows.nth(1).waitFor();
  assert.match(await rows.nth(1).innerText(),/15:40–19:25/);
  const history=latest.locator('.qd-flight-row');
  await history.nth(1).waitFor();
  assert.equal(await history.count(),2);
  assert.match(await latest.innerText(),/历史去程时刻/);
  assert.doesNotMatch(await latest.innerText(),/2,190|最低价/);
  for(const row of await history.all()){
    await row.scrollIntoViewIfNeeded();
    const logo=row.locator('img.qfc-airline-logo:visible').first();
    await logo.waitFor();
    assert.ok(await logo.evaluate(async el=>{await el.decode();return el.naturalWidth>0}));
    assert.equal(await row.getByRole('button',{name:'选这班'}).count(),0);
  }
  await checkWidth();
  await shot('flight-restored');
  assert.equal(await latest.locator('table:visible').count(),0);
  await latest.getByText('查看完整回复和表格').press('Enter');
  await latest.locator('table:visible').waitFor();
  assert.equal((await read()).studio.turns.at(-1).result.shape.flightCards,undefined);
  // A route minimum is useful even without an itinerary. It has its own
  // section and may not be promoted to a selectable row on reopen.
  await page.evaluate(key=>{
    const lib=JSON.parse(localStorage.getItem(key));
    const r=lib.notes[0].studio.turns.at(-1).result;
    r.raw=r.shape.answer='仅查到航线起价。';
    r.shape.flightCards=[{kind:'flights',from:'HKG',to:'BKK',offers:[],references:[
      {route:'HKG ⇄ BKK',fare:'JPY 32,900 起',sourceUrl:'https://example.org/fares'}]}];
    localStorage.setItem(key,JSON.stringify(lib));
  },key);
  await page.reload();
  await nav.waitFor();
  if(!await chat.isVisible()){
    await notes.click();
    if(!await chat.isVisible())await page.getByText(saved.title,{exact:true}).first().click();
  }
  const reference=latest.getByRole('region',{name:'参考票价'});
  await reference.waitFor();
  assert.match(await reference.innerText(),/JPY 32,900 起/);
  assert.equal(await latest.locator('.qd-flight-row').count(),0);
  assert.equal(await latest.getByRole('button',{name:'选这班'}).count(),0);
  await checkWidth();
  assert.equal(requests.length,count);
  assert.deepEqual(errors,[]);
  console.log('Travel chat and ticket cards passed, including progress, selection, booking, traffic, cancellation and reopen.');
}catch(error){
  console.error(requests.map(r=>r.mode),errors,(await page.locator('body').innerText()).slice(-740));
  await shot('flight-error');
  throw error;
}finally{await browser.close()}
