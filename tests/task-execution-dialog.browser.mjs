import {openProjectReading} from './fixtures/open-project-reading.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
const { chromium }=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({channel:'chrome',headless:true});
const output=process.env.QUANDECK_UI_OUTPUT;
try {
  if(output)await mkdir(output,{recursive:true});
  const page=await browser.newPage({viewport:{width:1440,height:940},timezoneId:'Asia/Shanghai'});
  page.setDefaultTimeout(7000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  let repository;
  page.on('request',req=>{
    if(new URL(req.url()).pathname==='/src/data/repository.ts')repository=req.url();
  });
  const title='双城行程示例',request='对比两地出发的往返航班';
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173');
  const notes=page.getByRole('button',{name:'帮你记',exact:true});
  await notes.waitFor();
  const source=await page.evaluate(async ({title,request,repository})=>{
    const {localDataSource:api}=await import(repository);
    const {noteSelectionTaskKey}=await import('/src/data/noteTaskSource.ts');
    const noteId='stream-test',at=new Date(Date.now()-80000).toISOString();
    const note={id:noteId,title,body:request,revision:1,createdAt:at,updatedAt:at,attachments:[],history:[],expansions:[]};
    localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,decisions:[],notes:[note]}));
    const {projectId}=await api.createProject({name:title});
    const source={noteId,lineIndex:0,selection:{quote:request,offset:0}};
    const {taskId}=await api.createTaskWithAttachments(request,[],projectId,{
      key:noteSelectionTaskKey(source,request),title:request,noteSource:source,dispatch:{agentId:'codex',logic:[]},
    });
    const runId='test-run';
    api.mutateRuntimeProject(projectId,p=>{
      p.tasks[taskId].sessionIds=['live'];
      p.sessions.live={id:'live',taskId,agentId:'codex',origin:'dispatch',title:request,tokens:null,
        step:{completed:2,total:4,label:'核对返程航班和行李额度'},status:'running',subAgents:[],rounds:[],
        startedAt:at,lastActivity:at,dispatchPhase:'acknowledged',runtime:{runId,connection:{tool:'codex',connectionId:'test'},
          relay:true,purpose:'execution',projectId,taskId,acceptedAt:at,progressTurnStartedAt:at,taskInputIds:[p.tasks[taskId].inputs[0].id],
          progressUpdates:['查看航班时刻','比对去程票价'].map((stage,i)=>({id:String(i),stage,at:new Date(Date.parse(at)+i*25000).toISOString()}))}};
    });
    return {projectId,taskId,runId,messageId:'preview'};
  },{title,request,repository});
  await page.reload();
  await openProjectReading(page,title);
  await page.getByRole('tab',{name:'批注与任务',exact:true}).click();
  await page.locator('.qn-work').waitFor();
  await page.locator('.qn-work-row[data-comment-kind=task] .qn-work-open').first().click();
  const trigger=page.getByRole('article',{name:'笔记任务进度'}).getByRole('button',{name:'查看任务'});
  await trigger.waitFor();
  await page.evaluate(()=>{
    window.subscriptions=new Set();
    window.quandeckDesktop={onTaskReplyPreview(fn){
      window.subscriptions.add(fn);
      return ()=>window.subscriptions.delete(fn);
    }};
  });
  const emit=(delta,overrides={})=>page.evaluate(event=>{
    for(const subscriber of window.subscriptions)subscriber(event);
  },{...source,delta,...overrides});
  await page.getByRole('button',{name:/查看执行详情/}).first().click();
  await page.locator('dialog.qps-task-drawer[open] .qps-stream').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('dialog.qps-task-drawer[open]').waitFor({state:'detached'});
  await trigger.click();
  const dialog=page.locator('dialog.qps-task-drawer[open]');
  const stream=dialog.getByRole('region',{name:'本轮执行'});
  await dialog.waitFor();
  assert.ok(await dialog.evaluate(node=>node.matches(':modal')));
  await dialog.evaluate(node=>Promise.allSettled(node.getAnimations().map(animation=>animation.finished)));
  const bounds=await dialog.boundingBox();
  const viewport=page.viewportSize();
  assert.ok(Math.abs(bounds.x+bounds.width-viewport.width)<2 && bounds.width===680 && bounds.y===0 &&
    Math.abs(bounds.height-viewport.height)<2,'The shared task drawer fills the right edge at its default width');
  await stream.getByText('核对返程航班和行李额度').waitFor();
  assert.equal(await stream.getByRole('progressbar').getAttribute('aria-valuenow'),'2');
  const log=stream.getByRole('log');
  await emit('不属于本轮',{runId:'older'});
  await emit('不属于本轮',{itemId:'other'});
  await emit('已查到两地出发的去程航班，');
  await log.getByText(/两地出发/).waitFor();
  await dialog.getByRole('tab',{name:'目标与验收'}).click();
  await emit('正在比对两种返程路线的含税价格。');
  await dialog.getByRole('tab',{name:'进展记录'}).click();
  assert.equal(await log.innerText(),'已查到两地出发的去程航班，正在比对两种返程路线的含税价格。');
  await stream.locator('summary').click();
  assert.deepEqual(await stream.locator('li span').allTextContents(),['查看航班时刻','比对去程票价']);
  await page.evaluate(()=>Promise.all(document.getAnimations().filter(a=>a.effect?.getTiming().iterations===1).map(a=>a.finished.catch(()=>{}))));
  if(output)await page.screenshot({path:join(output,'execution.png')});
  await page.setViewportSize({width:520,height:710});
  await page.waitForFunction(()=>{
    const box=document.querySelector('dialog.qps-task-drawer')?.getBoundingClientRect();
    return box && box.x===0 && box.width===520 && Math.abs(box.height-innerHeight)<2;
  });
  assert.ok(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth+1));
  if(output)await dialog.screenshot({path:join(output,'execution-narrow.png')});
  await page.setViewportSize({width:1440,height:940});
  await page.evaluate(async ({repository,projectId})=>{
    const {localDataSource:api}=await import(repository);
    api.mutateRuntimeProject(projectId,p=>{
      const s=p.sessions.live;
      s.rounds.push({id:'preview',reply:'已核对两种返程路线。',at:new Date().toISOString()});
      s.runtime.finalReplyId='preview';
    });
  },{repository,projectId:source.projectId});
  await log.getByText('已核对两种返程路线。').waitFor();
  await emit('开始整理',{messageId:'next'});
  await log.getByText('开始整理').waitFor();
  await page.evaluate(async ({repository,projectId})=>{
    const {localDataSource:api}=await import(repository);
    api.mutateRuntimeProject(projectId,p=>{
      const s=p.sessions.live;
      s.rounds.push({id:'final',reply:'已整理去程与返程方案。',at:new Date().toISOString()});
      Object.assign(s.runtime,{finalReplyId:'final',publicReplyIds:['final'],stoppedConfirmed:true});
      s.status='paused';
    });
  },{repository,projectId:source.projectId});
  await stream.waitFor({state:'detached'});
  await dialog.getByText('已整理去程与返程方案。',{exact:true}).first().waitFor();
  assert.equal((await dialog.boundingBox()).height,bounds.height,'finishing a run keeps the drawer anchored');
  await emit('迟到的消息');
  assert.doesNotMatch(await dialog.innerText(),/迟到的消息|已查到两地出发/);
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});
  assert.equal(await page.evaluate(()=>window.subscriptions.size),0);
  await page.getByRole('tab',{name:'批注与任务',exact:true}).waitFor();
  assert.deepEqual(errors,[]);
  console.log('PASS shared dialog, live progress, step history, run isolation, tab changes, compact viewport, final handoff and Escape.');
} finally { await browser.close(); }
