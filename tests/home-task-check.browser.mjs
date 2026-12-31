import assert from 'node:assert/strict';
import {assertTaskCheck} from './fixtures/task-check.mjs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';

const url=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
const output = process.env.QUANDECK_UI_OUTPUT;
const day = '2026-12-20';
const personal = '核对参会人员名单';
const long = '整理工作坊资料，补充案例和现场讨论需要的图片、流程表和联系人';
const shared = '确认展厅布置和签到位置';
const delegated = '整理各组的交流记录';
const projectTask = '复核工作坊讲稿，补充设备清单和现场分工，标注每位讲者的时间';
await withIsolatedPage({viewport:{width:1400, height:904}, locale:'zh-CN', timezoneId:'Asia/Shanghai'}, async page => {
  await page.route('**/*',r=>new URL(r.request().url()).origin===url?r.continue():r.abort());
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
  page.setDefaultTimeout(10000);
  page.setDefaultNavigationTimeout(30000);
  await page.clock.setFixedTime(new Date(day + 'T09:00:00+08:00'));
  await page.goto(url);
  const agenda = page.getByRole('region', {name:'日程', exact:true});
  const projects = page.getByRole('region', {name:'任务管理', exact:true});
  const entry = title => agenda.locator('[data-agenda-key]').filter({hasText:title});
  const card = title => projects.locator('.qh-brief').filter({hasText:title});
  const check = row => row.getByRole('checkbox');
  const detail = title => agenda.getByRole('button', {name:'查看日程 '+title, exact:true});
  const select = (panel, name) => panel.getByRole('navigation').getByRole('button', {name:new RegExp('^'+name)}).click();
  const shot = async name => {
    if (!output) return;
    await mkdir(output,{recursive:true});
    await page.screenshot({path:join(output,name+'.png')});
  };
  await agenda.waitFor();
  const ids = await page.evaluate(async ({day, personal, long, shared, delegated, projectTask}) => {
    const { localDataSource: api } = await import('/src/data/repository.ts');
    const { createScheduleTodo, readKnowledge, setNoteTodoCompleted } = await import('/src/data/knowledgeStore.ts');
    const { noteTaskKey } = await import('/src/data/noteTaskSource.ts');
    if (window.quandeckDesktop || (await api.listProjects()).length) throw Error('Expected an empty browser profile');
    const {projectId} = await api.createProject({name:'冬季工作坊',timeZone:'Asia/Shanghai'});
    for (const [title, time] of [[personal,'09:30'],[long,'11:00'],[shared,'14:00'],['确认邀请函','08:30']]) {
      await createScheduleTodo(title, day, time, 'Asia/Shanghai');
    }
    const note = (await readKnowledge()).notes[0];
    await setNoteTodoCompleted(note.id, note.todos.find(t=>t.text==='确认邀请函').id, true);
    const todo = note.todos.find(t => t.text === shared);
    const linked = await api.createTaskWithAttachments(shared, [], projectId, {
      key:noteTaskKey(note.id, todo.lineIndex, shared), title:shared, sourceDueAt:todo.dueAt,
      noteSource:{noteId:note.id, lineIndex:todo.lineIndex, todoId:todo.id}
    });
    const agent = await api.createTaskWithAttachments(delegated, [], projectId);
    await api.setTaskOwner(agent.taskId, 'agent');
    const manual = await api.createTaskWithAttachments(projectTask, [], projectId, undefined, 'manual');
    if (![linked,agent,manual].every(item => item.ok)) throw Error('Failed to create test tasks');
    return {projectId, linked:linked.taskId, agent:agent.taskId, manual:manual.taskId};
  },{day, personal, long, shared, delegated, projectTask});
  await page.reload();
  const row = entry(personal);
  await check(row).waitFor();
  assert.equal(await page.locator('[data-check-motion]').count(), 0, 'No entrance animation on persisted tasks');
  assert.equal(await check(entry('确认邀请函')).isChecked(),true);
  assert.equal(await detail(personal).getByRole('checkbox').count(),0,'The check is independent of the detail button');
  for (const width of [320,390,768,930,1024,1440]) {
    await page.setViewportSize({width,height:904});
    const overflow = await page.evaluate(() => [...document.querySelectorAll('.qh-agenda-records li,.qh-brief,.qh-brief-open')].some(el => el.scrollWidth > el.clientWidth + 1));
    assert(!overflow,'No horizontal overflow at '+width);
    for (const item of [entry(long), card(projectTask)]) {
      const box = await check(item).boundingBox();
      const text = await item.locator('.qh-check-title').boundingBox();
      assert(box.width >= 28 && box.height >= 28 && box.x + box.width <= text.x, 'Independent click area at '+width);
    }
  }
  await assertTaskCheck(check(card(projectTask)),false);
  await assertTaskCheck(check(entry('确认邀请函')),true);
  await shot('before');
  await page.evaluate(() => {
    window.checkEvents = [];
    for (const type of ['animationstart','animationend','transitionstart','transitionend']) {
      document.addEventListener(type, e => {
        if (!e.target.closest('[data-agenda-key]')) return;
        window.checkEvents.push([type,e.animationName||e.propertyName]);
      });
    }
  });
  const position = () => row.evaluate(el=>Array.from(el.parentElement.children).indexOf(el));
  const initialPosition = await position();
  await check(row).click();
  await row.locator('.qh-task-check[aria-checked=true]').waitFor();
  assert.equal(await page.locator('dialog:modal').count(),0);
  assert.equal(await row.getAttribute('data-check-motion'),'complete');
  assert.equal(await position(),initialPosition,'Stay in place for the tick');
  await row.locator('.qh-check-title').evaluate(async el => {
    const transition = el.getAnimations().find(a=>a.transitionProperty==='background-size');
    if (!transition || transition.effect.getTiming().delay!==280 || transition.effect.getTiming().duration!==380)
      throw Error('The strike must follow the tick');
    await transition.finished;
  });
  assert.equal(await position(),initialPosition,'Wait through the strike');
  await page.waitForFunction(title => document.querySelector('.qh-agenda-records li:last-child')?.textContent.includes(title),personal);
  const events = await page.evaluate(() => window.checkEvents.map(([event, name])=>event+' '+name));
  assert(events.includes('transitionend stroke-dashoffset') && events.includes('animationend qh-check-nudge'));
  assert(events.indexOf('transitionend background-size') < events.indexOf('animationend qh-check-nudge'));
  assert.equal(await row.locator('.qh-check-title').evaluate(el=>getComputedStyle(el).backgroundSize),'100% 2px');
  assert.equal(await check(row).evaluate(el=>el===document.activeElement),true,'Reordering keeps keyboard focus');
  await check(row).press('Space');
  await row.locator('[aria-checked=false]').waitFor();
  assert.equal(await row.getAttribute('data-check-motion'),'reopen');
  await page.waitForFunction(({title,index}) => document.querySelectorAll('.qh-agenda-records li')[index]?.textContent.includes(title),{title:personal,index:initialPosition});
  assert.equal(await row.locator('.qh-check-title').evaluate(el=>getComputedStyle(el).backgroundSize),'0% 2px');
  console.log('PASS dashed ring, tick, text strike, nudge, reorder and keyboard undo');

  await check(entry(long)).press('Enter');
  await entry(long).locator('[aria-checked=true]').waitFor();
  await check(entry(long)).press('Space');
  await entry(long).locator('[aria-checked=false]').waitFor();
  await check(row).click();
  await check(entry(long)).click();
  await page.locator('[data-check-motion]').first().waitFor({state:'detached'});
  assert.equal(await agenda.locator('[aria-checked=true]').count(),3);
  await shot('completed');
  await page.reload();
  await entry(long).locator('[aria-checked=true]').waitFor();
  assert(await check(row).isChecked());
  assert.equal(await page.locator('[data-check-motion]').count(),0);
  await select(agenda,'已完成');
  await check(row).press('Space');
  await row.waitFor({state:'detached'});
  await agenda.locator('.qh-task-check:focus').waitFor();
  assert(await check(entry(long)).isChecked());
  await select(agenda,'全部');
  await row.locator('[aria-checked=false]').waitFor();
  console.log('PASS repeated toggles, simultaneous completions, filters and reload');

  await check(card(projectTask)).click();
  await card(projectTask).locator('[aria-checked=true]').waitFor();
  assert.equal(await card(projectTask).getAttribute('data-check-motion'),'complete');
  await card(projectTask).waitFor({state:'detached'});
  await select(projects,'已完成');
  assert(await check(card(projectTask)).isChecked());
  await shot('project-completed');
  await check(card(projectTask)).press('Space');
  await card(projectTask).waitFor({state:'detached'});
  await projects.locator('.qh-quick-state [aria-pressed=true]:focus').waitFor();
  await select(projects,'待处理');
  await card(projectTask).locator('[aria-checked=false]').waitFor();
  await check(entry(shared)).click();
  await entry(shared).locator('[aria-checked=true]').waitFor();
  await card(shared).waitFor({state:'detached'});
  await select(projects,'已完成');
  assert(await check(card(shared)).isChecked());
  await check(card(shared)).click();
  await entry(shared).locator('[aria-checked=false]').waitFor();
  await select(projects,'待处理');
  await check(card(delegated)).click();
  const confirmation = page.getByRole('dialog',{name:/完成任务/});
  await confirmation.getByRole('button',{name:'取消'}).click();
  assert(!await check(card(delegated)).isChecked());
  const state = await page.evaluate(async ids => {
    const {localDataSource:api} = await import('/src/data/repository.ts');
    const snapshot = await api.getProjectSnapshot(ids.projectId);
    return [ids.linked,ids.agent,ids.manual].map(id=>!!snapshot.tasks[id].manualClosure);
  }, ids);
  assert.deepEqual(state,[false,false,false]);
  console.log('PASS project completion, shared task sync, ledger reopen, agent cancellation');

  await agenda.getByRole('button',{name:'展开日程'}).click();
  await check(entry(shared)).click();
  await entry(shared).locator('[aria-checked=true]').waitFor();
  await agenda.getByRole('button',{name:'收起日程'}).click();
  assert.equal(await card(shared).count(),0,'A hidden task panel cannot replay a stale check');
  await check(entry(shared)).click();
  await card(shared).locator('[aria-checked=false]').waitFor();
  await check(entry(long)).click();
  await entry(long).locator('[aria-checked=false]').waitFor();
  await projects.getByRole('button',{name:'展开任务管理'}).click();
  await projects.getByRole('button',{name:'收起任务管理'}).click();
  assert.equal(await entry(long).getAttribute('data-check-motion'),null);
  await detail(long).click();
  const modal = page.getByRole('dialog',{name:long});
  await modal.getByRole('checkbox',{name:'完成「'+long+'」'}).press('Space');
  const result = page.getByRole('dialog',{name:'记录结果'});
  const draft = '已整理两份材料，待核对名单';
  await result.getByLabel('结果说明').fill(draft);
  await result.getByRole('button',{name:'取消'}).click();
  await modal.getByRole('button',{name:'关闭详情'}).click();
  await check(entry(long)).click();
  assert.equal(await result.getByLabel('结果说明').inputValue(),draft);
  await result.getByRole('button',{name:'取消'}).click();
  assert(!await check(entry(long)).isChecked());
  await check(row).click();
  await row.locator('[aria-checked=true]').waitFor();
  await select(agenda,'待办');
  await row.waitFor({state:'detached'});
  await select(agenda,'全部');
  assert.equal(await row.getAttribute('data-check-motion'),null);
  console.log('PASS changing panels and filters mid-transition and preserving unsaved drafts');

  await page.emulateMedia({reducedMotion:'reduce'});
  await check(row).press('Space');
  await row.locator('[aria-checked=false]').waitFor();
  assert.equal(await page.locator('[data-check-motion]').count(),0);
  assert.equal(await row.locator('.qh-check-title').evaluate(el=>getComputedStyle(el).backgroundSize),'0% 2px');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.evaluate(()=>document.documentElement.dataset.motion='reduced');
  await check(row).press('Enter');
  await row.locator('[aria-checked=true]').waitFor();
  assert.equal(await page.locator('[data-check-motion]').count(),0);
  assert.equal(await row.locator('.qh-check-title').evaluate(el=>getComputedStyle(el).backgroundSize),'100% 2px');
  await check(row).press('Space');
  await row.locator('[aria-checked=false]').waitFor();
  assert.equal(await page.locator('[data-check-motion]').count(),0);
  assert.equal(await row.locator('.qh-check-fill').evaluate(el=>getComputedStyle(el).transform),'matrix(0, 0, 0, 0, 0, 0)');
  await page.evaluate(()=>{
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key,value){
      if (key === 'quandeck.personal-knowledge.v1') throw Error('测试写入冲突');
      set.call(this,key,value);
    };
  });
  await check(row).click();
  await page.getByText('测试写入冲突',{exact:true}).first().waitFor();
  assert(!await check(row).isChecked());
  assert.deepEqual(errors,[]);
  console.log('PASS both reduced motion settings, write failure and no console errors');
});
