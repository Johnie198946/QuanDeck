import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';

import {withBrowser} from './fixtures/isolated-chromium.mjs';
const output = process.env.QUANDECK_UI_OUTPUT;
await withBrowser(async newPage=>{
  const page = await newPage({viewport:{width:1440,height:900},locale:'zh-CN', timezoneId:'Asia/Shanghai',hasTouch:true});
  const errors = [];
  // Vite can append an HMR timestamp. Reuse the module actually subscribed by the UI.
  let repository;
  page.on('response', response => {
    if (new URL(response.url()).pathname === '/src/data/repository.ts') repository = response.url();
  });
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
  async function hold(card) {
    await card.hover({trial:true});
    await card.scrollIntoViewIfNeeded();
    const {x,y,width,height}=await card.boundingBox();
    await page.mouse.move(x+width/2,y+height/2);
    await page.mouse.down();
    await page.waitForTimeout(575);
    await page.mouse.up();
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

  const field = page.locator('input[aria-label="搜索项目、笔记、任务或成果"]');
  const results = page.locator('.qd-knowledge-hits');
  const calendar = page.locator('dialog.qtimeboard');
  const boardViews = [['任务看板','.qhb-lanes'],['任务列表','[aria-label="全部工作"]'],['甘特图','.qhg-task']];
  const home = async () => {
    await page.locator('[data-activity-control="nav.home"]').click();
    await page.locator('.qh-project-notes').waitFor();
  };
  async function search(term,present) {
    if (!await field.isVisible()) {
      await page.mouse.click(68,490);
      await page.keyboard.press('Control+k');
    }
    await field.fill(term);
    await field.press('Enter');
    if (present) await results.locator('.qd-knowledge-hit').filter({hasText:term}).first().waitFor();
    else await results.locator('.qd-knowledge-empty').waitFor();
    assert.equal(await results.locator('.qd-knowledge-hit').count()>0,present,term);
  }
  const gone = /编写乐谱目录|樟木文档审查|退休纪念册会议|样本批次复核|现场预约复核|用户删除任务/;
  const check = async container => {
    const text=await container.innerText();
    assert.doesNotMatch(text,gone);
  };
  async function inspect() {
    await search('紫檀木雕交接',true);
    await search('编写乐谱目录',false);
    await search('春雨布置会场',true);
    await search('樟木文档审查',false);
    await home();
    await byName('日程日历').click();
    for (const mode of ['日视图','周视图']) {
      await byName(mode).click();
      await calendar.getByText('紫檀木雕交接',{exact:true}).first().waitFor();
      await check(calendar);
    }
    await byName('关闭日历').click();
    await byName('展开任务管理').click();
    for (const [mode,selector] of boardViews) {
      await byName(mode).click();
      const panel=page.locator(selector).filter({hasText:'春雨布置会场'}).first();
      await panel.waitFor();
      await check(page.locator('body'));
      assert.equal(await page.locator(selector).filter({hasText:gone}).count(),0);
      if (mode === '任务看板') {
        const query=page.getByLabel('搜索看板',{exact:true});
        await query.fill('樟木文档审查');
        await page.getByText('没有找到符合条件的任务',{exact:true}).waitFor();
        await query.fill('');
        await panel.waitFor();
        const picker=page.getByLabel('看板项目',{exact:true});
        await picker.selectOption({label:'春季画展'});
        await panel.waitFor();
        await check(page.locator('.qhb-lanes'));
        await picker.selectOption('');
      } else if (mode === '甘特图') {
        for (const scale of ['日视图','一周','六周']) {
          await page.getByRole('group',{name:'时间轴范围'}).getByRole('button',{name:scale,exact:true}).click();
          await page.locator('.qhg-task').filter({hasText:'紫檀木雕交接'}).first().waitFor();
          await check(page.locator('.qhg'));
        }
        await page.getByLabel('甘特图完成状态').selectOption('done');
        await check(page.locator('.qhg'));
        await page.getByLabel('甘特图完成状态').selectOption('all');
      }
    }
    await byName('收起任务管理').click();
    await byName('全部项目').click();
    await byName('打开项目：春季画展').click();
    // The retained home view can contain a hidden copy of this task.
    await page.getByRole('main',{name:'项目空间',exact:true})
      .getByText('春雨布置会场',{exact:true}).first().waitFor();
    await check(page.locator('body'));
    const views=page.getByRole('navigation',{name:'项目空间页面'});
    for (const mode of ['任务','日程','看板','时间线','资料与成果','概览']) {
      const view=views.getByRole('button',{name:mode,exact:true});
      await view.click();
      await views.locator('[aria-current="page"]').filter({hasText:mode}).waitFor();
      await page.getByText('正在打开项目',{exact:true}).waitFor({state:'hidden'});
      await check(page.locator('body'));
    }
    await byName('返回上一页').click();
    await home();
  }

try {
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173');
  await page.locator('.qh-project-notes').waitFor();
  assert(repository);
  const ids=await page.evaluate(async url=>{
    const {localDataSource:api}=await import(url);
    const {createScheduleTodo}=await import('/src/data/knowledgeStore.ts');
    if(window.quandeckDesktop || (await api.listProjects()).length) throw Error('Use a fresh browser profile');
    const {projectId} = await api.createProject({name:'春季画展'});
    const date=(await api.load()).date;
    await createScheduleTodo('编写乐谱目录',date,'09:30','Asia/Shanghai','first');
    await createScheduleTodo('紫檀木雕交接',date,'17:00','Asia/Shanghai','keep');
    const {noteId}=await createScheduleTodo('现场预约复核',date,'15:00','Asia/Shanghai','live');
    await api.createTaskWithAttachments('樟木文档审查',[],projectId);
    await api.createTaskWithAttachments('春雨布置会场',[],projectId);
    const {taskId}=await api.createTaskWithAttachments('样本批次复核',[],projectId);
    api.mutateRuntimeProject(projectId,project=>project.plans.push({title:'退休纪念册会议',id:'actual',kind:'fixed',date,start:'13:10',minutes:20,actual:[['13:10','13:25']]}));
    return {projectId,taskId,noteId};
  },repository);
  await page.reload();
  await byName('查看任务 樟木文档审查').waitFor();
  await byName('展开任务管理').click();
  for (const [mode,selector] of boardViews) {
    await byName(mode).click();
    await page.locator(selector).filter({hasText:'樟木文档审查'}).first().waitFor();
  }
  await byName('收起任务管理').click();
  await search('编写乐谱目录',true);
  await search('樟木文档审查',true);
  await search('样本批次复核',true);
  // Same invalidation path as a second window. An already open result must disappear.
  await page.evaluate(async({projectId,taskId,url})=>{
    const {localDataSource:api}=await import(url);
    const result = await api.deleteTask(taskId,projectId);
    if(!result.ok) throw Error(result.message);
  },{...ids,url:repository});
  await results.locator('.qd-knowledge-empty').waitFor();
  await home();
  await byName('日程日历').click();
  await calendar.getByText('退休纪念册会议',{exact:true}).first().waitFor();
  const live=calendar.getByText('现场预约复核',{exact:true}).first();
  await live.waitFor();
  await page.evaluate(async id=>{
    const {removeNoteTodo}=await import('/src/data/knowledgeStore.ts');
    await removeNoteTodo(id,'live');
  },ids.noteId);
  await live.waitFor({state:'detached'});
  await byName('关闭日历').click();
  await remove(byName('查看日程 编写乐谱目录'));
  await remove(byName('查看任务 樟木文档审查'));
  await remove(byName('查看日程 退休纪念册会议'));
  await inspect();
  await page.reload();
  await page.locator('.qh-project-notes').waitFor();
  await inspect();
  assert.deepEqual(errors,[]);
  console.log('Live and reloaded deletion passed in search, calendar (day/week), board, list, Gantt, project progress, follow-up, activity, resources and plan.');
} catch(error) {
  await shot('cross-page-failure');
  console.log(errors,(await page.locator('body').innerText()).slice(-550));
  throw error;
}
});
