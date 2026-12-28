// Run node desktop/build-core.mjs first. Only the upstream SDK and its test data
// are synthetic. Use the normal runtime, permission, receipt and UI paths.
import assert from 'node:assert/strict';
import {createRuntimeDriver} from '../scripts/runtime/driver.mjs';
import {composeStudio} from '../desktop/app/travel-studio.mjs';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';
import {lookupFlightReferences} from '../desktop/app/flight-booking.mjs';
import {readAgentFlightReply,flightCardSchema,tripFlightInstructions} from '../desktop/app/workdeck-core.mjs';
import {startFlightNote,flightLibraryKey as key} from './fixtures/flight-note.mjs';
import {conversation} from './fixtures/existing-conversation.mjs';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const connection={tool:'claude',connectionId:'synthetic-flight-agent',binary:process.execPath};
const name='mcp__trip__search_flights',date='2035-12-29',returnDate='2036-01-09';
const sourceUrl='https://hk.trip.com/flights/showfarefirst?dcity=HKG&acity=BKK&ddate='+date;
const outbound={airline:'测试航空',from:'HKG',to:'BKK',number:'QA123',departure:date+'T22:55',arrival:'2035-12-30T00:35'};
const inbound={airline:'测试航空',from:'BKK',to:'HKG',number:'QA124',departure:returnDate+'T16:20',arrival:returnDate+'T20:05'};
const criteria={from:'HKG',to:'BKK',date,returnDate,adults:2,cabin:1};
const offer={source:'trip-mcp',segments:[outbound],returnSegments:[inbound],durationMinutes:160,returnDurationMinutes:165,
  referenceFare:{price:2100,currency:'HKD',priceBasis:'Trip.com 缓存 · 2 人往返',sourceUrl}};
const card={kind:'flights',...criteria,directOnly:true,offers:[offer]};
const answer=['测试数据中有一组直飞往返，票价供参考。','```quandeck-travel',
  JSON.stringify({version:1,cards:[{...card,date:'2035-12-28'},card,{...card,adults:1}]}),'```'].join('\n');
const inputs={route:{departureCity:'HKG',arrivalCity:'BKK'},dates:{departureStart:date,departureEnd:date,
  returnStart:returnDate,returnEnd:returnDate},tripType:'RT',cabin:'Y',passengers:{adults:2},filters:{nonstopOnly:true}};
const unavailable='Trip.com MCP 暂未开放航班查询。';
const unexpected=()=>assert.fail('Unexpected browser, vault or project read');
let sessions=0,permissions=0,paused=false;
const sdk={query:({prompt,options})=>({close(){},async *[Symbol.asyncIterator](){
  sessions++;
  assert.match(prompt,/Trip\.com 官方 MCP.*search_flights/);
  for(const term of ['HKG','BKK',date,returnDate,'referenceFare','trip-mcp'])assert.ok(prompt.includes(term),term);
  assert.doesNotMatch(prompt,/私人偏好|海湾/);
  if(paused)assert.match(prompt,/用户限定只用 Trip\.com 官方 MCP/);
  assert.equal(options.strictMcpConfig,undefined);
  assert.equal(options.resume,undefined);
  assert.equal(options.persistSession,false);
  const session_id=options.sessionId;
  yield {type:'system',subtype:'init',session_id,tools:paused?[]:[name]};
  if(!paused){
    const approval=await options.canUseTool(name,inputs);
    assert.deepEqual(approval,{behavior:'allow',updatedInput:inputs});
    yield {type:'assistant',session_id,message:{content:[{type:'tool_use',id:'query',name,input:inputs}]}};
    yield {type:'user',session_id,message:{content:[{type:'tool_result',tool_use_id:'query',content:JSON.stringify(offer)}]}};
  }
  yield {type:'result',session_id,subtype:'success',is_error:false,result:paused?unavailable:answer};
}})};
const driver=createRuntimeDriver({getConnection:()=>connection,markdownContext:unexpected,systemSdk:sdk});
const askAgentPermission=async({summary,choices})=>{
  permissions++;
  assert.equal(summary,name+'\n'+JSON.stringify(inputs));
  return choices.findIndex(c=>c.scope==='once');
};
const host={connection,tripStatus:'ready',findBrowser:unexpected,projectMemory:unexpected,askAgentPermission,
  readAgentFlightReply,flightCardSchema,tripFlightInstructions,assist:(...args)=>driver.assist(...args)};
const verify=parsed=>{
  assert.equal(parsed.offers.length,1);
  const row=parsed.offers[0];
  assert.equal(row.flightNumber,'QA123');
  assert.equal(row.returnSegments[0].number,'QA124');
  assert.equal(row.price,undefined);
  assert.deepEqual(row.referenceFare,offer.referenceFare);
};
try {
  const result=await lookupFlightReferences({...criteria,nonstop:true},{...host,assist:req=>driver.assist(req,undefined,{askAgentPermission})});
  verify(result.card);
  await withIsolatedPage({viewport:{width:1440,height:960},locale:'zh-CN',serviceWorkers:'block'},async page=>{
    const requests=[],errors=[];
    const read=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0],key);
    const chat=page.locator('.qds-chat'),field=chat.getByLabel('继续梳理',{exact:true});
    const rows=chat.locator('.qds-answer .qd-flight-row');
    const shot=async name=>{
      if(process.env.QUANDECK_UI_OUTPUT)await page.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/'+name+'.png',animations:'disabled'});
    };
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(12000);
    try {
      await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
      await page.exposeFunction('localStudio',async input=>{
        const {noteId,requestId,revision,mode}=input;
        requests.push(input);
        if(mode==='ideas'){
          const raw='先看看海湾，私人偏好仅用于推荐。';
          return {noteId,requestId,revision,mode,at:new Date().toISOString(),shape:readTravelReceipt({answer:raw}),
            sourceIds:[noteId+'@'+revision],raw,stats:[{provider:'claude'}]};
        }
        assert.equal(mode,'flights');
        return composeStudio(input,{...host,trip:true,signal:new AbortController().signal,
          current:(id,rev)=>noteId===id&&revision===rev});
      });
      const {nav,notes}=await startFlightNote(page,origin);
      await chat.getByText(/先看看海湾/).first().waitFor();
      await field.fill('查一下从香港到曼谷的往返机票，2人，只看直飞');
      await field.press('Enter');
      await rows.first().waitFor();
      assert.equal(await rows.count(),1);
      assert.match(await rows.innerText(),/22:55.*00:35.*HKD 2,100.*Trip\.com 缓存参考价/s);
      assert.doesNotMatch(await rows.innerText(),/最低价|推荐|选这班|继续预订/);
      await rows.locator('summary').press('Enter');
      assert.match(await rows.innerText(),/QA123.*QA124/s);
      assert.equal(await rows.getByRole('link',{name:/查看来源/}).getAttribute('href'),sourceUrl);
      await rows.evaluate(el=>Promise.allSettled(el.getAnimations({subtree:true}).filter(a=>a.effect.getTiming().iterations===1).map(a=>a.finished)));
      await shot('10-trip-card');
      await rows.locator('summary').click();
      const saved=await read(),flight=saved.studio.turns.at(-1).result;
      assert.equal(flight.stats[0].policy,'agent-defaults');
      assert.equal(flight.shape.flightCards.length,1);
      verify(flight.shape.flightCards[0]);
      paused=true;
      await field.fill('只用 Trip.com MCP 重新查一下机票');
      await chat.getByRole('button',{name:'发送',exact:true}).click();
      await chat.getByText(unavailable,{exact:true}).waitFor();
      assert.equal(await chat.locator('.qds-answer').last().locator('.qd-flight-row').count(),0);
      assert.equal((await read()).studio.turns.at(-1).result.shape.flightCards,undefined);
      await shot('11-trip-no-inventory');
      await page.setViewportSize({width:1090,height:820});
      await page.reload();
      await nav.waitFor();
      if(!await chat.isVisible()){
        await notes.click();
        if(!await chat.isVisible())await page.getByText(saved.title,{exact:true}).first().click();
      }
      await rows.first().waitFor();
      assert.equal(await rows.count(),1);
      assert.match(await rows.innerText(),/Trip\.com 缓存参考价/);
      assert.ok(await rows.evaluate(row=>row.scrollWidth<=row.clientWidth+3));
      await rows.scrollIntoViewIfNeeded();
      await shot('12-trip-reopened');
      assert.equal(sessions,3);
      assert.equal(permissions,2);
      assert.deepEqual(requests.map(r=>r.mode),['ideas','flights','flights']);
      assert.deepEqual(errors,[]);
      console.log('Trip fixture passed: user relay, source permission, form, chat, paired cached fare, no purchase, outage and reopen.');
    } catch(error) {
      console.error(errors,requests.map(r=>r.mode),(await page.locator('body').innerText()).slice(-820));
      await shot('trip-error');
      throw error;
    }
  });
  // The workspace chat opens a review form. Retain the source chosen in the question.
  await withIsolatedPage({viewport:{width:1370,height:910},locale:'zh-CN',reducedMotion:'reduce',serviceWorkers:'block'},async page=>{
    page.setDefaultTimeout(20000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
    const {field,open}=conversation(page);
    const modal=page.locator('dialog[open]').last();
    const search=modal.getByRole('button',{name:'搜索航班',exact:true});
    await page.goto(origin);
    await open(true);
    await field.fill('只用 Trip.com MCP 查询 2035-12-29 HKG 到 BKK 两人直飞往返机票，返程 2036-01-09');
    await field.press('Enter');
    await modal.getByText('航班 · Trip.com MCP',{exact:true}).waitFor();
    await page.exposeFunction('testFlightForm',async query=>{
      assert.deepEqual(query,{...criteria,nonstop:true,sourceOnly:'trip-mcp'});
      return lookupFlightReferences(query,{...host,tripStatus:undefined,
        assist:req=>driver.assist(req,undefined,{askAgentPermission})});
    });
    await page.evaluate(()=>{window.quandeckDesktop={lookupFlightReferences:q=>window.testFlightForm(q)};});
    try{
      await search.click();
      await modal.getByText(unavailable,{exact:true}).waitFor();
      assert.equal(await modal.locator('.qd-flight-row').count(),0);
      paused=false;
      await search.click();
      const row=modal.locator('.qd-flight-row');
      await row.first().waitFor();
      assert.equal(await row.count(),1);
      assert.match(await row.innerText(),/HKD 2,100.*Trip\.com 缓存参考价/s);
      assert.doesNotMatch(await row.innerText(),/继续预订|最低价|推荐/);
      await row.locator('summary').click();
      assert.match(await row.innerText(),/QA123.*QA124/s);
      if(process.env.QUANDECK_UI_OUTPUT)await modal.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/13-trip-workspace.png',animations:'disabled'});
      assert.equal(sessions,5);
      assert.equal(permissions,3);
      assert.deepEqual(errors,[]);
    }catch(error){
      console.error(errors,(await modal.innerText()).slice(-800));
      throw error;
    }
    console.log('Trip workspace query passed: explicit MCP form, no browser on outage, displayed round-trip card after recovery.');
  });
} finally {await driver.close();}
