/** Independently verifies the new top-level routes with a disposable browser profile. */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const origin = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4321';
const output = process.env.QUANDECK_UI_OUTPUT || 'output/product/shell-browser';
await mkdir(output,{recursive:true});
await withIsolatedPage({viewport:{width:1440,height:930},timezoneId:'Asia/Shanghai'},async page=>{
  const errors=[];
  const externalRequests=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin===origin) return route.continue();
    externalRequests.push(url.hostname);
    return route.abort();
  });
  await page.goto(origin,{waitUntil:'domcontentloaded',timeout:90000});
  const nav=page.getByRole('navigation',{name:'主导航'});
  await nav.getByRole('button',{name:'首页',exact:true}).waitFor({timeout:45000});
  const btn=(scope,name)=>scope.getByRole('button',{name,exact:true});
  const drawer=page.getByRole('dialog',{name:'工作台导航'});
  const menu=async(name,verify=false)=>{
    await btn(page,'展开导航').click();
    await drawer.waitFor();
    if(verify)for(const other of ['首页','帮你记','帮你想','帮你管','帮你盯','帮你找']){
      await btn(drawer,other).waitFor();
    }
    await btn(drawer,name).click();
    await drawer.waitFor({state:'hidden'});
  };
  assert.deepEqual(await nav.getByRole('button').allTextContents(),['首页','帮你记','帮你管']);
  const schedule = page.getByRole('region', { name: '日程', exact: true });
  await schedule.getByRole('heading', { name: '我的日程' }).waitFor();
  await schedule.getByRole('group', { name: '选择日程日期' }).waitFor();
  await schedule.getByText('这一天没有日程',{exact:true}).waitFor();
  assert.equal(await page.getByRole('region', { name: '待核对的资料关联' }).count(), 0);
  await page.keyboard.press('Tab');
  assert.equal(await page.locator(':focus').textContent(), '跳到页面内容');
  await page.keyboard.press('Enter');
  assert.equal(await page.locator(':focus').getAttribute('id'), 'qd-page-content');

  await menu('记下灵感');
  await page.getByLabel('笔记标题',{exact:true}).fill('测试记录');
  const noteBody=page.getByRole('textbox',{name:'笔记正文',exact:true});
  await noteBody.fill('小型展览手册，明天核对展板目录。');
  await btn(nav,'首页').click();
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')||'{}').notes?.some(n=>n.title==='测试记录'));
  await menu('记下灵感');
  assert.equal(await page.getByLabel('笔记标题',{exact:true}).inputValue(), '');
  await menu('测试记录');
  assert.equal(await page.getByLabel('笔记标题',{exact:true}).inputValue(), '测试记录');
  await nav.getByRole('button',{name:'首页',exact:true}).click();
  await page.evaluate(async()=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {projectId}=await api.createProject({name:'小型展览',description:'交付图文手册'});
    if(!projectId) throw Error('Fixture project was not created');
    const now=new Date();
    const date=now.toLocaleDateString('sv-SE');
    for(const title of ['更新展板目录','确认门票样式','领导交办：核对展品名单','检查海报']) {
      const task=await api.createTaskWithAttachments(title,[],projectId);
      if(!task.taskId) throw Error(task.message);
      if(title==='检查海报'){
        const edit=await api.updateProjectPlanning(projectId,{kind:'task',taskId:task.taskId,expectedRevision:0,fields:{start:date,end:date}});
        if(!edit.ok) throw Error(edit.message);
      }
      const result=await api.saveTaskOutput({taskId:task.taskId,title,body:'已整理资料，等你核对。',status:'published',projectId});
      if(!result.ok) throw Error(result.message);
    }
  });
  await page.reload({waitUntil:'domcontentloaded',timeout:90000});
  const progress = page.getByRole('region', {name:'任务管理', exact:true});
  await progress.waitFor({timeout:45000});
  assert.equal(await page.getByRole('region',{name:'现在需要处理'}).count(),0);
  await btn(progress,'查看任务 检查海报').waitFor();
  await schedule.getByRole('heading',{name:'我的日程'}).waitFor();
  await page.screenshot({path:path.join(output,'home-1440.png'),animations:'disabled'});
  await progress.getByRole('button',{name:'展开任务管理'}).click();
  const boardMode=btn(progress,'任务看板');
  await boardMode.click();
  assert.equal(await boardMode.getAttribute('aria-pressed'),'true');
  assert.equal(await schedule.count(),0);
  await progress.getByRole('button',{name:'甘特图',exact:true}).click();
  const poster = progress.locator('.qhg-task').filter({hasText:'检查海报'});
  await poster.waitFor();
  await boardMode.click();
  await btn(progress,'收起任务管理').click();
  await schedule.waitFor();
  await menu('帮你盯',true);
  await page.getByRole('heading',{name:'帮你盯'}).waitFor();
  await page.screenshot({path:path.join(output,'monitor-1440.png'),animations:'disabled'});
  await page.getByRole('button',{name:'设置',exact:true}).click();
  await page.locator('#qd-account-menu').getByRole('button',{name:'个人资料'}).click();
  const settings=page.getByRole('dialog',{name:'我的设置',exact:true});
  await settings.getByRole('tab',{name:'个人资料',exact:true}).waitFor();
  assert.deepEqual(await settings.getByRole('tab').allTextContents(),['个人资料','Agent 管理','工具库','工具授权','本地知识库','地图服务','提醒','数据管理']);
  const image=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=8;
    const context=canvas.getContext('2d');
    context.fillStyle='#1247ab';
    context.fillRect(0,0,8,8);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  const avatar=Buffer.from(image,'base64');
  await page.getByLabel('选择头像').setInputFiles({name:'profile.png',mimeType:'image/png',buffer:avatar});
  await page.getByText('头像已保存',{exact:true}).waitFor();
  await page.getByRole('button',{name:'关闭我的设置'}).click();
  await page.locator('.qd-product-avatar img').first().waitFor({timeout:45000});
  await menu('帮你找');
  const search=page.getByRole('textbox',{name:'搜索项目、笔记、任务或成果'});
  await search.fill('小型展览');
  await search.press('Enter');
  await page.getByRole('list',{name:'查找结果'}).getByRole('button',{name:/小型展览/}).first().waitFor();
  await page.reload({waitUntil:'domcontentloaded',timeout:90000});
  await page.locator('.qd-product-avatar img').first().waitFor({timeout:45000});
  await page.getByRole('heading',{name:'项目任务'}).waitFor({timeout:45000});
  await page.setViewportSize({width:360,height:800});
  await page.reload({waitUntil:'domcontentloaded',timeout:90000});
  await page.getByRole('heading',{name:'项目任务'}).waitFor({timeout:45000});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({path:path.join(output,'home-360.png'),animations:'disabled'});

  const fontSize = async selector => page.locator(selector).evaluate(element => getComputedStyle(element).fontSize);
  for (const width of [320,768,1024,1440]) {
    await page.setViewportSize({width,height:900});
    await nav.getByRole('button',{name:'首页',exact:true}).click();
    await page.locator('.qd-product-home h1').waitFor();
    // In the compact dashboard the page h1 is an accessible name. The visible
    // section heading is the control for opening the project task board.
    const heading=progress.getByRole('heading',{name:'项目任务',exact:true});
    await heading.waitFor();
    // The decorative marker extends past the button. Measure the text
    // itself, including its size, line count and clipping at both edges.
    assert(await heading.evaluate(h=>{
      const label=h.querySelector('.qd-ink-label');
      const range=document.createRange();
      range.selectNodeContents(label);
      const text=range.getBoundingClientRect(),box=h.getBoundingClientRect();
      const controls=h.closest('.qh-home-heading-row').querySelector('.qh-home-controls').getBoundingClientRect();
      return parseFloat(getComputedStyle(label).fontSize)>=15 && range.getClientRects().length===1 &&
        text.width>0 && text.left>=Math.max(box.left,0)-1 && text.right<=Math.min(box.right,controls.left,innerWidth)+1;
    }),`Readable task heading at ${width}px`);
    const homeBounds=await page.locator('.qd-product-home').boundingBox();
    const navBounds=await btn(nav,'帮你管').boundingBox();
    assert(navBounds&&homeBounds,'The project entry and home are visible');
    if(width>=1024) assert(navBounds.x + navBounds.width <= homeBounds.x + 1,`Homepage navigation on the left at ${width}px`);
    const railColor = () => page.locator('.qd-product-navigation').evaluate(el => getComputedStyle(el).backgroundColor);
    const homeRailColor = await railColor();
    if(width===320) assert(navBounds.y>=homeBounds.y&&navBounds.y+navBounds.height<=900,'Mobile navigation stays in view at the bottom');
    assert(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),`Home fits at ${width}px`);
    await menu('帮你盯',true);
    assert.equal(await railColor(), homeRailColor, 'All pages share the same navigation color');
    await page.getByRole('heading',{name:'帮你盯',exact:true}).waitFor();
    assert(parseFloat(await fontSize('.qmr-monitor h1'))>=14,`Monitor title at ${width}px`);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),`Monitor fits at ${width}px`);
    await nav.getByRole('button',{name:'帮你管',exact:true}).click();
    assert.equal(await railColor(), homeRailColor, 'Projects and home share the same navigation color');
    await page.getByRole('heading',{name:'项目管理',exact:true}).waitFor();
    assert(parseFloat(await fontSize('.qdesk h1'))>=24,`Project title at ${width}px`);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),`Project fits at ${width}px`);
    if (width === 320 || width === 1440) await page.screenshot({path:path.join(output,`project-${width}.png`),animations:'disabled'});
  }
  // The homepage combines actual project appointments with note deadlines in local time.
  await page.clock.setFixedTime(new Date('2026-11-26T09:00:00+08:00'));
  await page.evaluate(async () => {
    const { localDataSource: api } = await import('/src/data/repository.ts');
    const { mutateKnowledge } = await import('/src/data/knowledgeStore.ts');
    const project = (await api.listProjects())[0];
    const { taskId } = await api.createTaskWithAttachments('夜间布展', [], project.project.id);
    if(!taskId) throw Error('No project task for overnight agenda');
    const planId=await api.addPlan({ title:'夜间布展', taskId, kind:'fixed', date:'2026-11-25', start:'23:40', minutes:40 }, project.project.id);
    const stored=await api.getProjectSnapshot(project.project.id);
    if(!stored.plans.some(p=>p.id===planId&&p.taskId===taskId&&p.minutes===40))throw Error('Overnight entry was not saved');
    const dueAt = '2026-11-25T09:00:00Z';
    const source = 'https://example.test/guide';
    await mutateKnowledge(library => {
      const base = { createdAt:dueAt, updatedAt:dueAt, attachments:[], expansions:[], history:[], revision:1 };
      library.notes.push({ ...base, id:'agenda-note', title:'展览手册', archivedAt:dueAt, body:'核对旧稿\n' + source,
        todos:[{ id:'late', lineIndex:0, text:'核对旧稿', dueAt, createdAt:dueAt }] },
      { ...base, id:'source-note', title:'手册的资料', body:source });
    });
  });
  // The fixture writes through the repository, outside the page command bus.
  // Reopen to read the persisted project and note together.
  await page.reload({waitUntil:'domcontentloaded',timeout:90000});
  await btn(schedule,'展开日程').click({timeout:45000});
  const overnight = schedule.getByRole('listitem').filter({ hasText:'夜间布展' });
  await overnight.getByText('00:00', {exact:true}).waitFor();
  await btn(overnight,'查看日程 夜间布展').click();
  const overnightDetails=page.getByRole('dialog',{name:'夜间布展',exact:true});
  await overnightDetails.getByText('至 00:20',{exact:true}).waitFor();
  await btn(overnightDetails,'关闭详情').click();
  const late = schedule.getByRole('listitem').filter({hasText:'核对旧稿'});
  await late.getByText('逾期 1 天',{exact:true}).waitFor();
  const item=page.getByRole('dialog',{name:'核对旧稿',exact:true});
  await btn(late,'查看日程 核对旧稿').click();
  await item.getByRole('checkbox').click();
  await page.getByRole('textbox',{name:'结果说明',exact:true}).fill('已核对旧稿');
  await page.getByRole('button',{name:'保存并完成日程',exact:true}).click();
  await item.getByRole('checkbox',{checked:true}).waitFor();
  await btn(item,'关闭详情').click();
  await schedule.getByRole('button',{name:/^2026-11-27/}).click();
  assert.equal(await schedule.getByRole('listitem').count(),0,'No past plan or completed note is repeated tomorrow');
  await schedule.getByRole('button',{name:'回到今天'}).click();
  await btn(late,'查看日程 核对旧稿').click();
  await item.getByRole('checkbox').click();
  await btn(item,'关闭详情').click();
  await late.getByText('逾期 1 天',{exact:true}).waitFor();
  assert.equal(await page.getByRole('region',{name:'待核对的资料关联'}).count(),0, 'Shared note sources do not add a homepage panel');
  assert.deepEqual(externalRequests,[],'Product shell has no external styling or font requests.');
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({fixedNavigation:true,homeShowsCalendarAndBoard:true,taskManagementFocus:true,homeRailOnLeft:true,settingsEight:true,profilePersists:true,sharedSearch:true,overnightPlan:true,overdueTodo:true,homeRelationsRemoved:true,narrow360:true,consistentTitleScales:[320,768,1024,1440],errors}));
});
