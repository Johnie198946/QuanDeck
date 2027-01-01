// Project hierarchy projections have their own checks in overview-tree.test.ts.
// Exercise the same snapshots through the current project directory and board.
import assert from 'node:assert/strict';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {openWorkspace} from './fixtures/workspace-ready.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4213';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
await withIsolatedPage({viewport:{width:1440,height:1000}},async page=>{
  const errors=[];
  page.setDefaultTimeout(9500);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await page.routeWebSocket(/.*/,()=>{});
  const button=(name,root=page)=>root.getByRole('button',{name,exact:true});
  const hub=page.getByRole('main',{name:'项目管理',exact:true});
  const list=hub.getByRole('list',{name:'项目列表',exact:true});
  const shape=()=>page.evaluate(()=>{
    const library=JSON.parse(localStorage.getItem('quandeck.projects.v1'));
    return [library.activeProjectId,Object.keys(library.projects).sort().map(id=>library.projects[id].tasks)];
  });
  await openWorkspace(page,origin);
  await button('帮你管').click();
  await hub.getByRole('heading',{name:'创建你的第一个项目'}).waitFor();
  await page.evaluate(async()=>{
    if(window.quandeckDesktop)throw Error('Expected an empty test profile');
    const {createOverviewFixtures}=await import('/tests/overview-tree.fixture.ts');
    const {persistProjectLibrary}=await import('/src/data/projectStorage.ts');
    const snapshots=createOverviewFixtures();
    persistProjectLibrary({schema:1,activeProjectId:snapshots[0].project.id,
      projects:Object.fromEntries(snapshots.map(s=>[s.project.id,s])),agents:snapshots[0].agents,defaultAgent:'codex'});
  });
  await openWorkspace(page);
  await button('帮你管').click();
  await list.waitFor();
  const before=await shape();
  assert.equal(before[0],'overview-travel');
  const travel=button('打开项目：我要去泰国玩',list);
  const product=button('打开项目：QuanDeck 体验优化',list);
  await travel.waitFor();
  await product.waitFor();
  await button('打开项目：一个新的想法',list).waitFor();
  const search=hub.getByRole('searchbox',{name:'搜索项目、任务与成果'});
  await search.fill('完成产品使用说明');
  await travel.waitFor({state:'hidden'});
  await product.waitFor();
  await search.fill('曼谷与芭提雅图文攻略');
  await travel.waitFor();
  await product.waitFor({state:'hidden'});
  await search.fill('');
  await product.waitFor();
  const filter=hub.getByRole('button',{name:/^有风险/});
  await filter.click();
  await travel.waitFor();
  await product.waitFor({state:'hidden'});
  await hub.getByRole('button',{name:/^全部项目/}).click();
  await product.waitFor();
  for(const width of [320,768,1024,1440,1920]){
    await page.setViewportSize({width,height:1000});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'directory fits '+width);
    await travel.waitFor();
  }
  await page.emulateMedia({reducedMotion:'reduce'});
  const modes=hub.getByRole('navigation',{name:'项目管理视图'});
  await button('项目总览',modes).press('End');
  await page.waitForFunction(()=>document.activeElement?.getAttribute('data-tab')==='board');
  assert.equal(await button('任务看板',modes).getAttribute('aria-current'),'page');
  for(const task of ['完成产品使用说明','曼谷与芭提雅图文攻略','整理出发前物品清单']){
    await hub.getByText(task,{exact:true}).waitFor();
  }
  await hub.getByText('分工 2 / 6',{exact:true}).waitFor();
  await button('任务看板',modes).press('Home');
  await list.waitFor();
  assert.deepEqual(await shape(),before,'reading and filtering do not write to either project');
  await product.press('Enter');
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('quandeck.projects.v1')).activeProjectId==='overview-product');
  assert.deepEqual((await shape())[1],before[1]);
  assert.deepEqual(errors,[]);
  console.log('PASS project directory, task search, scope, keyboard, board and responsive layouts');
});
