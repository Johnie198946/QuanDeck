import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';

const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const out=process.env.QUANDECK_UI_OUTPUT||'output/project-tracking';
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({viewport:{width:1440,height:910},timezoneId:'Asia/Shanghai',locale:'zh-CN'});
page.setDefaultTimeout(8000);
await mkdir(out,{recursive:true});
const shot=async name=>{
  await page.evaluate(()=>Promise.all(document.getAnimations().filter(a=>a.effect?.getTiming().iterations===1).map(a=>a.finished.catch(()=>{}))));
  await page.screenshot({path:join(out,'tracking-'+name+'.png'),animations:'disabled'});
};
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
const button=(name,root=page)=>root.getByRole('button',{name,exact:typeof name==='string'});
const project='城市声音展',title='开幕前，展厅还缺哪几件事？';
const desk=page.locator('.qpm-view:visible');
const rail=desk.locator('.qpm-side');
const nav=page.getByRole('navigation',{name:'项目空间页面'});
const projectOpen=async()=>{
  await button('打开项目：'+project).click();
  await button('继续阅读：'+title).click();
};
const file=(name,text)=>({name,mimeType:'text/plain',buffer:Buffer.from(text)});
const upload=(name,text)=>desk.getByLabel('上传项目资料').setInputFiles(file(name,text));
const read=()=>page.evaluate(async()=>{
  // Read the durable store, independent of Vite's hot-reload module instances.
  const {LocalWorkdeckDataSource}=await import('/src/data/repository.ts');
  return (await new LocalWorkdeckDataSource().listProjects()).find(s=>s.project.name==='城市声音展');
});
const viewport=async(width,height)=>{
  await page.setViewportSize({width,height});
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  await shot('width-'+width);
  for(const area of [page.locator('.qspace:visible'),desk,desk.locator('.qpm-paper')]){
    const dim=await area.evaluate(node=>[node.scrollWidth,node.clientWidth]);
    assert(dim[0]<=dim[1]+1,width+'px content overflows '+dim);
  }
};

try{
  await page.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort());
  await page.clock.setFixedTime(new Date('2027-03-10T10:00:00+08:00'));
  await page.goto(url,{timeout:60000});
  await button('项目管理').waitFor();
  const ids=await page.evaluate(async({project,title})=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {addProjectCollectionRecord}=await import('/ui/workbench/projectSpaceCollectionData.ts');
    const {saveProjectOutcome}=await import('/ui/workbench/projectGuideEdits.ts');
    const {readOutcomeGuide,outcomeGuideSources}=await import('/src/data/outcomeGuide.ts');
    const {readKnowledge}=await import('/src/data/knowledgeStore.ts');
    const {settleTask}=await import('/src/data/taskDisposition.ts');
    const {noteTaskKey}=await import('/src/data/noteTaskSource.ts');
    function check(command){if(!command.ok)throw Error(command.message);return command;}
    const other=check(await api.createProject({name:'另一场展览'})).projectId;
    check(await api.createTaskWithAttachments('不要跨项目使用',[],other));
    const {projectId:id}=check(await api.createProject({name:project,description:'在开幕前完成 24 个声音装置的布展、联调和观众动线验收。',outcomeNoteTemplate:'management'}));
    const current=()=>api.getProjectSnapshot(id);
    const task=async(title,deliverable,criteria,date,milestone=false,priority='P1')=>{
      const result=check(await api.createTaskWithAttachments(title,[],id,undefined,'manual',
        {background:'',plan:'',deliverable,criteria:[criteria]}));
      check(await api.updateProjectPlanning(id,{kind:'task',expectedRevision:(await current()).projectPlanning?.revision??0,taskId:result.taskId,
        fields:{end:date,milestone,deliverable,priority}}));
      return result.taskId;
    };
    const first=await task('清点声音装置','设备签收表','逐台核对编号和状态','2027-03-08');
    await settleTask(api,await current(),first,'complete');
    const checkId=await task('确认入口与疏散动线','场馆确认单','东门与西门各完成一次现场测试','2027-03-09',true,'P0');
    const owner=check(await api.createTaskWithAttachments('复核 3 号厅音量',[],id,{
      key:noteTaskKey('hall',0,'复核 3 号厅音量'),title:'声场测试',
      noteSource:{noteId:'hall',lineIndex:0},organization:{expectedRevision:(await current()).projectPlanning.revision,personal:true}
    })).taskId;
    const prior=await current();
    check(await api.collaborate({type:'set_task_state',projectId:id,taskId:owner,expectedVersion:prior.collaboration.tasks[owner].version,
      payload:{status:'running'},idempotencyKey:crypto.randomUUID()}));
    check(await api.addTaskInput(id,owner,'24 台设备全部到场，22 台已通过联调，3 号厅的两台设备还需要重新校准。','test-progress',[],
      {personal:true,progressOrigin:{kind:'project'},nextStep:'闭馆后复测并留存记录。'}));
    const last=await task('开幕前联合验收','可签字的验收单','所有装置通过音量和安全检查','2027-03-12',true);
    check(await api.updateProjectPlanning(id,{kind:'task',expectedRevision:(await current()).projectPlanning.revision,taskId:last,
      fields:{end:'2027-03-13',milestone:true,priority:'P1',deliverable:'可签字的验收单'}}));
    check(await api.updateProjectPlanning(id,{kind:'log',id:'gate',operation:'save',expectedRevision:(await current()).projectPlanning.revision,
      fields:{kind:'decision',owner:'场馆组',due:'2027-03-11',subject:'西门能否作为主入口？',taskId:checkId,
        impact:'动线变更会影响导览图印刷时间。',action:'取得场馆书面确认后送印。'}}));
    await addProjectCollectionRecord((await current()).project,'场馆复核记录','东门在施工，建议从西门进入。导览图必须等场馆确认后才能送印。');
    const snapshot=await current(),lib=await readKnowledge();
    const input=outcomeGuideSources(snapshot,lib);
    const source=text=>input.sources.find(row=>row.title.includes(text)).id;
    const mat=source('场馆复核'),progress=source('复核 3 号厅'),gate=source('西门'),accept=source('联合验收');
    const report=readOutcomeGuide({template:'management',title,body:[
      '本周已完成设备清点。开幕前还有两件事情要定下来，分别是 **3 号厅音量复测** 和 **观众入场路线**。['+progress+'] ['+mat+']',
      '## 现场进展','24 台声音装置已经到场，**22 台通过联调**。剩下两台都在 3 号厅，闭馆后重新校准并留存记录。['+progress+']',
      '## 排期变化','联合验收从 3 月 12 日调整至 **3 月 13 日**。现场需要核对设备音量和安全检查结果，交付可签字的验收单。['+accept+']',
      '## 待决策','东门正在施工，场馆建议改走西门。**主入口还没有确定**，场馆组需要在 3 月 11 日前确认，导览图才能送印。['+gate+'] ['+mat+']',
    ].join('\n\n'),sourceIds:[progress,mat,gate,accept]},'organized-test',input);
    await saveProjectOutcome(snapshot,undefined,report);
    return {id,checkId,owner,first};
  },{project,title});
  await page.reload();
  await button('打开项目：'+project).waitFor();
  await button('项目管理').click();
  await page.getByRole('searchbox',{name:'搜索项目、任务与成果'}).fill('展厅还缺');
  await button('打开项目：'+project).waitFor();
  assert.equal(await button('打开项目：另一场展览').count(),0);
  await page.getByRole('searchbox',{name:'搜索项目、任务与成果'}).clear();
  await button('更多操作：'+project).click();
  await button('固定项目').click();
  await button('更多操作：'+project).click();
  assert.equal(await button('取消固定').getAttribute('aria-pressed'),'true');
  await page.keyboard.press('Escape');
  await shot('directory');
  await button('打开项目：'+project).click();
  const lead=button('继续阅读：'+title);
  await lead.waitFor();
  assert.match(await lead.innerText(),/3 号厅音量复测/);
  assert.doesNotMatch(await lead.innerText(),/\[S\d+\]|\*\*/);
  await page.mouse.move(1,1);
  await shot('project-overview');
  await lead.press('Enter');
  await desk.getByText(title,{exact:true}).waitFor();
  await button('首页').click();
  await page.reload();
  await button('打开项目：'+project).waitFor();
  await shot('home');
  await projectOpen();
  await desk.getByText(title,{exact:true}).waitFor();
  await shot('outcome');
  await button('专注阅读').click();
  await shot('focus');
  await page.setViewportSize({width:2560,height:1250});
  assert((await desk.locator('.qpm-paper').boundingBox()).width>2100);
  await shot('focus-wide');
  await page.setViewportSize({width:1440,height:910});
  await page.keyboard.press('Escape');
  await button('专注阅读').waitFor();
  const material=button(/查看来源 .*场馆复核记录/,desk).first();
  await material.click();
  await page.locator('.qsc-reader').getByRole('heading',{name:'场馆复核记录'}).waitFor();
  await button('返回上一页').click();
  await material.waitFor();
  await button(/查看来源 .*西门能否/,desk).click();
  await page.getByRole('dialog',{name:'编辑跟进事项'}).waitFor();
  await button('关闭跟进事项').click();
  await button(/编辑章节/,desk).click();
  const edit=desk.getByLabel('正文',{exact:true});
  const value=(await edit.inputValue())+'\n\n我的复核意见。';
  await edit.fill(value);
  await button('任务',nav).click();
  await button('资料与成果',nav).click();
  await button('成果笔记').click();
  assert.equal(await edit.inputValue(),value);
  await button('项目对话').click();
  await page.getByRole('region',{name:'项目对话消息'}).waitFor();
  await button('返回上一页').click();
  assert.equal(await edit.inputValue(),value);
  await button('预览与对照',desk).click();
  await desk.getByLabel('对照修改').getByText('我的复核意见。').waitFor();
  await shot('compare');
  await button('保存章节',desk).click();
  await button('查看整理稿',desk).click();
  assert.equal(await desk.getByText('我的复核意见。').count(),0);
  await button('查看编辑稿',desk).click();
  await desk.getByText('我的复核意见。').waitFor();
  await button('跟进',rail).click();
  await shot('log');
  await button('添加事项').click();
  const add=page.getByRole('dialog',{name:'添加跟进事项'});
  await add.getByPlaceholder('可能发生什么？').fill('校准设备可能晚到');
  await add.getByLabel('影响范围').fill('会推迟联合验收');
  await add.getByLabel('跟进人').fill('设备组');
  await add.getByLabel('关联任务').selectOption(ids.owner);
  await shot('log-edit');
  await button('保存事项',add).click();
  await add.waitFor({state:'hidden'});
  await rail.getByText('校准设备可能晚到').click();
  await page.getByLabel('影响范围').fill('会推迟联合验收，需要备用设备');
  await button('处理事项').click();
  await page.getByLabel('风险如何消除或接受？').fill('已借到备用设备');
  await button('确认处理').click();
  await rail.getByText(/已借到备用设备/).waitFor();
  const updated=await read();
  assert.equal(updated.projectPlanning.log.length,3);
  assert.equal(updated.projectPlanning.log.at(-1).impact,'会推迟联合验收，需要备用设备');
  assert.equal(updated.collaboration.tasks[ids.owner].status,'running');
  await button('进度',rail).click();
  await button('里程碑 2',rail).click();
  assert.equal(await rail.locator('.qpm-row').count(),2);
  await rail.getByText(/较首次排期推迟 1 天/).waitFor();
  await button(/排期与里程碑 · 开幕/,rail).click();
  await shot('plan');
  await page.keyboard.press('Escape');
  await button('任务',nav).click();
  await shot('board');
  await button('资料与成果',nav).click();
  await button('成果笔记').click();
  await upload('现场调整.txt','西门仅作应急疏散，入口调整到南门。');
  const banner=desk.locator('.qpm-uploaded');
  await banner.waitFor();
  const delta=desk.locator('.qpm-changes');
  await delta.locator('summary').click();
  await delta.getByText(/现场调整.txt/).waitFor();
  await delta.locator('summary').click();
  await button('继续已有任务',banner).click();
  const transfer=page.getByRole('dialog',{name:'继续已有任务'});
  assert.equal(await transfer.getByText(/不要跨项目使用|清点声音装置/).count(),0);
  await button(/确认入口与疏散动线/,transfer).click();
  await transfer.getByRole('textbox').fill('请更新导览图，标出新入口。');
  await shot('transfer');
  await button('添加到任务',transfer).click();
  await transfer.waitFor({state:'hidden'});
  await button('关闭任务面板').click();
  assert.equal(await rail.locator('.qpm-files article').filter({hasText:'现场调整.txt'}).count(),1);
  const next=await read();
  const task=next.tasks[ids.checkId];
  assert.equal(task.inputs.at(-1).attachments[0].name,'现场调整.txt');
  assert(task.inputs.at(-1).materialRefs.length===1);
  assert.equal(task.sessionIds.length,0);
  await banner.waitFor({state:'hidden'});
  await upload('讲解提纲.txt','在 3 号厅加一段设备演示。');
  await button('用此资料建任务',banner).click();
  const create=page.getByRole('dialog',{name:'新建任务'});
  await create.getByLabel('任务名称').fill('更新现场讲解词');
  await create.getByLabel('随任务附上原件').check();
  await shot('create');
  await button('创建任务',create).click();
  await button('关闭任务面板').click();
  await page.reload();
  await projectOpen();
  await desk.waitFor();
  await desk.getByText('我的复核意见。').waitFor();
  const final=await read();
  const created=Object.values(final.tasks).find(task=>task.title==='更新现场讲解词');
  assert.equal(created.attachments[0].name,'讲解提纲.txt');
  assert.equal(created.sessionIds.length,0);
  await button('资料',rail).click();
  await button('多选资料',rail).click();
  await rail.getByLabel('选择资料 讲解提纲.txt').check();
  await rail.getByLabel('选择资料 现场调整.txt').check();
  await shot('files');
  await button('继续任务',rail).click();
  await transfer.getByRole('checkbox',{name:/现场调整/}).uncheck();
  await transfer.getByRole('textbox').fill('合并导览图反馈');
  await button('新建任务',transfer).click();
  assert.equal(await create.getByRole('textbox',{name:'方案',exact:true}).inputValue(),'合并导览图反馈');
  assert.match(await create.getByLabel('任务背景').inputValue(),/讲解提纲/);
  assert.doesNotMatch(await create.getByLabel('任务背景').inputValue(),/现场调整/);
  assert.equal(await create.getByText('现场调整.txt').count(),0);
  await page.keyboard.press('Escape');
  await create.waitFor({state:'hidden'});
  await button('取消多选',rail).click();
  await button('跟进',rail).click();
  await rail.getByText(/已借到备用设备/).waitFor();
  await button('进度',rail).click();
  for(const [w,h] of [[1920,1080],[1190,815],[890,780],[620,760],[390,760]])await viewport(w,h);
  await page.setViewportSize({width:1440,height:910});
  await button('首页').click();
  await button('打开项目：另一场展览').click();
  await button('成果笔记').click();
  await desk.getByLabel('成果模板').selectOption('management');
  await desk.getByLabel('成果模板').evaluate(select=>select.value);
  await page.waitForFunction(()=>document.querySelector('.qpm-view select[aria-label="成果模板"]')?.value==='management');
  await button('写成果笔记',desk).click();
  await desk.getByLabel('正文',{exact:true}).fill('**我写的计划**，等场馆确认再印刷。');
  await button('预览笔记',desk).click();
  await button('保存笔记',desk).click();
  // The preview has identical prose. Reload only after the durable write has completed.
  await desk.locator('form.qsg-editor').waitFor({state:'hidden'});
  await desk.locator('.qsg-spread').getByText('我写的计划',{exact:true}).waitFor();
  await page.reload();
  await button('打开项目：另一场展览').click();
  await button('资料与成果',nav).click();
  await button('成果笔记').click();
  await desk.getByText('我写的计划',{exact:true}).waitFor();
  await page.evaluate(async()=>{
    const {LocalWorkdeckDataSource}=await import('/src/data/repository.ts');
    const {outcomeGuideSources,readOutcomeGuide}=await import('/src/data/outcomeGuide.ts');
    const {readKnowledge}=await import('/src/data/knowledgeStore.ts');
    const {projectTripNote}=await import('/src/data/projections/projectSpaceCollection.ts');
    const {saveProjectOutcome}=await import('/ui/workbench/projectGuideEdits.ts');
    const snap=(await new LocalWorkdeckDataSource().listProjects()).find(s=>s.project.name==='另一场展览');
    const lib=await readKnowledge(),note=projectTripNote(lib,snap.project.id);
    const input=outcomeGuideSources(snap,lib);
    const result=readOutcomeGuide({template:'management',title:'待确认的材料',body:'目前仍在准备。 [S1]',sourceIds:['S1']},'later',input);
    await saveProjectOutcome(snap,note.projectOutcomeDraft.id,result);
  });
  await button('查看整理稿',desk).click();
  await desk.getByText(/目前仍在准备/).waitFor();
  await button('查看编辑稿',desk).click();
  await desk.getByText('我写的计划',{exact:true}).waitFor();
  assert.deepEqual(errors,[]);
  console.log('PASS project outcome focus, planning, log, materials, restart, responsive layouts');
}catch(e){
  await shot('error');
  console.error(errors,await page.locator('body').innerText().then(t=>t.slice(-750)));
  throw e;
}finally{await browser.close();}
