import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';

const url = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const output = process.env.QUANDECK_UI_OUTPUT;
if(output) await mkdir(output,{recursive:true});
await withIsolatedPage({viewport:{width:1440,height:842},deviceScaleFactor:2,reducedMotion:'no-preference'}, async page=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.stack||error.message));
  await page.route('**/*',r=>new URL(r.request().url()).origin===url?r.continue():r.abort());
  let repository;
  page.on('request',req=>{if(new URL(req.url()).pathname==='/src/data/repository.ts')repository=req.url()});
  await page.goto(url,{timeout:90000});
  const rail=page.locator('.qr-library-rail');
  const activity=rail.locator('.qd-rail-activity');
  const notes=rail.getByRole('button',{name:'帮你记',exact:true});
  await notes.waitFor({timeout:90000});
  assert.equal(await activity.count(),0);
  const projectId=await page.evaluate(async repo=>{
    const {localDataSource:api}=await import(repo);
    const {projectId}=await api.createProject({name:'春季计划'});
    for(const [id,name] of [['codex','Codex'],['claude','Claude']])await api.registerAgent({id,name,short:name,color:'#4b6494'});
    const at=new Date().toISOString();
    const title='整理本周日程';
    const {noteSelectionTaskKey}=await import('/src/data/noteTaskSource.ts');
    const noteId='rail-note',source={noteId,lineIndex:0,selection:{quote:title,offset:0}};
    const note={id:noteId,title,body:title,revision:1,createdAt:at,updatedAt:at,attachments:[],history:[],expansions:[]};
    localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,decisions:[],notes:[note]}));
    const {taskId,message}=await api.createTaskWithAttachments(title,[],projectId,{key:noteSelectionTaskKey(source,title),title,noteSource:source,dispatch:{agentId:'codex',logic:[]}});
    if(!taskId)throw Error(message);
    api.mutateRuntimeProject(projectId,p=>{
      p.tasks[taskId].sessionIds=['first'];
      p.sessions.first={id:'first',taskId,agentId:'codex',origin:'dispatch',title,tokens:null,status:'running',subAgents:[],rounds:[],
        startedAt:at,lastActivity:at,dispatchPhase:'acknowledged',runtime:{runId:'run-1',connection:{tool:'codex',connectionId:'test'},relay:true,
        purpose:'execution',projectId,taskId,acceptedAt:at,progressTurnStartedAt:at,taskInputIds:[p.tasks[taskId].inputs[0].id]}};
    });
    return projectId;
  },repository);
  await page.reload();
  await activity.waitFor({timeout:60000});
  await notes.press('Enter');
  await page.mouse.move(400,300);
  await page.evaluate(()=>document.fonts.ready);

  const run=activity.getByRole('button',{name:'查看执行详情：整理本周日程'});
  const overview=activity.getByRole('button',{name:/查看 Agent 执行情况/});
  const ring=run.getByRole('progressbar');
  const screen=async name=>{
    if(output) await page.screenshot({path:join(output,name+'.png'),clip:{x:0,y:page.viewportSize().height-210,width:275,height:210},animations:'disabled'});
  };
  const show=async state=>{
    await page.evaluate(async ({repository,projectId,state})=>{
      const {localDataSource:api}=await import(repository);
      api.mutateRuntimeProject(projectId,p=>{
        const first=p.sessions.first;
        if(state==='steps')first.step={completed:2,total:5,label:'核对日程'};
        if(state==='many'){
          first.percent=0;
          for(const id of ['second','third']){
            p.sessions[id]={...first,id,title:id==='second'?'整理会议安排':'整理项目资料',agentId:'claude',percent:65,
              runtime:{...first.runtime,runId:id,connection:{tool:'claude',connectionId:'isolated'}}};
          }
          p.tasks[first.taskId].sessionIds.push('second','third');
        }
        if(state==='ended'){
          first.runtime.disconnected=true;
          p.sessions.second.runtime.stoppedConfirmed=true;
          p.sessions.third.status='paused';
        }
      });
    },{repository,projectId,state});
  };
  await run.locator('img').evaluate(img=>img.decode());
  assert.equal(await overview.innerText(),'执行中');
  assert.equal(await ring.getAttribute('aria-valuenow'),null);
  assert.equal(await ring.getAttribute('aria-valuetext'),'执行中');
  assert.equal((await run.boundingBox()).width,38);
  assert.ok((await activity.boundingBox()).height<=64);
  assert.notEqual(await ring.evaluate(el=>getComputedStyle(el).animationName),'none');
  await screen('single');
  await run.hover();
  const tip=run.locator('.qd-rail-run-tip');
  await tip.waitFor();
  assert.match(await tip.innerText(),/Codex · 执行中 · 春季计划/);
  await screen('hover');
  await run.click();
  const dialog=page.locator('dialog.qps-task-drawer[open]');
  await dialog.waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});
  await page.mouse.move(400,300);
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await ring.evaluate(el=>getComputedStyle(el).animationName),'none');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.evaluate(()=>document.documentElement.dataset.motion='reduced');
  assert.equal(await ring.evaluate(el=>getComputedStyle(el).animationName),'none');
  await show('steps');
  await run.locator('[aria-valuenow="2"]').waitFor();
  assert.equal(await ring.getAttribute('aria-valuemax'),'5');
  assert.equal(await ring.getAttribute('aria-valuetext'),'本轮已完成 2/5 步');
  assert.equal(await ring.locator('circle').last().getAttribute('stroke-dashoffset'),'60');
  await overview.focus();
  await page.keyboard.press('Shift+Tab');
  assert.ok(await run.evaluate(el=>el.matches(':focus-visible')));
  await tip.waitFor();
  await screen('steps');
  await show('many');
  await activity.getByRole('button',{name:/3 项执行中/}).waitFor();
  assert.equal(await activity.getByRole('progressbar').count(),2);
  assert.equal(await ring.getAttribute('aria-valuenow'),'0');
  assert.equal(await ring.locator('circle').last().getAttribute('stroke'),'none');
  assert.equal(await activity.getByRole('progressbar').last().getAttribute('aria-valuenow'),'65');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await dialog.waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});
  await page.mouse.move(400,300);
  await page.evaluate(()=>document.activeElement.blur());
  await screen('multiple');
  for(const [width,height] of [[1440,842],[900,630],[680,560],[390,740]]){
    await page.setViewportSize({width,height});
    assert.equal(await activity.isVisible(),width>600);
    if(width<=600)continue;
    const bounds=await rail.boundingBox();
    const items=await activity.locator('button').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().toJSON()));
    assert.ok(items.every((b,i)=>b.left>=bounds.x && b.right<=bounds.x+bounds.width && b.height>=24 && (!i || items[i-1].bottom<=b.top)));
    assert.ok(items.at(-1).bottom<(await rail.getByRole('button',{name:'设置',exact:true}).boundingBox()).y);
  }
  await page.setViewportSize({width:900,height:420});
  const widthBeforeHint=await rail.evaluate(el=>el.scrollWidth);
  await run.hover();
  await tip.waitFor();
  const hint=await tip.boundingBox();
  assert.ok(hint.x>=56 && hint.y>=0 && hint.y+hint.height<=420);
  await screen('compact');
  assert.equal(await rail.evaluate(el=>el.scrollWidth),widthBeforeHint,'the hint must not widen the scroll area');
  assert.ok(await tip.evaluate(el=>{
    const b=el.getBoundingClientRect();
    el.style.pointerEvents='auto';
    const visible=el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
    el.style.removeProperty('pointer-events');
    return visible;
  }),'the short rail must not clip the hint');
  await page.mouse.move(400,100);
  await page.setViewportSize({width:1440,height:842});
  await overview.press('Enter');
  await rail.locator('[data-activity-control="nav.monitor"][aria-current=page]').waitFor();
  await show('ended');
  await activity.waitFor({state:'detached'});
  // Two assignments can end up with the same Agent after a handoff.
  await notes.click();
  await page.evaluate(async({repository,projectId})=>{
    const {localDataSource:api}=await import(repository);
    api.mutateRuntimeProject(projectId,p=>{
      const {first,second,third}=p.sessions, task=p.tasks[first.taskId];
      const at=new Date().toISOString();
      const members=[{id:'cost',instruction:'整理会场报价',sessionId:'first',agentId:'codex'},
        {id:'seats',instruction:'核对场地人数和座位安排，逐项说明可容纳的人数和限制。',sessionId:'second',agentId:'codex',initialAgentId:'claude'}];
      task.parallel={id:'team',members,coordinatorId:'codex',createdAt:at,memoryHash:'pin',scopeHash:'scope'};
      third.linkedAsHistory=true;
      for (const [index,session] of [first,second].entries()) {
        const dispatchId='dispatch-'+index;
        Object.assign(session,{agentId:'codex',title:task.title,dispatchId,tokens:87351,step:{label:index?'核实座位图':'整理报价',completed:index+1,total:3}});
        session.runtime={...first.runtime,dispatchId,runId:'running-'+index,workItemId:members[index].id,parallelGroupId:'team',
          acceptedAt:at,disconnected:false,stoppedConfirmed:false,projectInputPin:{projectId,taskKey:task.id,indexHash:'pin',rules:[],fileIds:[],inputIds:[task.inputs[0].id]},
          predecessorSessionId:index?'third':undefined,progressUpdates:[{id:'prior-'+index,stage:index?'检查场地清单':'读取报价单',at}]};
      }
    });
  },{repository,projectId});
  for(const [number,role] of [[1,'整理会场报价'],[2,'核对场地人数']]){
    const button=activity.getByRole('button',{name:new RegExp('查看执行详情：分工 '+number+' · '+role)});
    await button.press('Enter');
    const record=dialog.locator('.qd-member-record');
    await record.getByText(new RegExp(role)).waitFor({timeout:6000}).catch(async error=>{
      console.error(errors, (await page.locator('body').innerText()).slice(-630));
      if(output)await page.screenshot({path:join(output,'member-error.png')});
      throw error;
    });
    assert.equal(await dialog.locator('.qd-member-record').count(),1);
    assert.equal(await dialog.locator('.qf-agent[aria-expanded=true]').getAttribute('data-slot'),String(number-1));
    assert.equal(await dialog.locator('.qf-agent[data-agent=codex]').count(),2);
    assert.doesNotMatch(await dialog.innerText(),/原子任务|分工目录|查看会话|取消此分工|87,351/);
    assert.equal(await record.getByText(/接续 Claude/).count(),number-1);
    const timeline=dialog.getByRole('region',{name:'分工动态'});
    await timeline.getByText('Codex · 分工 '+number,{exact:true}).waitFor();
    if(output)await dialog.screenshot({path:join(output,'handoff-'+number+'.png'),animations:'disabled'});
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'detached'});
  }
  // A genuinely missing child keeps the user in context without an empty results area.
  await page.evaluate(async({repository,projectId})=>{
    const {localDataSource:api}=await import(repository);
    api.mutateRuntimeProject(projectId,p=>{
      const {first,second}=p.sessions;
      delete p.tasks[first.taskId].parallel;
      second.runtime.stoppedConfirmed=true;
      delete first.runtime.parallelGroupId;
      first.runtime.workItemId='removed-child';
    });
  },{repository,projectId});
  await run.click();
  await dialog.getByRole('status').filter({hasText:'暂时找不到这项分工'}).waitFor();
  assert.doesNotMatch(await dialog.innerText(),/暂未收到成果|原子任务已不可用/);
  if(output)await dialog.screenshot({path:join(output,'missing.png'),animations:'disabled'});
  await dialog.getByRole('button',{name:'查看整个任务'}).click();
  // With the only child removed there is no parent execution to report.
  await dialog.getByRole('tab',{name:'目标与验收'}).waitFor();
  await dialog.getByRole('heading',{name:'整理本周日程',exact:true}).first().waitFor();
  assert.equal(await dialog.locator('.qi-missing-item').count(),0);
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});
  assert.deepEqual(errors,[]);
  console.log('PASS running rail: identity, unknown, steps, percentage, multi-task, reduced motion, detail, overview, responsive, stopped and two assignments with one executor.');
});
