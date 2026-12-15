import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({channel:'chrome',headless:true});
try {
  const page=await browser.newPage({viewport:{width:1500,height:940}});
  page.setDefaultTimeout(7000);
  page.on('pageerror',e=>console.error(e.message));
  const html='<!doctype html><html><body><h1>GITEX</h1><h2>展厅一</h2><p>AI 新品</p><h2>展厅二</h2><p>AI 新品</p></body></html>';
  const name='展会汇报批注测试';
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173');
  const nav=page.getByRole('navigation',{name:'主导航'});
  await nav.waitFor();
  const ids=await page.evaluate(async name=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {blankNote}=await import('/src/components/knowledge/noteDraft.ts');
    const {makeSelection}=await import('/src/data/knowledgeNotes.ts');
    const {mutateKnowledge}=await import('/src/data/knowledgeStore.ts');
    const {noteSelectionTaskKey}=await import('/src/data/noteTaskSource.ts');
    if(window.quandeckDesktop || (await api.listProjects()).length)throw Error('Requires an isolated browser profile');
    const {projectId}=await api.createProject({name});
    const note=blankNote('briefing-source');
    note.title='GITEX';note.body='收集展会情况，交付 HTML 汇报';
    await mutateKnowledge(library=>library.notes.push(note));
    const noteSource={noteId:note.id,lineIndex:0,selection:makeSelection(note.body,0,note.body.length)};
    const {taskId}=await api.createTaskWithAttachments(note.body,[],projectId,{key:noteSelectionTaskKey(noteSource,note.body),title:'交付 HTML 汇报',noteSource,dispatch:{agentId:'codex',logic:[]}});
    const sessionId='exhibit-session',runId='exhibit-run',roundId='exhibit-reply';
    const at=new Date().toISOString();
    const key='quandeck.projects.v1',data=JSON.parse(localStorage.getItem(key)),project=data.projects[projectId];
    const task=project.tasks[taskId];
    task.outcomeNoteTemplate='briefing'; task.sessionIds=[sessionId];
    project.sessions[sessionId]={id:sessionId,taskId,agentId:'codex',origin:'dispatch',title:task.title,
      tokens:null,step:null,subAgents:[],status:'waiting_reply',startedAt:at,lastActivity:at,dispatchPhase:'acknowledged',
      rounds:[{id:roundId,at,reply:'[展会现场](gitex.html)'}],runtime:{runId,relay:true,purpose:'execution',projectId,taskId,
        context:{capturedAt:at},finalReplyId:roundId,confirmedReplyId:roundId,taskInputIds:[task.inputs[0].id]}};
    project.collaboration.events.push({id:'confirm-briefing',type:'relay_reply_confirmed',taskKey:taskId,
      detail:JSON.stringify([sessionId,runId,roundId]),at});
    localStorage.setItem(key,JSON.stringify(data));
    return {projectId,taskId,sessionId,runId};
  },name);
  await page.addInitScript(({html,ids})=>{
    window.quandeckDesktop={platform:'darwin',bootstrap:async()=>({}),getConnection:async()=>({baseUrl:'http://127.0.0.1:43219',token:''}),onNavigate:()=>()=>{},onStorageError:()=>()=>{},onSnapshot:()=>()=>{},previewRunAttachment:async(run,path)=>{
      if(run!==ids.runId || path!=='gitex.html')throw Error('Wrong source');
      return {kind:'html',path,name:path,html};
    },command:async(name,args)=>{
      const {localDataSource:api}=await import('/src/data/repository.ts');
      if(name==='controlSession'){
        const [sessionId,action,payload]=args;
        (window.briefingAttempts??=[]).push({sessionId,action,payload});
        if(window.briefingAttempts.length===1)return {ok:false,message:'模拟断线'};
        window.sentBriefing={sessionId,action,payload};
        api.mutateRuntimeProject(ids.projectId,snapshot=>{
          snapshot.sessions[sessionId].runtime.taskInputIds.push(payload.inputId);
        });
        return {ok:true};
      }
      return api[name](...args);
    }};
  },{html,ids});
  await page.reload();
  await nav.waitFor().catch(async e=>{throw Error(e.message+' '+await page.locator('body').innerText());});
  await nav.getByRole('button',{name:'帮你记',exact:true}).click();
  await page.getByRole('button',{name:'GITEX',exact:true}).click();
  const sidebar=page.getByRole('complementary',{name:'笔记地图与批注'});
  const receipt=page.locator('.qnr-inline-receipt .qnr-record[data-result-kind="task"]');
  await sidebar.getByRole('tab',{name:'批注',exact:true}).click();
  await receipt.locator('.qnr-record-head').click();
  assert.equal(await receipt.getByRole('button',{name:'在批注中继续'}).count(),0);
  const active=sidebar.locator('.qn-comment-card[data-active=true]');
  await active.locator('button[aria-haspopup="dialog"]').filter({hasText:'gitex.html'}).first().click();
  const modal=page.getByRole('dialog',{name:/附件/});
  await modal.frameLocator('iframe.qd-html-document').getByText('AI 新品').first().evaluate(el=>{
    const range=new Range();range.selectNodeContents(el.firstChild);
    getSelection().removeAllRanges();getSelection().addRange(range);
  });
  await modal.getByRole('button',{name:'标记选段'}).click();
  const quote=modal.locator('.qd-html-mark-quote');
  const markComposer=modal.locator('.qd-html-mark-tool[data-editing]');
  const field=modal.getByRole('textbox',{name:'选段注释'});
  await quote.waitFor();
  assert.match(await quote.innerText(),/AI 新品/);
  assert.ok((await quote.boundingBox()).width < (await field.boundingBox()).width);
  assert.ok((await markComposer.boundingBox()).width >= 400);
  await modal.getByRole('button',{name:'加入回复'}).click();
  const sideChips=active.getByRole('list',{name:'随回复发送的 HTML 批注'});
  assert.equal(await sideChips.isVisible(),false);
  const sideCount=active.getByRole('button',{name:'1 条批注',exact:true});
  await sideCount.hover();
  assert.match(await sideChips.innerText(),/展厅一/);
  await active.locator('header').hover();
  await sideChips.waitFor({state:'hidden'});
  await sideCount.press('Enter');
  await sideChips.waitFor();
  await sideCount.press('Escape');
  await sideChips.waitFor({state:'hidden'});
  await sideCount.click();
  await sideChips.waitFor();
  await sideChips.getByRole('button',{name:'移除批注 1'}).click();
  await nav.getByRole('button',{name:'帮你管',exact:true}).click();
  await page.getByRole('button',{name:'打开项目：'+name,exact:true}).click();
  const project=page.getByRole('main',{name:'项目空间'});
  await project.getByRole('button',{name:'成果笔记',exact:true}).click();
  const reader=project.locator('.qd-html-reader');
  const paragraphs=reader.frameLocator('iframe.qd-html-document').locator('p');
  for(const index of [1,0]){
    await paragraphs.nth(index).evaluate(el=>{
      const selection=getSelection(),range=new Range();
      range.selectNodeContents(el.firstChild);selection.removeAllRanges();selection.addRange(range);
    });
    await reader.getByRole('button',{name:'标记选段'}).click();
    await reader.getByRole('textbox',{name:'选段注释'}).fill('核对此展厅 '+(index+1));
    await reader.getByRole('button',{name:'加入回复'}).click();
  }
  const composer=project.locator('.qpc-composer');
  const chips=composer.getByRole('list',{name:'随回复发送的 HTML 批注'});
  const count=composer.getByRole('button',{name:'2 条批注',exact:true});
  await count.waitFor();
  assert.equal(await chips.isVisible(),false);
  await count.focus();
  await count.press('Enter');
  await chips.waitFor();
  assert.equal(await chips.locator('li').count(),2);
  await chips.getByRole('button',{name:'移除批注 2'}).click();
  await composer.getByRole('textbox',{name:'追问'}).fill('请补上官方来源。');
  await composer.getByRole('button',{name:'发送追问'}).click();
  await project.getByRole('alert').filter({hasText:'模拟断线'}).waitFor();
  await composer.getByRole('button',{name:'1 条批注',exact:true}).hover();
  assert.equal(await chips.locator('li').count(),1);
  assert.equal(await composer.getByRole('textbox',{name:'追问'}).inputValue(),'请补上官方来源。');
  await composer.getByRole('button',{name:'发送追问'}).click();
  await page.waitForFunction(()=>!!window.sentBriefing);
  const attempts=await page.evaluate(()=>window.briefingAttempts);
  assert.equal(attempts.length,2);
  assert.equal(attempts[0].payload.inputId,attempts[1].payload.inputId);
  const sent=await page.evaluate(()=>window.sentBriefing);
  assert.equal(sent.sessionId,ids.sessionId);
  assert.equal(sent.action,'reply');
  assert.match(sent.payload.prompt,/请补上官方来源。/);
  const [mark]=JSON.parse(sent.payload.prompt.split('\n').at(-1));
  assert.equal(mark.document.version,createHash('sha256').update(html).digest('hex'));
  assert.equal(mark.document.path,'gitex.html');
  assert.equal(mark.document.runId,ids.runId);
  assert.equal(mark.quote,'AI 新品');
  assert.equal(mark.comment,'核对此展厅 2');
  assert.equal(mark.section,'展厅二');
  assert.equal(mark.startOffset,'GITEX展厅一AI 新品展厅二'.length);
  assert.deepEqual(mark.start,{path:[4,0],offset:0});
  assert.deepEqual(mark.end,{path:[4,0],offset:mark.quote.length});
  assert.equal(await chips.count(),0);
  console.log('PASS confirmed project HTML: duplicate-text selection, chips, removal, source-run dispatch and exact UTF-16 range.');
}finally{await browser.close();}
