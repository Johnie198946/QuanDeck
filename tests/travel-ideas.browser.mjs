import assert from 'node:assert/strict';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';

const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({channel:'chrome',headless:true});
const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const key='quandeck.personal-knowledge.v1';
const sources=[['s1','海湾公园介绍','https://example.org/park']];
const shape=readTravelReceipt({answer:'去海湾公园看落日。',area:'海湾',sources,
  places:[['p1','海湾公园','海湾','公园','傍晚沿岸散步','s1','海湾公园']]});
const errors=[];
try{
  for(const home of [true,false]){
    const page=await browser.newPage({viewport:{width:1512,height:945},locale:'zh-CN'});
    page.setDefaultTimeout(12000);
    page.on('pageerror',error=>errors.push(error.message));
    const read=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0],key);
    const button=name=>page.getByRole('button',{name,exact:true});
    await page.goto(origin);
    const nav=page.getByRole('navigation',{name:'主导航'});
    await nav.waitFor();
    if(!home)await nav.getByRole('button',{name:'帮你记',exact:true}).click();
    const prompt=page.getByLabel('写下想法',{exact:true});
    await prompt.waitFor();
    await page.evaluate(({key,shape})=>{
      if(window.quandeckDesktop || localStorage.getItem(key)&&JSON.parse(localStorage.getItem(key)).notes.length)
        throw Error('Use a new browser context');
      let sink;
      window.requests=[];
      window.quandeckDesktop={
        readKnowledge:async()=>localStorage.getItem(key),
        compareKnowledge:async(before,after)=>{
          if(localStorage.getItem(key)!==before)return false;
          localStorage.setItem(key,after);return true;
        },
        onNoteAnswerProgress:handler=>{sink=handler;return ()=>{sink=undefined}},
        composeStudio:input=>new Promise((resolve,reject)=>{
          const {noteId,requestId,revision,mode}=input;
          window.requests.push(input);
          const result={noteId,requestId,revision,mode,at:new Date().toISOString(),shape,
            sourceIds:[noteId+'@'+revision],raw:'reply',stats:[{provider:'codex'}]};
          window.progress=stage=>sink({requestId,noteId,stage:'responding',studio:{stage,provider:'codex',
            ...stage==='searching'?{sources:shape.sources}:{preview:result,text:shape.answer}}});
          window.finish=()=>resolve(result);
          window.quandeckDesktop.stopAssistant=async()=>reject(Error('cancelled'));
        }),
      };
    },{key,shape});
    await prompt.fill('我想去海湾玩');
    if(home)await prompt.press('Enter');
    else await button('一起梳理').click();
    const setup=page.getByRole('dialog',{name:'旅行条件'});
    await setup.getByText('日期灵活').click();
    await setup.getByLabel('共几天').fill('12');
    await setup.getByText('两个人').click();
    await setup.getByText('开始梳理').click();
    await page.waitForFunction(()=>window.requests.length===1);
    const input=await page.evaluate(()=>window.requests[0]);
    assert.equal(input.mode,'ideas');
    assert.match(input.context,/海湾.*日期灵活.*两个人.*12 天/);
    assert.doesNotMatch(input.context,/转乘|当前日程/);
    await page.evaluate(()=>window.progress('searching'));
    await page.locator('[data-slot="web-search-source"]').first().waitFor();
    assert.equal((await read()).studio.turns[0].candidates,undefined);
    await page.evaluate(()=>window.progress('checking'));
    await page.locator('.qds-progress .qds-suggestions').waitFor();
    await page.locator('.qds-ideas').getByRole('button',{name:'想去 · 海湾公园'}).click();
    await button('取消想去 · 海湾公园').waitFor();
    const saved=await read();
    assert.equal(saved.studio.favorites.length,1);
    assert.ok(saved.studio.turns[0].candidates);
    assert.equal(saved.projectTripPlan,undefined);
    if(home){
      await page.evaluate(()=>window.finish());
      await page.locator('.qds-answer').waitFor();
      assert.equal((await read()).studio.turns[0].candidates,undefined);
      await button('再找一批').click();
      await page.waitForFunction(()=>window.requests.length===2);
      const batch=await page.evaluate(()=>window.requests[1]);
      assert.equal(batch.mode,'ideas');
      assert.match(batch.context,/已看过的地点.*海湾公园/);
      await page.evaluate(()=>window.finish());
      await page.locator('.qds-answer').nth(1).waitFor();
      assert.equal(await page.locator('.qds-ideas .qds-tile').count(),1);
      // A conversation created before the dedicated first step used consult.
      await page.evaluate(async()=>{
        const {mutateKnowledge}=await import('/src/data/knowledgeStore.ts');
        await mutateKnowledge(library=>{
          for(const turn of library.notes[0].studio.turns)turn.mode=turn.result.mode='consult';
        });
      });
      await button('重新生成').first().click();
      await page.waitForFunction(()=>window.requests.length===3);
      assert.equal(await page.evaluate(()=>window.requests[2].mode),'ideas');
      await page.evaluate(()=>window.finish());
      await page.locator('.qds-answer').nth(2).waitFor();
      await button('重新生成').nth(1).click();
      await page.waitForFunction(()=>window.requests.length===4);
      assert.equal(await page.evaluate(()=>window.requests[3].mode),'consult');
      await page.evaluate(()=>window.finish());
      await page.locator('.qds-answer').nth(3).waitFor();
      await button('让 Agent 建议').click();
      await page.waitForFunction(()=>window.requests.length===5);
      const next=await page.evaluate(()=>window.requests[4]);
      assert.equal(next.mode,'plan');
      assert.match(next.context,/用户想去.*海湾公园/);
    }
    await button('停止生成').click();
    await page.locator('.qds-interrupted').waitFor();
    assert.deepEqual((await read()).studio.favorites,saved.studio.favorites);
    assert.equal((await read()).projectTripPlan,undefined);
    await page.reload();
    await nav.waitFor();
    assert.deepEqual((await read()).studio.favorites,saved.studio.favorites);
    await page.close();
  }
  assert.deepEqual(errors,[]);
  console.log('Travel ideas: both entry points, streaming sources, saved places, explicit plan, cancellation and reload passed');
}finally{await browser.close()}
