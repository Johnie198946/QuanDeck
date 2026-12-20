import assert from 'node:assert/strict';
import {composeStudio} from '../desktop/app/travel-studio.mjs';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';
import {farePage,flightCards} from '../desktop/app/ego-flights.mjs';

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
let releaseList,releaseReturn,searches=0;
const holdList=new Promise(r=>{releaseList=r}),holdReturn=new Promise(r=>{releaseReturn=r});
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
          if(searches>1)return await new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('stopped')),{once:true}));
          await holdList;
          const out={airline:'测试航空',number:'QA120',from:'HKG',to:'BKK',departure:q.date+'T08:25',arrival:q.date+'T10:25',
            minutes:180,round:true,stop:'直航',total:400};
          const early={...out,number:'QA121',from:'BKK',to:'HKG',departure:q.returnDate+'T11:20',arrival:q.returnDate+'T15:05',minutes:165,total:2400};
          const late={...early,number:'QA123',departure:q.returnDate+'T15:40',arrival:q.returnDate+'T19:25',total:2760};
          const now=new Date().toISOString();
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
  await button('一起梳理').click();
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
  releaseList();
  await chat.locator('.qfc-inline-preview').getByText('仅核实去程时刻').first().waitFor();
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
  assert.equal(await latest.locator('.qd-flight-row').count(),1);
  assert.match(await latest.innerText(),/15:40–19:25/);
  await ask('只看单程');
  await chat.getByText(/HKG → BKK\/DMK.*单程/).waitFor();
  await button('停止生成').click();
  await button('发送').waitFor();
  assert.equal(requests.at(-1).flight.returnDate,undefined);
  assert.ok((await read()).studio.turns.at(-1).stopped);
  await ask('推荐几个古城景点');
  await chat.getByText(/可以去古城散步/).first().waitFor();
  assert.equal(requests.at(-1).mode,'ideas');
  assert.equal(requests.at(-1).flight,undefined);
  const saved=await read();
  assert.equal(saved.studio.turns[2].result.shape.flightCards[0].offers.length,2);
  await page.reload();
  await nav.waitFor();
  if(!await chat.isVisible()){
    await notes.click();
    if(!await chat.isVisible())await page.getByText(saved.title,{exact:true}).first().click();
  }
  await rows.nth(1).waitFor();
  assert.match(await rows.nth(1).innerText(),/15:40–19:25/);
  assert.deepEqual(errors,[]);
  console.log('Travel chat and ticket cards passed, including progress, selection, booking, traffic, cancellation and reopen.');
}catch(error){
  console.error(requests.map(r=>r.mode),errors,(await page.locator('body').innerText()).slice(-740));
  await shot('flight-error');
  throw error;
}finally{await browser.close()}
