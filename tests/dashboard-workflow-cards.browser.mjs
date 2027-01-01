import {openIdeaDirectory} from './fixtures/workspace-ready.mjs';
import assert from 'node:assert/strict';

import {withBrowser} from './fixtures/isolated-chromium.mjs';
const url = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4376';
await withBrowser(async newPage=>{
  const page = await newPage({viewport:{width:1009,height:866},timezoneId:'Asia/Shanghai'});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(8000);
  await page.goto(url);
  const nav = page.getByRole('navigation',{name:'主导航'});
  await nav.getByRole('button',{name:'首页',exact:true}).waitFor();
  await page.evaluate(async () => {
    const {mutateKnowledge} = await import('/src/data/knowledgeStore.ts');
    const {localDataSource:api} = await import('/src/data/repository.ts');
    const {createMethodBoard} = await import('/src/data/methodBoards.ts');
    const {emptyInspirationBoard} = await import('/src/data/inspirationCanvas.ts');
    if (window.quandeckDesktop) throw Error('Desktop user data must not be used in browser tests');
    // Note todos populate the agenda. The task panel reads project tasks.
    const project=await api.createProject({name:'工作流检查',timeZone:'Asia/Shanghai'});
    if(!project.ok)throw Error(project.message);
    for(let i=0;i<24;i++){
      const result=await api.createTaskWithAttachments('项目工作 '+i,[],project.projectId);
      if(!result.ok)throw Error(result.message);
    }
    const now = new Date().toISOString();
    await mutateKnowledge(lib => {
      const todos = Array.from({length:32},(_,i)=>({id:'todo-'+i,lineIndex:i,text:'测试待办 '+i,createdAt:now,dueAt:now}));
      lib.notes.push({id:'test-note',title:'测试笔记',body:todos.map(t=>t.text).join('\n'),todos,revision:1,createdAt:now,updatedAt:now,attachments:[],expansions:[],history:[]});
      const id = createMethodBoard(lib,'测试工作流');
      lib.taskWorkflowLinks = {linked:{kind:'board',id},keep:{kind:'builtin',id:'japan-travel'}};
      lib.methodTemplates = [{id:'roster',title:'校验模板',createdAt:now,summary:'核对步骤',board:emptyInspirationBoard()}];
    });
  });
  await page.getByRole('button',{name:'查看日程 测试待办 31',exact:true}).waitFor();
  assert.equal(await page.locator('.qd-product-navigation').getByRole('button',{name:/帮你盯|帮你找/}).count(),0);
  assert.equal(await page.locator('.qhb-brief').count(),0);
  const panels = [
    ['#home-schedule-content .qh-agenda-records','.qr-agenda .qh-home-heading-row','.qr-agenda .qh-home-view-switch','日程'],
    ['#home-projects-content','.qh-panel-projects .qh-home-heading-row','.qh-panel-projects .qh-toolbar-modes','任务管理'],
  ];
  async function scrollAndCheck(scroller,heading,views) {
    const before = await Promise.all([heading.boundingBox(),views.boundingBox()]);
    const offset = await scroller.evaluate(el => {
      el.scrollTop = el.scrollHeight;
      return {scroll:el.scrollTop,body:document.scrollingElement.scrollTop};
    });
    assert.ok(offset.scroll > 100,await scroller.getAttribute('class')+' scrolls independently');
    assert.equal(offset.body,0);
    assert.deepEqual(await Promise.all([heading.boundingBox(),views.boundingBox()]),before);
  }
  for (const [scroll,head,tabs,label] of panels) {
    await scrollAndCheck(page.locator(scroll),page.locator(head),page.locator(tabs));
    await page.getByRole('button',{name:'展开'+label,exact:true}).click();
    await page.waitForTimeout(750);
    const expanded=label==='日程'?'#home-schedule-content':scroll;
    await scrollAndCheck(page.locator(expanded),page.locator(head),page.locator(tabs));
    await page.getByRole('button',{name:'收起'+label,exact:true}).click();
    await page.waitForTimeout(400);
  }
  await openIdeaDirectory(page);
  const open = page.getByRole('button',{name:'打开画布：测试工作流',exact:true});
  const boardRemove = page.getByLabel('删除画布「测试工作流」',{exact:true});
  const removalState = () => boardRemove.evaluate(button => {
    const style = getComputedStyle(button);
    return [style.opacity, style.pointerEvents];
  });
  await nav.getByRole('button',{name:'首页',exact:true}).hover();
  assert.deepEqual(await removalState(),['0','none']);
  await open.hover();
  assert.deepEqual(await removalState(),['1','auto']);
  await boardRemove.click();
  let dialog = page.getByRole('dialog',{name:'删除画布',exact:true});
  await dialog.getByText(/解除 1 项任务/).waitFor();
  await dialog.getByRole('button',{name:'取消'}).click();
  await open.waitFor();
  await open.hover();
  await boardRemove.click();
  await dialog.getByRole('button',{name:'删除',exact:true}).click();
  await open.waitFor({state:'detached'});
  await page.getByRole('button',{name:'查看模板：校验模板',exact:true}).focus();
  await page.keyboard.press('Tab');
  const removeTemplate = page.getByRole('button',{name:'删除模板「校验模板」',exact:true});
  assert.ok(await removeTemplate.evaluate(el => document.activeElement===el));
  await page.keyboard.press('Enter');
  await page.getByRole('dialog',{name:'删除模板',exact:true}).getByRole('button',{name:'删除',exact:true}).click();
  await page.getByRole('button',{name:'查看模板：校验模板',exact:true}).waitFor({state:'detached'});
  const travel = page.getByRole('button',{name:'使用模板：日本行前规划'});
  await travel.hover();
  await page.getByRole('button',{name:'移除模板卡片「日本行前规划」'}).click();
  await page.getByRole('dialog',{name:'移除模板卡片'}).getByRole('button',{name:'移除',exact:true}).click();
  await travel.waitFor({state:'detached'});
  await page.reload();
  await openIdeaDirectory(page);
  await page.getByRole('region',{name:'画布与方法模板'}).waitFor();
  assert.equal(await page.locator('.qi-flow-card').count(),0);
  const links = await page.evaluate(async () => (await (await import('/src/data/knowledgeStore.ts')).readKnowledge()).taskWorkflowLinks);
  assert.deepEqual(links,{keep:{kind:'builtin',id:'japan-travel'}});
  await page.getByRole('button',{name:'查看全部模板'}).click();
  await page.getByRole('button',{name:'新建日本行前规划画布'}).waitFor();

  const touch = await newPage({hasTouch:true,isMobile:true,viewport:{width:412,height:820}});
  await touch.goto(url);
  await touch.getByRole('button',{name:'展开导航',exact:true}).tap();
  await touch.getByRole('dialog',{name:'工作台导航'}).getByRole('button',{name:'帮你想'}).tap();
  await touch.getByRole('button',{name:'移除模板卡片「日本行前规划」'}).tap();
  await touch.getByRole('dialog',{name:'移除模板卡片'}).waitFor();
  assert.deepEqual(errors,[]);
  console.log('PASS: fixed panel headers while scrolling, split/expand, hidden sidebar shortcuts, hover, keyboard and touch deletion, linked task cleanup, built-in/template/board persistence');
});
