import assert from 'node:assert/strict';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
await withIsolatedPage({viewport:{width:1200,height:840}},async page=>{
  const app=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
  page.setDefaultTimeout(6500);
  const photo='https://example.test/landmark.png';
  await page.route(photo,route=>route.fulfill({contentType:'image/png',body:Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64')}));
  await page.goto(app,{timeout:60000});
  const nav=page.getByRole('navigation',{name:'主导航'});
  await nav.waitFor({timeout:60000});
  const name='海岸线旅行';
  await page.evaluate(async({name,photo})=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {emptyTripPlan,newTripItem}=await import('/src/data/tripPlan.ts');
    const {saveTripPlan}=await import('/ui/workbench/tripPlanStore.ts');
    if(window.quandeckDesktop || (await api.listProjects()).length)throw Error('Needs an isolated, empty profile');
    const {projectId}=await api.createProject({name});
    const plan=emptyTripPlan(name);
    plan.ideas=['海滨公园','水族馆','灯塔'].map((title,i)=>({...newTripItem(title),body:'请关注**游览重点**和海景。',
      place:{label:title,lat:37+i*.01,lon:139},images:[{name:title+'照片',url:photo}]}));
    await saveTripPlan(projectId,name,plan);
  },{name,photo});
  await page.reload({timeout:60000});
  async function openGuide() {
    await nav.waitFor({timeout:60000});
    await nav.getByRole('button',{name:'帮你管',exact:true}).click();
    await page.getByRole('button',{name:'打开项目：'+name,exact:true}).click();
    await page.getByRole('button',{name:'行程攻略',exact:true}).click();
    await page.getByRole('tab',{name:'想去',exact:true}).click();
  }
  await openGuide();
  const planner=page.getByLabel('旅行攻略编辑器',{exact:true}).filter({visible:true});
  const rows=planner.locator('.qtrip-sortable .qtrip-row');
  const titles=planner.locator('.qtrip-row-copy > strong');
  const first=rows.filter({hasText:'海滨公园'}), end=rows.filter({hasText:'灯塔'});
  const images=planner.locator('.qtrip-thumb img');
  await page.waitForFunction(()=>Array.from(document.querySelectorAll('.qtrip-thumb img')).filter(image=>image.complete && image.naturalWidth>0).length===3);
  assert.equal(await images.count(),3);
  assert.equal(await planner.locator('.qtrip-place-chip').count(),3);
  await end.scrollIntoViewIfNeeded();
  await page.evaluate(()=>{
    window.rowAnimations=[];
    const animate=Element.prototype.animate;
    Element.prototype.animate=function(...args) {
      const run=animate.apply(this,args);
      if(this.matches('li[data-trip-row],li[data-trip-row] > .qtrip-card'))window.rowAnimations.push(run);
      return run;
    };
  });
  const box=await end.boundingBox();
  await first.dragTo(end,{targetPosition:{x:40,y:box.height-5}});
  await planner.getByText('顺序已保存',{exact:true}).waitFor();
  assert.deepEqual(await titles.allTextContents(),['水族馆','灯塔','海滨公园']);
  assert.ok(await page.evaluate(()=>window.rowAnimations.some(run=>run.id==='qd-trip-reorder')),'neighbouring cards animate into their slots');
  assert.ok(await first.evaluate(button=>window.rowAnimations.some(run=>
    run.id==='qd-trip-landing'&&run.effect?.target===button.closest('.qtrip-card'))),'only the saved card is marked');
  await page.emulateMedia({reducedMotion:'reduce'});
  await first.focus();
  await page.evaluate(()=>window.rowAnimations=[]);
  await first.press('Alt+ArrowUp');
  await page.waitForFunction(()=>document.querySelectorAll('.qtrip-row-copy > strong')[1]?.textContent==='海滨公园');
  await planner.getByText('顺序已保存',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.rowAnimations.filter(run=>run.id.startsWith('qd-trip-')).length),0);
  await page.emulateMedia({reducedMotion:'no-preference'});
  await first.dblclick();
  const detail=planner.getByRole('textbox',{name:'详情',exact:true});
  await detail.locator('strong').getByText('游览重点',{exact:true}).waitFor();
  await detail.fill('沿海步行，留出拍照时间');
  // Home/End scroll a macOS editor. Select the actual editable range and verify
  // it begins as plain text, so existing bold formatting cannot satisfy this test.
  assert.equal(await detail.locator('strong,b').count(),0);
  const selected=await detail.evaluate(editor=>{
    const range=new Range();
    range.selectNodeContents(editor);
    const selection=window.getSelection();
    selection.removeAllRanges(); selection.addRange(range);
    return selection.toString();
  });
  assert.equal(selected,'沿海步行，留出拍照时间');
  await planner.getByRole('button',{name:'加粗',exact:true}).click();
  await detail.locator('strong,b').filter({hasText:selected}).waitFor();
  await planner.getByRole('button',{name:'保存条目',exact:true}).click();
  await planner.getByText('条目已保存在本机',{exact:true}).waitFor();
  await page.reload({timeout:60000});
  await openGuide();
  assert.deepEqual(await titles.allTextContents(),['水族馆','海滨公园','灯塔']);
  await first.click();
  await planner.locator('.qtrip-detail strong').filter({hasText:selected}).waitFor();
  assert.equal(await planner.getByRole('button',{name:/^(编辑条目|上移|下移)$/}).count(),0);
  const header=page.locator('.qspace-top');
  const back=header.getByRole('button',{name:'返回上一页',exact:true});
  assert.equal(await back.evaluate(el=>getComputedStyle(el).borderTopWidth),'0px');
  await planner.getByRole('tab',{name:'日历',exact:true}).click();
  await back.click();
  assert.equal(await planner.getByRole('tab',{name:'想去',exact:true}).getAttribute('aria-selected'),'true');
  await header.getByRole('button',{name:'资料与成果'}).click();
  await page.getByRole('button',{name:'资料收藏',exact:true}).click();
  await back.click();
  await back.click();
  assert.equal(await planner.getByRole('tab',{name:'想去',exact:true}).getAttribute('aria-selected'),'true');
  await header.getByRole('button',{name:'任务',exact:true}).click();
  assert.equal(await header.getByRole('button',{name:'任务',exact:true}).getAttribute('aria-current'),'page');
  await back.click();
  assert.equal(await header.getByRole('button',{name:'资料与成果',exact:true}).getAttribute('aria-current'),'page');
  await back.click();
  await planner.getByRole('tab',{name:'每日行程',exact:true}).waitFor();
  assert.equal(await planner.getByRole('tab',{name:'每日行程',exact:true}).getAttribute('aria-selected'),'true');
  await back.click();
  await page.locator('.qdesk-overview').waitFor();
  await back.click();
  const directory=page.getByRole('button',{name:'打开项目：'+name,exact:true});
  await directory.waitFor();
  await page.waitForFunction(()=>document.activeElement?.classList.contains('qdesk-name'));
  await page.keyboard.press('Meta+k');
  const search=page.getByRole('textbox',{name:'搜索项目、笔记、任务或成果'});
  await search.fill(name);
  await search.press('Enter');
  const result=page.getByRole('list',{name:'查找结果'}).getByRole('button').filter({has:page.getByText(name,{exact:true})});
  await result.click();
  await page.getByRole('main',{name:'项目空间'}).getByRole('button',{name:'返回上一页',exact:true}).click();
  await result.waitFor();
  assert.equal(await search.inputValue(),name);
  console.log('PASS: photos and place pills load without interaction; drag preview animates, keyboard reorders, order persists; double-click edits rendered bold text and saves formatting.');
});
