import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const origin = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4385';
const out = process.env.QUANDECK_UI_OUTPUT || 'output/home-todos';
await mkdir(out, { recursive: true });
await withIsolatedPage({ viewport: { width: 1440, height: 930 }, timezoneId: 'Asia/Shanghai', locale: 'zh-CN' }, async page=>{
const errors = [];
let repositoryUrl;
page.on('request', request=>{
  if (/(?:\/src\/data\/repository\.ts|\/assets\/repository-[^/]+\.js)$/.test(new URL(request.url()).pathname)) repositoryUrl=request.url();
});
page.on('pageerror', error => errors.push(error.message));
await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
page.setDefaultTimeout(8_000);
const nav = name => page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name, exact: true });
const body = page.getByRole('textbox', { name: '笔记正文' });
const title = page.getByRole('textbox', { name: '笔记标题' });
const add = page.getByRole('button', { name: /^to do · 设为待办 · 第 / });
const send = page.getByRole('button', { name: '发送选段到项目', exact: true });
const schedule = page.getByRole('region', { name: '日程', exact: true });
const noteName = '旅行准备';
const midnightTodo = '今天24:00前提交车站示意图';
const lines = ['今天下班前核对京都路线', '下午四点前联系大阪民宿', '整理两人的行李清单', '明天上午九点取车', midnightTodo];
const notes = () => page.evaluate(() => JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes);
const agendaDetail = text => page.getByRole('dialog', {name:text,exact:true});
const checkboxAtHome = text => agendaDetail(text).getByRole('checkbox', { name: new RegExp(text) });
const records = schedule.getByRole('list',{name:'日程事项',exact:true});
const personal = records.locator(':scope > li[data-agenda-key^="note:"]');
const delegated = records.locator(':scope > li[data-agenda-key^="plan:"]');
const homeLine = text => personal.getByRole('button', { name: '查看日程 '+text, exact: true });
async function completeAtHome(text) {
  if (!await agendaDetail(text).isVisible()) await homeLine(text).click();
  const linked=agendaDetail(text).getByRole('button',{name:'完成任务 · '+text});
  if(!await checkboxAtHome(text).count()){
    await agendaDetail(text).locator('summary[aria-label=更多日程操作]').click();
    await linked.click();
    const dialog=page.locator('dialog.qd-task-disposition:modal');
    await dialog.getByLabel(/完成说明/).fill('民宿已确认入住安排');
    await dialog.getByRole('button',{name:'确认完成'}).click();
    await dialog.waitFor({state:'hidden'});
    return;
  }
  await checkboxAtHome(text).click();
  const result = page.getByRole('dialog',{name:/^(记录结果|编辑结果)$/});
  await result.getByLabel('结果说明').fill('民宿已确认入住安排');
  await result.getByRole('button',{name:'保存并完成日程'}).click();
  await result.waitFor({state:'hidden'});
}
async function selectLine(text) {
  await body.evaluate((editor, value) => {
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const start = node.data.indexOf(value);
      if (start < 0) continue;
      editor.focus();
      const range = document.createRange();
      range.setStart(node,start);
      range.setEnd(node,start+value.length);
      const selection = getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      document.dispatchEvent(new Event('selectionchange'));
      return;
    }
    throw Error('未找到笔记原文 ' + value);
  }, text);
}
try {
  await page.clock.setFixedTime(new Date('2026-11-26T09:05:00+08:00'));
  await page.goto(origin);
  await nav('帮你记').click();
  await page.getByRole('button', {name:'新建空白笔记',exact:true}).click();
  await title.fill(noteName);
  await body.focus();
  for (const [index, line] of [...lines, '查一下车站的行李寄存位置'].entries()) {
    if (index) await page.keyboard.press('Enter');
    await page.keyboard.insertText(line);
  }
  for (const line of lines) {
    await selectLine(line);
    await add.click();
    await page.waitForFunction(value => JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1') || '{}').notes?.some(n => n.todos?.some(t => t.text === value)), line);
  }
  const todos = (await notes()).find(n => n.title === noteName).todos;
  assert.deepEqual(todos.map(row => row.dueAt), [
    '2026-11-26T10:00:00.000Z', '2026-11-26T08:00:00.000Z', '2026-11-26T09:05:00.000Z', '2026-11-27T01:00:00.000Z', '2026-11-26T16:00:00.000Z',
  ]);
  await page.getByRole('button',{name:'截止 11-26 24:00，查看待办操作'}).waitFor();
  await page.getByRole('status').filter({hasText:'已加入日程 · 11月26日 24:00'}).waitFor();
  const pill = page.locator('.qd-note-time').filter({ hasText: '18:00' }).first();
  await page.mouse.move(0, 0);
  const before = await pill.boundingBox();
  await pill.hover(); await page.waitForTimeout(400);
  const after = await pill.boundingBox();
  assert(after.width > before.width + 12, '指向时间后展开月日');
  assert.match(await pill.textContent(), /11-26/);
  await selectLine('查一下车站的行李寄存位置');
  await add.waitFor();
  await page.screenshot({ path: path.join(out, 'note-line-actions.png'), animations: 'disabled' });
  await selectLine(lines[1]);
  await send.click();
  const modal = page.getByRole('dialog');
  await modal.getByLabel('新项目名称').fill('关西旅行');
  await modal.getByRole('button', { name: '仅保存任务', exact: true }).click();
  await page.locator('.qd-note-send-receipt').getByText('仅保存任务，尚未派发。').waitFor();
  assert.equal(await modal.count(),0);
  await selectLine(lines[1]);
  await send.click();
  await modal.getByRole('button', { name: '仅保存任务', exact: true }).click();
  await modal.waitFor({state:'hidden'});
  await page.getByRole('button',{name:'本篇任务 · 1'}).click();
  const sent=page.getByRole('region',{name:'本篇任务'}).getByRole('article');
  await sent.getByRole('button',{name:'打开任务继续反馈 · '+lines[1],exact:true}).click();
  await page.getByRole('dialog').first().waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '帮你管' }).waitFor();
  const storedProjects = await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('quandeck.projects.v1')).projects));
  const project = storedProjects.find(p => p.project.name === '关西旅行');
  assert.equal(Object.values(project.tasks).length, 1, '同一行重发没有生成重复任务');
  const task = Object.values(project.tasks)[0];
  assert.equal(task.title, lines[1]);
  assert.match(task.inputs[0].text, /旅行准备/);
  assert.deepEqual(task.sessionIds, [], '发送未立即启动 Agent');
  await nav('首页').click();
  await homeLine(lines[0]).waitFor();
  assert.equal(await delegated.count(),0,'仅保存的人工任务不会变成 AI 任务');
  assert.ok(repositoryUrl,'页面已加载自己的项目仓库');
  await page.evaluate(async ({taskId,projectId,url})=>{
    const {localDataSource}=await import(url);
    await localDataSource.switchProject(projectId);
    await localDataSource.setTaskOwner(taskId,'agent');
  },{taskId:task.id,projectId:project.project.id,url:repositoryUrl});
  await page.waitForFunction(()=>Object.values(JSON.parse(localStorage.getItem('quandeck.projects.v1')).projects).some(p=>Object.values(p.tasks).some(t=>t.owner==='agent')));
  assert.equal(await delegated.count(),0,'同一待办转交后仍然只有一个日程入口');
  await homeLine(lines[1]).waitFor();
  assert.equal(await personal.getByRole('button',{name:/^查看日程 /}).count(), 4);
  const buttons = await personal.allTextContents();
  assert.deepEqual(buttons.map(t => lines.find(v => t.includes(v))), [lines[1], lines[2], lines[0], midnightTodo], '按截止时间排序');
  const last = personal.filter({hasText:midnightTodo});
  assert.equal(await last.locator('time').innerText(),'24:00');
  await homeLine(midnightTodo).click();
  const card=page.getByRole('dialog',{name:midnightTodo});
  await card.getByText('24:00',{exact:true}).waitFor();
  await card.getByRole('button',{name:'关闭详情'}).click();
  assert.ok(await last.isVisible());

  const aiEntry=personal.filter({hasText:lines[1]});
  await aiEntry.getByRole('button').first().click();
  const aiRow=page.getByRole('dialog',{name:lines[1],exact:true});
  await aiRow.waitFor();
  assert(await records.isVisible());
  assert.doesNotMatch(await aiRow.innerText(),/至 24:00/);
  await aiRow.getByRole('button',{name:'写进展'}).click();
  await aiRow.locator('summary[aria-label=更多日程操作]').click();
  await aiRow.getByRole('button',{name:/^完成任务 · /}).waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await aiRow.locator('.qh-reading-tools').evaluate(el=>getComputedStyle(el).position),'static');
  await aiRow.getByRole('textbox',{name:'进展内容'}).fill('已记录车站联络方式。');
  await aiRow.getByRole('button',{name:'保存进展',exact:true}).click();
  await aiRow.getByText('已记录车站联络方式。',{exact:true}).waitFor();
  const noteBefore=await notes();
  assert.ok(!noteBefore.find(n=>n.title===noteName).todos[1].progress?.length,'进展由项目保存，不重复写入原文');
  assert.equal(await records.getByRole('heading').count(),0);
  assert.ok(await aiRow.isVisible());
  assert.ok(await last.isVisible());

  const sidebar = await nav('首页').boundingBox(), agenda = await schedule.boundingBox();
  assert(sidebar.x + sidebar.width <= agenda.x);
  await schedule.screenshot({ path: path.join(out, 'home-today.png'), animations: 'disabled' });
  await aiRow.getByRole('button',{name:'写进展'}).click();
  await aiRow.getByRole('textbox',{name:'进展内容'}).fill('请车站再核对一遍联络记录');
  await aiRow.getByRole('button',{name:'调整时间',exact:true}).click();
  await aiRow.getByLabel('调整后的截止时间').fill('2026-11-27T11:00');
  await aiRow.getByRole('button',{name:'保存进展并改期'}).click();
  await page.waitForFunction(()=>document.querySelector('button[aria-label^="2026-11-27"]')?.getAttribute('aria-pressed')==='true');
  assert.equal(await aiRow.locator('.qh-entry-time time').innerText(),'11:00');
  assert.equal((await notes()).find(n=>n.title===noteName).todos[1].dueAt,todos[1].dueAt);
  const stillSaved=await page.evaluate(id=>Object.values(JSON.parse(localStorage.getItem('quandeck.projects.v1')).projects)
    .flatMap(p=>Object.values(p.tasks)).find(t=>t.id===id),task.id);
  assert.deepEqual(stillSaved.sessionIds,[],'编辑 AI 日程不会触发一次新的执行');
  await aiRow.getByTitle('打开笔记「'+noteName+'」').click();
  await page.getByRole('button',{name:/11:00，查看待办操作/}).waitFor();
  await nav('首页').click();
  if(!await homeLine(lines[1]).isVisible())await schedule.getByRole('button',{name:/^2026-11-27/}).click();
  await homeLine(lines[1]).click();
  await aiRow.getByRole('button',{name:'写进展'}).click();
  await aiRow.getByRole('textbox',{name:'进展内容'}).fill('回到原定时间');
  await aiRow.getByRole('button',{name:'调整时间',exact:true}).click();
  await aiRow.getByLabel('调整后的截止时间').fill('2026-11-26T16:00');
  await aiRow.getByRole('button',{name:'保存进展并改期'}).click();
  await aiRow.locator('.qh-entry-time time').getByText('16:00',{exact:true}).or(aiRow.locator('.qh-entry-time time').filter({hasText:'16:00'})).first().waitFor();
  await completeAtHome(lines[1]);
  await aiRow.getByRole('button',{name:'重新打开 · '+lines[1]}).waitFor();
  await page.reload();
  await schedule.waitFor();
  await homeLine(lines[1]).click();
  await aiRow.getByRole('button',{name:'重新打开 · '+lines[1]}).waitFor();
  await aiRow.getByTitle('打开笔记「'+noteName+'」').click();
  const original = page.getByRole('checkbox', { name: '重新打开待办 · ' + lines[1] });
  await original.waitFor(); assert(await original.isChecked());
  await page.waitForFunction(() => document.activeElement?.hasAttribute('data-todo-id'));
  await original.click();
  await page.locator('dialog.qd-task-disposition:modal').getByRole('button',{name:'重新打开',exact:true}).click();
  await page.getByRole('checkbox', { name: '完成待办 · ' + lines[1] }).waitFor();
  await nav('首页').click();
  await homeLine(lines[1]).click();
  await aiRow.locator('summary[aria-label=更多日程操作]').waitFor();

  // Completing a todo leaves it on the schedule. Removing that state keeps the note text.
  await completeAtHome(lines[1]);
  await aiRow.getByTitle('打开笔记「'+noteName+'」').click();
  const originalBody = (await notes()).find(note => note.title === noteName).body;
  const remove = page.getByRole('button', { name: '取消待办', exact:true });
  const capsule = page.getByRole('button', { name: /16:00，查看待办操作/ });
  // Exercise viewport-edge placement with the real trigger and menu. Dock
  // just this row in each corner, leaving the popover's own styles untouched.
  await capsule.evaluate(button => { button.parentElement.dataset.testAnchor = 'true'; });
  for (const x of ['left', 'right']) {
    for (const y of ['top', 'bottom']) {
      const dock = await page.addStyleTag({content:`
        .qd-note-line-tools[data-test-anchor] { position:fixed!important; inset:auto!important;
          ${x}:3px!important; ${y}:3px!important; transform:none!important; z-index:999!important; }
        .qd-note-line-tools[data-test-anchor] > .qd-note-transient-tools {display:none;}
      `});
      await capsule.focus();
      await capsule.press('Enter');
      const panel = page.getByRole('group', {name:'待办操作'});
      await panel.waitFor();
      await page.waitForFunction(() => {
        const menu = document.querySelector('.qd-todo-options:popover-open');
        const box = menu.getBoundingClientRect();
        return box.width && box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight;
      },null,{timeout:1300}).catch(() => {throw Error('超出视口边界 ' + x + '/' + y);});
      await remove.hover();
      assert(await remove.evaluate(el => el.matches(':hover')), x+'/'+y);
      await page.keyboard.press('Escape');
      await panel.waitFor({state:'hidden'});
      await dock.evaluate(el=>el.remove());
    }
  }
  await capsule.evaluate(button => {delete button.parentElement.dataset.testAnchor;});
  await capsule.focus();
  await capsule.press('Enter');
  await remove.waitFor();
  await page.mouse.move(4, 4);
  assert(await remove.isVisible(), '打开后移开鼠标，仍能操作取消待办');
  await page.keyboard.press('Escape');
  await remove.waitFor({ state:'hidden' });
  assert(await capsule.evaluate(el => el === document.activeElement), 'Esc 后焦点回到时间');
  await capsule.click();
  await title.click();
  await remove.waitFor({ state:'hidden' });
  await capsule.click();
  await remove.waitFor();
  const panelBox = await page.getByRole('group', {name:'待办操作'}).boundingBox();
  const timeBox = await capsule.boundingBox();
  assert(Math.abs(panelBox.x - timeBox.x) <= 2 && Math.abs(panelBox.y - timeBox.y - timeBox.height) <= 8,
    '菜单应紧贴所选时间胶囊 ' + JSON.stringify({panelBox,timeBox}));
  await page.screenshot({ path:path.join(out, 'note-remove-todo.png'), animations:'disabled' });
  const removeBox = await remove.boundingBox();
  const x = removeBox.x + removeBox.width / 2, y = removeBox.y + removeBox.height / 2;
  await page.mouse.move(x, y, { steps: 18 });
  assert(await remove.evaluate(el => el.matches(':hover')), '鼠标可以穿过间隙到达取消按钮');
  await page.mouse.down();
  await page.mouse.up();
  await original.waitFor({state:'detached'});
  assert.equal((await body.innerText()).split(lines[1]).length,2,'取消待办后，原文仍只出现一次');
  await nav('首页').click();
  await records.waitFor();
  assert.equal(await homeLine(lines[1]).count(), 0);
  assert.equal(await personal.count(), 3);
  await page.reload();
  await nav('帮你记').click();
  const reopened = (await notes()).find(note => note.title === noteName);
  assert.equal(reopened.body, originalBody);
  assert(!reopened.todos.some(todo => todo.id === todos[1].id));
  await page.locator('.qr-library-page').getByRole('button',{name:noteName,exact:true}).click();
  await selectLine(lines[1]);
  await add.click();
  await nav('首页').click();
  await homeLine(lines[1]).click();
  await checkboxAtHome(lines[1]).waitFor();
  assert(!await checkboxAtHome(lines[1]).isChecked());
  await aiRow.getByRole('button',{name:'关闭详情'}).click();
  await schedule.getByRole('button', { name: /^2026-11-27/ }).click();
  await homeLine(lines[3]).waitFor();
  assert.equal(await homeLine(midnightTodo).count(),0,'明确的今天 24:00 不列入明天的原始安排');
  await page.setViewportSize({ width: 390, height: 844 });
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: path.join(out, 'home-mobile.png'), animations: 'disabled' });
  await homeLine(lines[3]).click();
  const rental=agendaDetail(lines[3]);
  await rental.getByRole('button',{name:'写进展'}).click();
  await rental.getByLabel('进展内容').fill('改到明天24:00再取车');
  await rental.getByRole('button',{name:'保存进展并改期'}).click();
  await rental.locator('.qh-entry-time time').getByText('24:00',{exact:true}).waitFor();
  assert.equal(await schedule.getByRole('button',{name:/^2026-11-27/}).getAttribute('aria-pressed'),'true','改到明天24点后仍定位到明天');
  await rental.getByRole('button',{name:'关闭详情'}).click();
  // A new todo with no time inherits the usual eight hours, even when that falls after midnight.
  await page.clock.setFixedTime(new Date('2026-11-26T23:40:00+08:00'));
  await nav('帮你记').click();
  await page.getByRole('button',{name:'笔记库',exact:true}).click();
  await page.getByRole('button',{name:'新建笔记',exact:true}).click();
  await title.fill('寄件备忘');
  const overnight='准备寄件纸箱';
  await body.fill(overnight);
  await selectLine(overnight);
  await add.click();
  await page.waitForFunction(needle=>JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes.some(note=>
    note.todos?.some(todo=>todo.text===needle && todo.dueAt==='2026-11-26T23:40:00.000Z')),overnight);
  await page.getByRole('status').filter({hasText:'已加入日程 · 11月27日 07:40'}).waitFor();
  await nav('首页').click();
  assert.equal(await schedule.getByText('下一项待办',{exact:true}).count(),0);
  assert.equal(await homeLine(overnight).count(),0,'明早的事项没有重复计入今天的列表');
  await schedule.getByRole('button',{name:/^2026-11-27/}).click();
  await homeLine(overnight).click();
  await agendaDetail(overnight).getByRole('button',{name:/编辑日程/}).click();
  const editor = page.getByRole('dialog',{name:'编辑日程',exact:true});
  assert.equal(await editor.getByLabel('日程标题').inputValue(),overnight);
  await editor.getByLabel('日程标题').fill('整理寄件材料');
  await editor.getByRole('button',{name:/选择待办日期/}).click();
  const calendar = page.locator('dialog.qr-board-calendar');
  await calendar.getByRole('button',{name:'2026-11-28'}).click();
  await calendar.getByRole('button',{name:'确定',exact:true}).click();
  await editor.getByRole('button',{name:/选择待办时间/}).click();
  const clock = page.getByRole('dialog',{name:'选择时间'});
  await clock.getByRole('spinbutton',{name:'小时'}).fill('09');
  await clock.getByRole('spinbutton',{name:'分钟'}).fill('25');
  await clock.getByRole('button',{name:'确定'}).click();
  await editor.getByRole('button',{name:'保存',exact:true}).click();
  await homeLine('整理寄件材料').waitFor();
  await page.reload();
  await schedule.getByRole('button',{name:/^2026-11-28/}).click();
  await homeLine('整理寄件材料').waitFor();
  await homeLine('整理寄件材料').click();
  const edited = agendaDetail('整理寄件材料');
  assert.equal(await edited.locator('.qh-entry-time time').innerText(),'09:25');
  assert.equal((await notes()).find(note=>note.title==='寄件备忘').body,overnight);
  await completeAtHome('整理寄件材料');
  await edited.getByRole('button',{name:'关闭详情'}).click();
  await schedule.getByRole('button',{name:'回到今天',exact:true}).click();
  assert.deepEqual(errors, []);
  console.log('OK: selected text, five local deadlines including 24:00, personal and AI groups, scope-safe AI progress, board focus, expanding date, deferred project task and repeat send, navigation, daily ordering, persistent two-way completion, original line, remove completed todo, persist ordinary text, restore schedule, next day, mobile, persisted schedule rename and date/time editing and AI rescheduling without a new run.');
} catch (error) {
  if (errors.length) console.error(errors);
  await page.screenshot({path: path.join(out, 'home-note-failure.png')}).catch(()=>{});
  throw error;
}
});
