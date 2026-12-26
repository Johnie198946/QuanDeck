import assert from 'node:assert/strict';

const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({channel:'chrome',headless:true});
try {
  const page=await browser.newPage({viewport:{width:1440,height:840}});
  page.setDefaultTimeout(8500);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  let repository;
  page.on('request',request=>{
    if(new URL(request.url()).pathname==='/src/data/repository.ts')repository=request.url();
  });
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173');
  const notes=page.getByRole('button',{name:'帮你记',exact:true});
  await notes.waitFor();
  const title='持续更新的回执';
  const projectId=await page.evaluate(async ({title,repository})=>{
    const {localDataSource:api}=await import(repository);
    const {noteSelectionTaskKey}=await import('/src/data/noteTaskSource.ts');
    const noteId='live-reply',request='比较两个场馆。',now=Date.now();
    const at=new Date(now-120000).toISOString();
    const body=[...Array.from({length:26},(_,i)=>'行前笔记 '+i),request,'继续整理资料'].join('\n\n');
    const note={id:noteId,title,body,revision:1,createdAt:at,updatedAt:at,attachments:[],history:[],expansions:[]};
    localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,decisions:[],notes:[note]}));
    const {projectId}=await api.createProject({name:title});
    const source={noteId,lineIndex:52,selection:{quote:request,offset:body.indexOf(request)}};
    const {taskId}=await api.createTaskWithAttachments(request,[],projectId,{title,noteSource:source,
      key:noteSelectionTaskKey(source,request),dispatch:{agentId:'codex',logic:[]}});
    api.mutateRuntimeProject(projectId,p=>{
      p.tasks[taskId].sessionIds=['live'];
      p.sessions.live={id:'live',taskId,agentId:'codex',origin:'dispatch',title:request,tokens:null,step:null,
        subAgents:[],status:'paused',startedAt:at,lastActivity:at,dispatchPhase:'acknowledged',
        rounds:[{id:'first',at,reply:'第一份资料'},{id:'second',at:new Date(now-60000).toISOString(),
          reply:Array.from({length:40},(_,i)=>'第二份资料 '+i).join('\n\n')}],
        runtime:{runId:'live-run',relay:true,purpose:'execution',projectId,taskId,reviewWaitInterrupted:true,
          stoppedConfirmed:true,finalReplyId:'second',publicReplyIds:['first','second'],taskInputIds:[p.tasks[taskId].inputs[0].id]}};
    });
    return projectId;
  },{title,repository});
  const deliver=reply=>page.evaluate(async ({projectId,reply,repository})=>{
    const {localDataSource:api}=await import(repository);
    api.mutateRuntimeProject(projectId,p=>{
      const session=p.sessions.live;
      const id='reply-'+session.rounds.length;
      session.rounds.push({id,reply,at:new Date().toISOString()});
      session.runtime.finalReplyId=id;
      session.runtime.publicReplyIds.push(id);
    });
  },{projectId,reply,repository});
  await page.reload();
  await notes.click();
  await page.getByRole('button',{name:title,exact:true}).click();
  await page.getByRole('tab',{name:'批注与任务',exact:true}).click();
  const editor=page.getByRole('textbox',{name:'笔记正文'});
  const scroller=page.locator('.qr-reading-main');
  const row=page.locator('.qn-work-row[data-comment-kind=task]');
  const heading=row.locator('.qn-work-open'),history=row.getByRole('combobox',{name:'选择历史回复'});
  await heading.click();
  const result=row.locator('.qn-work-text');
  assert.equal(await editor.locator('.qnr-record').count(),0);
  assert.equal(await history.locator('option').count(),2);
  await result.getByText('第二份资料 20',{exact:true}).evaluate(el=>el.scrollIntoView({block:'center'}));
  await deliver('第三份资料');
  await result.getByText('第三份资料',{exact:true}).waitFor();
  assert.equal(await history.locator('option').count(),3);
  assert.equal(await history.evaluate(el=>el.selectedIndex),0);
  assert.equal(await page.locator('.qn-work-result').count(),1);
  const view=await page.locator('.qn-work').boundingBox();
  const top=(await result.boundingBox()).y;
  assert.ok(top>=view.y && top<=view.y+view.height/2);
  // History is pinned while reading an explicit version, including across live arrivals.
  await history.selectOption({index:2});
  await result.getByText('第一份资料',{exact:true}).waitFor();
  await editor.press('ControlOrMeta+Home');
  await editor.evaluate(el=>{
    el.focus();
    const start=el.querySelector('p') ?? el;
    getSelection().collapse(start,0);
    el.closest('.qr-reading-main').scrollTop=0;
  });
  await page.keyboard.type('checking ');
  await deliver('第四份资料');
  await page.waitForFunction(()=>document.querySelectorAll('.qn-work-versions option').length===4);
  assert.equal(await history.evaluate(el=>el.selectedIndex),3);
  await result.getByText('第一份资料',{exact:true}).waitFor();
  const jump=row.getByRole('button',{name:'回到最新'});
  await jump.waitFor();
  assert.equal(await scroller.evaluate(el=>el.scrollTop),0);
  assert.equal(await editor.evaluate(el=>el===document.activeElement),true);
  await page.keyboard.type('input');
  assert.match(await editor.innerText(),/checking input/);
  await jump.click();
  await result.getByText('第四份资料',{exact:true}).waitFor();
  assert.deepEqual(errors,[]);
  console.log('PASS live replies replace visible older replies, preserve history and leave the editor in place.');
} finally {
  await browser.close();
}
