import assert from 'node:assert/strict';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({headless:true,channel:'chrome'});
try {
  const page=await browser.newPage({viewport:{width:1200,height:405},locale:'zh-CN'});
  page.setDefaultTimeout(6500);
  const placeTitles=['第一站海岸','第二站街区','第三站展馆'];
  const name='海岸与城市旅行';
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173');
  const nav=page.getByRole('navigation',{name:'主导航'});
  await nav.waitFor();
  await page.evaluate(async({placeTitles,name})=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {blankNote}=await import('/src/components/knowledge/noteDraft.ts');
    const {mutateKnowledge}=await import('/src/data/knowledgeStore.ts');
    if(window.quandeckDesktop || (await api.listProjects()).length)throw Error('Must use an isolated, empty browser profile');
    const project=await api.createProject({name,description:'查询城市中值得参观的景点'});
    if(!project.ok)throw Error(project.message);
    const note=blankNote('trip-scroll-source');
    note.title='想去的三站';
    note.body='想去这三个地点。';
    note.records=placeTitles.map((title,i)=>({id:'place-'+i,title,body:'我的收藏 '+title,
      createdAt:new Date(Date.UTC(2026,6,1,10,0,3-i)).toISOString(),project:{id:project.projectId,name}}));
    await mutateKnowledge(library=>library.notes.push(note));
  },{placeTitles,name});
  await page.reload({timeout:60000});
  await nav.getByRole('button',{name:'项目管理',exact:true}).click();
  await page.getByRole('button',{name:'打开项目：'+name,exact:true}).click();
  const project=page.getByRole('main',{name:'项目空间'});
  const guide=project.getByRole('button',{name:'行程攻略',exact:true});
  await guide.click();
  const planner=page.getByLabel('旅行攻略编辑器',{exact:true}).filter({visible:true});
  const third=planner.getByRole('button',{name:/第三站展馆.*详情/});
  await planner.getByRole('tab',{name:'想去',exact:true}).click();
  await planner.getByRole('heading',{name:'想去',exact:true}).waitFor();
  assert.equal(await planner.getByRole('button',{name:/详情$/}).count(),3);

  // Position the pointer over the embedded planner as on a real trackpad. A Playwright
  // locator.click() would scroll the third entry into view and mask a wheel-chain bug.
  async function wheelInsidePlanner() {
    const hit=await planner.evaluate(el=>{
      const box=el.getBoundingClientRect();
      const x=Math.floor((box.left+Math.min(innerWidth,box.right))/2);
      const y=Math.floor((Math.max(0,box.top)+Math.min(innerHeight,box.bottom))/2);
      return {x,y,inside:el.contains(document.elementFromPoint(x,y))};
    });
    assert.ok(hit.inside,'pointer is over the visible guide');
    await page.mouse.move(hit.x,hit.y);
    await page.mouse.wheel(0,900);
  }
  function onScreen(el) {
    const {left,right,top,bottom}=el.getBoundingClientRect();
    return top>=0 && bottom<=innerHeight && el.contains(document.elementFromPoint((left+right)/2,(top+bottom)/2));
  }
  async function waitUntilReachable(button,reason){
    const buttonHandle=await button.elementHandle();
    await assert.doesNotReject(()=>page.waitForFunction(onScreen,buttonHandle,{timeout:3000}),reason);
  }
  assert.equal(await third.evaluate(onScreen),false,'the third idea starts below the viewport');
  await wheelInsidePlanner();
  await waitUntilReachable(third,'a real wheel gesture over the embedded planner reveals the third idea');
  await third.click();
  await planner.getByText('我的收藏 第三站展馆',{exact:true}).waitFor();
  await project.getByRole('button',{name:'任务',exact:true}).click();
  await project.getByRole('button',{name:'资料与成果',exact:true}).click();
  await guide.click();
  const wanted=planner.getByRole('tab',{name:'想去',exact:true});
  await wanted.click();
  await wanted.focus();
  await page.keyboard.press('PageDown');
  await waitUntilReachable(third,'PageDown from the ideas tab reveals the last idea');

  await nav.getByRole('button',{name:'帮你记',exact:true}).click();
  await page.getByRole('button',{name:'想去的三站',exact:true}).click();
  await page.getByRole('button',{name:name+' · 行程攻略',exact:true}).click();
  await planner.getByRole('tab',{name:'想去',exact:true}).click();
  await planner.getByRole('heading',{name:'想去',exact:true}).waitFor();
  assert.equal(await planner.getByRole('button',{name:/详情$/}).count(),3);
  await wheelInsidePlanner();
  await waitUntilReachable(third,'the note scrolls from within its guide to the last idea');
  await third.click();
  await planner.getByText('我的收藏 第三站展馆',{exact:true}).waitFor();
  await page.keyboard.press('Meta+k');
  const query=page.getByRole('textbox',{name:'搜索项目、笔记、任务或成果'});
  await query.fill(name);
  await query.press('Enter');
  await page.getByRole('list',{name:'查找结果'}).getByRole('button').filter({has:page.getByText(name,{exact:true})}).click();
  await project.getByRole('button',{name:'项目对话',exact:true}).click();
  await page.getByRole('button',{name:'打开项目收藏'}).click();
  await page.getByRole('tab',{name:'旅行攻略',exact:true}).click();
  await planner.getByRole('tab',{name:'想去',exact:true}).click();
  await third.click();
  const drawerScroll=planner.locator('.qtrip-scroll');
  await page.setViewportSize({width:900,height:490});
  const drawerBox=await drawerScroll.boundingBox();
  assert.ok(await drawerScroll.evaluate(el=>el.scrollHeight>el.clientHeight),'the drawer has its own scroll range');
  await page.mouse.move(drawerBox.x+drawerBox.width/2,drawerBox.y+drawerBox.height/2);
  await page.mouse.wheel(0,900);
  await page.waitForFunction(el=>el.scrollTop>0,await drawerScroll.elementHandle());
  console.log('PASS: three candidates reached by project wheel and PageDown, note wheel, and independent drawer scrolling.');
} finally {await browser.close();}
