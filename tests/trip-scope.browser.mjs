// Two parents, same-named children, real project commands and note persistence.
// No external services or Agent replies are required.
import assert from 'node:assert/strict';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const out=process.env.QUANDECK_UI_OUTPUT;
await withIsolatedPage({viewport:{width:1440,height:960},locale:'zh-CN',timezoneId:'Asia/Shanghai',reducedMotion:'reduce'},async page=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(10000);
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  const button=(name,root=page)=>root.getByRole('button',{name,exact:typeof name==='string'});
  const dialog=name=>page.getByRole('dialog',{name,exact:true});
  const calendar=dialog('出行日期'),setup=dialog('旅行条件'),picker=dialog('项目与参考资料');
  const shot=async name=>{if(out)await page.screenshot({path:out+'/trip-scope-'+name+'.png',animations:'disabled'})};
  const confirm=async root=>{await button('确认',root).click();await root.waitFor({state:'hidden'})};
  const date=iso=>calendar.locator('[data-day="'+iso+'"]');
  const dayCount=calendar.getByLabel('共几天');
  const drag=async(from,to)=>{
    const point=async iso=>{
      const box=await date(iso).boundingBox();
      assert.ok(box,iso);
      return [box.x+box.width/2,box.y+box.height/2];
    };
    await page.mouse.move(...await point(from));
    await page.mouse.down();
    await page.mouse.move(...await point(to),{steps:21});
    await page.mouse.up();
  };
  const saved=()=>page.evaluate(async()=>{
    const {LocalWorkdeckDataSource}=await import('/src/data/repository.ts');
    const api=new LocalWorkdeckDataSource();
    const {readKnowledge}=await import('/src/data/knowledgeStore.ts');
    const {projectWriting}=await import('/src/data/projections/projectWriting.ts');
    const {writingDirectory}=await import('/src/data/projections/workWriting.ts');
    const {projectTripNote}=await import('/src/data/projections/projectSpaceCollection.ts');
    const projects=await api.listProjects(),lib=await readKnowledge();
    const note=lib.notes.find(n=>n.id==='scope-trip');
    const dir=writingDirectory(projects,lib.notes);
    return {owner:note.studio.work?.owner,refs:note.studio.work?.refs,links:note.relatedWork,
      dates:note.studio.dates,plan:note.projectTripPlan?.days.length,turns:note.studio.turns.length,
      documents:projects.flatMap(p=>projectWriting(p,lib.notes).map(d=>[p.project.name,d.sub])),
      schedules:projects.flatMap(p=>projectTripNote(lib,p.project.id)?.projectTripPlan?.schedule?.startDate??[]),
      groups:dir.projects.map(p=>[p.group,p.title,p.scope.sub]),tasks:dir.tasks.map(t=>[t.project,t.group,t.title,t.task]),
      notes:lib.notes.length};
  });
  const library=async()=>{
    await page.reload();
    await button('帮你记',page.getByRole('navigation',{name:'主导航'})).click();
    await page.getByText(/海湾.*旅行计划/).first().click();
    await page.locator('.qds-trip-owner').waitFor();
  };
  try{
    await page.goto(origin,{timeout:40000});
    await button('添加日程').waitFor();
    const ids=await page.evaluate(async()=>{
      const {localDataSource:api}=await import('/src/data/repository.ts');
      const {createStudio,setStudioPlan}=await import('/src/data/studioStore.ts');
      const {blankNote}=await import('/src/components/knowledge/noteDraft.ts');
      const a=(await api.createProject({name:'海湾行程'})).projectId;
      const b=(await api.createProject({name:'山间行程'})).projectId;
      await api.updateProjectPlanning(b,{kind:'subproject',action:'add',name:'春季 踏勘',task:'核对山间路线',expectedRevision:0});
      const n=await createStudio(blankNote('scope-trip'),'海湾漫游',true,false,undefined,[],undefined,undefined,
        {destination:'海湾',when:'2031-12-18',companions:'两人',start:'2031-12-18',days:2});
      await setStudioPlan(n,()=>{},{start:'2031-12-18',days:2});
      return {a,b};
    });
    await library();
    await page.locator('.qds-name').click();
    await button(/^出行日期/,setup).click();
    await drag('2032-01-06','2031-12-29');
    assert.equal(await dayCount.inputValue(),'9');
    assert.equal(await calendar.locator('[data-in-range]').count(),7);
    await shot('reverse');
    await button('取消',calendar).click();
    assert.match(await setup.innerText(),/2031-12-18/);
    assert.equal(await button(/^出行日期/,setup).evaluate(e=>e===document.activeElement),true);
    await button(/^出行日期/,setup).click();
    await page.setViewportSize({width:390,height:820});
    await calendar.locator('.qr-month').nth(1).waitFor({state:'detached'});
    await date('2031-12-29').hover();
    await page.mouse.down();
    await button('下个月',calendar).hover();
    await date('2032-01-03').waitFor();
    await date('2032-01-03').hover();
    await page.mouse.up();
    assert.equal(await dayCount.inputValue(),'6');
    assert.ok(await calendar.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await shot('compact');
    await button('日期灵活',calendar).click();
    assert.equal(await calendar.locator('[data-endpoint]').count(),0);
    await dayCount.fill('61');
    await button('确定',calendar).click();
    await calendar.getByRole('alert').waitFor();
    await page.keyboard.press('Escape');
    await calendar.waitFor({state:'hidden'});
    await page.setViewportSize({width:1440,height:960});
    await button(/^出行日期/,setup).click();
    await date('2031-12-20').press('Enter');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    assert.equal(await dayCount.inputValue(),'2');
    await drag('2031-12-29','2032-01-06');
    assert.equal(await dayCount.inputValue(),'9');
    await button('确定',calendar).click();
    await button(/^所属项目/,setup).click();
    await button('在「海湾行程」下新建子项目',picker).click();
    await picker.getByLabel('子项目名称').fill('未提交');
    await page.keyboard.press('Escape');
    assert.equal(await picker.isVisible(),true);
    assert.equal((await saved()).groups.length,3);
    await button('在「海湾行程」下新建子项目',picker).click();
    await picker.getByLabel('子项目名称').fill('春季   踏勘');
    await shot('new');
    await button('创建并选中',picker).click();
    await picker.locator('.child[aria-pressed=true]').waitFor();
    assert.match(await picker.locator('.child[aria-pressed=true]').innerText(),/春季 踏勘/);
    await shot('selected');
    const group=(await saved()).groups.find(([parent])=>parent==='海湾行程')[2];
    await confirm(picker);
    assert.match(await setup.innerText(),/海湾行程 \/ 春季 踏勘/);
    assert.equal((await saved()).owner,undefined);
    await button('保存条件',setup).click();
    await setup.waitFor({state:'hidden'});
    await library();
    const after=await saved();
    assert.deepEqual(after.owner,{project:ids.a,sub:group});
    assert.deepEqual(after.documents,[['海湾行程','春季 踏勘']]);
    assert.deepEqual(after.dates,{start:'2031-12-29',days:9});
    assert.deepEqual(after.schedules,['2031-12-29']);
    assert.equal(after.plan,9);
    assert.equal(after.tasks.length,1);
    assert.equal(after.notes,1);
    assert.equal(after.turns,0);
    await button('所属项目 · 海湾行程 / 春季 踏勘').click();
    await button('任务与日程',picker).click();
    await button('关联任务 核对山间路线',picker).click();
    await confirm(picker);
    const linked=await saved();
    assert.deepEqual(linked.owner,after.owner);
    assert.equal(linked.links[0].task,after.tasks[0][3]);
    await page.locator('.qds-trip-owner').click();
    await picker.getByLabel('搜索项目').fill('山间行程');
    await picker.locator('.child').click();
    await confirm(picker);
    const moved=await saved();
    assert.equal(moved.owner.project,ids.b);
    assert.notEqual(moved.owner.sub,group);
    assert.deepEqual(moved.documents,[['山间行程','春季 踏勘']]);
    assert.deepEqual(moved.tasks,after.tasks);
    assert.deepEqual(moved.links,linked.links);
    await button('首页',page.getByRole('navigation',{name:'主导航'})).click();
    await page.locator('.qds-inline-owner').click();
    await picker.getByLabel('搜索项目').fill('海湾行程');
    await picker.locator('.child').click();
    await confirm(picker);
    await page.getByLabel('写下想法',{exact:true}).fill('核对海湾路线');
    await button('快捷操作').first().click();
    await button('发任务').first().click();
    const task=dialog('新建任务');
    await button('下一步',task).click();
    assert.equal(await task.getByLabel('所属子项目').inputValue(),group);
    await button('创建任务',task).click();
    await task.waitFor({state:'hidden'});
    assert.ok((await saved()).tasks.some(([p,g,t])=>p==='海湾行程'&&g==='春季 踏勘'&&t==='核对海湾路线'));
    assert.deepEqual(errors,[]);
    console.log('PASS date drag, keyboard, cancellation, child IDs, reload, task linkage, move and home task creation.');
  }catch(error){
    console.error((await page.locator('body').innerText()).slice(-720));await shot('error');throw error;
  }
});
