import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import path from 'node:path';

const {chromium} = await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({channel:'chrome',headless:true});
const output = process.env.QUANDECK_UI_OUTPUT;
const longTitle = '核对贵船口换乘时刻表，并补充末班车、步行距离及雨雪天气下的备用路线';
const taskTitle = '整理京都街区散步地图';

try {
  const page = await browser.newPage({viewport:{width:1440,height:900},timezoneId:'Asia/Shanghai',locale:'zh-CN'});
  const recapPanel=page.getByRole('region',{name:'每日总结',exact:true});
  const errors = [];
  page.on('pageerror',error => errors.push(error.message));
  page.setDefaultTimeout(8000);
  await page.clock.setFixedTime(new Date('2026-12-04T10:30:00+08:00'));
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173');
  const agenda = page.getByRole('region',{name:'日程',exact:true});
  const tasks = page.getByRole('region',{name:'任务管理',exact:true});
  const groups = [
    {region:agenda, view:'日程视图', mode:'日程', add:'添加日程', expand:'展开日程'},
    {region:tasks, view:'任务管理视图', mode:'任务看板', add:'新建任务', expand:'展开任务管理'},
  ];
  async function checkToolbars() {
    const switchCenters=[];
    const appearances=[];
    for (const {region, view, mode, add, expand} of groups) {
      const switcher=region.getByRole('group',{name:view,exact:true});
      const buttons=[switcher, region.getByRole('button',{name:add,exact:true}).first(), region.getByRole('button',{name:expand,exact:true})];
      const rects=await Promise.all(buttons.map(async control=>{
        await control.waitFor();
        return control.boundingBox();
      }));
      const y=rects[0].y+rects[0].height/2;
      for (const rect of rects) assert(Math.abs(rect.y+rect.height/2-y)<3,view+' actions must share a center line');
      const ordered=rects.toSorted((a,b)=>a.x-b.x);
      for (let i=1;i<ordered.length;i++) assert(ordered[i-1].x+ordered[i-1].width<=ordered[i].x+1,view+' controls overlap');
      switchCenters.push(y);
      const active=switcher.getByRole('button',{name:mode,exact:true});
      assert.equal(await active.getAttribute('aria-pressed'),'true');
      appearances.push(await active.evaluate(el=>{
        const style=getComputedStyle(el);
        return [style.color,style.backgroundColor,style.borderRadius];
      }));
    }
    assert.deepEqual(appearances[0],appearances[1],'selected segments use the same styling');
    if (page.viewportSize().width>=1200) assert(Math.abs(switchCenters[0]-switchCenters[1])<3,'align both desktop toolbars');
  }
  await agenda.waitFor();
  await tasks.getByText('还没有任务',{exact:true}).waitFor();
  await checkToolbars();
  await page.evaluate(async ({longTitle,taskTitle}) => {
    const {createScheduleTodo} = await import('/src/data/knowledgeStore.ts');
    const {localDataSource:api} = await import('/src/data/repository.ts');
    if (window.quandeckDesktop || (await api.listProjects()).length) throw Error('Expected an isolated browser');
    const project = await api.createProject({name:'京都冬日行程',timeZone:'Asia/Shanghai'});
    assertOk(project);
    for (const title of [taskTitle,'确认北山民宿接驳','校对冬季开放时间']) {
      const task = await api.createTaskWithAttachments(title,[],project.projectId);
      assertOk(task);
      await api.setTaskOwner(task.taskId,'me');
    }
    for (const [title,time] of [[longTitle,'09:30'],['讨论雪天备选路线','12:15'],['确认晚餐预订','15:00']]) {
      await createScheduleTodo(title,'2026-12-04',time,'Asia/Shanghai');
    }
    function assertOk(result) { if (!result.ok) throw Error(result.message); }
  },{longTitle,taskTitle});
  await page.reload();
  const appointment = agenda.getByRole('button',{name:'查看日程 '+longTitle,exact:true});
  const task = tasks.getByRole('button',{name:'查看任务 '+taskTitle,exact:true});
  const dialog = page.locator('dialog:modal').last();
  if (output) await mkdir(output,{recursive:true});

  async function checkRows(region) {
    const rows = region.locator('button.qh-record-row');
    const geometry = await rows.evaluateAll(buttons => buttons.map(b => {
      const r=b.getBoundingClientRect(), title=b.querySelector('.qh-record-title');
      return {x:r.x,y:r.y,w:r.width,h:r.height,oneLine:title && getComputedStyle(title).whiteSpace==='nowrap'};
    }));
    assert(geometry.length>=3,'at least three distinct rows are visible');
    geometry.forEach((r,i) => {
      assert(r.oneLine && r.h>=28 && r.h<=60,'each record has one line of text');
      if (i) {
        assert(r.y>=geometry[i-1].y+geometry[i-1].h-1,'records form a vertical list');
        assert(Math.abs(r.x-geometry[0].x)<2 && Math.abs(r.w-geometry[0].w)<2,'each row spans the same width');
      }
    });
  }

  async function centered() {
    await dialog.waitFor();
    const b=await dialog.boundingBox(), v=page.viewportSize();
    assert(Math.abs(b.x+b.width/2-v.width/2)<6 && Math.abs(b.y+b.height/2-v.height/2)<6,'dialog is centered in the viewport');
    assert(b.x>=0 && b.y>=0 && b.width<=v.width && b.height<=v.height);
  }

  for (const [width,height] of [[1440,900],[390,844]]) {
    await page.setViewportSize({width,height});
    await appointment.waitFor();
    await task.waitFor();
    await checkToolbars();
    await checkRows(agenda);
    await checkRows(tasks);
    assert(await page.evaluate(() => document.documentElement.scrollWidth<=innerWidth));
    if (output) await page.screenshot({path:path.join(output,'home-records-'+width+'.png')});

    await appointment.focus();
    await appointment.press('Enter');
    await centered();
    await dialog.getByRole('heading',{name:longTitle,exact:true}).waitFor();
    await dialog.getByRole('button',{name:'写进展',exact:true}).waitFor();
    if (output) await page.screenshot({path:path.join(output,'agenda-modal-'+width+'.png')});
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    await appointment.and(page.locator(':focus')).waitFor();

    // Click the far edge of the record to exercise its whole hit area.
    const box=await task.boundingBox();
    await task.click({position:{x:box.width-5,y:box.height/2}});
    await centered();
    await dialog.getByText(taskTitle,{exact:true}).first().waitFor();
    if (output) await page.screenshot({path:path.join(output,'task-modal-'+width+'.png')});
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    await task.and(page.locator(':focus')).waitFor();
  }
  await agenda.getByRole('button',{name:/^成果库/}).click();
  await agenda.getByRole('region',{name:'成果库',exact:true}).waitFor();
  await agenda.getByRole('button',{name:'日程',exact:true}).click();
  await appointment.waitFor();
  for (const {region,add,expand} of groups) {
    await region.getByRole('button',{name:expand,exact:true}).click();
    const collapse=region.getByRole('button',{name:expand.replace('展开','收起'),exact:true});
    await collapse.waitFor();
    await region.getByRole('button',{name:add,exact:true}).first().click();
    await dialog.waitFor();
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    await collapse.click();
    await recapPanel.waitFor();
  }
  const stateFilter = tasks.getByRole('navigation',{name:'筛选任务状态'});
  await stateFilter.getByRole('button',{name:/已完成/}).click();
  assert.equal(await tasks.locator('button.qh-record-row').count(),0,'empty status removes unrelated records');
  await stateFilter.getByRole('button',{name:/全部/}).click();
  await task.waitFor();

  await tasks.getByRole('button',{name:'任务列表',exact:true}).click();
  const pending = tasks.getByRole('region',{name:'待开始',exact:true});
  await checkRows(pending);
  const personal = pending.getByRole('button',{name:'查看任务 讨论雪天备选路线',exact:true});
  await personal.click();
  await centered();
  await dialog.getByRole('button',{name:'完成待办',exact:true}).waitFor();
  await page.mouse.click(3,3);
  await dialog.waitFor({state:'hidden'});
  await personal.and(page.locator(':focus')).waitFor();

  assert.deepEqual(errors,[]);
  console.log('PASS single-line agenda and task records, centered dialogs, full title, full-row click, keyboard activation and focus return on desktop and narrow screens.');
} finally { await browser.close(); }
