import assert from 'node:assert/strict';

import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const origin=new URL(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173').origin;
const noteTitle='海边工作室';
await withIsolatedPage({serviceWorkers:'block',viewport:{width:1460,height:1040}},async page=>{
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  await page.goto(origin);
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
  await page.getByRole('tab',{name:'批注与任务',exact:true}).click();
  const panel=page.getByRole('tabpanel',{name:'批注与任务',exact:true});
  const frames=panel.locator('.qn-work-row[data-comment-kind]');
  await frames.first().waitFor();
  // Project work uses a bordered card. Its annotation icon stays at the
  // source selection, independent of the current progress or unread badge.
  const taskPin=page.locator('.qn-comment-pin[data-comment-kind="task"]');
  await taskPin.waitFor();
  assert.equal(await taskPin.count(),1);
  const values=await frames.evaluateAll(rows=>rows.map(row=>{
    const icon=row.dataset.commentKind==='task'
      ? document.querySelector('.qn-comment-pin[data-comment-kind="task"]')
      : row.querySelector('.qn-work-icon');
    const frame=getComputedStyle(row);
    return {kind:row.dataset.commentKind,icon:icon.querySelector('svg').innerHTML,color:getComputedStyle(icon).color,
      background:frame.backgroundColor,radius:frame.borderRadius};
  }));
  assert.deepEqual(values.map(row=>row.kind).sort(),['idea','question','task']);
  for(const field of ['color','icon']) assert.equal(new Set(values.map(row=>row[field])).size,3,field);
  const [idea,question,task]=['idea','question','task'].map(kind=>values.find(row=>row.kind===kind));
  assert.equal(idea.background,question.background);
  assert.equal(idea.radius,question.radius);
  assert.notEqual(task.background,idea.background);
  assert.ok(parseFloat(task.radius)>parseFloat(idea.radius));
  await panel.getByRole('article',{name:'周末写生'}).locator('[data-comment-kind="task"]').waitFor();
  for(const [kind,reply] of [['idea','工作室集合'],['question','单程大约二十分钟'],['task','海湾站离工作室']]){
    const frame=panel.locator('.qn-work-row[data-comment-kind="'+kind+'"]');
    const summary=frame.locator('.qn-work-open');
    await summary.click();
    await frame.locator('.qn-work-text').getByText(new RegExp(reply)).first().waitFor();
    assert.equal(await summary.getAttribute('aria-expanded'),'true');
    assert.equal(await panel.locator('.qn-work-result').count(),1);
    assert.equal(await frame.evaluate(row=>getComputedStyle(row).backgroundImage),'none');
    await summary.click();
    assert.equal(await summary.getAttribute('aria-expanded'),'false');
    assert.equal(await frame.locator('.qn-work-result').count(),0);
  }
  if(process.env.QUANDECK_COMMENT_KIND_SCREENSHOT)await panel.screenshot({path:process.env.QUANDECK_COMMENT_KIND_SCREENSHOT});
  console.log('PASS: one row per thread, project card, source marker and distinct task, idea and question icons.');
});
