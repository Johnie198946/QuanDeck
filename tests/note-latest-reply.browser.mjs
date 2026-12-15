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
  assert.equal(await cards.locator('.qnr-project, .qnr-record-head strong, .qnr-badge-state').count(),0);
  assert.match(await latest.locator('.qnr-record-head').getAttribute('aria-description'),/双城行程测试/);
  assert.equal(await latest.getByLabel('未读',{exact:true}).count(),1);
  assert.equal(await cards.first().locator('.qnr-excerpt').evaluate(el=>getComputedStyle(el).webkitLineClamp),'1');
  assert.equal(await latest.locator('.qnr-excerpt').evaluate(el=>getComputedStyle(el).webkitLineClamp),'2');
  const jump=page.locator('.qnr-latest-jump button');
  await jump.waitFor();
  assert.equal(await page.locator('.qr-reading-main').evaluate(el=>el.scrollTop),0);
  // The list follows the document, including duplicate quotes. Scrolling alone
  // must reveal both links, even for the folded, inactive conversation.
  const panel=page.getByRole('tabpanel',{name:'批注',exact:true});
  const rows=panel.locator(':scope > [data-comment-link]');
  assert.equal(await rows.count(),2);
  assert.equal(await rows.first().locator('.qn-question-summary').getAttribute('aria-expanded'),'false');
  assert.ok((await rows.last().getAttribute('data-comment-link')).includes(latestTask));
  assert.equal(await rows.last().getAttribute('data-active'),'true');
  const scroller=page.locator('.qr-reading-main');
  const checkLinks=async()=>page.waitForFunction(()=>{
    const cards=[...document.querySelectorAll('.qn-comments-scroll > [data-comment-link]')];
    const paths=[...document.querySelectorAll('.qn-comment-connector[data-result-kind=task]')];
    return paths.length===2 && cards.every((card,i)=>{
      const id=card.dataset.commentLink;
      const pin=[...document.querySelectorAll('.qn-comment-pin')].find(el=>el.dataset.commentId===id)?.getBoundingClientRect();
      const [from,to]=paths[i].querySelectorAll('circle'),box=card.getBoundingClientRect();
      return pin && paths[i].dataset.connectorId===id &&
        Math.abs(+from.getAttribute('cx')-pin.right)<1 &&
        Math.abs(+from.getAttribute('cy')-(pin.top+pin.height/2))<1 &&
        Math.abs(+to.getAttribute('cx')-box.left)<1 &&
        +to.getAttribute('cy')>=box.top && +to.getAttribute('cy')<=box.bottom;
    });
  });
  await latest.evaluate(el=>el.scrollIntoView({block:'center'}));
  await checkLinks();
  if(process.env.QUANDECK_UI_OUTPUT)await page.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/qd-linked-panes.png'});
  await scroller.evaluate(el=>el.scrollTop=0);
  await page.locator('.qn-comment-connections').waitFor({state:'detached'});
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
  await checkLinks();
  assert.match(await cards.first().innerText(),/上一轮回复/);
  const previous=cards.filter({hasText:'上一轮回复。'});
  await previous.locator('.qnr-record-head').click();
  await previous.locator('.qnr-record-body').waitFor();
  const turns=rows.first().locator('.qn-question-turn');
  await turns.last().waitFor();
  assert.equal(await turns.count(),2);
  assert.match(await turns.first().innerText(),/上一轮回复/);
  assert.match(await turns.last().innerText(),/第一次查询/);
  const summary=rows.first().locator('.qn-question-summary');
  await summary.click();
  assert.equal(await turns.count(),0);
  await previous.locator('.qnr-record-head').click();
  await previous.locator('.qnr-record-head').click();
  await turns.first().waitFor();
  assert.equal(await summary.getAttribute('aria-expanded'),'true');
  await history.click();
  assert.equal(await cards.count(),2);
  for(const marker of ['第一次查询','第二次查询']) {
    const head=cards.filter({hasText:marker}).locator('.qnr-record-head');
    await head.click();
    await page.locator('[data-comment-id][data-active=true]').filter({hasText:marker}).waitFor();
    await editor.locator('.qnr-record[data-expanded=true]').filter({hasText:marker}).locator('.qnr-record-head').click();
  }
  assert.equal(await latest.getAttribute('data-clip-task'),latestTask);
  // A follow-up is in progress. The last completed turn must remain readable,
  // without also presenting it as the new answer to the current request.
  await page.evaluate(async taskId=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {projects}=JSON.parse(localStorage.getItem('quandeck.projects.v1'));
    const projectId=Object.keys(projects).find(id=>projects[id].tasks[taskId]);
    api.mutateRuntimeProject(projectId,project=>{
      const task=project.tasks[taskId],at=new Date().toISOString();
      task.sessionIds.push('followup');
      project.sessions.followup={id:'followup',taskId,agentId:'codex',origin:'dispatch',title:'比较机票',
        subAgents:[],tokens:null,step:null,status:'running',startedAt:at,lastActivity:at,
        dispatchPhase:'acknowledged',rounds:[],runtime:{runId:'followup',relay:true,
          purpose:'execution',projectId,taskId,connection:{tool:'codex',connectionId:'test'},acceptedAt:at,taskInputIds:[task.inputs[0].id]}};
    });
  },latestTask);
  await page.reload();
  await library.click();
  await page.getByRole('button',{name:title,exact:true}).click();
  await editor.getByRole('progressbar').waitFor();
  await latest.evaluate(el=>el.scrollIntoView({block:'center'}));
  await latest.getByText('上次回复',{exact:true}).waitFor();
  assert.equal(await latest.getByText('最新回复',{exact:true}).count(),0);
  assert.match(await latest.innerText(),/第二次查询/);
  assert.equal(await cards.first().locator('.qnr-kind').isVisible(),false);
  if(process.env.QUANDECK_UI_OUTPUT)await scroller.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/qd-followup-left.png'});
  await latest.locator('.qnr-record-head').press('Enter');
  await latest.locator('.qnr-record-body').waitFor();
  assert.deepEqual(errors,[]);
  console.log('Latest reply, document order, passive connectors, duplicate requests, keyboard history and jump passed.');
} finally {
  await browser.close();
}
