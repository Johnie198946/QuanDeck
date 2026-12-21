import assert from 'node:assert/strict';
const {chromium} = await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({headless:true, channel:'chrome'});
try {
  const page = await browser.newPage({timezoneId:'Asia/Shanghai', locale:'zh-CN', viewport:{width:1009,height:866}});
  const errors = [];
  page.on('pageerror',error => errors.push(error.message));
  page.setDefaultTimeout(8000);
  await page.clock.setFixedTime(new Date('2026-12-01T08:00:00+08:00'));
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4321');
  const schedule = page.getByRole('region',{name:'日程',exact:true});
  const title = name => schedule.getByRole('button',{name:'查看日程 '+name,exact:true});
  const detail = name => page.getByRole('dialog',{name,exact:true});
  async function edit(name) {
    if (!(await detail(name).isVisible())) await title(name).click();
    await detail(name).getByRole('button',{name:'编辑日程「'+name+'」',exact:true}).click();
  }
  const choose = day => schedule.getByRole('group',{name:'选择日程日期'}).getByRole('button',{name:new RegExp('^'+day)});
  const editor = page.getByRole('dialog',{name:'编辑日程',exact:true});

  await schedule.waitFor();
  const composer = page.getByRole('dialog',{name:'新建待办',exact:true});
  const add = schedule.getByRole('button',{name:'添加日程',exact:true});
  await add.click();
  await composer.getByRole('button',{name:'选择待办日期，2026-12-01',exact:true}).waitFor();
  await composer.getByRole('button',{name:'选择待办时间，08:00',exact:true}).waitFor();
  await composer.getByRole('button',{name:'取消',exact:true}).click();

  await choose('2026-12-02').click();
  await page.clock.setFixedTime(new Date('2026-12-01T08:27:00+08:00'));
  await add.click();
  await composer.getByRole('button',{name:'选择待办日期，2026-12-02',exact:true}).waitFor();
  await composer.getByRole('button',{name:'选择待办时间，08:27',exact:true}).click();
  await page.getByRole('dialog',{name:'选择时间'}).getByRole('button',{name:'清除时间'}).click();
  await composer.getByRole('button',{name:'选择待办时间，全天',exact:true}).waitFor();
  await composer.getByRole('button',{name:'取消',exact:true}).click();
  await choose('2026-12-01').click();

  const {noteId,projectId,planId} = await page.evaluate(async () => {
    const {createScheduleTodo,readKnowledge} = await import('/src/data/knowledgeStore.ts');
    const {localDataSource:api} = await import('/src/data/repository.ts');
    await createScheduleTodo('一、项目背景','2026-12-02','07:56','Asia/Shanghai');
    const note = (await readKnowledge()).notes[0];
    const {projectId} = await api.createProject({name:'日程编辑项目',timeZone:'Asia/Shanghai'});
    const blockId = await api.addBlock('task','设计讨论');
    const taskId = (await api.load()).journal.blocks.find(block=>block.id===blockId).taskId;
    await api.addPlan({taskId,title:'设计讨论',date:'2026-12-02',start:'14:00',minutes:45,kind:'fixed'},projectId);
    const snapshot = (await api.listProjects()).find(row=>row.project.id===projectId);
    return {noteId:note.id,projectId,planId:snapshot.plans[0].id};
  });
  await page.reload();
  await schedule.getByRole('button',{name:/^2026-12-02，有日程/}).waitFor();
  assert.equal(await schedule.getByText('下一项待办',{exact:true}).count(),0);
  assert.equal(await schedule.getByText('这一天还没有日程',{exact:true}).count(),0);
  assert.equal(await title('一、项目背景').count(),0);
  await choose('2026-12-02').click();

  await edit('一、项目背景');
  assert.equal(await editor.getByLabel('日程标题').inputValue(),'一、项目背景');
  await editor.getByRole('button',{name:'选择待办时间，07:56',exact:true}).waitFor();
  await editor.getByLabel('日程标题').fill('整理背景材料');
  await editor.getByRole('button',{name:/选择待办日期/}).click();
  const calendar = page.getByRole('dialog',{name:/选择日期/});
  await calendar.getByRole('button',{name:'2026-12-03',exact:true}).click();
  await calendar.getByRole('button',{name:'确定'}).click();
  await editor.getByRole('button',{name:/选择待办时间/}).click();
  const clock = page.getByRole('dialog',{name:'选择时间'});
  await clock.getByRole('spinbutton',{name:'小时'}).fill('09');
  await clock.getByRole('spinbutton',{name:'分钟'}).fill('25');
  await clock.getByRole('button',{name:'确定'}).click();
  await editor.getByRole('button',{name:'保存',exact:true}).click();
  await editor.waitFor({state:'hidden'});
  if (await detail('整理背景材料').isVisible()) await detail('整理背景材料').getByRole('button',{name:'关闭详情'}).click();
  await title('整理背景材料').waitFor();
  assert.equal(await choose('2026-12-03').getAttribute('aria-pressed'),'true');
  await page.reload();
  await choose('2026-12-03').click();
  await title('整理背景材料').click();
  const noteRow = detail('整理背景材料');
  assert.equal(await noteRow.locator('.qh-entry-time time').innerText(),'09:25');
  const source = noteRow.locator('details').filter({has:page.locator('summary').filter({hasText:'来自'})});
  await source.locator('summary').click();
  await source.getByText('一、项目背景',{exact:true}).waitFor();
  assert.equal(await page.getByRole('textbox',{name:'笔记正文'}).count(),0);
  await noteRow.getByRole('button',{name:'关闭详情'}).click();
  const note = await page.evaluate(async id => (await (await import('/src/data/knowledgeStore.ts')).readKnowledge()).notes.find(note=>note.id===id),noteId);
  assert(note.body.includes('一、项目背景'));
  assert.equal(note.todos[0].dueAt,'2026-12-03T01:25:00.000Z');

  await choose('2026-12-02').click();
  await edit('设计讨论');
  assert.equal(await editor.getByRole('group',{name:'所属项目'}).innerText(),'日程编辑项目 / 设计讨论');
  assert.equal(await editor.getByLabel('待办所属项目').count(),0);
  await editor.getByLabel('日程标题').fill('不会保存');
  await editor.getByRole('button',{name:'取消'}).click();
  await edit('设计讨论');
  await editor.getByLabel('日程标题').fill('复盘设计方案');
  await editor.getByRole('button',{name:'保存',exact:true}).click();
  await editor.waitFor({state:'hidden'});
  await page.reload();
  await choose('2026-12-02').click();
  await title('复盘设计方案').waitFor();
  const plan = await page.evaluate(async ({projectId,planId}) => {
    const {localDataSource:api} = await import('/src/data/repository.ts');
    return (await api.listProjects()).find(row=>row.project.id===projectId).plans.find(plan=>plan.id===planId);
  },{projectId,planId});
  assert.deepEqual([plan.start,plan.minutes,plan.scheduleTitle],['14:00',45,'复盘设计方案']);
  assert.deepEqual(errors,[]);
  console.log('Agenda UI verified: empty day, note title/date/time, source, cancel, project plan, reload.');
} finally {
  await browser.close();
}
