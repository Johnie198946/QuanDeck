import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const output=process.env.QUANDECK_UI_OUTPUT||'output/reading-motion';
await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,channel:'chrome'});
const page=await browser.newPage({viewport:{width:1440,height:940},locale:'zh-CN'});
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
  await panel.getByText('原文与反馈',{exact:true}).click();
  await panel.locator('.qd-review-disclosure summary').click();
  const review=panel.getByRole('group',{name:'逐处核对修改'});
  await review.waitFor();
  assert.equal(await review.locator('del').count(),2);
  assert.equal(await review.locator('ins').count(),2);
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
  const summary=panel.locator('.qd-review-disclosure summary');
  await summary.click();
  await review.waitFor({state:'hidden'});
  await summary.click();
  await review.waitFor();
  assert.equal(await review.locator('del').count(),1);
  await button('采用建议',review).click();
  assert.equal(await read(),original);
  await button('用核对结果替换',review).click();
  const revised='周四在一楼开会，时间是上午九点。';
  await page.waitForFunction(({key,revised})=>JSON.parse(localStorage.getItem(key)).notes[0].body===revised,{key,revised});
  await page.reload();
  await button('帮你记').waitFor();
  assert.equal(await read(),revised);
  assert.deepEqual(events,[]);
  assert.deepEqual(external,[]);
  console.log('PASS source grouping, keyboard paging and focus, review undo, explicit partial replacement, reopen and no external requests');
} catch(error) {
  await page.screenshot({path:output+'/reading-issue.png'});
  console.error(events,await page.locator('body').innerText().then(s=>s.slice(-850)));
  throw error;
} finally {await browser.close();}
