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
      const frame=await switcher.locator('..').boundingBox();
      if (view === '日程视图') {
        assert(Math.abs(y-rects[1].y-rects[1].height/2)<2,'schedule tabs and actions share one row');
      } else {
        assert(Math.abs(rects[0].x+rects[0].width/2-frame.x-frame.width/2)<2,view+' centers in its panel');
      }
      for (const action of rects.slice(1)) {
        const overlapsX=action.x<rects[0].x+rects[0].width-1 && action.x+action.width>rects[0].x+1;
        const overlapsY=action.y<rects[0].y+rects[0].height-1 && action.y+action.height>rects[0].y+1;
        assert(!(overlapsX && overlapsY),view+' controls overlap');
      }
      switchCenters.push(y);
      const active=switcher.getByRole('button',{name:mode,exact:true});
      assert.equal(await active.getAttribute('aria-pressed'),'true');
      appearances.push(await active.evaluate(el=>{
        const style=getComputedStyle(el);
        return [style.color,style.backgroundColor,style.borderRadius];
      }));
    }
    assert.deepEqual(appearances[0],appearances[1],'selected segments use the same styling');
    assert(switchCenters.every(Number.isFinite),'both panel switches are laid out');
  }
  await agenda.waitFor();
  await tasks.getByText('还没有任务',{exact:true}).waitFor();
  await checkToolbars();
  await page.evaluate(async ({longTitle,taskTitle}) => {
    const {createScheduleTodo, mutateKnowledge} = await import('/src/data/knowledgeStore.ts');
    const {localDataSource:api} = await import('/src/data/repository.ts');
    if (window.quandeckDesktop || (await api.listProjects()).length) throw Error('Expected an isolated browser');
    const project = await api.createProject({name:'京都冬日行程',timeZone:'Asia/Shanghai'});
    assertOk(project);
    await mutateKnowledge(library => {
      const at='2026-12-04T01:30:00Z';
      for (const [id,title] of [['rail-map','沿线图'],['rail-guide','换乘备忘']]) {
        library.notes.push({id,title,body:'参考 https://example.test/rail-guide',createdAt:at,updatedAt:at,revision:1,attachments:[],expansions:[],history:[]});
      }
    });
    for (const title of [taskTitle,'确认北山民宿接驳','校对冬季开放时间']) {
      const task = await api.createTaskWithAttachments(title,[],project.projectId);
      assertOk(task);
      await api.setTaskOwner(task.taskId,'me');
    }
    for (const [title,time] of [[longTitle,'09:30'],['讨论雪天备选路线','12:15'],['确认晚餐预订','15:00']]) {
      await createScheduleTodo(title,'2026-12-04',time,'Asia/Shanghai');
    }
    // Older stores can have project appointments without a task.
    await api.mutateRuntimeProject(project.projectId,p=>{
      p.plans.push({id:'project-only-plan',title:'游览备忘会',kind:'fixed',date:'2026-12-09',start:'15:00',minutes:30,actual:[]});
    });
    const other = await api.createProject({name:'其他项目'});
    assertOk(other);
    assertOk(await api.createTaskWithAttachments('仅其他项目可见',[],other.projectId));
    function assertOk(result) { if (!result.ok) throw Error(result.message); }
  },{longTitle,taskTitle});
  await page.reload();
  const appointment = agenda.getByRole('button',{name:'查看日程 '+longTitle,exact:true});
  const task = tasks.getByRole('button',{name:'查看任务 '+taskTitle,exact:true});
  const dialog = page.locator('dialog:modal').last();
  await appointment.waitFor();
  const edgeCount=await page.evaluate(async () => {
    const {readKnowledge}=await import('/src/data/knowledgeStore.ts');
    const {buildNoteGraph}=await import('/src/data/knowledgeIndex.ts');
    return buildNoteGraph(await readKnowledge()).edges.filter(edge=>edge.members.includes('rail-map') && edge.members.includes('rail-guide')).length;
  });
  assert.equal(edgeCount,1,'The shared knowledge graph retains the relation between the two notes');
  assert.equal(await page.getByRole('region',{name:'待核对的资料关联'}).count(),0,'A populated graph does not mount a homepage panel');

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

  await page.setViewportSize({width:1440,height:900});
  const state = await task.locator('.qh-record-status').innerText();
  await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'帮你管',exact:true}).click();
  await page.locator('.qr-project-open').filter({hasText:'京都冬日行程'}).click();
  await page.getByRole('button',{name:'任务计划',exact:true}).click();
  const progress = page.getByRole('region',{name:'任务进展',exact:true});
  const record = progress.getByRole('button',{name:'查看任务 '+taskTitle,exact:true});
  await progress.getByRole('button',{name:'新建任务',exact:true}).waitFor();
  await record.waitFor();
  const lane = progress.getByRole('region',{name:state.trim(),exact:true});
  await lane.getByRole('button',{name:'查看任务 '+taskTitle,exact:true}).waitFor();
  if (output) await progress.screenshot({path:path.join(output,'project-task-board.png')});
  const cards = progress.locator('.qhb-tile');
  assert.equal(await cards.count(),4,'the project includes its three tasks and one separate project appointment');
  const grouped = await lane.locator('.qhb-tile').evaluateAll(tiles=>tiles.map(tile=>tile.getBoundingClientRect().top));
  assert(grouped.length>1 && Math.abs(grouped[0]-grouped[1])<2, 'a sparse board lays task cards side by side');
  assert.equal(await page.getByText('0/4 项完成',{exact:true}).count(),0);
  await page.setViewportSize({width:480,height:860});
  assert(await progress.evaluate(p=>p.scrollWidth<=p.clientWidth+1),'the board stays inside the narrow panel');
  await page.setViewportSize({width:1440,height:900});
  await progress.getByRole('button',{name:'查看任务 游览备忘会',exact:true}).click();
  await dialog.getByRole('heading',{name:'游览备忘会',exact:true}).waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await progress.locator('.qhb-filters').count(),0,'project overview has no secondary filter row');
  await progress.getByRole('button',{name:'任务列表',exact:true}).click();
  assert.equal(await progress.getByRole('searchbox').count(),0);
  assert.equal(await progress.locator('.qh-task-record').count(),4);
  await record.click();
  await dialog.getByRole('button',{name:'编辑排期：'+taskTitle}).click();
  await page.getByRole('dialog',{name:'任务排期'}).waitFor();
  await page.keyboard.press('Escape');
  await dialog.getByRole('button',{name:'关闭任务面板'}).click();
  await progress.getByRole('button',{name:'甘特图',exact:true}).click();
  await progress.locator('.qht-row-action').filter({hasText:taskTitle}).click();
  await dialog.getByRole('heading',{name:taskTitle,exact:true}).waitFor();
  await page.keyboard.press('Escape');

  assert.deepEqual(errors,[]);
  console.log('PASS single-line agenda and task records, centered dialogs, full title, full-row click, keyboard activation and focus return on desktop and narrow screens.');
} finally { await browser.close(); }
