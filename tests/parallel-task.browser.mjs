import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {installNoteBridge} from './note-dispatch-fixture.mjs';

import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {openWorkspace} from './fixtures/workspace-ready.mjs';
const base=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const output=process.env.QUANDECK_UI_OUTPUT || 'output/parallel-task';
await mkdir(output,{recursive:true});
await withIsolatedPage({viewport:{width:1440,height:930},locale:'zh-CN'},async page=>{
await page.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
const errors=[];
page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
page.setDefaultTimeout(12000);
const projectName='年度研讨会';
const action='为六月的研讨会比较两处会场。';
const noteTitle='会场调研';
const secret='与选段无关的私人备忘录';
const button=(target,name)=>target.getByRole('button',{name,exact:true});
const drawer=page.locator('dialog.qps-task-drawer');
const nav=page.getByRole('navigation',{name:'主导航'});
const progress=page.getByRole('region',{name:'任务进展',exact:true});
const board=page.getByRole('region',{name:'任务管理',exact:true});
async function capture(target,name) {
  await target.screenshot({path:output+'/'+name+'.png',animations:'disabled'});
}
async function project() {
  await button(nav,'帮你管').click();
  await button(page,'打开项目：'+projectName).click();
  await button(page.getByRole('navigation',{name:'项目空间页面'}),'任务').click();
  await progress.waitFor();
}
async function complete(index,text) {
  await page.evaluate(([index,text])=>window.completePart(index,text),[index,text]);
}
async function openNote(){
  await button(nav,'帮你记').click();
  const editor=page.getByRole('textbox',{name:'笔记正文'});
  if (!await editor.getByText(action,{exact:true}).isVisible())await page.getByRole('button',{name:new RegExp(noteTitle)}).first().click();
  await editor.getByText(action,{exact:true}).waitFor();
  await editor.getByText(action,{exact:true}).scrollIntoViewIfNeeded();
  const points=await editor.evaluate((el,text)=>{
    const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
    while(walker.nextNode())if(walker.currentNode.data.includes(text)){
      const range=new Range(),node=walker.currentNode,start=node.data.indexOf(text);
      range.setStart(node,start);range.setEnd(node,start+text.length);
      const r=range.getBoundingClientRect();
      return [r.left+1,r.right-1,r.top+r.height/2];
    }
  },action);
  await page.mouse.move(points[0],points[2]);await page.mouse.down();
  await page.mouse.move(points[1],points[2],{steps:10});await page.mouse.up();
  await button(page,'发送选段到项目').click();
}
try {
  await page.addInitScript(({noteTitle,action,secret})=>{
    const at=new Date().toISOString();
    const key='quandeck.personal-knowledge.v1';
    if (!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[
      {id:'venue',title:noteTitle,body:action+'\n\n'+secret,createdAt:at,updatedAt:at,revision:1,attachments:[],expansions:[],history:[]},
    ]}));
  },{noteTitle,action,secret});
  await installNoteBridge(page,{projectName,relayTasks:true,parallel:true});
  await openWorkspace(page,base);
  await openNote();
  const dialog=page.locator('dialog.qd-handoff-dialog');
  await dialog.getByRole('button',{name:'发送任务',exact:true}).waitFor();
  const parallel=button(dialog,'并行分工');
  await parallel.waitFor();
  assert.equal(await dialog.getByLabel('交给谁').inputValue(),'@auto');
  assert.equal(await dialog.getByRole('group',{name:'任务安排'}).count(),0);
  assert.equal(await dialog.getByRole('button',{name:/^(派发任务|拆子项目)$/}).count(),0);
  assert.equal(await dialog.locator('.qh-task-route').count(),1);
  await capture(dialog,'send-to-project');
  await parallel.press('Enter');
  await button(dialog,'返回任务').click();
  await dialog.getByLabel('交给谁').and(page.locator(':focus')).waitFor();
  assert.equal(await dialog.getByLabel('交给谁').inputValue(),'@auto');
  await parallel.click();
  await dialog.locator('.qf-agent[data-state=selected]').first().waitFor();
  const agent=(parent,id)=>parent.locator('.qf-agent[data-agent="'+id+'"]');
  const drag=async(from,to)=>{
    const a=await from.boundingBox(),b=await to.boundingBox();
    await page.mouse.move(a.x+a.width/2,a.y+a.height/2);
    await page.mouse.down();
    await page.mouse.move(b.x+b.width/2,b.y+b.height/2,{steps:14});
    await page.mouse.up();
  };
  assert.equal(await dialog.locator('.qf-agent[data-state=selected]').count(),2);
  await capture(dialog,'note-initial');
  assert(await dialog.evaluate(d=>d.getBoundingClientRect().bottom - d.querySelector('footer').getBoundingClientRect().bottom<=2));
  await agent(dialog,'antigravity').press('Enter');
  assert.equal(await dialog.getByLabel('分工 2 的 Agent').inputValue(),'antigravity');
  assert(await dialog.getByLabel('分工 2 的 Agent').locator('option[value="codex"]').evaluate(o=>o.disabled));
  await agent(dialog,'claude').press('Enter');
  assert.equal(await dialog.getByLabel('分工 3 的 Agent').inputValue(),'claude');
  await button(dialog,'移除分工 3').click();
  await agent(dialog,'codex').click();
  await dialog.getByLabel('分工 1 的要求').fill('对比两份报价');
  await agent(dialog,'antigravity').click();
  await dialog.getByLabel('分工 2 的要求').fill('核实可用座位');
  await button(dialog,'收起分工').click();
  await drag(agent(dialog,'antigravity').locator('.qf-lens'),dialog.locator('.qf-source'));
  assert.equal(await agent(dialog,'antigravity').getAttribute('data-lead'),'true');
  assert.equal(await page.evaluate(()=>window.noteDispatchCalls.length),0);
  await dialog.getByRole('heading',{name:'并行分工'}).click();
  await capture(dialog,'note-team');
  await page.setViewportSize({width:360,height:650});
  assert(await dialog.evaluate(d=>d.querySelector('.qd-note-send-scroll').scrollWidth<=d.clientWidth+1));
  await capture(dialog,'note-360');
  await page.setViewportSize({width:1440,height:930});
  await button(dialog,'并行派发 2 份').click();
  await page.waitForFunction(()=>window.noteDispatchCalls.length===2);
  const calls=await page.evaluate(()=>window.noteDispatchCalls);
  assert.equal(calls[0].taskId,calls[1].taskId);
  assert.deepEqual(calls.map(c=>c.agentId),['codex','antigravity']);
  const master=await page.evaluate(()=>window.masterRuns[0]);
  assert(master.prompt.includes(action) && !master.prompt.includes(secret));
  assert(calls.every(c=>!c.prompt.includes(action) && !c.prompt.includes(secret)));
  assert(!calls[0].prompt.includes('核实可用座位'));
  await dialog.waitFor({state:'hidden'});
  await page.evaluate(async()=>{
    await window.reportStep(0,{label:'核对会场报价',completed:1,total:3});
    await window.reportStep(1,{label:'核对座位图',completed:2,total:3});
  });
  for(const [i,assignment,stage] of [[1,'对比两份报价','核对会场报价'],[2,'核实可用座位','核对座位图']]) {
    const link=page.getByRole('button',{name:'查看执行详情：分工 '+i+' · '+assignment,exact:true});
    await link.click();
    await drawer.getByRole('tab',{name:'进展记录',selected:true}).waitFor();
    const record=drawer.locator('.qd-member-record');
    await record.getByText(assignment,{exact:true}).waitFor();
    await record.getByText(new RegExp(stage)).waitFor();
    assert.equal(await drawer.locator('.qf-agent[aria-expanded=true]').getAttribute('data-slot'),String(i-1));
    assert.doesNotMatch(await drawer.innerText(),/原子任务已不可用|分工目录|查看会话|取消此分工|[\d,]+ tokens/);
    for (const width of [1440,1024,768,320]){
      await page.setViewportSize({width,height:880});
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      assert.ok(await record.evaluate(el=>el.scrollWidth<=el.clientWidth+1 && el.getBoundingClientRect().bottom<=innerHeight),'selected assignment visible '+width);
      if(width===1440 || width===320)await capture(drawer,'rail-'+i+'-'+width);
    }
    await page.setViewportSize({width:1440,height:930});
    await button(record,'收起分工记录').click();
    await record.waitFor({state:'hidden'});
    await page.keyboard.press('Escape');
    await drawer.waitFor({state:'hidden'});
    assert.ok(await link.evaluate(el=>el===document.activeElement));
  }
  assert.equal(await page.evaluate(()=>window.noteDispatchCalls.length),2);
  console.log('PASS two running assignments, matching progress, compact drawer and keyboard return');
  await complete(1,'东厅能容纳 50 人，西厅能容纳 40 人。');
  await page.getByRole('tab',{name:'批注与任务',exact:true}).click();
  const work=page.locator('.qn-work-row[data-comment-kind=task]').filter({hasText:action}).first();
  await work.getByText(/Codex、Antigravity/).waitFor();
  assert.doesNotMatch(await work.innerText(),/尚未派发|暂无回复/);
  await work.getByRole('button',{name:/查看并行分工/}).click();
  await drawer.locator('.qd-parallel-progress').waitFor();
  await page.keyboard.press('Escape');
  await drawer.waitFor({state:'hidden'});
  await button(nav,'首页').click();
  await board.getByRole('button',{name:/^待处理/}).click();
  const row=board.getByRole('button',{name:/查看任务 .*研讨会/});
  await row.press('Enter');
  const teamProgress=drawer.locator('.qd-parallel-progress');
  const showTeam=button(drawer,'查看并行分工');
  await teamProgress.or(showTeam).first().waitFor();
  if(!await teamProgress.isVisible())await showTeam.click();
  await drawer.getByText('已回复 1 / 2',{exact:true}).waitFor();
  assert.equal(await button(drawer,'确认并完成').count(),0);
  await button(drawer,'任务设置').click();
  await drawer.getByRole('button',{name:/编辑排期/}).waitFor();
  await button(drawer,'任务设置').click();
  await capture(drawer,'home-overview');
  await drawer.locator('.qd-team-references .qd-parallel-context summary').click();
  await drawer.locator('.qd-parallel-context').getByText(/已发送初始版本/).first().waitFor();
  await drawer.locator('.qd-team-references .qd-parallel-context summary').click();
  assert.equal(await button(drawer,'确认回复').count(),0);
  await agent(drawer,'antigravity').click();
  await drawer.locator('.qd-member-answer').getByText(/东厅能容纳/).first().waitFor();
  await capture(drawer,'home-ready');
  await page.evaluate(()=>{window.exhaustNextReview=true;});
  await complete(0,'东厅 3,600 元，西厅 3,200 元。');
  const resume=button(drawer,'在原会话继续');
  await resume.waitFor();
  assert.match(await drawer.innerText(),/主 Agent 额度不足.*额度恢复后/);
  assert.doesNotMatch(await drawer.innerText(),/正在逐份评估结果|正在核对并整理结果|正在汇总/);
  assert.equal(await page.evaluate(()=>window.noteDispatchCalls.length),2);
  await capture(drawer,'review-quota');
  await resume.click();
  await page.waitForFunction(()=>window.noteDispatchCalls.length===3);
  await drawer.locator('[data-collecting=true]').waitFor();
  assert.equal(await resume.count(),0);
  assert.equal(await drawer.locator('.qr-reply-actions').count(),0);
  await capture(drawer,'auto-merge');
  assert.equal(await button(drawer,'合并结果').count(),0);
  const result=await page.evaluate(()=>window.noteDispatchCalls.at(-1));
  assert(!result.workItemId && result.agentId==='antigravity');
  assert.equal(result.runId,master.runId);
  assert.equal(result.sessionId,master.sessionId);
  assert.equal(await page.evaluate(()=>window.nativeRuns.length),3);
  assert(result.prompt.indexOf('3,600 元')<result.prompt.indexOf('50 人'));
  await complete(2,'推荐东厅，容量多 10 人，费用增加 400 元。'+
    Array.from({length:28},(_,i)=>'\n\n第 '+(i+1)+' 项会场服务对比，详见报价附件。').join(''));
  await drawer.getByText(/推荐东厅，容量多/).first().waitFor();
  assert.equal(await button(drawer,'确认回复').count(),0);
  const confirm=button(drawer,'确认并完成');
  await confirm.waitFor();
  assert.equal(await button(drawer,'废止任务').count(),0);
  await capture(drawer,'home-summary');
  const sources=drawer.getByRole('tablist',{name:'结果来源'});
  const reader=drawer.locator('.qps-task-drawer-body');
  assert.equal(await drawer.getByRole('tab',{name:/任务成果/}).getAttribute('aria-selected'),'true');
  assert.equal(await sources.getByRole('tab').count(),3);
  await reader.evaluate(e=>{e.scrollTop=551;});
  const at=await reader.evaluate(e=>e.scrollTop);
  assert(at>300);
  await sources.getByRole('tab',{name:/^分工 2 ·/}).click();
  await drawer.locator('.qps-source-answer').getByText(/容纳 50 人/).waitFor();
  assert.equal(await reader.evaluate(e=>e.scrollTop),0);
  assert.equal(await confirm.count(),0);
  await capture(drawer,'home-member');
  await sources.getByRole('tab',{name:'汇总'}).click();
  assert(Math.abs(await reader.evaluate(e=>e.scrollTop)-at)<2,'return to the same paragraph');
  await page.keyboard.press('Escape');
  await drawer.waitFor({state:'hidden'});
  await project();
  await progress.getByRole('button',{name:/查看任务 .*研讨会/}).click();
  await drawer.getByRole('tab',{name:/任务成果/}).click();
  await sources.getByRole('tab',{name:'汇总',selected:true}).waitFor();
  assert.equal(await button(drawer,'任务设置').getAttribute('aria-expanded'),'false');
  await confirm.waitFor();
  await button(drawer,'任务设置').click();
  assert.equal(await drawer.getByRole('button',{name:/^完成任务/}).count(),0);
  assert.equal(await confirm.count(),1);
  await button(drawer,'废止任务').waitFor();
  await button(drawer,'任务设置').click();
  await page.setViewportSize({width:360,height:650});
  await button(drawer,'定位进展记录').scrollIntoViewIfNeeded();
  assert(await drawer.locator('.qps-task-drawer-body').evaluate(el=>el.scrollTop>0));
  assert(await confirm.evaluate(el=>{
    const r=el.getBoundingClientRect();
    return r.left>=0 && r.right<=innerWidth && el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
  }));
  await capture(drawer,'confirm-result-360');
  await sources.getByRole('tab',{name:/^分工 1 ·/}).click();
  await drawer.locator('.qps-source-answer').getByText(/3,600 元/).waitFor();
  await capture(drawer,'member-360');
  await sources.getByRole('tab',{name:'汇总'}).click();
  assert(await reader.evaluate(e=>e.scrollTop>0));
  await page.setViewportSize({width:1440,height:930});
  await capture(drawer,'confirm-result');
  await confirm.press('Enter');
  await drawer.locator('.qps-task-status').filter({hasText:'已完成'}).waitFor();
  await drawer.getByText('已确认回复',{exact:true}).waitFor();
  await sources.getByRole('tab',{name:/^分工 1 ·/}).click();
  await drawer.locator('.qps-source-answer').getByText(/3,600 元/).waitFor();
  assert.equal(await confirm.count(),0);
  assert.equal(await page.evaluate(()=>window.noteDispatchCalls.length),3);
  await page.keyboard.press('Escape');
  await openWorkspace(page);
  await board.waitFor({timeout:60000});
  const restored=await page.evaluate(async()=>{
    const [project]=await window.noteDispatchRuntime.listProjects();
    const task=Object.values(project.tasks).find(task=>task.parallel);
    return [task.parallel.merge.sources.length,!!project.sessions[task.parallel.merge.sessionId].runtime.confirmedReplyId,
      task.completion?.reason,task.personalRecords.filter(row=>row.progressOrigin?.kind==='reply').length];
  });
  assert.deepEqual(restored,[2,true,'reply',1]);
  const other='核对三家供应商的报价';
  await page.evaluate(async title=>{
    const source=window.noteDispatchRuntime;
    const [project]=await source.listProjects();
    const created=await source.createTaskWithAttachments(title,[],project.project.id);
    if(!created.ok)throw Error(created.message);
  },other);
  await project();
  await button(progress,'查看任务 '+other).click();
  assert.equal(await drawer.getByLabel('选择执行 Agent',{exact:true}).inputValue(),'@auto');
  await button(drawer,'调整分工').press('Enter');
  await agent(drawer,'codex').waitFor();
  await button(drawer,'取消分工').click();
  await drawer.getByLabel('选择执行 Agent',{exact:true}).and(page.locator(':focus')).waitFor();
  await button(drawer,'调整分工').click();
  await page.waitForTimeout(350);
  await drag(drawer.locator('.qf-source'),agent(drawer,'claude').locator('.qf-lens'));
  assert.equal(await agent(drawer,'claude').getAttribute('data-state'),'selected');
  await agent(drawer,'hermes').press('Enter');
  await drawer.getByLabel('分工 4 的要求').fill('比较报价中的服务条款和违约责任。'.repeat(12));
  await page.setViewportSize({width:1280,height:680});
  assert(await button(drawer,'并行派发 4 份').evaluate(b=>b.getBoundingClientRect().bottom<=window.innerHeight));
  await capture(drawer,'four-short');
  await button(drawer,'移除分工 4').click();
  await drawer.getByRole('heading',{name:'并行分工'}).click();
  for (const width of [1024,768,320,1440]){
    await page.setViewportSize({width,height:900});
    assert(await drawer.locator('.qd-parallel-edit').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'no clipped roles '+width);
    if(width===320 || width===1440)await capture(drawer,'editor-'+width);
  }
  assert(await drawer.evaluate(d=>d.getBoundingClientRect().bottom-d.querySelector('footer').getBoundingClientRect().bottom<=2));
  await button(drawer,'并行派发 3 份').click();
  await page.waitForFunction(()=>window.noteDispatchCalls.length===3);
  const panel=drawer.locator('.qd-parallel-progress');
  const member=i=>panel.locator('.qd-parallel-member').nth(i);
  await agent(panel,'claude').waitFor();
  await capture(drawer,'running');
  await page.evaluate(()=>window.requestPermission(1));
  await button(member(1),'前往权限设置').click();
  const settings=page.getByRole('dialog',{name:'我的设置'});
  const permission=settings.getByRole('region',{name:'操作授权'});
  await permission.getByText('读取座位清单').waitFor();
  await permission.getByRole('button',{name:/允许本次/}).click();
  await page.waitForFunction(()=>window.answeredPermission?.payload.requestToken==='token-1');
  await button(settings,'关闭我的设置').click();
  await button(member(1),'前往权限设置').waitFor({state:'hidden'});
  await complete(1,'第二份报价');
  await agent(panel,'claude').click();
  // Simulate a cancellation reported by the executor. No per-member destructive action in the drawer.
  async function cancelled(index) {
    assert.equal(await button(drawer,'取消此分工').count(),0);
    const ok=await page.evaluate(async i=>{
      const runtime=window.noteDispatchRuntime;
      const [project]=await runtime.listProjects();
      const task=project.tasks[window.noteDispatchCalls[i].taskId];
      return (await runtime.controlSession(task.parallel.members[i].sessionId,'cancel')).ok;
    },index);
    assert.ok(ok);
  }
  await complete(2,'第三份报价');
  await agent(panel,'codex').click();
  await cancelled(0);
  assert.equal(await button(member(0),'重试此分工').count(),0);
  await page.waitForFunction(()=>window.noteDispatchCalls.length===4);
  await capture(drawer,'partial');
  const partial=await page.evaluate(()=>window.noteDispatchCalls.at(-1));
  assert.equal(partial.agentId,'codex');
  assert.match(partial.prompt,/未取得有效结果/);
  assert(!partial.prompt.includes('东厅 3,600 元，西厅 3,200 元。'));
  await complete(3,'有两份报价，第一份已取消。');
  await drawer.getByText(/有两份报价，第一份已取消/).first().waitFor();
  await button(drawer,'确认回复').waitFor();
  assert.equal(await confirm.count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS note dispatch, independent public replies, home merge, project confirmation, durable receipts');
} catch(error) {
  console.error((await page.locator('body').innerText()).slice(-1150));
  await capture(page,'parallel-error');
  throw error;
}
});
