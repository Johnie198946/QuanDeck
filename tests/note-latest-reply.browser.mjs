import assert from 'node:assert/strict';

const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({channel:'chrome',headless:true});
try {
  const page=await browser.newPage({viewport:{width:1440,height:900},timezoneId:'Asia/Shanghai'});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(8500);
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173');
  const library=page.getByRole('button',{name:'帮你记',exact:true});
  await library.waitFor();
  const title='双城行程测试';
  const latestTask=await page.evaluate(async title=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {makeSelection}=await import('/src/data/knowledgeNotes.ts');
    const {noteSelectionTaskKey}=await import('/src/data/noteTaskSource.ts');
    const noteId='two-requests',request='对比五月份从甲城出发到乙城的机票，优先查看直飞。';
    const intro=Array.from({length:25},(_,i)=>'行程记录 '+(i+1));
    const body=[...intro,request,'',request].join('\n\n');
    const now=Date.now(),time=minutes=>new Date(now-60000*minutes).toISOString();
    localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,decisions:[],notes:[{
      id:noteId,title,body,revision:1,createdAt:time(120),updatedAt:time(0),attachments:[],history:[],expansions:[],
    }]}));
    const {projectId}=await api.createProject({name:title});
    let latestTask;
    for(const offset of [body.lastIndexOf(request),body.indexOf(request)]) {
      const first=offset===body.indexOf(request);
      const source={noteId,lineIndex:body.slice(0,offset).split('\n').length-1,selection:makeSelection(body,offset,offset+request.length)};
      const {taskId}=await api.createTaskWithAttachments(request,[],projectId,{
        key:noteSelectionTaskKey(source,request),title:'双城机票对比',noteSource:source,
      });
      if(!first)latestTask=taskId;
      api.mutateRuntimeProject(projectId,project=>{
        const task=project.tasks[taskId],id=first?'earlier':'recent',at=time(first?20:1);
        task.sessionIds=[id];
        const rounds=first ? [{id:'old',reply:'上一轮回复。',at:time(30)},{id:'answer',reply:'第一次查询，只查到返程。',at}]
          : [{id:'answer',reply:'第二次查询，甲城出发有直飞方案。\n| 航班 | 时间 |\n| --- | --- |\n| 测试 | 16:45 |',at}];
        project.sessions[id]={id,taskId,agentId:'codex',origin:'dispatch',title:'比较机票',tokens:null,step:null,
          subAgents:[],status:'paused',startedAt:time(45),lastActivity:at,dispatchPhase:'acknowledged',rounds,
          runtime:{runId:'run-'+id,relay:true,purpose:'execution',projectId,taskId,reviewWaitInterrupted:true,
            stoppedConfirmed:true,finalReplyId:'answer',publicReplyIds:rounds.map(turn=>turn.id),taskInputIds:[task.inputs[0].id]}};
      });
    }
    return latestTask;
  },title);
  await page.reload();
  await library.click();
  await page.getByRole('button',{name:title,exact:true}).click();
  await page.getByRole('tab',{name:'批注',exact:true}).click();
  const editor=page.getByRole('textbox',{name:'笔记正文'});
  const cards=editor.locator('.qnr-inline-receipt .qnr-record[data-kind="回复"]');
  const latest=editor.locator('.qnr-inline-receipt .qnr-record[data-latest]');
  await latest.getByText('最新回复',{exact:true}).waitFor();
  assert.equal(await latest.getAttribute('data-clip-task'),latestTask);
  assert.equal(await cards.count(),2);
  const jump=page.locator('.qnr-latest-jump button');
  await jump.waitFor();
  assert.equal(await page.locator('.qr-reading-main').evaluate(el=>el.scrollTop),0);
  await jump.click();
  await jump.waitFor({state:'hidden'});
  assert.equal(await latest.locator('.qnr-record-head').evaluate(el=>el===document.activeElement),true);
  assert.equal(await latest.locator('.qnr-excerpt').innerText(),'第二次查询，甲城出发有直飞方案。');
  await page.waitForFunction(()=>{
    const line=document.querySelector('.qn-comment-connector[data-result-kind="task"] circle');
    const card=document.querySelector('.qnr-inline-receipt .qnr-record[data-latest]');
    return line && card && +line.getAttribute('cx')>=card.getBoundingClientRect().right;
  });
  if(process.env.QUANDECK_UI_OUTPUT)await page.locator('.qr-reading-main').screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/qd-clarity-left.png'});
  const history=editor.getByRole('button',{name:/历史回复 1/});
  await history.press('Enter');
  assert.equal(await history.getAttribute('aria-expanded'),'true');
  assert.equal(await cards.count(),3);
  const previous=cards.filter({hasText:'上一轮回复。'});
  await previous.locator('.qnr-record-head').click();
  await previous.locator('.qnr-record-body').waitFor();
  await history.click();
  assert.equal(await cards.count(),2);
  for(const marker of ['第一次查询','第二次查询']) {
    const head=cards.filter({hasText:marker}).locator('.qnr-record-head');
    await head.click();
    await page.locator('[data-comment-id][data-active=true]').filter({hasText:marker}).waitFor();
    await editor.locator('.qnr-record[data-expanded=true]').filter({hasText:marker}).locator('.qnr-record-head').click();
  }
  assert.equal(await latest.getAttribute('data-clip-task'),latestTask);
  assert.deepEqual(errors,[]);
  console.log('Latest reply, duplicate requests, keyboard history, jump and linked comment checks passed.');
} finally {
  await browser.close();
}
