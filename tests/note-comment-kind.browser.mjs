import assert from 'node:assert/strict';

const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({viewport:{width:1460,height:1040}});
const noteTitle='海边工作室';
try {
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173');
  const notes=page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'帮你记',exact:true});
  await notes.waitFor();
  await page.evaluate(async title=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {noteSelectionTaskKey}=await import('/src/data/noteTaskSource.ts');
    const noteId='comment-appearance', at='2026-10-08T10:00:00Z', fence=String.fromCharCode(96).repeat(3);
    const taskText='请核对工作室附近的公交车站。';
    const questionText='哪一段海岸线适合散步？';
    const idea=fence+'quandeck\n'+JSON.stringify({kind:'idea',id:'weekend',steps:[],fields:{text:'联系两位插画师来写生。'}})+'\n'+fence;
    const body=[taskText,questionText,idea].join('\n\n');
    const selection=quote=>({quote,offset:body.indexOf(quote)});
    localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,decisions:[],notes:[{
      id:noteId,title,body,revision:1,createdAt:at,updatedAt:at,attachments:[],history:[],expansions:[
        {id:'question',at,question:questionText,answer:'木栈道南段人少，傍晚可以看海。',selection:selection(questionText),sourceIds:[]},
        {id:'follow-up',at:'2026-10-08T10:01:00Z',question:'走完大概多久？',answer:'单程大约二十分钟。',selection:selection(questionText),parentAnswerId:'question',sourceIds:[]},
        {id:'idea',at,question:'周末办一场海边写生',answer:'约在工作室集合，先画十分钟速写。',selection:selection(idea),sourceIdeaId:'weekend',sourceIds:[]},
      ],
    }]}));
    const {projectId}=await api.createProject({name:'周末写生'});
    const noteSource={noteId,lineIndex:0,selection:selection(taskText)};
    const {taskId}=await api.createTaskWithAttachments(taskText,[],projectId,{
      key:noteSelectionTaskKey(noteSource,taskText),title:'核对公交站',noteSource,dispatch:{agentId:'codex',logic:[]},
    });
    const key='quandeck.projects.v1';
    const data=JSON.parse(localStorage.getItem(key));
    const project=data.projects[projectId], task=project.tasks[taskId], sessionId='task-session', roundId='task-reply';
    task.sessionIds=[sessionId];
    project.sessions[sessionId]={id:sessionId,taskId,agentId:'codex',origin:'dispatch',title:'核对公交站',
      tokens:null,step:null,subAgents:[],status:'waiting_reply',lastActivity:at,dispatchPhase:'acknowledged',
      rounds:[{id:roundId,at,reply:'海湾站离工作室步行约三分钟。'}],
      runtime:{relay:true,purpose:'execution',runId:'task-run',projectId,taskId,finalReplyId:roundId,taskInputIds:[task.inputs[0].id]}};
    localStorage.setItem(key,JSON.stringify(data));
  },noteTitle);
  await page.reload();
  await notes.click();
  await page.getByRole('button',{name:noteTitle,exact:true}).click();
  await page.getByRole('tab',{name:'批注',exact:true}).click();
  const panel=page.getByRole('tabpanel',{name:'批注',exact:true});
  const frames=panel.locator(':scope > :is(.qn-question-collection,.qn-comment-card)[data-comment-kind]');
  await frames.first().waitFor();
  const values=await frames.evaluateAll(rows=>rows.map(row=>{
    const badge=row.querySelector('.qn-idea-kind');
    const frame=getComputedStyle(row);
    return {
      kind:row.dataset.commentKind,label:badge.textContent.trim(),color:getComputedStyle(badge).color,
      border:frame.borderInlineStartColor,background:frame.backgroundColor,
      borderWidth:frame.borderInlineStartWidth,radius:frame.borderRadius,
    };
  }));
  assert.deepEqual(values.map(row=>row.kind),['task','question','idea']);
  assert.deepEqual(Object.fromEntries(values.map(row=>[row.kind,row.label])),{task:'任务',question:'提问',idea:'想法'});
  for(const field of ['color','border','background']) assert.equal(new Set(values.map(row=>row[field])).size,3,field);
  for(const frame of values) {
    assert.equal(frame.borderWidth,'1px');
    assert.equal(frame.radius,'12px');
  }

  const icons=new Set();
  for(const kind of ['idea','question']){
    const frame=panel.locator('.qn-question-collection[data-comment-kind="'+kind+'"]');
    const summary=frame.locator('.qn-question-summary');
    if(await summary.getAttribute('aria-expanded')==='false')await summary.click();
    const icon=frame.locator('.qn-question-turn .qn-comment-author svg').first();
    await icon.waitFor();
    icons.add(await icon.innerHTML());
    await summary.click();
    assert.equal(await summary.getAttribute('aria-expanded'),'false');
    assert.equal(await frame.locator('.qn-question-turn').count(),0);
  }
  await panel.locator('.qn-comment-card[data-comment-kind="task"] .qn-comment-head').click();
  await panel.getByText('海湾站离工作室步行约三分钟。',{exact:true}).waitFor();
  const task=panel.locator('.qn-comment-card[data-comment-kind="task"]');
  const logo=task.locator('.qn-comment-author img');
  await logo.waitFor();
  icons.add(await logo.getAttribute('src'));
  assert.equal(icons.size,3);
  assert.equal(await task.evaluate(card=>getComputedStyle(card).backgroundImage),'none');
  if(process.env.QUANDECK_COMMENT_KIND_SCREENSHOT)await panel.screenshot({path:process.env.QUANDECK_COMMENT_KIND_SCREENSHOT});
  console.log('PASS: distinct badges, colors and frames persist on folded and expanded comments.');
} finally {
  await browser.close();
}
