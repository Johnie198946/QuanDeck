import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {seedNoteAgentSession} from './fixtures/note-agent-session.mjs';

const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const url=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const output=process.env.QUANDECK_UI_OUTPUT;
if (output) await mkdir(output,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const errors=[];
const title='安排周末的参观时间';
const quote='周六的安排：**\n\n**\n**\n\n**上午参观博物馆。** 下午去公园。\n\n- 核对开馆时间\n- 预留 30 分钟';
const button=(root,name)=>root.getByRole('button',{name,exact:true});
const drawerSelector='dialog.qps-task-drawer[open]';

async function open(text=quote) {
  const page=await browser.newPage({viewport:{width:1440,height:900},locale:'zh-CN'});
  page.setDefaultTimeout(9000);
  page.on('pageerror',error=>errors.push(error.message));
  await seedNoteAgentSession(page,{received:true,relayTasks:true,failedQuote:text,taskTitle:title});
  await page.goto(url);
  await page.waitForFunction(()=>!!window.inboxTest?.taskId);
  await button(page.getByRole('navigation',{name:'主导航'}),'帮你记').click();
  await button(page,'旅行准备').click();
  await page.locator('.qnr-record-head').first().click();
  await button(page,'处理提醒').first().click();
  const drawer=page.locator(drawerSelector);
  await drawer.getByRole('tab',{name:'任务处理',selected:true}).waitFor();
  await drawer.locator('summary').filter({hasText:'原始需求'}).click();
  return {page,drawer};
}
async function checkExcerpt(view) {
  assert.deepEqual(await view.locator('strong').allTextContents(),['周六的安排：','上午参观博物馆。']);
  assert.deepEqual(await view.locator('li').allTextContents(),['核对开馆时间','预留 30 分钟']);
  assert.doesNotMatch(await view.innerText(),/\*\*/);
  assert.equal(await view.locator('p').count(),2);
}
try {
  const {page,drawer}=await open();
  const source=drawer.locator('.qn-dispatch-fragment');
  const trigger=button(drawer,'废止任务');
  await trigger.waitFor();
  assert.equal(await trigger.isEnabled(),true);
  assert.equal(await button(drawer,'确认回复').count(),0);
  assert.equal(await button(drawer,'验收').count(),0);
  assert.equal(await button(drawer,'结束任务').count(),0);
  assert.equal(await button(drawer,'重试发送').isEnabled(),true);
  assert.doesNotMatch(await drawer.innerText(),/收到停止回执|受理结果未知|account\/read/);
  await drawer.getByText('读取 Codex 账户信息超时，任务尚未发送。请稍后重试。',{exact:true}).first().waitFor();
  await checkExcerpt(source);
  if (output) await drawer.screenshot({path:join(output,'interrupted.png')});
  for(const width of [390,1440]){
    await page.setViewportSize({width,height:width===390?740:900});
    assert.equal(await drawer.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
    assert.equal(await source.locator('blockquote').evaluate(el=>el.scrollHeight<=el.clientHeight+1),true);
  }
  await drawer.getByRole('tab',{name:'进展记录'}).click();
  await checkExcerpt(drawer.locator('.qps-activity .qn-note-excerpt').first());
  await drawer.getByRole('tab',{name:'任务处理'}).click();
  const modal=page.getByRole('dialog',{name:'废止任务？'});
  await trigger.press('Enter');
  await button(modal,'取消').and(page.locator(':focus')).waitFor();
  await page.keyboard.press('Escape');
  await trigger.and(page.locator(':focus')).waitFor();
  // Simulate a saved pre-fix failure whose receipt is temporarily unavailable.
  await page.evaluate(()=>{
    const {base,projectId,taskId,runs}=window.inboxTest;
    base.mutateRuntimeProject(projectId,p=>{
      const s=p.sessions[p.tasks[taskId].sessionIds[0]];
      delete s.runtime.runId;
      delete s.runtime.stoppedConfirmed;
    });
    runs[0].stoppedConfirmed=false;
  });
  await trigger.click();
  const reason=modal.getByRole('textbox');
  await reason.fill('安排有变');
  await button(modal,'确认废止').click();
  await modal.getByText(/暂时无法核实/).waitFor();
  assert.equal(await reason.inputValue(),'安排有变');
  await page.evaluate(()=>{window.inboxTest.runs[0].stoppedConfirmed=true;});
  await button(modal,'确认废止').click();
  await modal.waitFor({state:'hidden'});
  await drawer.getByText('已废止',{exact:true}).first().waitFor();
  assert.equal(await trigger.count(),0);
  assert.equal(await button(drawer,'重试发送').count(),0);
  const read=()=>page.evaluate(async()=>{
    const {base,projectId,taskId,runs}=window.inboxTest;
    const state=await base.getProjectSnapshot(projectId);
    const task=state.tasks[taskId],s=state.sessions[task.sessionIds[0]];
    return {calls:runs.length,closure:task.manualClosure?.note,matched:task.manualClosure?.discardedDispatch?.dispatchId===s.runtime.dispatchId,
      quote:task.inputs[0].noteSource.selection.quote,stopped:s.runtime.stoppedConfirmed,
      status:state.collaboration.tasks[taskId].status,actions:state.collaboration.events.filter(e=>['relay_reply_confirmed','task_ended'].includes(e.type)).map(e=>e.type)};
  });
  const expected={calls:1,closure:'安排有变',matched:true,quote,stopped:true,status:'cancelled',actions:['task_ended']};
  assert.deepEqual(await read(),expected);
  await page.reload();
  await page.waitForFunction(()=>!!window.inboxTest?.taskId);
  assert.deepEqual(await read(),{...expected,calls:0});
  const extra=await open(quote+'\n\n`**literal**` 和 2 * 3\n\n[说明](javascript:alert)\n\n| 日期 | 时间 |\n|---|---|\n| 周六 | 上午 |');
  const fragment=extra.drawer.locator('.qn-dispatch-fragment blockquote');
  assert.equal(await fragment.locator('code').innerText(),'**literal**');
  assert.match(await fragment.innerText(),/2 \* 3/);
  assert.equal(await fragment.locator('a').count(),0);
  assert.equal(await fragment.locator('tr').count(),2);
  assert.deepEqual(errors,[]);
  console.log('PASS: 中断任务、原文格式、核对停止记录、键盘、失败重试、保存重开');
} catch(error) {
  const page=browser.contexts().at(-1)?.pages().at(-1);
  if(page && output) await page.screenshot({path:join(output,'diagnostic.png')}).catch(()=>{});
  if(page) console.log((await page.locator('body').innerText().catch(()=>'')).slice(-540));
  console.log(errors.slice(0,3));
  throw error;
} finally {await browser.close();}
