import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import path from 'node:path';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch(process.platform==='darwin'?{executablePath:(await import('node:os')).homedir()+'/.codex/browser-tests/chromium'}:{});
const out=process.env.QUANDECK_UI_OUTPUT || '/tmp/qd-review-collection';
await mkdir(out,{recursive:true});
try{
  const page=await browser.newPage({viewport:{width:1380,height:900},timezoneId:'Asia/Shanghai'});
  page.setDefaultTimeout(9000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.clock.setFixedTime(new Date('2026-12-01T08:00:00+08:00'));
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4394');
  const nav=page.getByRole('navigation',{name:'主导航'});
  await nav.waitFor();
  await page.evaluate(async()=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {saveOutputFile}=await import('/src/data/outputFiles.ts');
    const {mutateKnowledge}=await import('/src/data/knowledgeStore.ts');
    const {analysisNoteId}=await import('/ui/workbench/projectAnalysisNotes.ts');
    const {projectId}=await api.createProject({name:'交付体验项目',description:'从纸飞机带来的原文片段'});
    const task=await api.createTaskWithAttachments('核对使用流程',[],projectId,undefined,'manual');
    await api.addPlan({taskId:task.taskId,title:'核对日历事件',date:'2026-12-01',start:'10:00',minutes:60,kind:'fixed'},projectId);
    const canvas=document.createElement('canvas');
    canvas.width=60;canvas.height=36;
    const paint=canvas.getContext('2d');
    const photos=[];
    for(let i=0;i<9;i++){
      paint.fillStyle=`hsl(${i*35} 60% 55%)`;paint.fillRect(0,0,60,36);
      const pixels=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
      photos.push(await saveOutputFile(projectId,new File([pixels],`图例-${i+1}.png`,{type:'image/png'})));
    }
    const visual=await api.createTaskWithAttachments('核对九张图例',photos,projectId,undefined,'manual');
    const visualBoard=JSON.stringify([visual.taskId,null]);
    const {noteSelectionTaskKey}=await import('/src/data/noteTaskSource.ts');
    const quote='从纸飞机带来的原文片段';
    const noteSource={noteId:'source-passage',lineIndex:0,selection:{quote,offset:0,before:'',after:''}};
    const waiting=await api.createTaskWithAttachments(quote,[],projectId,{
      key:noteSelectionTaskKey(noteSource,quote),title:'来源笔记',noteSource,analyzeOnArrival:true
    });
    if(!waiting.ok)throw Error(waiting.message);
    await api.updateTaskTitle(waiting.taskId,'正在分析的笔记任务');
    const {directorySummary,projectIntroduction}=await import('/ui/workbench/projectDirectorySummary.ts');
    const snapshot=await api.getProjectSnapshot(projectId);
    snapshot.project.description='手工填写的项目介绍';
    if(directorySummary(snapshot).text!==snapshot.project.description)throw Error('Waiting task hid a manually written description');
    snapshot.project.understanding={summary:'已生成的独立项目摘要'};
    if(directorySummary(snapshot).text!==snapshot.project.understanding.summary)throw Error('Waiting task hid a finished summary');
    snapshot.project.goalSource='human';
    if(projectIntroduction(snapshot).goal!=='手工填写的项目介绍')throw Error('Analysis replaced the manual goal');
    const file=await saveOutputFile(projectId,new File(['附件中的实际内容'],'验证附件.txt',{type:'text/plain'}));
    const graph={version:1,nodes:[{id:'check',label:'核对资料',kind:'step'},{id:'deliver',label:'交付结果',kind:'step'}],edges:[{from:'check',to:'deliver'}]};
    const fence=String.fromCharCode(96).repeat(3);
    const body=['## 使用流程示意','先**核对来源**，再提交。',fence+'quandeck-flow\n'+JSON.stringify(graph)+'\n'+fence,'1. 核对日期\n2. 确认交付'].join('\n\n');
    const result=await api.saveTaskOutput({taskId:task.taskId,title:'不重复的版本标题',body,attachments:[file],status:'published'},projectId);
    if(!result.ok)throw Error(result.message);
    const at=new Date().toISOString();
    await mutateKnowledge(library=>library.notes.push({id:analysisNoteId(projectId),title:'交付体验项目 · 项目分析',
      body:'本项目验证交付体验。\n[京都站](https://maps.apple.com/?q=京都站)',createdAt:at,updatedAt:at,revision:1,history:[],attachments:[],expansions:[],
      projectTaskBriefs:{[visualBoard]:{deliverable:{version:1,text:'请提供：① 一份表格；② 一份说明。',extra:[],hidden:[],refs:[]}}},
      projectAnalysisChat:[{id:'assistant-message',attempt:'stable',at,question:'怎么核对交付？',status:'answered',
        reply:{source:'desktop',text:'## 核对计划\n\n先检查正文，再检查附件。'}}]}));
  });
  await page.reload();
  await nav.getByRole('button',{name:'帮你管',exact:true}).click();
  const directory=page.getByRole('main',{name:'项目管理'});
  const project=directory.getByRole('button',{name:'打开项目：交付体验项目',exact:true});
  const waiting='等待分析完成',analyzed='已分析的项目概述。';
  await project.and(page.locator('[aria-description="'+waiting+'"]')).waitFor();
  assert.doesNotMatch(await directory.innerText(),/从纸飞机带来的原文片段/);
  assert.doesNotMatch(await project.getAttribute('title'),/从纸飞机带来的原文片段/);
  // Search and the directory share the project overview and discussion.
  async function openAnalysis(description=waiting){
    await page.keyboard.press('Meta+k');
    const query=page.getByRole('textbox',{name:'搜索项目、笔记、任务或成果'});
    await query.fill('交付体验项目');
    await query.press('Enter');
    await page.getByRole('list',{name:'查找结果'}).getByRole('button')
      .filter({has:page.getByText('交付体验项目',{exact:true})}).click();
    const space=page.getByRole('main',{name:'项目空间'});
    await space.getByText(description,{exact:true}).waitFor();
    assert.equal(await space.locator('.qdesk-goal').innerText(),description);
    await space.getByRole('button',{name:'项目对话',exact:true}).click();
  }
  await openAnalysis();
  const chat=page.getByRole('region',{name:'项目对话消息'});
  await chat.getByText('先检查正文，再检查附件。').waitFor();
  assert.equal(await page.locator('.qd-nav-badge').innerText(),'1');
  await page.getByRole('button',{name:'项目任务总览',exact:true}).click();
  await page.locator('.qbr-summary tbody button').filter({hasText:'正在分析的笔记任务'}).click();
  const taskPane=page.locator('.qpa-task-display');
  await taskPane.getByText('正在分析笔记任务',{exact:true}).waitFor();
  assert.equal(await taskPane.getByRole('tab').count(),0);
  assert.equal(await taskPane.getByRole('button',{name:'开始执行'}).count(),0);
  await taskPane.getByRole('button',{name:'返回项目任务'}).click();
  await page.getByRole('button',{name:'项目任务总览',exact:true}).click();
  await page.locator('.qbr-summary tbody button').filter({hasText:'核对九张图例'}).click();
  const gallery=taskPane.getByLabel('图片预览');
  await gallery.locator('img').first().waitFor();
  const groups=await gallery.locator('.qbc-image-group').evaluateAll(items=>items.map(item=>{
    const rect=item.getBoundingClientRect();
    return {y:rect.y,w:rect.width,h:rect.height,count:item.querySelectorAll('button').length};
  }));
  assert.deepEqual(groups.map(group=>group.count),[4,4,1]);
  assert.ok(groups.every(group=>Math.abs(group.w/group.h-16/9)<0.015));
  assert.equal(groups[0].y,groups[1].y);
  assert.ok(groups[2].y>groups[1].y);
  assert.deepEqual(await taskPane.locator('[data-brief-section=deliverable] .qbg-copy p').allTextContents(),['请提供：','① 一份表格；','② 一份说明。']);
  const firstPhoto=gallery.getByRole('button',{name:'放大图片：图例-1.png'});
  await firstPhoto.click();
  const lightbox=page.getByRole('dialog',{name:'图例-1.png'});
  const preview=lightbox.getByRole('img',{name:'图例-1.png'});
  await preview.waitFor();
  assert.ok(await preview.evaluate(image=>image.complete && image.naturalWidth>0));
  await lightbox.getByRole('button',{name:'关闭图片预览'}).click();
  await taskPane.getByRole('button',{name:'编辑验收标准',exact:true}).click();
  const criteria=taskPane.locator('[data-brief-section=criteria]');
  await criteria.getByLabel('每行一条验收标准').fill('必须附上出处\n图片均可放大');
  await criteria.getByRole('button',{name:'保存',exact:true}).click();
  await criteria.getByText('图片均可放大',{exact:true}).waitFor();
  await page.screenshot({path:path.join(out,'task-brief-gallery.png'),animations:'disabled'});
  await taskPane.getByRole('button',{name:'返回项目任务'}).click();
  const collected=chat.getByRole('article',{name:'项目助手'}).filter({hasText:'先检查正文，再检查附件。'});
  await page.getByRole('button',{name:'项目任务总览',exact:true}).click();
  const taskRow=page.locator('.qbr-summary tbody tr').filter({hasText:'正在分析的笔记任务'});
  await taskRow.hover();
  await taskRow.getByRole('button',{name:/删除/}).click();
  const deleteDialog=page.getByRole('dialog',{name:/删除任务/});
  const closeDelete=deleteDialog.getByRole('button',{name:'关闭删除确认'});
  // The shared dialog enters with a transform. Measure the controls after
  // that motion settles, so their positions come from the same layout.
  await deleteDialog.evaluate(el=>Promise.allSettled(el.getAnimations()
    .filter(a=>Number.isFinite(a.effect?.getComputedTiming().endTime)).map(a=>a.finished)));
  const box=await deleteDialog.boundingBox(), closeBox=await closeDelete.boundingBox();
  assert.ok(box&&closeBox&&box.x+box.width-closeBox.x-closeBox.width<20);
  assert.equal(await deleteDialog.getByRole('button',{name:'取消'}).evaluate(el=>getComputedStyle(el).justifyContent),'center');
  const cancelBox=await deleteDialog.getByRole('button',{name:'取消'}).boundingBox();
  const confirmBox=await deleteDialog.getByRole('button',{name:'删除任务',exact:true}).boundingBox();
  assert.ok(cancelBox&&confirmBox&&cancelBox.y===confirmBox.y&&cancelBox.x<confirmBox.x);
  await page.screenshot({path:path.join(out,'delete-confirmation.png'),animations:'disabled'});
  await closeDelete.click();
  await deleteDialog.waitFor({state:'hidden'});
  await taskRow.hover();
  await taskRow.getByRole('button',{name:/删除/}).click();
  await page.mouse.click(10,10);
  await deleteDialog.waitFor({state:'hidden'});
  await taskRow.waitFor();
  await page.getByRole('button',{name:'打开项目收藏'}).click();
  const collection=page.locator('.qpa-task-display[data-collection]');
  await collection.getByRole('tab',{name:'对话',exact:true}).click();
  await collection.getByText('还没有收藏的对话。',{exact:true}).waitFor();
  assert.equal(await collection.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)');
  assert.ok(await collection.evaluate(el=>getComputedStyle(el).boxShadow!=='none' && parseFloat(getComputedStyle(el).borderRadius)>0));
  await page.screenshot({path:path.join(out,'empty-drawer.png'),animations:'disabled'});
  await collection.getByRole('button',{name:'关闭收藏抽屉'}).click();
  await collection.waitFor({state:'hidden'});
  await collected.getByRole('button',{name:'收藏',exact:true}).click();
  const modal=page.getByRole('dialog',{name:'收藏到项目'});
  await modal.waitFor();
  assert.equal(await collection.count(),0);
  await modal.getByLabel('收藏名称').fill('');
  assert.ok(await modal.getByRole('button',{name:'收藏',exact:true}).isDisabled());
  await modal.getByLabel('收藏名称').fill('核对资料收藏');
  await page.screenshot({path:path.join(out,'create-collection.png'),animations:'disabled'});
  await modal.getByRole('button',{name:'收藏',exact:true}).click();
  await collection.getByRole('heading',{name:'核对资料收藏',exact:true}).waitFor();
  await collection.getByRole('tab',{name:'日历',exact:true}).click();
  assert.equal(await collection.getByRole('button',{name:/查看当天/}).count(),7);
  await collection.getByLabel('时段日程').getByText('核对使用流程',{exact:true}).waitFor();
  await collection.getByRole('tablist').evaluate(async track=>{
    await Promise.allSettled(track.getAnimations({subtree:true}).map(animation=>animation.finished));
  });
  await page.screenshot({path:path.join(out,'collection-calendar.png'),animations:'disabled'});
  await collection.getByRole('button',{name:'2026-12-01 11:00 添加事件',exact:true}).click();
  const event=page.getByRole('dialog',{name:'新增日历事件'});
  assert.equal(await event.getByLabel('开始时间').inputValue(),'11:00');
  await event.getByRole('combobox',{name:'搜索地点或地址'}).fill('京都站');
  await event.getByRole('option',{name:/京都站/}).first().click();
  await page.screenshot({path:path.join(out,'add-calendar-event.png'),animations:'disabled'});
  await event.getByRole('button',{name:'添加事件',exact:true}).click();
  await collection.getByLabel('时段日程').getByRole('link',{name:'京都站',exact:true}).waitFor();
  await collection.getByRole('button',{name:'撤销',exact:true}).click();
  await collection.getByLabel('时段日程').getByRole('link',{name:'京都站',exact:true}).waitFor({state:'hidden'});
  await collection.getByRole('button',{name:'2026-12-01 12:00 添加事件',exact:true}).click();
  await event.getByRole('button',{name:'自定义',exact:true}).click();
  await event.getByLabel('事件名称').fill('午间简报');
  await event.getByRole('button',{name:'添加事件',exact:true}).click();
  await collection.getByLabel('时段日程').getByText('午间简报',{exact:true}).waitFor();
  await collection.getByRole('button',{name:'下一周'}).click();
  await collection.getByText('所选日期暂无日程。').waitFor();
  await collection.getByLabel('日历视图').selectOption('day');
  assert.equal(await collection.getByRole('button',{name:/查看当天/}).count(),1);
  await collection.getByRole('tab',{name:'内容',exact:true}).click();
  await collection.getByText('先检查正文，再检查附件。').waitFor();
  await page.screenshot({path:path.join(out,'project-collection.png'),animations:'disabled'});
  await page.getByRole('button',{name:'项目任务总览',exact:true}).click();
  await page.locator('.qbr-summary tbody button').filter({hasText:'核对使用流程'}).click();
  await page.getByRole('region',{name:'项目任务',exact:true}).getByRole('tab',{name:'任务简述'}).waitFor();
  // The saved reply belongs to the project, not the task. A task scope
  // should hide it without dropping the collection or the delivery.
  assert.equal(await collected.count(),0);
  await chat.getByRole('button',{name:'移除任务范围'}).click();
  assert.equal(await collected.getByRole('button',{name:'已收藏',exact:true}).getAttribute('aria-pressed'),'true');
  await chat.locator('.qpc-delivery').getByRole('button',{name:'查看成果'}).click();
  const review=page.getByRole('dialog',{name:'验收成果'});
  await review.getByRole('heading',{name:'验收成果',exact:true}).waitFor();
  await review.getByRole('heading',{name:'使用流程示意'}).waitFor();
  await review.locator('strong').filter({hasText:'核对来源'}).waitFor();
  const flow = review.getByRole('group', {name:'步骤示意'});
  await flow.getByRole('list', {name:'流程顺序'}).getByText('核对资料').waitFor();
  assert.equal(await review.getByText('验收详情',{exact:true}).count(),0);
  assert.equal(await review.getByText('不重复的版本标题',{exact:true}).count(),0);
  const approve=await review.getByRole('button',{name:'验收通过',exact:true}).boundingBox();
  const send=await review.getByRole('button',{name:'发送修改意见',exact:true}).boundingBox();
  assert.ok(approve && send && approve.y+approve.height<send.y);
  await page.screenshot({path:path.join(out,'delivery-review.png'),animations:'disabled'});
  await review.getByRole('button',{name:'附件预览',exact:true}).click();
  await review.getByText('附件中的实际内容').waitFor();
  await review.getByRole('button',{name:'正文内容',exact:true}).click();
  await review.getByRole('heading',{name:'使用流程示意'}).waitFor();
  await review.locator('strong .qmr-selectable').filter({hasText:'核对来源'}).evaluate(node=>{
    const selection=window.getSelection();
    const range=document.createRange();
    range.selectNodeContents(node);
    selection.removeAllRanges();
    selection.addRange(range);
    node.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}));
  });
  await review.getByRole('button',{name:'写批注',exact:true}).click();
  await review.getByLabel('批注内容',{exact:true}).fill('保留强调格式');
  await review.getByLabel('批注内容',{exact:true}).press('Enter');
  await review.getByRole('button',{name:'查看第 1 条注释',exact:true}).waitFor();
  await review.getByRole('button',{name:'1 条批注',exact:true}).waitFor();
  await review.locator('strong mark').filter({hasText:'核对来源'}).waitFor();
  await page.evaluate(async()=>{
    const {localDataSource}=await import('/src/data/repository.ts');
    const {analysisNoteId}=await import('/ui/workbench/projectAnalysisNotes.ts');
    const {mutateKnowledge}=await import('/src/data/knowledgeStore.ts');
    const board=(await localDataSource.listProjects()).find(s=>s.project.name==='交付体验项目');
    const waiting=Object.values(board.tasks).find(t=>t.noteIntakeRequested);
    await mutateKnowledge(lib=>{
      const note=lib.notes.find(n=>n.id===analysisNoteId(board.project.id));
      note.projectTaskIntakes={[waiting.id]:{status:'ready',at:new Date().toISOString(),attempt:'complete',
        report:{background:'已分析的项目概述。',acceptancePlan:'逐项核对',criteria:['确认交付'],steps:[],conclusion:'已完成前期分析'}}};
    });
  });
  await page.reload();
  await nav.getByRole('button',{name:'帮你管',exact:true}).click();
  await project.and(page.locator('[aria-description="'+analyzed+'"]')).waitFor();
  assert.match(await project.getAttribute('title'),/已分析的项目概述。/);
  await page.screenshot({path:path.join(out,'overview-filled.png'),animations:'disabled'});
  await openAnalysis(analyzed);
  assert.equal(await collected.getByRole('button',{name:'已收藏',exact:true}).getAttribute('aria-pressed'),'true');
  await collected.getByRole('button',{name:'已收藏',exact:true}).click();
  assert.equal(await modal.getByLabel('收藏名称').inputValue(),'核对资料收藏');
  await modal.getByRole('button',{name:'保存',exact:true}).click();
  await collection.getByRole('heading',{name:'核对资料收藏'}).waitFor();
  await collection.getByRole('button',{name:'移除此收藏'}).click();
  const removeCollection=page.getByRole('dialog',{name:'移除收藏？'});
  await removeCollection.getByRole('button',{name:'取消'}).click();
  await collection.getByRole('heading',{name:'核对资料收藏'}).waitFor();
  await collection.getByRole('button',{name:'关闭收藏抽屉'}).click();
  await page.evaluate(async()=>{
    const {localDataSource}=await import('/src/data/repository.ts');
    const board=(await localDataSource.listProjects()).find(s=>s.project.name==='交付体验项目');
    const task=Object.values(board.tasks).find(task=>task.title==='核对九张图例');
    const at=new Date().toISOString();
    localDataSource.mutateRuntimeProject(board.project.id,s=>{
      s.sessions['fixture-live']={id:'fixture-live',agentId:'fixture',taskId:task.id,title:task.title,status:'running',origin:'dispatch',
        dispatchPhase:'acknowledged',startedAt:at,lastActivity:at,rounds:[],subAgents:[],tokens:null,step:{label:'读取图例',completed:0,total:2},
        runtime:{projectId:board.project.id,taskId:task.id,purpose:'execution',dispatchId:'fixture-dispatch',
          connection:{tool:'codex',connectionId:'fixture',projectPath:'/isolated/review'},sequence:1,eventIds:['read'],
          context:{capturedAt:at,taskTitle:task.title,prompt:'核对九张图例'},progressUpdates:[
          {id:'read',at,label:'正在执行',stage:'读取图例',amount:'本轮已完成 0/2 步'},
        ]}};
    });
  });
  const execution=chat.getByLabel('执行进展：核对九张图例');
  await execution.getByText('读取图例 · 本轮已完成 0/2 步',{exact:true}).waitFor();
  await page.evaluate(async()=>{
    const {localDataSource}=await import('/src/data/repository.ts');
    const board=(await localDataSource.listProjects()).find(s=>s.project.name==='交付体验项目');
    localDataSource.mutateRuntimeProject(board.project.id,s=>{
      const run=s.sessions['fixture-live'];
      run.step={label:'核对图例出处',completed:1,total:2};
      run.runtime.progressUpdates.push({id:'check',at:run.lastActivity,label:'正在执行',stage:'核对图例出处',amount:'本轮已完成 1/2 步'});
    });
  });
  await execution.getByText('核对图例出处 · 本轮已完成 1/2 步',{exact:true}).waitFor();
  assert.equal(await execution.locator('li:visible').count(),1);
  await execution.getByText('此前 1 条进展',{exact:true}).click();
  assert.equal(await execution.locator('li:visible').count(),2);
  await execution.getByRole('button',{name:/写日程|管理日程|调整日程/}).waitFor();
  await page.evaluate(async()=>{
    const {localDataSource}=await import('/src/data/repository.ts');
    const board=(await localDataSource.listProjects()).find(project=>project.project.name==='交付体验项目');
    window.continuationReceipts=[];
    localDataSource.controlSession=async (id,action,payload)=>{
      window.continuationReceipts.push({id,action,prompt:payload.prompt});
      return {ok:true};
    };
    localDataSource.mutateRuntimeProject(board.project.id,s=>{
      const run=s.sessions['fixture-live'];
      run.status='paused';run.source={tool:'codex',connectionId:'fixture',sessionId:'owned-fixture'};run.runtime.runId='owned-fixture-run';
      const other=Object.values(s.tasks).find(task=>task.title==='正在分析的笔记任务');
      s.sessions['fixture-other']={...structuredClone(run),id:'fixture-other',title:other.title,taskId:other.id,
        source:{...run.source,sessionId:'other-fixture'},runtime:{...run.runtime,runId:'other-fixture-run',taskId:other.id}};
    });
  });
  await execution.waitFor({state:'detached'});
  assert.equal(await page.getByRole('button',{name:'打开项目工具',exact:true}).count(),0);
  assert.equal(await page.getByRole('navigation',{name:'项目页签'}).count(),0);
  const taskOverview=page.getByRole('button',{name:'项目任务总览',exact:true});
  if(await taskOverview.getAttribute('aria-expanded')==='false')await taskOverview.click();
  await page.locator('.qbr-summary tbody button').filter({hasText:'核对九张图例'}).click();
  await taskPane.getByRole('tab',{name:'任务进展'}).click();
  await taskPane.getByText('查看进展记录',{exact:true}).click();
  const timeline=taskPane.getByRole('list',{name:'执行进展记录'});
  await timeline.getByText('已暂停',{exact:true}).waitFor();
  await timeline.getByText('核对图例出处',{exact:true}).waitFor();
  await taskPane.getByRole('button',{name:'返回项目任务'}).click();
  const composer=chat.getByRole('textbox',{name:'项目消息'});
  const sendChat=chat.getByRole('button',{name:'发送消息'});
  await composer.fill('继续执行');
  await sendChat.click();
  const chooser=page.getByRole('dialog',{name:'继续哪个任务？'});
  await chooser.getByRole('radio',{name:'核对九张图例'}).check();
  await chooser.getByRole('button',{name:'继续执行'}).click();
  await chat.getByText('已将续做要求交给「核对九张图例」的原执行会话，后续进展会显示在聊天中。',{exact:true}).waitFor();
  await composer.fill('继续「正在分析的笔记任务」，保留原始资料');
  await sendChat.click();
  await chat.getByText('已将续做要求交给「正在分析的笔记任务」的原执行会话，后续进展会显示在聊天中。',{exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.continuationReceipts),[
    {id:'fixture-live',action:'resume',prompt:'继续执行'},
    {id:'fixture-other',action:'resume',prompt:'继续「正在分析的笔记任务」，保留原始资料'},
  ]);
  assert.equal(await chooser.count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS · attachment gallery, inline list paragraphs, criteria edit, live project progress, shared delete dialog, calendar, collection and review regression.');

}finally{try{await Promise.all(browser.contexts().map(context=>context.close()))}finally{await browser.close()}}
