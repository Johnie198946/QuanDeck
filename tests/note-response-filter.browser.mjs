import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {seedNoteAgentSession} from './fixtures/note-agent-session.mjs';

import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {openWorkspace} from './fixtures/workspace-ready.mjs';
const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const out=process.env.QUANDECK_UI_OUTPUT||'output/agent-handoff';
await mkdir(out,{recursive:true});
await withIsolatedPage({viewport:{width:1440,height:920},locale:'zh-CN',reducedMotion:'reduce'},async page=>{
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
page.setDefaultTimeout(12000);
const response='核对换乘时间',other='补充车站示意图';
const button=(name,root=page)=>root.getByRole('button',{name,exact:typeof name==='string'});
const shot=async file=>page.screenshot({path:join(out,file+'.png'),animations:'disabled'});
try{
  await seedNoteAgentSession(page,{received:true,taskTitle:response,resultBody:'建议在第二站预留十五分钟换乘。'});
  await openWorkspace(page,url);
  await page.waitForFunction(()=>!!window.inboxTest?.taskId,null,{timeout:45000});
  await page.evaluate(async title=>{
    const {base,api,projectId}=window.inboxTest;
    const next=await api.createTaskWithAttachments(title,[],projectId);
    if(!next.ok)throw Error(next.message);
    const registered=await api.registerAgent({id:'second',name:'图表助手',short:'图表',color:'#426c82'});
    if(!registered.ok)throw Error(registered.message);
    base.mutateRuntimeProject(projectId,s=>{
      const row=s.tasks[next.taskId];
      row.owner='agent';row.plannedAgentId='second';
      row.personalChecklist=false;
      if(s.collaboration?.tasks[row.id])s.collaboration.tasks[row.id].owner='agent';
    });
  },other);
  await openWorkspace(page);
  const waiting=button(/^等我回应\s*1$/),first=button('查看任务 '+response),second=button('查看任务 '+other);
  await waiting.waitFor();await first.waitFor();await second.waitFor();
  for(const width of [320,390,880,1080,1440]){
    await page.setViewportSize({width,height:920});
    await waiting.scrollIntoViewIfNeeded();
    assert.ok(await waiting.evaluate(el=>{
      const box=el.getBoundingClientRect();
      return box.left>=0 && box.right<=window.innerWidth+1 && document.documentElement.scrollWidth<=innerWidth+1;
    }),'response filter fits at '+width);
    if(width===390||width===1440)await shot('digest-'+width);
  }
  await waiting.click();await second.waitFor({state:'hidden'});
  assert.ok(await first.isVisible());
  const reviewStatus=async view=>{
    await first.waitFor();
    const label=view==='board'
      ? await page.locator('.qhb-lane').filter({has:first}).getAttribute('aria-label')
      : await first.locator(view==='home'?'em':'.qh-record-status').innerText();
    if(view==='board')assert.match(await first.locator('.qh-record-context').innerText(),/查看成果/);
    assert.equal(label,'待确认',view);
    assert.equal((await first.getAttribute('aria-description'))?.split('，')[0],label,view+' accessible status');
    await shot('review-'+view);
  };
  await reviewStatus('home');
  await button('展开任务管理').click();
  await button('任务列表').click();
  await reviewStatus('list');
  const owner=page.getByLabel('看板负责人',{exact:true});
  await owner.waitFor();await owner.selectOption('agent:second');
  await second.waitFor();assert.ok(await first.isHidden());
  await button('任务看板').click();
  await second.waitFor();assert.ok(await first.isHidden());
  assert.match(await second.innerText(),/图表助手/);
  await shot('assigned');
  await owner.selectOption('agent:codex');await first.waitFor();
  await reviewStatus('board');
  assert.ok(await second.isHidden());
  await owner.selectOption('');await second.waitFor();
  await button(/^等我回应\s*1$/).click();await second.waitFor({state:'hidden'});
  await first.click();
  const dialog=page.locator('dialog.qps-task-drawer[open]');
  await dialog.waitFor();
  assert.equal((await dialog.locator('.qps-task-status').first().innerText()).trim(),'待确认');
  const accept=button('验收',dialog);
  await accept.waitFor();assert.ok(await accept.isEnabled());
  await shot('review');
  await accept.click();
  await page.waitForFunction(async()=>{
    const {base,projectId,taskId}=window.inboxTest;
    return (await base.getProjectSnapshot(projectId)).collaboration.tasks[taskId].status==='done';
  });
  if(await dialog.isVisible())await page.keyboard.press('Escape');
  await button(/^等我回应\s*0$/).waitFor();
  await button(/^等我回应\s*0$/).click();await second.waitFor();
  await button('收起任务管理').click();
  assert.equal(await button(/^等我回应\s*1$/).count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS task owners, my pending decisions, narrow header, list/board filters, review and resolved counts.');
}catch(e){
  console.error((await page.locator('body').innerText()).slice(-750));await shot('error');throw e;
}
});
