import assert from 'node:assert/strict';

const {chromium} = await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const origin = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const browser = await chromium.launch({channel:'chrome', headless:true});
const errors = [];
const button = (scope, name) => scope.getByRole('button', {name, exact:typeof name === 'string'});

async function monitor(multiple) {
  const page = await browser.newPage({viewport:{width:1320,height:840}, locale:'zh-CN'});
  page.setDefaultNavigationTimeout(60000);
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(origin);
  const nav = page.getByRole('navigation', {name:'主导航'});
  await nav.waitFor({timeout:60000});
  await page.evaluate(async multiple => {
    if (window.quandeckDesktop) throw Error('Use an isolated browser profile');
    const {createOverviewFixtures} = await import('/tests/overview-tree.fixture.ts');
    const {persistProjectLibrary} = await import('/src/data/projectStorage.ts');
    const projects = createOverviewFixtures();
    const {agents, defaultAgent, orchestrations, project, tasks} = projects[0];
    const {items, executors} = orchestrations['shared-root'];
    items.hotels.status = 'not_started';
    delete items.hotels.waiting;
    if (multiple) {
      executors.claude = {id:'claude',label:'Claude Code',agentId:'claude',parentExecutorId:null};
      Object.assign(items.assemble, {status:'queued',executorId:'claude',dependsOnTaskIds:[]});
      tasks.packing.due = {date:'2020-01-01'};
    }
    persistProjectLibrary({schema:1, activeProjectId:project.id, agents, defaultAgent,
      projects:Object.fromEntries(projects.map(p=>[p.project.id,p]))});
  }, multiple);
  await page.reload();
  await nav.waitFor({timeout:60000});
  await button(page, '展开导航').click();
  await button(page.getByRole('dialog',{name:'工作台导航'}), '帮你盯').click();
  const queue = page.getByRole('complementary',{name:'执行动态'});
  await queue.waitFor();
  return {page, queue};
}

try {
  const {page, queue} = await monitor(false);
  const progress = button(queue, /查看进度依据/);
  assert.equal(await progress.count(), 2);
  assert.equal(await button(queue, /筛选/).count(), 0);
  await progress.first().click();
  await button(queue, '查看任务').click();
  await page.getByRole('dialog').getByText('路线与交通',{exact:true}).first().waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({state:'detached'});
  await queue.waitFor();
  await page.setViewportSize({width:320,height:760});
  assert(await queue.evaluate(el=>el.scrollWidth <= el.clientWidth + 1));
  await page.setViewportSize({width:1320,height:840});
  await page.evaluate(()=>window.dispatchEvent(new Event('quandeck:show-journal')));
  const journal = page.getByRole('main',{name:'项目任务'});
  const subtask = journal.getByRole('button').and(journal.getByTitle('路线与交通',{exact:true}));
  if (!await subtask.isVisible()) await journal.locator('details.qd-task-secondary > summary').first().click();
  await subtask.click();
  await button(page, '返回上一页').click();
  await journal.waitFor();
  await button(page, '返回提醒').click();
  await queue.waitFor();
  await page.close();
  console.log('PASS single executor, narrow queue, progress, task details and return to project tasks and reminders');

  const {page: reminders, queue: mixed} = await monitor(true);
  const queued = mixed.getByText('汇总为图文旅行攻略');
  const running = mixed.getByText('路线与交通',{exact:true});
  await queued.waitFor();
  assert.equal(await button(mixed, /筛选/).count(), 2);
  await button(mixed, /筛选 Claude/).click();
  await running.waitFor({state:'hidden'});
  await queued.waitFor();
  await button(mixed, '查看全部执行者').click();
  await running.waitFor();
  await reminders.getByText('提醒选项',{exact:true}).click();
  await button(reminders, '明天提醒').click();
  await reminders.getByText('现在没有需要你处理的事。').waitFor();
  await reminders.getByText(/已处理的提醒（1 项）/).click();
  await button(reminders, '恢复').click();
  await reminders.getByText('提醒选项',{exact:true}).waitFor();
  await running.waitFor();
  await queued.waitFor();
  assert.deepEqual(errors, []);
  console.log('PASS queue filters, postpone and restore a reminder without changing tasks');
} finally {
  await browser.close();
}
