/** Exercise the real schedule and blackboard with a project that has no tasks. */
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {pickWorkLink} from './fixtures/pick-work-link.mjs';

const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const out=process.env.QUANDECK_UI_OUTPUT||'output/progress-memory';
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({locale:'zh-CN',timezoneId:'Asia/Shanghai',viewport:{width:1440,height:920}});
page.setDefaultTimeout(10000);
page.setDefaultNavigationTimeout(45000);
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
const button=(name,root=page)=>root.getByRole('button',{name,exact:true});
const progress=page.getByRole('dialog',{name:'项目进展',exact:true});
const memory=page.getByRole('dialog',{name:'项目记忆',exact:true});
const section=memory.getByRole('region',{name:'日程进展',exact:true});
const open=async()=>{
  await page.reload();
  await button('写项目进展',page.getByRole('region',{name:'日程',exact:true})).click();
  await button('项目记忆',progress).click();
  await button('协作黑板',memory).click();
  await section.waitFor();
};
try{
  await page.route('**/*',r=>new URL(r.request().url()).origin===new URL(url).origin?r.continue():r.abort());
  await page.clock.setFixedTime(new Date('2031-04-09T08:30:00+08:00'));
  await page.goto(url);
  await button('添加日程').waitFor();
  const seed=await page.evaluate(async()=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {createScheduleTodo,addNoteTodoProgress}=await import('/src/data/knowledgeStore.ts');
    const {projectId}=await api.createProject({name:'展柜布置'});
    const create=(id,title,association)=>createScheduleTodo(title,'2031-04-09','10:00','Asia/Shanghai',id,0,{association});
    const {noteId,todoId}=await create('visit','工坊到场');
    const other=await create('private','同一天的私人日程');
    if(other.noteId!==noteId)throw Error('fixture must use the same note');
    await addNoteTodoProgress(noteId,other.todoId,'one','同一篇笔记的私人进展');
    await addNoteTodoProgress(noteId,todoId,'one','布展负责人已确认。'+'展区清单'.repeat(50),undefined,
      {progressOrigin:{kind:'home'},nextStep:'核对展台数量'});
    return {noteId,todoId,projectId};
  });
  const getTodo=()=>page.evaluate(async({noteId,todoId})=>{
    const {readKnowledge}=await import('/src/data/knowledgeStore.ts');
    return (await readKnowledge()).notes.find(n=>n.id===noteId).todos.find(t=>t.id===todoId);
  },seed);
  const original=await getTodo();
  const editor=page.getByRole('dialog',{name:'编辑日程',exact:true});
  const edit=async(title='工坊到场')=>{
    await page.reload();
    await button('查看日程 '+title).first().click();
    await button('编辑日程「'+title+'」').click();
    await editor.waitFor();
  };
  for(const action of ['取消','保存并关联']){
    await edit();
    await pickWorkLink(editor,'待办所属项目','展柜布置');
    await editor.getByText(/本日程已有的 1 条进展/).waitFor();
    assert.equal(await button('新建项目任务',editor).count(),0);
    await button(action,editor).click();
    await editor.waitFor({state:'hidden'});
    if(action==='取消')assert.deepEqual(await getTodo(),original);
  }
  const filed=await getTodo();
  assert.deepEqual(filed.association,{projectId:seed.projectId});
  assert.equal(filed.dueAt,original.dueAt);
  assert.deepEqual(filed.progress,original.progress);
  await edit();
  await editor.getByText('已记录进展，保留原关联。',{exact:true}).waitFor();
  await button('取消',editor).click();
  await open();
  assert.doesNotMatch(await memory.innerText(),/私人进展|私人日程/);
  assert.match(await memory.innerText(),/已完成 0 \/ 0/);
  assert.match(await section.innerText(),/2031-04-09 10:00/);
  const row=section.locator('summary');
  await row.focus();
  await page.keyboard.press('Enter');
  await section.getByText(/下一步.*核对展台数量/).waitFor();
  assert.equal((await section.innerText()).split('布展负责人已确认').length,2);
  for(const width of [320,768,1440]){
    await page.setViewportSize({width,height:920});
    await row.scrollIntoViewIfNeeded();
    for(const el of [memory,memory.locator('.qm-ctx-board'),row]){
      const size=await el.evaluate(n=>[n.className,n.clientWidth,n.scrollWidth,n.getBoundingClientRect().x]);
      assert.ok(size[2]<=size[1]+1&&size[3]>=-1&&size[3]+size[1]<=width+1,'overflow at '+width+' '+size.join('/'));
    }
    await page.screenshot({path:join(out,'memory-agenda-'+width+'.png'),animations:'disabled'});
  }
  await page.keyboard.press('Escape');
  assert.ok(await button('项目记忆',progress).evaluate(el=>el===document.activeElement));
  await open();
  assert.equal(await section.locator('summary').count(),1);
  await page.evaluate(async({noteId,todoId})=>{
    const {setNoteTodoCompleted}=await import('/src/data/knowledgeStore.ts');
    await setNoteTodoCompleted(noteId,todoId,true);
  },seed);
  await section.getByText('日程已完成',{exact:true}).waitFor();
  assert.doesNotMatch(await section.textContent(),/核对展台数量/);
  assert.match(await memory.innerText(),/已完成 0 \/ 0/);
  await page.evaluate(async({noteId,todoId})=>{
    const {removeNoteTodo}=await import('/src/data/knowledgeStore.ts');
    await removeNoteTodo(noteId,todoId);
  },seed);
  await section.waitFor({state:'detached'});
  const newSource=await page.evaluate(async()=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {createScheduleTodo,addNoteTodoProgress}=await import('/src/data/knowledgeStore.ts');
    const block=await api.addBlock('task','协调运输');
    const taskId=(await api.load()).journal.blocks.find(b=>b.id===block).taskId;
    const ref=await createScheduleTodo('展柜收货','2031-04-09','15:00','Asia/Shanghai','handover');
    await addNoteTodoProgress(ref.noteId,ref.todoId,'a','司机已出发');
    return {...ref,taskId};
  });
  for(const count of [1,2]){
    await edit('展柜收货');
    await pickWorkLink(editor,'待办所属项目','展柜布置');
    assert.equal(await button('仅记项目日程',editor).getAttribute('aria-pressed'),'true');
    await button('关联已有任务',editor).click();
    await pickWorkLink(editor,'选择关联任务','协调运输');
    await editor.getByText(new RegExp('本日程已有的 '+count+' 条进展')).waitFor();
    if(count===1)await page.evaluate(async ref=>{
      const {addNoteTodoProgress}=await import('/src/data/knowledgeStore.ts');
      await addNoteTodoProgress(ref.noteId,ref.todoId,'b','已发车牌号');
    },newSource);
    await button('保存并关联',editor).click();
    if(count===1){
      await editor.getByRole('alert').filter({hasText:'重新打开'}).waitFor();
      await button('取消',editor).click();
    }
    await editor.waitFor({state:'hidden'});
    const result=await page.evaluate(async ref=>{
      const {readKnowledge}=await import('/src/data/knowledgeStore.ts');
      return (await readKnowledge()).notes.find(n=>n.id===ref.noteId).todos.find(t=>t.id===ref.todoId);
    },newSource);
    assert.deepEqual(result.association,count===1?undefined:{projectId:seed.projectId,taskId:newSource.taskId});
    assert.deepEqual(result.progress.map(p=>p.text),['司机已出发','已发车牌号']);
    assert.equal(result.text,'展柜收货');
  }
  assert.deepEqual(errors,[]);
  console.log('First filing, concurrent edit guard, existing task, same-note isolation, live refresh, reload, keyboard, widths and independent completion passed');
}finally{await browser.close()}
