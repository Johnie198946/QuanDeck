// Isolated browser profile, no connected services or user projects.
import assert from 'node:assert/strict';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const origin=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
await withIsolatedPage({viewport:{width:1440,height:880},reducedMotion:'no-preference'},async page=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  await page.goto(origin);
  const rail=page.locator('.qr-library-rail');
  const drawer=page.locator('dialog.qr-desk-drawer');
  const button=(name,scope=rail)=>scope.getByRole('button',{name,exact:true});
  const visibleLabels=rail.locator('nav button>span:nth-child(2):visible,.qd-rail-report>span:visible,.qr-rail-new>span:visible');
  const labels=['首页','帮你记','帮你管','工作汇报','新建'];
  await button('首页').waitFor();
  assert.deepEqual(await rail.locator('nav button,.qd-rail-report,.qr-rail-new').evaluateAll(nodes=>
    nodes.map(node=>node.getAttribute('aria-label'))),labels);
  assert.equal((await rail.boundingBox()).width,56);
  assert.equal(await visibleLabels.count(),0);
  const project=button('帮你管');
  const expected=await project.boundingBox();
  assert.equal(expected.width,38);
  await project.hover();
  await page.waitForFunction(()=> {
    const node=document.querySelector('[data-activity-control="nav.projects"]');
    const hint=getComputedStyle(node,'::after');
    return node.getBoundingClientRect().width>52 && hint.opacity==='1' && hint.content.includes('帮你管');
  });
  assert.equal(await button('首页').getAttribute('aria-current'),'page');
  await page.mouse.move(900,5);
  await page.waitForFunction(width=>
    document.querySelector('[data-activity-control="nav.projects"]').getBoundingClientRect().width===width,expected.width);
  assert.deepEqual(await project.boundingBox(),expected);
  await button('首页').focus();
  await page.keyboard.press('Tab');
  assert(await button('帮你记').evaluate(node=>document.activeElement===node));
  await page.keyboard.press('Tab');
  assert(await project.evaluate(node=>document.activeElement===node));
  await page.waitForFunction(()=>getComputedStyle(document.activeElement,'::after').opacity==='1');
  await page.keyboard.press('Enter');
  await page.getByRole('main',{name:'项目管理'}).waitFor();
  assert.equal(await project.getAttribute('aria-current'),'page');
  const content=page.locator('#qd-page-content');
  assert(await content.evaluate(el=>el===document.activeElement),'Enter should skip the remaining rail controls');
  await page.keyboard.press('Tab');
  assert(await content.evaluate(el=>el.contains(document.activeElement)));
  await button('首页').click();
  await button('展开导航').press('Enter');
  await drawer.waitFor();
  assert.deepEqual(await drawer.locator('.qr-drawer-primary button').allTextContents(),labels.slice(0,4));
  await drawer.getByRole('button',{name:/^我的项目/}).press('Enter');
  await page.getByRole('main',{name:'项目管理'}).waitFor();
  assert(await content.evaluate(el=>el===document.activeElement),'keyboard selection must not return to the menu opener');
  await page.keyboard.press('Tab');
  assert(await content.evaluate(el=>el.contains(document.activeElement)));
  await button('展开导航').press('Enter');
  await button('帮你找',drawer).press('Enter');
  await page.getByLabel('搜索项目、笔记、任务或成果',{exact:true}).and(page.locator(':focus')).waitFor();
  await button('首页').click();
  await button('新建').press('Enter');
  await button('新建项目',drawer).waitFor();
  await page.keyboard.press('Escape');
  await drawer.waitFor({state:'hidden'});
  await button('新建').and(page.locator(':focus')).waitFor();
  await button('展开导航').press('Enter');
  await button('日程待办',drawer).press('Enter');
  const panel=page.getByRole('region',{name:'日程',exact:true});
  const views=panel.getByRole('group',{name:'日程视图'});
  await views.waitFor();
  for(const width of [680,560,490,430,390,375,320]){
    await page.setViewportSize({width,height:700});
    for(const label of ['成果库','日程']){
      const target=views.getByRole('button',{name:label,exact:true});
      const readable=await target.evaluate(el=>{
        const rect=el.getBoundingClientRect();
        return el.scrollWidth<=el.clientWidth+1&&[.2,.5,.8].every(f=>
          el.contains(document.elementFromPoint(rect.x+rect.width*f,rect.y+rect.height/2)));
      });
      assert(readable,label+' is legible and unobstructed at '+width+' px');
      await target.click();
      assert.equal(await target.getAttribute('aria-pressed'),'true');
    }
  }
  await page.setViewportSize({width:1440,height:880});
  await page.reload();
  await button('首页').waitFor();
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await rail.evaluate(el=>getComputedStyle(el).transitionProperty),'none',
    'reduced motion must not animate a resize of the navigation hit areas');
  await project.hover();
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('[data-activity-control="nav.projects"]'),'::after').opacity==='1');
  assert.deepEqual(await project.boundingBox(),expected);
  for(const width of [601,600,390,320]){
    await page.setViewportSize({width,height:700});
    assert.equal((await rail.boundingBox()).width,width>600?56:width);
    assert.deepEqual(await visibleLabels.allTextContents(),width>600?[]:labels);
    // Desktop hints intentionally extend outside the rail. The document and
    // the actual button hit targets must still fit at the breakpoint.
    const geometry=await rail.evaluate(node=>{
      const box=node.getBoundingClientRect();
      if (box.bottom>innerHeight) throw Error('navigation extends past the resized window');
      const buttons=Array.from(node.querySelectorAll('button[data-dock]')).filter(el=>el.offsetWidth);
      const missed=buttons.filter(el=>{
        const rect=el.getBoundingClientRect();
        return rect.left<box.left || rect.right>box.right ||
          !el.contains(document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2));
      });
      return {rail:node.clientWidth,withHints:node.scrollWidth,document:document.documentElement.scrollWidth,
        missed:missed.map(el=>el.getAttribute('aria-label'))};
    });
    console.log(width,geometry);
    assert.deepEqual(geometry.missed,[]);
    assert.equal(geometry.document,width);
    if(width<=600)assert.equal(geometry.withHints,geometry.rail);
  }
  assert.deepEqual(errors,[]);
  console.log('PASS desktop rail, hover, keyboard, project shortcut, new menu, reload and compact layout');
});
