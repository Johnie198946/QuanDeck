import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {installNoteBridge} from './note-dispatch-fixture.mjs';

import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
await withIsolatedPage({viewport:{width:1380,height:880},locale:'zh-CN',timezoneId:'Asia/Shanghai'},async page=>{
const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const out=process.env.QUANDECK_UI_OUTPUT||'output/chat-tasks';
await mkdir(out,{recursive:true});
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
page.setDefaultTimeout(18000);
const shot=name=>page.screenshot({path:join(out,name+'.png'),animations:'disabled'});
const button=(name,root=page)=>root.getByRole('button',{name,exact:typeof name==='string'});
const tab=name=>page.getByRole('tab',{name,exact:true});
const dialog=name=>page.getByRole('dialog',{name,exact:true});
const key='quandeck.personal-knowledge.v1';
const title='开放日筹备',projectName='周末工作室';
const first='比较两个展厅的动线和容纳人数。',second='整理志愿者轮班表。';
const answer='建议使用南厅。南厅可容纳 80 人，入口和出口分开，换场时不会堵住走廊。';
const chat=page.getByRole('tabpanel',{name:'对话',exact:true});
const summary=chat.getByRole('region',{name:'本篇任务'});
const card=summary.getByRole('article');
const editor=page.getByRole('textbox',{name:'笔记正文'});
const add=dialog('安排日程'),edit=dialog('编辑日程');
const calls=()=>page.evaluate(()=>window.noteDispatchCalls.length);
const appointments=()=>page.evaluate(async key=>{
  const {progressOccurrences}=await import('/src/data/projections/progressTargets.ts');
  const p=await window.noteDispatchStore.load();
  const notes=JSON.parse(localStorage.getItem(key)).notes;
  return progressOccurrences([p],notes).filter(o=>o.slot.taskId).map(o=>o.slot);
},key);
async function dispatch(line,mode){
  await editor.getByText(line,{exact:true}).click({clickCount:3});
  await button('发送选段到项目').click();
  const form=dialog('发送到项目');
  if(mode==='仅保存任务')await form.getByRole('button',{name:'仅保存任务，稍后派发',exact:true}).click();
  await button(mode,form).click();
  await form.waitFor({state:'detached'});
  await card.getByText(line,{exact:true}).waitFor();
  assert.equal(await tab('对话').getAttribute('aria-selected'),'true');
  assert.equal(await page.locator('.qd-floating-receipt').count(),0);
}
async function open(){
  await page.goto(origin,{timeout:30000});
  await button('帮你记',page.getByRole('navigation',{name:'主导航'})).click();
  if(!await editor.isVisible())await button(title).click();
  await editor.getByText(first,{exact:true}).waitFor();
}
try{
  await installNoteBridge(page,{projectName});
  await page.addInitScript(({key,title,first,second})=>{
    if(localStorage.getItem(key))return;
    const at=new Date().toISOString();
    const note=(id,title,body)=>({id,title,body,createdAt:at,updatedAt:at,revision:1,attachments:[],expansions:[],history:[]});
    localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[
      note('event',title,first+'\n\n'+second+'\n\n预算周五再讨论。'),note('other','其他备忘','无关的会议记录。')
    ]}));
  },{key,title,first,second});
  await open();
  await tab('批注与任务').click();
  await dispatch(first,'发送任务');
  await button('查看进度',card).waitFor();
  const taskStatus=card.locator('.qd-chat-task-state');
  await taskStatus.filter({hasText:/^进行中$/}).waitFor();
  await page.evaluate(async()=>{
    window.noteDispatchEmit({id:'started',sequence:1,sessionId:'isolated-session',runId:'isolated-run',
      at:new Date().toISOString(),status:'running'});
    await window.noteDispatchRuntime.flushRuntime();
  });
  await taskStatus.filter({hasText:/^进行中$/}).waitFor();
  assert.equal(await calls(),1);
  await shot('01-sent');
  await button('关闭发送回执',card).click();
  assert.equal(await card.count(),1);
  await button('收起任务摘要',card).click();
  await button(/展开任务摘要/,chat).press('Enter');
  await card.locator('.qd-chat-task-title:focus').waitFor();
  await button('查看进度',card).press('Enter');
  const drawer=page.locator('dialog.qps-task-drawer[open]');
  await drawer.getByRole('heading',{name:first}).waitFor();
  await page.keyboard.press('Escape');
  await drawer.waitFor({state:'detached'});
  await button(/^写日程/,card).click();
  await add.getByRole('group',{name:'关联任务'}).getByText(projectName).waitFor();
  assert.equal(await add.getByLabel('日程标题').inputValue(),first);
  assert.equal(await button('待办所属项目',add).count(),0);
  await shot('02-schedule');
  await button('更改关联任务',add).click();
  assert.match(await button('选择关联任务',add).innerText(),/展厅/);
  await button('加入日程',add).click();
  await add.waitFor({state:'detached'});
  const adjust=button(/^调整日程/,card);
  await adjust.waitFor();
  const saved=await appointments();
  assert.equal(saved.length,1);
  await adjust.click();
  if(await edit.locator('.qr-time-settings:not([open])').count())await edit.locator('summary[aria-label=调整时段]').click();
  const forward=button('推后 15 分钟',edit);
  await forward.waitFor();
  await (await forward.isEnabled()?forward:button('提前 15 分钟',edit)).click();
  await button('保存',edit).click();
  await edit.waitFor({state:'detached'});
  const revised=await appointments();
  assert.equal(revised.length,1);
  assert.equal(revised[0].key,saved[0].key);
  assert.notEqual(revised[0].at,saved[0].at);
  await adjust.click();
  await button('另加一次',edit).click();
  await button('设为全天',add).click();
  await button('加入日程',add).click();
  await button(/^管理日程/,card).click();
  assert.equal(await button(/^调整原日程/,add).count(),2);
  await button(/^调整原日程/,add).first().click();
  await edit.waitFor();
  await page.keyboard.press('Escape');
  await button('取消',add).click();
  assert.equal((await appointments()).length,2);
  assert.equal(await calls(),1);
  console.log('PASS dispatch, inline status, keyboard navigation, scoped create, edit in place and explicit second occurrence.');
  await page.evaluate(async answer=>{
    window.noteDispatchEmit({id:'finished',sequence:2,sessionId:'isolated-session',runId:'isolated-run',
      at:new Date().toISOString(),status:'done',turnCompleted:true,reply:{id:'result',text:answer}});
    await window.noteDispatchRuntime.flushRuntime();
  },answer);
  const review=button('去验收',card);
  await review.waitFor();
  await taskStatus.filter({hasText:/^待确认$/}).waitFor();
  await card.getByText(answer,{exact:true}).waitFor();
  await card.locator('[aria-label=有新回复]').waitFor();
  await page.locator('.qd-toasts > *').first().waitFor({state:'hidden'});
  await shot('03-review-ready');
  await review.click();
  const reader=dialog('验收成果');
  await reader.getByText(answer,{exact:true}).waitFor();
  assert.equal(await drawer.count(),0);
  await shot('04-review');
  await page.keyboard.press('Escape');
  await reader.waitFor({state:'detached'});
  await card.locator('[aria-label=有新回复]').waitFor({state:'detached'});
  assert.equal(await calls(),1);
  await page.setViewportSize({width:690,height:770});
  await dispatch(second,'仅保存任务');
  await card.getByText('仅保存任务，尚未派发。',{exact:true}).waitFor();
  await shot('saved-narrow');
  await button('关闭发送回执',card).click();
  await card.getByText('已保存，未派发',{exact:true}).waitFor();
  assert.equal(await card.locator('.qd-chat-task-state').innerText(),'待开始');
  await button('查看任务',card).waitFor();
  await page.setViewportSize({width:1380,height:880});
  await button(/全部任务.*2/,summary).click();
  await shot('05-more');
  await button(/比较两个展厅/,summary).click();
  await review.waitFor();
  assert.equal(await calls(),1);
  await page.setViewportSize({width:900,height:695});
  await shot('06-narrow');
  assert.ok(await summary.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  assert.deepEqual(await page.evaluate(async()=>{
    const p=await window.noteDispatchStore.load();
    return [Object.keys(p.tasks).length,p.collaboration.submissions.length,p.collaboration.reviews.length];
  }),[2,1,0],'reading does not accept, create a duplicate, or dispatch again');
  await open();
  await review.waitFor();
  assert.equal(await card.locator('[aria-label=有新回复]').count(),0);
  await button(/^管理日程/,card).waitFor();
  await button('帮你记',page.getByRole('navigation',{name:'主导航'})).click();
  await button('其他备忘').click();
  await editor.getByText('无关的会议记录。',{exact:true}).waitFor();
  assert.equal(await page.locator('.qd-chat-task').count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS direct review of the submitted version, no accidental acceptance, multiple tasks, reload and note isolation.');
}catch(e){
  await shot('failure');
  console.error(errors,(await page.locator('body').innerText()).slice(-780));
  throw e;
}
});
