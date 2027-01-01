import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';

import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const output = process.env.QUANDECK_UI_OUTPUT;
await withIsolatedPage({viewport:{width:1440,height:900},locale:'zh-CN', timezoneId:'Asia/Shanghai',hasTouch:true},async page=>{
  const errors = [];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{ if (/passive event listener|cannot be a descendant|nested button/i.test(message.text())) errors.push(message.text()); });
  page.setDefaultTimeout(12000);
  page.setDefaultNavigationTimeout(60000);
  const byName = name => page.getByRole('button',{name,exact:true});
  const trash = page.locator('[data-slot=delete-button]');
  const done = page.locator('[data-status=deleted][data-slot=delete-button]');
  const shot = async name => {
    if (!output) return;
    await mkdir(output,{recursive:true});
    await page.screenshot({path:output+'/'+name+'.png'});
  };
  async function hold(card, move = 0) {
    await card.hover({trial:true});
    await card.scrollIntoViewIfNeeded();
    const {x,y,width,height}=await card.boundingBox();
    await page.mouse.move(x+width/2,y+height/2);
    await page.mouse.down();
    if (move) await page.mouse.move(x+width/2+move,y+height/2);
    await page.waitForTimeout(575);
    await page.mouse.up();
    if (move) return;
    await trash.waitFor();
    assert.equal(await page.locator('dialog[open]').count(),0);
  }
  async function remove(card) {
    await hold(card);
    await trash.locator('button').first().click();
    await byName('确认删除').click();
    await done.waitFor();
    await trash.waitFor({state:'detached'});
    assert.equal(await card.count(),0);
  }
  try {
    await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173');
    await page.locator('.qh-project-notes').waitFor();
    const ids=await page.evaluate(async()=>{
      const {localDataSource:api}=await import('/src/data/repository.ts');
      const {createScheduleTodo,mutateKnowledge}=await import('/src/data/knowledgeStore.ts');
      const {noteTaskKey}=await import('/src/data/noteTaskSource.ts');
      if (window.quandeckDesktop || (await api.listProjects()).length) throw Error('Expected a clean test profile');
      const {projectId}=await api.createProject({name:'春季画展',timeZone:'Asia/Shanghai'});
      const today = (await api.load()).date;
      const {taskId}=await api.createTaskWithAttachments('校对展厅导览图',[],projectId);
      const {taskId:keep}=await api.createTaskWithAttachments('核对参展名单',[],projectId);
      await createScheduleTodo('沟通布展方案',today,'10:00','Asia/Shanghai','first');
      await createScheduleTodo('沟通布展方案',today,'16:00','Asia/Shanghai','second');
      const at=new Date().toISOString();
      const text='确认场地预算';
      await mutateKnowledge(library=>{
        library.notes.push({id:'source',title:'会前记录',body:text,createdAt:at,updatedAt:at,revision:1,history:[],attachments:[],
          todos:[{id:'cost',text,dueAt:at,lineIndex:0,createdAt:at}],
          expansions:[{id:'answer',question:'展柜数量是多少',answer:'五个',at,askedAt:at,discussionProjectId:projectId,quote:text}]});
      });
      const linked=await api.createTaskWithAttachments(text,[],projectId,{key:noteTaskKey('source',0,text),title:'会前记录',sourceDueAt:at,
        noteSource:{noteId:'source',todoId:'cost',lineIndex:0}});
      if (!linked.ok) throw Error(linked.message);
      await api.mutateRuntimeProject(projectId,project=>project.plans.push({id:'meeting',title:'布展协调会',kind:'fixed',date:today,start:'14:00',minutes:30,actual:[]}));
      await api.createProject({name:'春日摄影集'});
      return {projectId, taskId, keep, linked:linked.taskId};
    });
    await page.reload();
    const task=byName('查看任务 校对展厅导览图');
    const project=byName('打开项目：春季画展');
    const schedule=byName('查看日程 沟通布展方案');
    await task.waitFor();
    assert.equal(await schedule.count(),2);
    await shot('home');
    await hold(task,24);
    assert.equal(await trash.count(),0);
    assert.equal(await page.locator('dialog[open]').count(),0);
    // If input is ahead of a delayed timer, the pointer's timestamps still
    // identify a long press. Releasing it must not open the detail dialog.
    await page.evaluate(()=>{
      const timeout=window.setTimeout;
      window.setTimeout=(fn,delay,...args)=>timeout(fn,delay===480?4000:delay,...args);
      window.restoreTimers=()=>{window.setTimeout=timeout};
    });
    await hold(task);
    await page.evaluate(()=>window.restoreTimers());
    await page.keyboard.press('Escape');
    await trash.waitFor({state:'detached'});
    await task.hover();
    await page.mouse.down();
    await task.evaluate(el=>el.closest('section').dispatchEvent(new Event('scroll')));
    await page.waitForTimeout(530);
    await page.mouse.up();
    assert.equal(await trash.count(),0);
    assert.equal(await page.locator('dialog[open]').count(),0);
    await task.click();
    await page.locator('dialog[open]').first().waitFor();
    await page.keyboard.press('Escape');
    await page.locator('dialog[open]').first().waitFor({state:'hidden'});
    await hold(task);
    await page.waitForTimeout(270);
    await shot('task-hold');
    await byName('删除任务 校对展厅导览图').click();
    await page.waitForTimeout(720);
    await shot('task-open');
    await byName('取消删除').click();
    await trash.waitFor({state:'detached'});
    assert.equal(await task.count(),1);
    assert.equal(await task.evaluate(el=>el===document.activeElement),true);
    await hold(project);
    await page.waitForTimeout(240);
    await shot('project-hold');
    await byName('删除项目 春季画展').click();
    await page.getByRole('alert').filter({hasText:'请在更新后的桌面版中删除项目'}).waitFor();
    assert(await byName('确认删除').isDisabled(),'a browser cannot archive a project instead of erasing it');
    assert.equal(await project.count(),1);
    await page.keyboard.press('Escape');
    await trash.waitFor({state:'detached'});
    assert.equal(await project.evaluate(el=>el===document.activeElement),true);
    await hold(schedule.first());
    await page.mouse.click(2,2);
    await trash.waitFor({state:'detached'});
    await schedule.first().press('Delete');
    await trash.waitFor();
    await page.keyboard.press('Enter');
    await byName('确认删除').waitFor();
    await page.waitForTimeout(675);
    await shot('agenda-open');
    await page.keyboard.press('Tab');
    assert(await byName('确认删除').evaluate(el=>el===document.activeElement));
    await page.keyboard.press('Enter');
    await done.waitFor();
    await trash.waitFor({state:'detached'});
    assert.equal(await schedule.count(),1);
    await task.press('Delete');
    await byName('删除任务 校对展厅导览图').click();
    await page.evaluate(async()=>{
      const {localDataSource:api}=await import('/src/data/repository.ts');
      const commit=api.deleteTask.bind(api);
      window.deleteCalls=0;
      api.deleteTask=async (...args)=>{
        if (++window.deleteCalls===1) return {ok:false,message:'测试写入冲突'};
        return commit(...args);
      };
    });
    await byName('确认删除').click();
    await page.getByRole('alert').filter({hasText:'测试写入冲突'}).waitFor();
    assert.equal(await task.count(),1);
    assert.equal(await done.count(),0);
    await byName('删除任务 校对展厅导览图').click();
    const point=await byName('确认删除').boundingBox();
    await byName('确认删除').evaluate(button=>{button.click();button.click();});
    await done.waitFor();
    await page.mouse.click(point.x+point.width/2,point.y+point.height/2);
    assert.equal(await page.locator('dialog[open]').count(),0,'a repeated tap must not open the row underneath');
    await trash.waitFor({state:'detached'});
    assert.equal(await page.evaluate(()=>window.deleteCalls),2);
    assert.equal(await task.count(),0);
    await remove(byName('查看日程 确认场地预算'));
    assert.equal(await byName('查看任务 确认场地预算').count(),0);
    await remove(byName('查看任务 布展协调会'));
    assert.equal(await byName('查看日程 布展协调会').count(),0);
    await remove(byName('查看提问 展柜数量是多少'));
    await page.reload();
    await byName('查看任务 核对参展名单').waitFor();
    const state=await page.evaluate(async({projectId,taskId,keep,linked})=>{
      const {localDataSource:api}=await import('/src/data/repository.ts');
      const {readKnowledge}=await import('/src/data/knowledgeStore.ts');
      const p=(await api.listProjects()).find(p=>p.project.id===projectId);
      const {notes}=await readKnowledge();
      const n=notes.find(n=>n.id==='source');
      return {kept:!!p.tasks[keep],gone:!p.tasks[taskId]&&!p.tasks[linked],plans:p.plans.filter(s=>!s.cancelled&&(s.id==='meeting'||s.taskId===linked)).length,
        todos:notes.flatMap(n=>n.todos?.map(t=>t.id)??[]),body:n.body,questions:n.expansions.length,trash:n.removedFollowUps?.length};
    },ids);
    assert.deepEqual(state,{kept:true,gone:true,plans:0,todos:['second'],body:'确认场地预算',questions:0,trash:1});
    await byName('展开任务管理').click();
    await byName('收起任务管理').waitFor();
    const keep=byName('查看任务 核对参展名单');
    await keep.waitFor();
    await hold(keep);
    await page.keyboard.press('Escape');
    await trash.waitFor({state:'detached'});
    assert.equal(await byName('收起任务管理').count(),1,'Escape must not close the task panel');
    await byName('收起任务管理').click();
    await page.emulateMedia({reducedMotion:'reduce'});
    for (const width of [1024,768,390,320]) {
      await page.setViewportSize({width,height:830});
      const row=schedule.first();
      await row.scrollIntoViewIfNeeded();
      const {x,y,width:w,height:h}=await row.boundingBox();
      const input=await page.context().newCDPSession(page);
      await input.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:x+w/2,y:y+h/2}]});
      await page.waitForTimeout(570);
      await input.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
      await input.detach();
      await trash.waitFor();
      await trash.locator('button').first().tap();
      await byName('确认删除').waitFor();
      const box=await trash.boundingBox();
      assert(box.x>=0 && box.x+box.width<=width+1,'actions remain visible at '+width);
      await shot('touch-'+width);
      await byName('取消删除').tap();
      await trash.waitFor({state:'detached'});
    }
    assert.deepEqual(errors,[]);
    console.log('Home deletion passed: pointer, touch, keyboard, cancel, duplicate titles, agenda, linked and standalone tasks, questions, reload.');
  } catch (error) {
    await shot('failure');
    console.log(errors,await page.locator('body').innerText().then(t=>t.slice(0,750)));
    throw error;
  }
});
