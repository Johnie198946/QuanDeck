import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';

const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const output=process.env.QUANDECK_UI_OUTPUT||'output/project-memory';
await mkdir(output,{recursive:true});
const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4174';
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({viewport:{width:1440,height:876},timezoneId:'Asia/Shanghai'});
const errors=[];
page.on('pageerror',error=>errors.push(error.message));
page.setDefaultTimeout(7600);
const button=(name,root=page)=>root.getByRole('button',{name,exact:typeof name==='string'});
const progress=page.getByRole('dialog',{name:'项目进展',exact:true});
const memory=page.getByRole('dialog',{name:'项目记忆',exact:true});
const snap=async (name,root=page)=>root.screenshot({path:join(output,name+'.png')});
const checkFit=async root=>assert.equal(await root.evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
await page.route('**/*',route=>{
  const source=new URL(route.request().url());
  if(source.origin===new URL(url).origin)return route.continue();
  if(source.hostname==='test.invalid')return route.fulfill({contentType:'image/svg+xml',
    body:'<svg xmlns="http://www.w3.org/2000/svg" width="720" height="182"><rect width="720" height="182" rx="18" fill="#f5f5f5"/><text x="32" y="47" font-size="23">GPU · 12 个月费用对比</text><path d="M32 79H515" stroke="#54826b" stroke-width="28"/><path d="M32 132H627" stroke="#98b8df" stroke-width="28"/></svg>'});
  return route.abort();
});
try{
  await page.goto(url);
  await button('帮你记').waitFor();
  const ids=await page.evaluate(async()=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {noteTaskKey}=await import('/src/data/noteTaskSource.ts');
    const taskTitle='通过互联网核实价格';
    const noteId='memory-source',quote='GPU价格表（待查）：',at=new Date(Date.now()-90000).toISOString();
    const later=new Date(Date.now()+5000).toISOString();
    const description=quote+'\n\nabcdef0123456789abcdef0123456789.png';
    const {projectId}=await api.createProject({name:'算力预算',description});
    localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,decisions:[],notes:[
      {id:noteId,title:'预算评审参考材料',body:quote,revision:1,createdAt:at,updatedAt:at,attachments:[],history:[],expansions:[]}]}));
    const result=await api.createTaskWithAttachments(taskTitle,[],projectId,{
      key:noteTaskKey(noteId,0,taskTitle),title:'预算评审参考材料',noteSource:{noteId,lineIndex:0}});
    if(!result.ok)throw Error(result.message);
    const {taskId}=result;
    const library=JSON.parse(localStorage.getItem('quandeck.projects.v1')),s=library.projects[projectId];
    const task=s.tasks[taskId];
    if(!task.inputs?.length)task.inputs=[{id:'selection',at,text:quote,noteSource:{noteId,lineIndex:0}}];
    task.inputs[0].noteSource={noteId,lineIndex:0};
    task.sessionIds=['answer'];
    const runtime={runId:'run',dispatchId:'dispatch',purpose:'execution',projectId,taskId,relay:true,
      context:{taskTitle,prompt:'PRIVATE_PROMPT',capturedAt:at},sequence:1,eventIds:[],
      connection:{tool:'codex',connectionId:'test',projectPath:''},taskInputIds:task.inputs.map(x=>x.id),finalReplyId:'turn'};
    const reply=['按 **8 张 H100、全年运行** 估算，购买 12 个月容器的基础费用约 **126.1 万元/年**。报价仍需复核。','',
      '| 计费方式 | 计算 | 估算费用 |','|---|---|---:|','| 购买 12 个月 | ¥13,140/卡·月 × 8 卡 × 12 个月 | **¥1,261,440** |',
      '| 全年按量运行 | ¥22.50/卡·小时 × 8 卡 × 8,760 小时 | ¥1,576,800 |','',
      '### 年度成本比较','','![费用对比](https://test.invalid/cost.png)','',
      '1. 确认库存','2. 获取正式报价','',
      '```html','<section style="padding:20px;background:#f2f5f3"><h2>按年购买</h2>预算参考 · ¥1,261,440</section><script>parent.document.title="unsafe";</script>','```'].join('\n');
    s.sessions.answer={id:'answer',agentId:'codex',origin:'dispatch',taskId,status:'waiting_reply',title:taskTitle,startedAt:at,lastActivity:later,step:null,tokens:null,subAgents:[],runtime,dispatchPhase:'acknowledged',
      rounds:[{id:'private',at,reply:'PRIVATE_DRAFT'},{id:'turn',at:later,reply}]};
    localStorage.setItem('quandeck.projects.v1',JSON.stringify(library));
    return {projectId,taskId,taskTitle};
  });
  const open=async()=>{
    await page.reload();
    await button('写项目进展',page.getByRole('region',{name:'日程',exact:true})).click();
    await progress.getByLabel('进展所属项目').selectOption(ids.projectId);
    await progress.locator('.q-work-progress-history').getByText('购买 12 个月',{exact:true}).waitFor();
  };
  await open();
  const history=progress.locator('.q-work-progress-history');
  assert.doesNotMatch(await history.innerText(),/PRIVATE_|\|---|<section|```html/);
  assert.equal(await history.getByRole('table').count(),1);
  await checkFit(history);
  await snap('history-table',progress);
  await history.locator('img').scrollIntoViewIfNeeded();
  await history.locator('img').evaluate(image=>image.decode());
  assert.ok(await history.locator('img').evaluate(image=>{
    const styles=getComputedStyle(image);
    return styles.objectFit==='contain' && styles.float==='none' && image.clientWidth>300 && Math.abs(image.clientWidth/image.clientHeight-image.naturalWidth/image.naturalHeight)<0.1;
  }),'landscape charts keep the full aspect ratio');
  const frame=history.locator('iframe.qd-html-document');
  await frame.scrollIntoViewIfNeeded();
  await frame.contentFrame().getByText('按年购买',{exact:true}).waitFor();
  assert.notEqual(await page.title(),'unsafe');
  assert.equal(await history.locator('.qd-answer-content ol>li').count(),2);
  await snap('history-cards',progress);
  await button('阅读全文',history).click();
  const reader=page.getByRole('dialog',{name:'进展全文'});
  await reader.locator('table').waitFor();
  await snap('history-reader',reader);
  await button('关闭全文',reader).click();
  const draft=progress.getByLabel('写项目进展');
  await draft.fill('未提交的进展');
  const schedule=button(/(调整|安排)日程：/,progress);
  await schedule.click();
  assert.equal(await page.locator('dialog:modal').count(),1);
  const form=progress.locator('.qd-when');
  await form.getByLabel('开始时间',{exact:true}).fill('09:30');
  await form.getByLabel('预计分钟',{exact:true}).fill('40');
  await form.getByLabel('安排方式',{exact:true}).selectOption('fixed');
  await form.getByLabel('日程日期',{exact:true}).fill('2099-07-13');
  await form.getByRole('button',{name:'2099-07-16'}).click();
  assert.equal(await form.getByLabel('开始时间',{exact:true}).inputValue(),'09:30');
  assert.equal(await form.getByLabel('预计分钟',{exact:true}).inputValue(),'40');
  await snap('schedule',progress);
  await checkFit(form);
  await button('保存安排',progress).click();
  await draft.waitFor();
  assert.equal(await draft.inputValue(),'未提交的进展');
  await draft.fill('');
  await button('项目记忆',progress).click();
  await memory.locator('table').waitFor();
  await snap('ledger',memory);
  await button('写批注',memory).click();
  await memory.getByRole('textbox',{name:'交接批注'}).fill('先核对库存和税率，再更新成本表。');
  await button('保存交接批注',memory).click();
  await button('编辑批注',memory).waitFor();
  assert.match(await memory.innerText(),/先核对库存和税率，再更新成本表。/);
  await button('协作黑板',memory).click();
  await snap('blackboard-before',memory);
  assert.doesNotMatch(await memory.innerText(),/abcdef01|尚未提交|可开始|PRIVATE_/);
  await button('补充目标',memory).click();
  await memory.getByRole('textbox',{name:'项目目标'}).fill('评估模型上线的年度算力预算，给出两种可比较的计费方案。');
  await button('保存项目目标',memory).click();
  await memory.getByText(/评估模型上线/).first().waitFor();
  await snap('blackboard',memory);
  await button('方向与规范',memory).click();
  await button('增加项目条件',memory).click();
  await memory.getByRole('textbox',{name:'项目条件'}).fill('价格须保留出处和核对日期。');
  await button('确认生效',memory).click();
  await button('增加项目条件',memory).waitFor();
  assert.match(await memory.innerText(),/价格须保留出处和核对日期。/);
  await snap('rules',memory);
  await button('任务台账',memory).click();
  await memory.getByRole('searchbox').fill('报价');
  await button(/通过互联网核实价格/,memory).click();
  const preview=memory.locator('.qm-ctx-dispatch');
  await preview.getByText('下次派发的项目记忆',{exact:true}).click();
  await preview.getByText('查看交接原文',{exact:true}).click();
  const transmitted=await preview.locator('pre').innerText();
  assert.match(transmitted,/先核对库存和税率/);
  assert.doesNotMatch(transmitted,/PRIVATE_|abcdef01/);
  await preview.getByText('查看交接原文',{exact:true}).click();
  await snap('dispatch',memory);
  await preview.getByText('下次派发的项目记忆',{exact:true}).click();
  for(const width of [1280,768,390,320]){
    await page.setViewportSize({width,height:810});
    await checkFit(memory);
    await checkFit(memory.locator('.qm-ctx-detail'));
    if(width===390)await snap('ledger-mobile',memory);
  }
  await page.keyboard.press('Escape');
  await memory.waitFor({state:'detached'});
  await schedule.click();await checkFit(form);
  await page.keyboard.press('Escape');await draft.waitFor();
  await page.setViewportSize({width:1440,height:876});
  await open();
  const saved=await page.evaluate(async({projectId,taskId})=>{
    const {dispatchProjectMemory}=await import('/src/data/collaboration.ts');
    const snapshot=JSON.parse(localStorage.getItem('quandeck.projects.v1')).projects[projectId];
    return {text:dispatchProjectMemory(snapshot,undefined,taskId),plans:snapshot.plans.filter(plan=>plan.taskId===taskId)};
  },ids);
  assert.equal(transmitted,saved.text,'preview exactly matches the persisted task relay');
  assert.match(saved.text,/先核对库存和税率/);
  assert.match(saved.text,/评估模型上线/);
  assert.match(saved.text,/价格须保留出处和核对日期/);
  assert.doesNotMatch(saved.text,/abcdef01|PRIVATE_/);
  assert.ok(saved.plans.some(p=>p.start==='09:30' && p.minutes===40 && p.kind==='fixed' && p.date==='2099-07-16'));
  assert.deepEqual(errors,[]);
  console.log('PASS project board, scoped handoff, reading, Markdown, images, sandbox HTML, inline booking, re-entry, 4 widths');
}catch(error){
  console.error((await page.locator('body').innerText()).slice(-800),errors);
  await snap('memory-failure');throw error;
}finally{await browser.close();}
