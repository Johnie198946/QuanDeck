import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
await withIsolatedPage({viewport:{width:1440,height:920},timezoneId:'Asia/Shanghai',locale:'zh-CN'},async page=>{
const out=process.env.QUANDECK_UI_OUTPUT||'output/note-work-inline';
const errors=[];
page.on('pageerror',error=>{errors.push(error.message);console.error(error.message);});
await page.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort());
page.setDefaultTimeout(7500);
const shot=async name=>{await mkdir(out,{recursive:true});await page.screenshot({path:out+'/'+name+'.png',animations:'disabled'});};
const button=(name,root=page)=>root.getByRole('button',{name,exact:typeof name==='string'});
const key='quandeck.personal-knowledge.v1';
const title='开放日分工';
const line='给第一次来的同学安排体验活动。';
const body='周末工作室\n\n'+line+'\n\n下周确定预算。';
const work=page.getByRole('tabpanel',{name:'批注与任务',exact:true});
const input=work.getByRole('textbox',{name:'批注内容'});
const pins=page.locator('.qn-comment-pin');
const choices=page.getByRole('menu',{name:'这段原文的记录'});
const result=work.getByRole('region',{name:'任务结果'});
const writer=page.getByRole('textbox',{name:'笔记正文'});
const tabList=page.getByRole('tablist',{name:'笔记侧栏'});
const note=()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)).notes[0],key);
const open=async()=>{
  await page.reload({timeout:30000});
  await button('帮你记').click();
  await button(title).click();
  await tabList.getByRole('tab',{name:'批注与任务'}).click();
  await work.waitFor();
  assert.deepEqual(await tabList.getByRole('tab').allTextContents(),['批注与任务','对话']);
  assert.equal(await work.locator('.qr-context-switch,.qn-work-tools,.qr-context-map').count(),0);
  assert.equal(await work.getByRole('region',{name:'任务结果'}).count(),0);
};
const select=async text=>writer.evaluate((node,text)=>{
  const walker=document.createTreeWalker(node,NodeFilter.SHOW_TEXT);
  while(walker.nextNode()){
    const cur=walker.currentNode,i=cur.nodeValue.indexOf(text);
    if(i<0)continue;
    const range=new Range();
    range.setStart(cur,i);range.setEnd(cur,i+text.length);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    return;
  }
  throw Error('Expected passage missing');
},text);
try{
  await page.goto(url,{timeout:30000});
  await button('帮你记').waitFor();
  const ids=await page.evaluate(async({body,title,line,key})=>{
    const {makeSelection}=await import('/src/data/knowledgeNotes.ts');
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {noteSelectionTaskKey}=await import('/src/data/noteTaskSource.ts');
    const noteId='activity-day',at=m=>new Date(Date.now()-m*60000).toISOString();
    const selection=makeSelection(body,body.indexOf(line),body.indexOf(line)+line.length);
    const note={id:noteId,title,body,revision:1,createdAt:at(70),updatedAt:at(8),attachments:[],history:[],expansions:[]};
    localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[note]}));
    const {projectId}=await api.createProject({name:'社区开放日'});
    const ids=[];
    for(const [i,name] of ['整理场地要求','设计体验内容','安排工作人员'].entries()){
      const source={noteId,lineIndex:2,selection};
      const {taskId}=await api.createTaskWithAttachments(name,[],projectId,{key:noteSelectionTaskKey(source,name),title:name,noteSource:source});
      ids.push(taskId);
      api.mutateRuntimeProject(projectId,p=>{
        const task=p.tasks[taskId],sid='session-'+i;
        task.sessionIds=[sid];task.createdAt=at(50);task.inputs[0].at=at(50);
        p.sessions[sid]={id:sid,taskId,agentId:'codex',origin:'dispatch',title:name,tokens:null,step:null,subAgents:[],
          status:'waiting_reply',startedAt:at(40),lastActivity:at(8),dispatchPhase:'acknowledged',
          rounds:[{id:'v1',reply:'早期版本 '+i,at:at(25)},{id:'private',reply:'内部准备阶段',at:at(19)},
            {id:'v2',reply:['需要两间教室。','下午两点开始木工体验。','请安排三位志愿者。'][i],at:at(8)}],
          runtime:{runId:'run-'+i,relay:true,purpose:'execution',projectId,taskId,publicReplyIds:['v1','v2'],
            finalReplyId:'v2',taskInputIds:[task.inputs[0].id]}};
      });
    }
    return ids;
  },{body,title,line,key});
  await open();
  // Close and open before the next paint, as in the desktop install check.
  // A stale request to return focus must not steal the new input's caret.
  await select(line);
  await button('就这段提问').click();
  await work.locator('[aria-label="就这段提问"] textarea:focus').waitFor();
  const switched=await page.evaluate(async()=>{
    document.querySelector('.qn-work [aria-label="收起提问"]').click();
    await Promise.resolve();
    document.querySelector('button[aria-label="添加批注"]').click();
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
    return document.activeElement?.getAttribute('aria-label')||document.activeElement?.textContent?.trim().slice(0,12);
  });
  assert.equal(switched,'批注内容');
  await input.press('Escape');
  await button('添加批注').and(page.locator(':focus')).waitFor();
  const three=page.getByRole('button',{name:'查看这段的 3 项记录',exact:true});
  await three.waitFor();
  assert.equal(await pins.count(),1,'count tasks, not all their turns');
  assert.equal(await work.locator('.qn-work-row').count(),3);
  assert.equal(await work.getByRole('region',{name:'我的批注'}).count(),0);
  await three.press('Enter');
  assert.equal(await choices.getByRole('menuitem').count(),3);
  await page.keyboard.press('End');
  assert.equal(await choices.getByRole('menuitem').last().evaluate(el=>el===document.activeElement),true);
  await page.keyboard.press('Escape');
  await three.and(page.locator(':focus')).waitFor();
  assert.deepEqual((await note()).readReceiptIds??[],[]);
  await three.click();
  await shot('one-passage');
  await choices.getByRole('menuitem',{name:'设计体验内容'}).click();
  await result.getByText('下午两点开始木工体验。',{exact:true}).waitFor();
  assert.equal(await result.locator('[data-clip-task]').getAttribute('data-clip-task'),ids[1]);
  assert.equal(await result.getByLabel('选择历史回复').locator('option').count(),2);
  assert.equal(await work.locator('.qn-work-row').count(),3);
  assert.equal(await writer.locator('.qnr-record').count(),0);
  assert.equal(await work.locator('.qn-work-row[data-work-current]').count(),1);
  assert.doesNotMatch(await work.innerText(),/内部准备阶段/);
  const current=work.locator('.qn-work-row[data-work-current]');
  await current.locator('[aria-label="有新回复"]').waitFor({state:'detached'});
  await result.locator('[aria-label="历史回复有未读"]').waitFor();
  assert.equal((await note()).readReceiptIds?.length,1);
  const tools=result.locator('.qn-work-utilities');
  const ys=await tools.locator(':scope > *').evaluateAll(nodes=>nodes.map(node=>{const rect=node.getBoundingClientRect();return rect.y+rect.height/2;}));
  assert.ok(ys.length===3&&Math.max(...ys)-Math.min(...ys)<3,'routine tools share one line');
  await shot('inline');
  await result.getByLabel('选择历史回复').selectOption({index:1});
  await result.getByText('早期版本 1',{exact:true}).waitFor();
  assert.equal(await result.getByRole('textbox',{name:'追问'}).count(),0);
  await result.getByRole('button',{name:'回到最新'}).click();
  await result.locator('[aria-label="历史回复有未读"]').waitFor({state:'detached'});
  assert.equal((await note()).readReceiptIds?.length,2);
  await three.click();
  await choices.getByRole('menuitem',{name:'安排工作人员'}).click();
  await result.getByText('请安排三位志愿者。',{exact:true}).waitFor();
  assert.equal(await result.locator('[data-clip-task]').getAttribute('data-clip-task'),ids[2]);
  await page.keyboard.press('Escape');
  await three.and(page.locator(':focus')).waitFor();
  // At this height the initial text fits. Reserve all available reading space
  // on the first click, including room for an image that may arrive later.
  await page.setViewportSize({width:1440,height:690});
  const first=work.locator('.qn-work-open').first();
  const firstY=await first.evaluate(el=>el.getBoundingClientRect().top);
  await first.click();
  await result.getByText('需要两间教室。',{exact:true}).waitFor();
  const position=await work.locator('[data-work-current]').evaluate(row=>{
    const pane=row.closest('.qn-work');
    return [row.getBoundingClientRect().top-pane.getBoundingClientRect().top,pane.scrollTop,
      pane.scrollHeight-pane.clientHeight-pane.scrollTop];
  });
  assert.ok(position[1]>0&&(position[0]<=4||position[2]<=1),'read from the heading '+position);
  await page.keyboard.press('Escape');
  await first.and(page.locator(':focus')).waitFor();
  await page.waitForFunction(({firstY})=>{
    const row=document.querySelector('.qn-work .qn-work-open');
    return Math.abs(row.getBoundingClientRect().top-firstY)<2;
  },{firstY});
  await page.setViewportSize({width:1440,height:920});
  await select(line);
  await button('给选段加批注').click();
  await input.and(page.locator(':focus')).waitFor();
  await input.fill('只留在这篇笔记里');
  await input.press('Escape');
  assert.equal((await note()).annotations?.length??0,0);
  await select(line);
  await button('给选段加批注').click();
  assert.equal(await input.inputValue(),'');
  await input.fill('可以邀请高年级同学，带新同学做一件作品。');
  await shot('annotation');
  await input.press('Enter');
  const section=work.getByRole('region',{name:'我的批注'});
  await button('修改批注',section).waitFor();
  const original=(await note()).annotations;
  assert.equal(original.length,1);
  assert.equal(original[0].selection.quote,line);
  await button('修改批注',section).click();
  await input.fill('未完成的修改');
  await button(/查看回复 · 整理场地要求/,work).click();
  await result.getByText('需要两间教室。',{exact:true}).waitFor();
  await section.locator('.qn-work-open').click();
  await button('修改批注',section).click();
  assert.equal(await input.inputValue(),'未完成的修改');
  const amended='请学生会周四前确认人数。';
  await input.fill(amended);
  await button('保存批注',section).click();
  await section.getByText(amended,{exact:true}).first().waitFor();
  // The text is optimistic until the note store has written the same annotation.
  await page.waitForFunction(({key,id,amended})=>JSON.parse(localStorage.getItem(key)).notes[0].annotations
    .some(item=>item.id===id&&item.text===amended),{key,id:original[0].id,amended});
  assert.equal((await note()).annotations[0].id,original[0].id);
  await open();
  await page.getByRole('button',{name:'查看这段的 4 项记录'}).click();
  await choices.getByRole('menuitem',{name:amended}).press('Enter');
  await section.getByText(amended,{exact:true}).first().waitFor();
  await button('添加批注').click();
  await input.fill('整篇都要检查。');
  await input.press('Enter');
  await section.getByText('整篇都要检查。',{exact:true}).first().waitFor();
  const saved=await note();
  assert.equal(saved.annotations.length,2);
  assert.equal(saved.annotations.find(item=>item.text==='整篇都要检查。').selection,undefined);
  assert.equal(saved.body,body);
  assert.equal(saved.expansions.length,0);
  await button('修改批注',section).click();
  const remove=button('删除批注',section);
  const confirm=page.getByRole('dialog',{name:'删除这条批注？'});
  await remove.click();
  await button('取消',confirm).click();
  assert.equal((await note()).annotations.length,2);
  await remove.click();
  await button('删除批注',confirm).click();
  await confirm.waitFor({state:'hidden'});
  await open();
  assert.deepEqual((await note()).annotations,saved.annotations.filter(item=>item.id===original[0].id));
  assert.equal((await note()).body,body);
  assert.equal(await work.locator('.qn-work-row[data-comment-kind=task]').count(),3);
  const tasks=await page.evaluate(async()=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    return (await api.listProjects()).flatMap(p=>Object.values(p.tasks)).map(t=>[t.inputs.length,t.sessionIds.length]);
  });
  assert.deepEqual(tasks,[[1,1],[1,1],[1,1]]);
  assert.deepEqual(errors,[]);
  console.log('PASS same passage with three tasks, version identity, keyboard focus, manual annotations, cancel, drafts, editing, confirmed removal and reopen.');
}catch(error){await shot('failure');throw error;}
});
