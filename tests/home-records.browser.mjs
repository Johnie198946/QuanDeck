import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import path from 'node:path';

import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const output = process.env.QUANDECK_UI_OUTPUT;
const longTitle = '核对贵船口换乘时刻表，并补充末班车、步行距离及雨雪天气下的备用路线';
const taskTitle = '整理京都街区散步地图';

await withIsolatedPage({viewport:{width:1440,height:900},timezoneId:'Asia/Shanghai',locale:'zh-CN'},async page=>{
  const resume=page.getByRole('navigation',{name:'继续上次工作',exact:true});
  const errors = [];
  page.on('pageerror',error => errors.push(error.message));
  page.setDefaultTimeout(8000);
  await page.clock.setFixedTime(new Date('2026-12-04T10:30:00+08:00'));
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173');
  const agenda = page.getByRole('region',{name:'日程',exact:true});
  const tasks = page.getByRole('region',{name:'任务管理',exact:true});
  const groups = [
    {region:agenda, view:'筛选日程', mode:'全部', add:'添加日程', expand:'展开日程'},
    {region:tasks, view:'筛选任务状态', mode:'待处理', add:'新建任务', expand:'展开任务管理'},
  ];
  async function checkToolbars() {
    for(const {region,view,mode,add,expand} of groups){
      const switcher=region.getByRole('navigation',{name:view,exact:true});
      const actions=[region.getByRole('button',{name:add,exact:true}).first(),region.getByRole('button',{name:expand,exact:true})];
      const rects=[];
      for(const target of actions){
        await target.waitFor();
        rects.push(await target.boundingBox());
      }
      assert(rects[0].x+rects[0].width<=rects[1].x+1 || rects[1].x+rects[1].width<=rects[0].x+1,'toolbar hit targets stay separate');
      if(await switcher.count()){
        await switcher.waitFor();
        const active=switcher.getByRole('button',{name:new RegExp('^'+mode)});
        assert.equal(await active.getAttribute('aria-pressed'),'true');
        const strip=await switcher.boundingBox();
        for(const r of rects)assert(strip.x+strip.width<=r.x+1 || r.x+r.width<=strip.x+1 ||
          strip.y+strip.height<=r.y+1 || r.y+r.height<=strip.y+1,view+' controls overlap');
      }
    }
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
  await page.reload({timeout:60000});
  const appointment = agenda.getByRole('button',{name:'查看日程 '+longTitle,exact:true});
  const task = tasks.getByRole('button',{name:'查看任务 '+taskTitle,exact:true});
  const dialog = page.locator('dialog:modal:not([aria-label^="正在打开"])').last();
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
      const text=title.querySelector('.qh-agenda-title')||title;
      const style=getComputedStyle(text);
      const limit=style.whiteSpace==='nowrap'?1:Number(style.webkitLineClamp);
      return {x:r.x,y:r.y,w:r.width,h:r.height,limit,inside:text.getBoundingClientRect().right<=r.right+1};
    }));
    assert(geometry.length>=3,'at least three distinct rows are visible');
    geometry.forEach((r,i) => {
      assert(r.inside&&r.h>=28&&r.h<=86&&r.limit>=1&&r.limit<=2,'record title fits the row and is limited to two lines: '+JSON.stringify(r));
      if (i) {
        assert(r.y>=geometry[i-1].y+geometry[i-1].h-1,'records form a vertical list');
        assert(Math.abs(r.x-geometry[0].x)<2 && Math.abs(r.w-geometry[0].w)<2,'each row spans the same width');
      }
    });
  }

  async function checkPosition(target=dialog,side=false) {
    await target.waitFor();
    const b=await target.evaluate(async el=>{
      await Promise.allSettled(el.getAnimations().map(a=>a.finished));
      return el.getBoundingClientRect().toJSON();
    }), v=page.viewportSize();
    assert(b.width>0&&b.height>0,'dialog is visible');
    if(side){
      assert(Math.abs(b.x+b.width-v.width)<2 && b.width<=v.width+1 && b.height<=v.height+1,'task drawer stays on screen');
      return b;
    }
    assert(Math.abs(b.x+b.width/2-v.width/2)<6 && Math.abs(b.y+b.height/2-v.height/2)<6,'dialog is centered in the viewport');
    assert(b.x>=0 && b.y>=0 && b.width<=v.width && b.height<=v.height);
  }

  // The lazy loader is a separate, cancellable dialog. Hold the chunk until
  // Escape, then check that a late response never reopens the closed panel.
  const chunk=/\/src\/components\/homepage\/HomeBoardDetail\.tsx(?:\?|$)/;
  let release;
  const held=new Promise(resolve=>{release=resolve});
  await page.route(chunk,async route=>{await held;await route.continue()});
  const loaded=page.waitForResponse(chunk).then(r=>r.finished()).catch(e=>e);
  await task.press('Enter');
  const openingTask=page.getByRole('dialog',{name:'正在打开任务详情'});
  let loadingWidth;
  try{
    loadingWidth=(await checkPosition(openingTask,true)).width;
    await openingTask.getByRole('button',{name:'取消'}).waitFor();
    if(output)await page.screenshot({path:path.join(output,'task-opening-1440.png')});
    await page.setViewportSize({width:390,height:844});
    assert.equal((await checkPosition(openingTask,true)).width,390);
    if(output)await page.screenshot({path:path.join(output,'task-opening-390.png')});
    await page.setViewportSize({width:1440,height:900});
    assert.equal((await checkPosition(openingTask,true)).width,loadingWidth);
    await page.keyboard.press('Escape');
    await openingTask.waitFor({state:'detached'});
    await task.and(page.locator(':focus')).waitFor();
  }finally{release()}
  assert.equal(await loaded,null);
  await page.unroute(chunk);
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  assert.equal(await page.locator('dialog:modal').count(),0);

  for (const [width,height] of [[1440,900],[390,844]]) {
    await page.setViewportSize({width,height});
    await appointment.waitFor();
    await task.waitFor();
    await checkToolbars();
    await checkRows(agenda);
    const briefs=tasks.locator('.qh-brief-open');
    const boxes=await briefs.evaluateAll(items=>items.map(el=>el.getBoundingClientRect().toJSON()));
    assert.equal(boxes.length,5,'both projects, including one project appointment, without personal appointments');
    boxes.forEach((r,i)=>{
      assert(r.width>80&&r.height>42&&r.x>=0&&r.right<=width+1,'task summary fits its column');
      for(const previous of boxes.slice(0,i))assert(previous.right<=r.x+1||previous.bottom<=r.y+1,'cards do not overlap');
    });
    assert(await page.evaluate(() => document.documentElement.scrollWidth<=innerWidth));
    if (output) await page.screenshot({path:path.join(output,'home-records-'+width+'.png')});

    await appointment.focus();
    await appointment.press('Enter');
    await checkPosition();
    await dialog.getByRole('heading',{name:longTitle,exact:true}).waitFor();
    await dialog.getByRole('button',{name:'写进展',exact:true}).waitFor();
    if (output) await page.screenshot({path:path.join(output,'agenda-modal-'+width+'.png')});
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    await appointment.and(page.locator(':focus')).waitFor();

    // Click the far edge of the record to exercise its whole hit area.
    const box=await task.boundingBox();
    await task.click({position:{x:box.width-5,y:box.height/2}});
    const drawer=page.locator('dialog.qps-task-drawer:modal');
    const shown=await checkPosition(drawer,true);
    assert.equal(shown.width,Math.min(width,loadingWidth));
    await dialog.getByText(taskTitle,{exact:true}).first().waitFor();
    if (output) await page.screenshot({path:path.join(output,'task-modal-'+width+'.png')});
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    await task.and(page.locator(':focus')).waitFor();
  }
  const dayFilter=agenda.getByRole('navigation',{name:'筛选日程',exact:true});
  await dayFilter.getByRole('button',{name:/^已完成/}).click();
  await appointment.waitFor({state:'hidden'});
  await dayFilter.getByRole('button',{name:/^全部/}).click();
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
    await resume.getByRole('button',{name:/昨日总结/}).waitFor();
  }
  const stateFilter = tasks.getByRole('navigation',{name:'筛选任务状态'});
  await stateFilter.getByRole('button',{name:/已完成/}).click();
  await tasks.locator('.qh-brief-open').first().waitFor({state:'hidden'});
  assert.equal(await tasks.locator('.qh-brief-open').count(),0,'empty status removes unrelated records');
  await stateFilter.getByRole('button',{name:/待处理/}).click();
  await task.waitFor();

  await tasks.getByRole('button',{name:'展开任务管理',exact:true}).click();
  await tasks.getByRole('button',{name:'任务列表',exact:true}).click();
  const pending = tasks.getByRole('region',{name:'待开始',exact:true});
  await checkRows(pending);
  const personal = pending.getByRole('button',{name:'查看任务 讨论雪天备选路线',exact:true});
  await personal.click();
  await checkPosition();
  await dialog.getByRole('button',{name:'完成待办',exact:true}).waitFor();
  await page.mouse.click(3,3);
  await dialog.waitFor({state:'hidden'});
  await personal.and(page.locator(':focus')).waitFor();

  await tasks.getByRole('button',{name:'收起任务管理',exact:true}).click();
  await page.setViewportSize({width:1440,height:900});
  await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'帮你管',exact:true}).click();
  await page.getByRole('button',{name:'打开项目：京都冬日行程',exact:true}).click();
  await page.getByRole('button',{name:'任务',exact:true}).click();
  const progress = page.getByRole('region',{name:'任务进展',exact:true});
  const record = progress.getByRole('button',{name:'查看任务 '+taskTitle,exact:true});
  await progress.getByRole('button',{name:'新建任务',exact:true}).waitFor();
  await record.waitFor();
  const inner = page.getByRole('navigation',{name:'项目空间页面'});
  const view = name => inner.getByRole('button',{name,exact:true}).click();
  await view('看板');
  const lane = progress.locator('.qpw-lane[data-lane="pending"]');
  await lane.getByRole('button',{name:'查看任务 '+taskTitle,exact:true}).waitFor();
  if (output) await progress.screenshot({path:path.join(output,'project-task-board.png')});
  const cards = progress.getByRole('article');
  assert.equal(await cards.count(),3,'Only the three tasks appear on the task board.');
  assert.equal(await lane.getByRole('article',{name:'游览备忘会',exact:true}).count(),0);
  assert.equal(await page.getByText('0/4 项完成',{exact:true}).count(),0);
  await page.setViewportSize({width:480,height:860});
  assert(await progress.evaluate(p=>p.scrollWidth<=p.clientWidth+1),'the board stays inside the narrow panel');
  await progress.getByRole('button',{name:/前往已完成列/}).click();
  assert.ok(await progress.locator('.qpw-lane[data-lane="done"]').evaluate(el=>el.matches(':focus')));
  await page.setViewportSize({width:1440,height:900});
  await view('任务');
  const search = progress.getByRole('searchbox',{name:'搜索任务'});
  await search.fill('京都街区');
  assert.equal(await progress.getByRole('button',{name:/^查看任务 /}).count(),1);
  await search.clear();
  assert.equal(await progress.getByRole('button',{name:/^查看任务 /}).count(),3);
  await record.click();
  await dialog.getByRole('button',{name:'编辑排期：'+taskTitle}).click();
  await page.getByRole('dialog',{name:'任务排期'}).waitFor();
  await page.keyboard.press('Escape');
  await dialog.getByRole('button',{name:'关闭任务面板'}).click();
  await view('时间线');
  await progress.locator('.qht-row-action').filter({hasText:taskTitle}).click();
  await dialog.getByText(taskTitle,{exact:true}).first().waitFor();
  await page.keyboard.press('Escape');
  await progress.locator('.qht-row-action').filter({hasText:'游览备忘会'}).waitFor();
  await view('日程');
  await page.getByRole('main',{name:'项目空间'}).getByRole('button',{name:'查看日程 游览备忘会',exact:true}).click();
  const eventRow = agenda.getByRole('button',{name:'查看日程 游览备忘会',exact:true});
  await dialog.getByRole('heading',{name:'游览备忘会',exact:true}).waitFor();
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  await eventRow.and(page.locator(':focus')).waitFor();
  await eventRow.press('Enter');
  await dialog.getByRole('heading',{name:'游览备忘会',exact:true}).waitFor();
  await page.keyboard.press('Escape');
  await eventRow.and(page.locator(':focus')).waitFor();

  assert.deepEqual(errors,[]);
  console.log('PASS compact agenda and task records, dialogs and side drawers, full title, full-row click, keyboard activation and focus return on desktop and narrow screens.');
});
