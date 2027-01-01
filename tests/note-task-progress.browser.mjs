import assert from 'node:assert/strict';

import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
await withIsolatedPage({viewport:{width:1440,height:940},timezoneId:'Asia/Shanghai'},async page=>{
  const errors=[];
  page.on('pageerror',e=>{errors.push(e.message); console.error(e.message)});
  page.setDefaultTimeout(8500);
  const title='旅行进度测试';
  const request='对比香港和深圳出发的机票。';
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173',{timeout:30000});
  const notes=page.getByRole('button',{name:'帮你记',exact:true});
  await notes.waitFor({timeout:45000});
  const projectId=await page.evaluate(async ({title,request})=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {noteSelectionTaskKey}=await import('/src/data/noteTaskSource.ts');
    const noteId='progress-note',at=new Date().toISOString();
    const note={id:noteId,title,body:request,revision:1,createdAt:at,updatedAt:at,attachments:[],history:[],expansions:[]};
    localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,decisions:[],notes:[note]}));
    const {projectId}=await api.createProject({name:title});
    const source={noteId,lineIndex:0,selection:{quote:request,offset:0}};
    const {taskId}=await api.createTaskWithAttachments(request,[],projectId,{
      key:noteSelectionTaskKey(source,request),title,noteSource:source,dispatch:{agentId:'codex',logic:[]},
    });
    api.mutateRuntimeProject(projectId,p=>{
      const task=p.tasks[taskId];
      task.sessionIds=['live','other','stopped','pending'];
      for(const id of task.sessionIds){
        p.sessions[id]={id,taskId,agentId:'codex',origin:'dispatch',title:request,tokens:null,step:null,
          subAgents:[],status:id==='pending'?'pending':'running',startedAt:at,lastActivity:at,dispatchPhase:id==='pending'?'submitting':'acknowledged',
          rounds:[],runtime:{runId:id,connection:{tool:'codex',connectionId:'test'},relay:true,purpose:'execution',projectId,taskId,acceptedAt:at,stoppedConfirmed:id==='stopped',
            taskInputIds:[id==='other'?'unrelated':task.inputs[0].id]}};
      }
    });
    return projectId;
  },{title,request});
  async function openNote(){
    await page.reload({timeout:30000});
    await notes.click();
    await page.getByRole('button',{name:title,exact:true}).click();
    await page.getByRole('tab',{name:'批注与任务',exact:true}).click();
    await page.locator('.qn-work-row[data-comment-kind=task] .qn-work-open').first().click();
  }
  const panel=page.getByRole('tabpanel',{name:'批注与任务'});
  const task=panel.getByRole('article',{name:'笔记任务进度'});
  const progress=task.getByRole('progressbar');
  await openNote();
  await progress.waitFor();
  assert.equal(await task.count(),1);
  await task.getByRole('button',{name:'查看任务'}).click();
  await page.getByRole('region',{name:'任务详情'}).waitFor();
  const dialog=page.locator('dialog.qps-task-drawer[open]');
  await dialog.getByRole('tab',{name:'进展记录'}).waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});
  assert.equal(await page.getByRole('tab',{name:'批注与任务',exact:true}).getAttribute('aria-selected'),'true');
  await progress.waitFor();
  assert.match(await task.innerText(),/已受理/);
  assert.ok(await task.locator('time').getAttribute('datetime'));
  assert.equal(await progress.getAttribute('aria-valuenow'),null);
  assert.equal(await panel.locator('.qn-work-text').count(),0);
  await panel.locator('.qn-work-open[aria-expanded=true]').click();
  assert.equal(await task.count(),0);
  await panel.getByRole('button',{name:'查看执行进度'}).click();
  await progress.waitFor();
  await page.evaluate(async projectId=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    api.mutateRuntimeProject(projectId,p=>{
      p.sessions.live.rounds.push({id:'update',reply:'正在比较两个出发地。',at:new Date().toISOString()});
      p.sessions.live.runtime.finalReplyId='update';
      p.sessions.live.step={total:5,completed:2,label:'查找航班'};
    });
  },projectId);
  await task.getByText('本轮已完成 2/5 步').waitFor();
  assert.equal(await progress.getAttribute('aria-valuenow'),'2');
  const work=page.locator('.qn-work');
  await panel.locator('.qn-work-open[aria-expanded=true]').click();
  const steps=work.getByRole('button',{name:'本轮已完成 2/5 步'});
  await steps.waitFor();
  assert.doesNotMatch(await work.innerText(),/正在比较两个出发地|暂无回复|尚未派发/);
  await steps.click();
  await task.waitFor();
  assert.ok(await task.evaluate(node=>node.closest('[data-work-current]').contains(document.activeElement)));
  await task.getByText('正在比较两个出发地。').waitFor();
  assert.equal(await panel.locator('.qn-work-text').count(),0);
  await openNote();
  await task.getByText('本轮已完成 2/5 步').waitFor();
  // A native dialog or a plain Agent message is not an approval request.
  await page.evaluate(async projectId=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    window.replies=[];
    api.controlSession=async (...args)=>{window.replies.push(args);return {ok:true}};
    api.mutateRuntimeProject(projectId,p=>{
      const session=p.sessions.live;
      session.runtime.acceptedAt=new Date(Date.now()-30_000).toISOString();
      session.rounds.at(-1).reply='浏览器可能会提示你选择是否允许定位。';
    });
  },projectId);
  await task.getByRole('button',{name:'查看任务'}).waitFor();
  await task.getByText('浏览器操作提示').click();
  await task.getByText(/请切回它操作的窗口/).waitFor();
  assert.equal(await task.getByRole('button',{name:'前往权限设置'}).count(),0);
  assert.equal(await task.getByRole('button',{name:'发送回答'}).count(),0);
  assert.equal(await progress.count(),1);
  await page.evaluate(async projectId=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    api.mutateRuntimeProject(projectId,p=>{
      const session=p.sessions.live;
      session.status='waiting_permission';
      session.runtime.requests={
        op:{id:'op',token:'tool-only',kind:'permission',prompt:'工具需要授权'},
        msg:{id:'msg',token:'original-token',kind:'question',prompt:'等待操作',questions:[{id:'check',question:'是否已在原窗口处理？'}]},
      };
    });
  },projectId);
  await task.getByText(/等待你的授权/).waitFor();
  const conversation=page.getByRole('tab',{name:'对话',exact:true});
  const annotations=page.getByRole('tab',{name:'批注与任务',exact:true});
  const summary=page.getByRole('region',{name:'本篇任务'});
  await conversation.click();
  const tasks=page.getByRole('button',{name:/^本篇任务 · /});
  await tasks.click();
  await summary.getByText('待确认',{exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.replies),[]);
  await summary.getByRole('button',{name:'处理请求',exact:true}).click();
  await task.getByRole('button',{name:'前往权限设置'}).click();
  const settings=page.getByRole('dialog',{name:'我的设置'});
  await settings.getByRole('region',{name:'操作授权'}).getByText('工具需要授权').waitFor();
  await settings.getByRole('button',{name:'关闭我的设置'}).click();
  await annotations.click();
  if(!await task.isVisible())await work.getByRole('button',{name:'处理请求'}).click();
  assert.equal(await progress.count(),0);
  assert.equal(await panel.locator('.qn-work-text').count(),0);
  assert.deepEqual(await page.evaluate(()=>window.replies),[]);
  await page.evaluate(async projectId=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    api.mutateRuntimeProject(projectId,p=>{
      const session=p.sessions.live;
      session.status='waiting_reply';
      delete session.runtime.requests.op;
    });
  },projectId);
  await task.getByText(/等待你的回复/).waitFor();
  await panel.locator('.qn-work-open[aria-expanded=true]').click();
  await work.getByText('待确认',{exact:true}).waitFor();
  await work.getByRole('button',{name:'处理请求'}).click();
  await task.waitFor();
  assert.deepEqual(await page.evaluate(()=>window.replies),[]);
  await task.getByRole('textbox',{name:/是否已在原窗口处理/}).waitFor();
  await conversation.click();
  await tasks.click();
  await summary.getByRole('button',{name:'处理请求',exact:true}).click();
  await task.getByRole('textbox',{name:/是否已在原窗口处理/}).fill('我已拒绝定位，请继续。');
  await task.getByRole('button',{name:'发送回答'}).click();
  await task.getByText('已处理这项请求').waitFor();
  assert.deepEqual(await page.evaluate(()=>window.replies),[['live','reply',{requestId:'msg',requestToken:'original-token',answer:{answers:{check:{answers:['我已拒绝定位，请继续。']}}}}]]);
  await page.evaluate(async projectId=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    api.mutateRuntimeProject(projectId,p=>{
      const session=p.sessions.live;
      session.runtime.requests={};
      session.status='running';
    });
  },projectId);
  await annotations.click();
  if(!await task.isVisible())await work.getByRole('button',{name:'查看执行进度'}).click();
  await progress.waitFor();
  await page.evaluate(async projectId=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    api.mutateRuntimeProject(projectId,p=>{
      const session=p.sessions.live;
      session.status='waiting_reply';
      session.rounds=[{id:'reply',reply:'已完成航班比较。',at:new Date().toISOString()}];
      session.runtime.finalReplyId='reply';
    });
  },projectId);
  await panel.locator('.qn-work-text').getByText('已完成航班比较。').waitFor();
  assert.equal(await task.count(),0);
  await conversation.click();
  await tasks.click();
  await summary.getByRole('button',{name:'查看回复',exact:true}).click();
  await page.getByRole('dialog',{name:'阅读任务回复'}).getByText('已完成航班比较。').waitFor();
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>document.activeElement?.classList.contains('qd-task-trigger'));
  assert.equal(await conversation.getAttribute('aria-selected'),'true');
  await annotations.click();
  await panel.getByRole('button',{name:'合并到笔记'}).first().waitFor();
  assert.equal(await page.evaluate(()=>window.replies.length),1);
  assert.deepEqual(errors,[]);
  console.log('Note task progress, source requests, in-session handoff and final replies passed.');
});
