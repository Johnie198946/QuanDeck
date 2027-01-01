import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const output=process.env.QUANDECK_UI_OUTPUT||'output/reading-motion';
await mkdir(output,{recursive:true});
await withIsolatedPage({viewport:{width:1440,height:940},locale:'zh-CN'},async page=>{
  const events=[],external=[];
  page.on('pageerror',e=>events.push(e.message));
  page.on('console',m=>{if(m.type()==='error')events.push(m.text().slice(0,180));});
  page.setDefaultTimeout(10000);
  await page.route('**/*',route=>{
    if(new URL(route.request().url()).origin===url)return route.continue();
    external.push(new URL(route.request().url()).host);
    return route.abort();
  });
  const button=(name,scope=page)=>scope.getByRole('button',{name,exact:true});
  const key='quandeck.personal-knowledge.v1',title='现场讲解排练',original='周五在一楼开会，时间是上午九点。';
  const read=()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)).notes[0].body,key);
  const panel=page.getByRole('region',{name:'笔记回答',exact:true});
  const open=async()=>{
    await page.reload();
    await button('帮你记').click();
    await button(title).click();
    await page.getByRole('tab',{name:'批注与任务',exact:true}).click();
    await page.locator('.qn-comment-pin[data-comment-id="answer:rehearsal"]').click();
    await panel.waitFor();
  };
  try {
    await page.goto(url);
    await button('帮你记').waitFor();
    await page.evaluate(async({title,original,key})=>{
      const {makeSelection}=await import('/src/data/knowledgeNotes.ts');
      const at=new Date().toISOString();
      const sources=['Studio','Festival','Museum','Gallery','Studio'].map((name,i)=>({
        title:['展厅使用时间','活动日历','场馆开放安排','参观须知','展厅使用时间'][i],
        url:'https://'+name.toLowerCase()+'.example.org/visit?item=2#rules',
        excerpt:['周四下午开放一楼展厅。','周六安排了现场讲解。','请从一楼东侧入口进入。','布展时段请佩戴工作证。','会议前半小时可以入场。'][i],
        checkedAt:at,
      }));
      const expansions=[{id:'rehearsal',question:'根据开放安排调整会议时间',answer:'周四在一楼开会，时间是下午九点。',
        sourceIds:[],at,selection:makeSelection(original,0,original.length),sources}];
      localStorage.setItem(key,JSON.stringify({schema:1,notes:[{id:'motion',title,body:original,revision:1,
        attachments:[],expansions,history:[],createdAt:at,updatedAt:at}],decisions:[]}));
    },{title,original,key});
    const fixture=await page.evaluate(key=>localStorage.getItem(key),key);
    await open();
    const toggle=panel.locator('[data-slot=web-search-trigger]');
    await toggle.click();
    const stack=panel.getByRole('region',{name:'来源预览'});
    await stack.waitFor();
    assert.equal(await stack.locator('.qd-source-page .qd-source-excerpt').count(),2);
    assert.match(await stack.locator('.qd-source-page').innerText(),/会议前半小时/);
    const link=stack.locator('[data-slot=web-search-source]');
    assert.equal(await link.getAttribute('href'),'https://studio.example.org/visit?item=2#rules');
    assert.equal(await link.getAttribute('rel'),'noopener noreferrer');
    await button('上一条来源',stack).click();
    assert.equal(await link.getAttribute('aria-label'),'参观须知');
    await button('下一条来源',stack).click();
    await stack.locator('[aria-pressed=true]').press('ArrowRight');
    await stack.locator('[aria-pressed=true]:focus').waitFor();
    assert.equal(await link.getAttribute('aria-label'),'活动日历');
    await page.keyboard.press('Home');
    await stack.locator('[aria-pressed=true]:focus').waitFor();
    await stack.locator('summary').click();
    assert.equal(await stack.locator('ol li').count(),5);
    await stack.locator('ol a').first().press('End');
    assert.equal(await link.getAttribute('aria-label'),'展厅使用时间');
    await page.emulateMedia({reducedMotion:'reduce'});
    assert.equal(await stack.locator('.qd-source-page').evaluate(el=>getComputedStyle(el).animationName),'none');
    await page.emulateMedia({reducedMotion:'no-preference'});
    assert.doesNotMatch(await stack.innerText(),/item=2/);
    await stack.locator('summary').click();
    await stack.screenshot({path:output+'/source-stack.png',animations:'disabled'});
    await page.keyboard.press('Escape');
    await toggle.and(page.locator(':focus')).waitFor();
    const summary=panel.getByText('原文与反馈',{exact:true});
    await summary.click();
    const review=panel.getByRole('group',{name:'逐处核对修改'});
    await review.waitFor();
    const copy=review.locator('.qd-rewrite-copy');
    assert.equal((await panel.innerText()).split('周四在一楼开会，时间是下午九点。').length,2);
    assert.equal(await review.locator('del,ins').count(),0);
    assert.equal(await panel.locator('.qn-work-secondary').innerText().then(s=>s.includes(original)),false);
    assert.deepEqual(await copy.locator('button').allTextContents(),['周四','下午']);
    await copy.getByRole('button',{name:/第 2 处/}).click();
    assert.equal(await copy.locator('[data-current=true]').innerText(),'下午');
    await button('上一处修改',review).click();
    await panel.getByRole('button',{name:'定位原文',exact:true}).waitFor();
    await panel.screenshot({path:output+'/rewrite-panel.png',animations:'disabled'});
    await review.screenshot({path:output+'/rewrite-diff.png',animations:'disabled'});
    const motion=await page.evaluate(()=>document.documentElement.dataset.motion);
    await page.evaluate(()=>document.documentElement.dataset.motion='reduced');
    assert.equal(await review.locator('[data-current=true]').evaluate(el=>getComputedStyle(el).animationName),'none');
    await page.evaluate(mode=>{
      if(mode) document.documentElement.dataset.motion=mode;
      else delete document.documentElement.dataset.motion;
    },motion);
    await button('下一处修改',review).click();
    await button('采用建议',review).press('Enter');
    await button('撤销上次选择',review).press('Enter');
    await button('保留原文',review).click();
    await summary.click();
    await review.waitFor({state:'hidden'});
    await summary.click();
    await review.waitFor();
    assert.deepEqual(await copy.locator('button').allTextContents(),['周四']);
    await button('采用建议',review).click();
    assert.equal(await copy.textContent(),'周四在一楼开会，时间是上午九点。');
    assert.equal(await read(),original);
    await button('用核对结果替换',review).click();
    const revised='周四在一楼开会，时间是上午九点。';
    await page.waitForFunction(({key,revised})=>JSON.parse(localStorage.getItem(key)).notes[0].body===revised,{key,revised});
    await page.reload();
    await button('帮你记').waitFor();
    assert.equal(await read(),revised);
    // A deletion has a position, but contributes no copied characters.
    await page.evaluate(({key,fixture})=>{
      const data=JSON.parse(fixture);
      data.notes[0].expansions[0].answer='周五在一楼开会。';
      localStorage.setItem(key,JSON.stringify(data));
    },{key,fixture});
    await open();
    await summary.click();
    await review.waitFor();
    assert.equal(await copy.textContent(),'周五在一楼开会。');
    assert.ok(await copy.locator('mark:empty').isVisible());
    assert.match(await review.getByRole('status').innerText(),/删除/);
    await button('保留原文',review).click();
    assert.equal(await copy.count(),0);
    assert.ok(await button('用核对结果替换',review).isDisabled());
    await button('撤销上次选择',review).click();
    assert.equal(await copy.textContent(),'周五在一楼开会。');
    assert.equal(await read(),original);
    // The original rich answer remains selectable above the compact controls.
    await page.evaluate(({key,fixture})=>{
      const data=JSON.parse(fixture);
      data.notes[0].expansions[0].answer='**星期四** 召开例会。';
      localStorage.setItem(key,JSON.stringify(data));
    },{key,fixture});
    await open();
    await summary.click();
    await review.waitFor();
    const rich=panel.locator('.qn-work-text strong').first();
    await rich.evaluate(node=>{
      const range=new Range();
      range.selectNodeContents(node);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
    });
    await button('用所选内容替换',panel).click();
    await button('撤销替换',panel).waitFor();
    assert.equal(await read(),'**星期四**');
    await button('撤销替换',panel).click();
    await button('重做替换',panel).waitFor();
    assert.equal(await read(),original);
    assert.deepEqual(events,[]);
    assert.deepEqual(external,[]);
    console.log('PASS source grouping, keyboard paging and focus, single-copy changes, deletion, review undo, explicit partial replacement, reopen and no external requests');
  } catch(error) {
    await page.screenshot({path:output+'/reading-issue.png'});
    console.error(events,await page.locator('body').innerText().then(s=>s.slice(-850)));
    throw error;
  }
});
