// Run against a local Vite client. A fresh browser context is used for each motion preference.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {homedir} from 'node:os';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const out=process.env.QUANDECK_UI_OUTPUT||'output/project-desk';
await mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:join(homedir(),'.codex/browser-tests/chromium')});
const project='剧场换季计划',first='确认音乐厅档期',second='更新节目册的印刷报价';
async function verify(mode){
  const context=await browser.newContext({locale:'zh-CN',timezoneId:'Asia/Shanghai',viewport:{width:1380,height:870},
    reducedMotion:mode==='system'?'reduce':'no-preference'});
  await context.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  const page=await context.newPage();
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(10000);
  await page.addInitScript(()=>{
    window.animationsSeen=[];
    document.addEventListener('animationstart',event=>{
      if(/^(qp-arrived|qdesk-|qps-task-open|qps-dim)/.test(event.animationName))window.animationsSeen.push(event.animationName);
    },true);
    document.addEventListener('transitionrun',event=>{
      if(event.target.closest('.qp-journey') && ['stroke-dashoffset','translate','transform'].includes(event.propertyName)){
        window.animationsSeen.push(event.propertyName);
      }
    },true);
    new MutationObserver(records=>{
      if(records.some(r=>r.attributeName==='data-project-motion'))window.animationsSeen.push('folder');
    }).observe(document,{subtree:true,attributeFilter:['data-project-motion']});
  });
  const btn=(name,scope=page)=>scope.getByRole('button',{name,exact:true});
  const click=(name,scope)=>btn(name,scope).click();
  const shot=async name=>{
    await page.evaluate(()=>document.fonts.ready);
    await page.screenshot({path:join(out,mode+'-'+name+'.png'),animations:'disabled'});
  };
  const main=page.locator('main.qdesk:visible');
  const form=page.locator('main.qp-quick:visible');
  const space=page.locator('main.qspace:visible');
  const summary=space.locator('.qdesk-overview');
  const nav=space.getByRole('navigation',{name:'项目空间页面'});
  const dialog=page.locator('dialog.qps-task-drawer:visible');
  const task=(name,root=page)=>btn('打开任务：'+name,root);
  const settle=async()=>{
    await page.waitForFunction(()=>!document.documentElement.hasAttribute('data-project-motion'));
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  };
  const noSpill=async region=>assert.deepEqual(await region.evaluate(el=>[el,...el.querySelectorAll(
    '.qdesk-canvas,.qdesk-heading,.qdesk-line,.qdesk-layout,.qspace-inner,.qspace-top,.qps-task-drawer-head,.qps-task-facts,.qps-task-drawer-body'
  )].filter(e=>e.clientWidth>0&&e.scrollWidth>e.clientWidth+2).map(e=>e.className)),[]);
  try{
    await page.goto(origin,{timeout:60000});
    await btn('帮你管').waitFor();
    if(mode==='app'){
      await page.evaluate(()=>{
        const key='quandeck.preferences.v1';
        localStorage.setItem(key,JSON.stringify({...JSON.parse(localStorage.getItem(key)||'{}'),reduceMotion:true}));
        window.dispatchEvent(new Event('quandeck:preferences'));
      });
      await page.waitForFunction(()=>document.documentElement.dataset.motion==='reduced');
    }
    await click('帮你管');
    await main.waitFor();
    if(mode==='full')await shot('empty');
    await click('新建项目',main);
    const input=form.getByLabel('项目名称');
    await input.fill('  ');
    assert.equal(await btn('创建项目',form).isDisabled(),true);
    await input.fill('城市展厅改造');
    await input.press('Enter');
    await btn('添加第一项任务',summary).waitFor();
    assert.equal(await summary.getByRole('progressbar').count(),0);
    await click('返回上一页',space);
    await main.waitFor();await settle();
    await click('新建项目',main);
    await input.fill(project);
    await form.getByLabel('第一项任务').fill(first);
    if(mode==='full'){
      await shot('create');
      await page.keyboard.press('Escape');
      await click('新建项目',main);
      await input.waitFor();
      assert.equal(await input.inputValue(),project);
      assert.equal(await form.getByLabel('第一项任务').inputValue(),first);
    }
    await click('创建项目',form);
    await task(first,summary).waitFor();
    assert.deepEqual((await nav.getByRole('button').allInnerTexts()).map(t=>t.trim()),['概览','任务','日程','看板','时间线','资料与成果']);
    await click('返回上一页',space);
    const title=btn('打开项目：'+project,main);
    await title.waitFor();await settle();
    await title.press('Enter');await summary.waitFor();await settle();
    await task(first,summary).click();
    await dialog.waitFor();await dialog.getByText(first,{exact:true}).first().waitFor();
    await settle();
    await dialog.evaluate(el=>Promise.allSettled(el.getAnimations().map(a=>a.finished)));
    assert.equal(await dialog.evaluate(el=>Math.abs(el.getBoundingClientRect().right-innerWidth)<2),true);
    assert.ok(await dialog.evaluate(el=>el.clientWidth<innerWidth*.75));
    if(mode==='app')assert.equal(await page.locator('html').getAttribute('data-motion'),'reduced');
    const observed=[...new Set(await page.evaluate(()=>window.animationsSeen))];
    console.log('Motion',mode,observed);
    if(mode==='full'){
      assert.ok(observed.includes('folder'));
      assert.ok(observed.includes('qdesk-file'));
      assert.ok(observed.includes('stroke-dashoffset'));
      assert.ok(observed.includes('qp-arrived'));
      assert.ok(observed.includes('qps-task-open'));
    }else assert.deepEqual(observed,[]);
    await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
    assert.equal(await task(first,summary).evaluate(e=>e===document.activeElement),true);
    if(mode!=='full')return;
    await click('新建任务',summary);
    const create=page.getByRole('dialog',{name:'新建任务'});
    assert.equal(await create.getByLabel('任务背景').isVisible(),false);
    await create.getByLabel('任务名称').fill(second);await shot('add-task');
    await click('创建任务',create);await dialog.waitFor();await shot('drawer');
    assert.equal(await dialog.getByRole('heading',{name:second}).count(),1);
    assert.equal(await dialog.getByText(second,{exact:true}).count(),1);
    await click('补充任务说明和附件',dialog);
    const brief=dialog.getByRole('form',{name:'编辑任务背景'});
    await brief.getByLabel('任务背景文字').fill('只在当前项目核对');
    await click('取消',brief);
    await btn('补充任务说明和附件',dialog).waitFor();
    await click('写进展 · '+second,dialog);
    const progress=dialog.getByRole('region',{name:'任务进展'});
    const editor=progress.getByRole('textbox',{name:'写项目进展'});
    await editor.waitFor();
    assert.equal(await page.locator('dialog[open]:visible').count(),1);
    assert(await editor.evaluate(el=>el===document.activeElement));
    const log='印刷厂已回复，明天核对色样。';
    await editor.fill(log);
    await shot('progress');
    await page.keyboard.press('Escape');await editor.waitFor({state:'hidden'});
    await dialog.waitFor();
    await progress.getByText('继续写进展').waitFor();
    await click('关闭任务面板',dialog);
    await task(second,summary).waitFor();
    await click('完成任务 · '+first,summary);await click('取消',page.locator('.qd-task-disposition'));
    assert.equal(await summary.getByRole('progressbar').getAttribute('aria-valuenow'),'0');
    await click('完成任务 · '+first,summary);await click('确认完成');
    await summary.locator('[aria-valuenow="1"]').waitFor();
    assert.equal(await summary.getByRole('progressbar').getAttribute('aria-valuemax'),'2');
    await btn('概览',nav).press('ArrowRight');
    await btn('查看任务 '+first,space).click();
    await click('重新打开 · '+first,dialog);await click('重新打开',page.locator('.qd-task-disposition'));
    await btn('完成任务 · '+first,dialog).waitFor();await click('关闭任务面板',dialog);
    await click('概览',nav);
    await summary.locator('[aria-valuenow="0"]').waitFor();
    await click('完成任务 · '+first,summary);await click('确认完成');
    await summary.locator('[aria-valuenow="1"]').waitFor();
    await shot('overview');
    await click('返回上一页',space);await title.waitFor();await settle();
    assert.equal(await title.evaluate(el=>el===document.activeElement),true);
    const search=main.getByRole('searchbox');
    await search.fill('档期');
    assert.equal(await main.locator('.qdesk-row').count(),1);
    await task(first,main).click();await btn('重新打开 · '+first,dialog).waitFor();
    await click('关闭任务面板',dialog);
    await title.click();await summary.waitFor();await settle();
    await btn('概览',nav).press('End');
    await click('资料收藏',space);await space.locator('.qspace-inner').waitFor();
    await click('返回上一页',space);
    await space.locator('.qdesk-resources').waitFor();
    await click('返回上一页',space);
    assert.equal(await search.inputValue(),'档期');
    await search.clear();
    await click('更多操作：城市展厅改造',main);await click('固定项目');
    await page.waitForFunction(()=>document.querySelector('.qdesk-name')?.textContent.includes('城市展厅改造'));
    await click('更多操作：城市展厅改造',main);await btn('取消固定').waitFor();await page.keyboard.press('Escape');
    for(const [width,height] of [[1440,900],[1024,760],[800,680],[600,700],[390,844]]){
      await page.setViewportSize({width,height});
      await settle();await noSpill(main);await shot('projects-'+width);
      await title.click();await summary.waitFor();await settle();
      await noSpill(space);
      if(width===390||width===1440){
        await shot('overview-'+width);
        await task(second,summary).click();await dialog.waitFor();await settle();await noSpill(dialog);await shot('detail-'+width);
        await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
      }
      await click('返回上一页',space);await main.waitFor();await settle();
    }
    await page.setViewportSize({width:1360,height:850});
    await click('首页');await btn('打开项目：'+project).click();await summary.waitFor();
    await click('返回上一页',space);
    await btn('打开项目：'+project).waitFor();
    const query=async name=>{
      await page.keyboard.press(process.platform==='darwin'?'Meta+k':'Control+k');
      await page.getByLabel('搜索项目、笔记、任务或成果').fill(name);await click('搜索');
      await page.locator('.qd-knowledge-hit').filter({hasText:name}).first().click();
    };
    await query(project);await summary.waitFor();await click('返回上一页',space);
    await page.locator('.qd-knowledge-hit:visible').first().waitFor();
    await click('首页');await query(second);await dialog.waitFor();
    await btn('关闭任务面板',dialog).click();
    await page.reload({timeout:60000});await click('帮你管');
    assert.equal(await main.locator('.qdesk-name').first().innerText(),'城市展厅改造');
    await title.click();await summary.waitFor();
    assert.equal(await summary.getByRole('progressbar').getAttribute('aria-valuenow'),'1');
    await task(second,summary).waitFor();
    assert.equal(await task(first,summary).count(),0);

    await click('编辑项目',summary);
    const dialogSettings=page.getByRole('dialog',{name:'项目设置'});
    const save=btn('保存修改',dialogSettings);
    await save.waitFor();
    for(const [width,height] of [[1440,900],[900,372],[390,844],[320,560]]){
      await page.setViewportSize({width,height});await settle();
      assert(await save.evaluate(el=>{
        const r=el.getBoundingClientRect();
        return r.bottom<=innerHeight&&r.right<=innerWidth&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      }),'settings save target must be visible and clickable');
    }
    await page.setViewportSize({width:1360,height:850});
    await click('松绿',dialogSettings);await save.click();
    await dialogSettings.waitFor({state:'hidden'});
    await page.waitForFunction(()=>getComputedStyle(document.querySelector('.qdesk-overview .qdesk-folder')).color==='rgb(93, 137, 116)');
    await click('首页');
    await click('所属项目');
    const owner=page.getByRole('dialog',{name:'项目与参考资料'});
    await click(project,owner);await click('确认',owner);
    const note='音乐厅物料清单';
    const idea=page.locator('textarea[aria-label=写下想法]:visible');
    await idea.fill(note);await page.locator('button.qr-primary-action:visible').filter({hasText:'记下'}).first().waitFor();await idea.press('Enter');
    const paragraph=page.getByLabel('正文段落 1',{exact:true});
    await paragraph.fill('先核对节目册的印刷数量。');
    await page.waitForFunction(title=>JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes
      .some(n=>n.title===title&&n.body.includes('先核对节目册的印刷数量。')),note);
    assert.equal(await page.locator('header').getByText('已存本机',{exact:true}).count(),0);
    await click('首页');await click('打开项目：'+project);await summary.waitFor();
    const backlink=btn('返回项目');
    await click(/关联笔记/,summary);
    await click('打开项目文档 '+note,space);
    await paragraph.waitFor();
    assert.equal(await page.locator('.qd-product-legacy-bar:visible').count(),0);
    await backlink.click();await space.waitFor();
    await click('概览',nav);await summary.waitFor();
    await click('返回上一页',space);
    await btn('打开项目：'+project).waitFor();
    assert.equal(await main.count(),0);
    await click('帮你管');await search.fill('物料清单');
    await click('打开项目文档 '+note,main);
    await paragraph.waitFor();await btn('返回项目管理').press('Enter');
    assert.equal(await search.inputValue(),'物料清单');
    assert.equal(await title.locator('.qdesk-folder').evaluate(el=>getComputedStyle(el).color),'rgb(93, 137, 116)');
    await title.click();await task(second,summary).click();await click('写进展 · '+second,dialog);
    assert.equal(await editor.inputValue(),log);
    await page.setViewportSize({width:390,height:760});await settle();
    await noSpill(dialog);await shot('progress-mobile');
    await editor.press('Control+Enter');
    await progress.getByText(log,{exact:true}).waitFor();
    assert.equal(await dialog.locator('.qps-task-status').innerText(),'进行中');
    await noSpill(dialog);
    await page.setViewportSize({width:1360,height:850});await settle();
    await shot('progress-saved');
    await click('写进展 · '+second,dialog);
    assert.equal(await editor.inputValue(),'');
    await click('收起',progress);
    await page.reload();
    const targets=await page.evaluate(async text=>{
      const {localDataSource:api}=await import('/src/data/repository.ts');
      return (await api.listProjects()).flatMap(s=>Object.values(s.tasks)).flatMap(t=>
        (t.personalRecords||[]).filter(i=>i.text===text&&i.progressOrigin?.kind==='project').map(()=>t.title));
    },log);
    assert.deepEqual(targets,[second]);
  }catch(error){
    await shot('error').catch(()=>{});
    throw error;
  }finally{
    await context.close();
    assert.deepEqual(errors,[]);
  }
}
try{
  for(const mode of ['full','system','app'])await verify(mode);
  console.log('PASS project desk · draft · create · complete/reopen · pin · find · keyboard · persistence · three motion settings · five widths · settings · linked notes');
}finally{await browser.close()}
