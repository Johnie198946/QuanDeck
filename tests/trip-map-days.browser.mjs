import assert from 'node:assert/strict';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
await withIsolatedPage({viewport:{width:1440,height:760},serviceWorkers:'block'},async page=>{
  page.setDefaultTimeout(7000);
  const origin=new URL(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173').origin;
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  let frameLoads=0;
  await page.route('**/trip-map-reopen-frame/*',route=>{
    frameLoads++;
    return route.fulfill({contentType:'text/html',body:'<!doctype html><p>地图已加载</p>'});
  });
  await page.goto(origin);
  const nav=page.getByRole('navigation',{name:'主导航'});
  await nav.waitFor({timeout:45000});
  const name='海岸行程联动测试';
  await page.evaluate(async name=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {saveTripPlan}=await import('/ui/workbench/tripPlanStore.ts');
    const {emptyTripPlan,newTripDay,newTripItem}=await import('/src/data/tripPlan.ts');
    if(window.quandeckDesktop || (await api.listProjects()).length)throw Error('Requires an empty browser profile');
    const {projectId}=await api.createProject({name,outcomeNoteTemplate:'travel'});
    const trip=emptyTripPlan(name);
    const makePoint=(label,lat,lon)=>({label,lat,lon});
    const park=makePoint('海岸公园',10,20),cafe=makePoint('海边咖啡馆',10.05,20.03);
    const hotel=makePoint('海湾酒店',11,21),museum=makePoint('海湾博物馆',11.02,21.01);
    const longDescription=Array(24).fill('沿海岸步行后在此休息。').join('\n\n');
    trip.days[0].items=[{...newTripItem(park.label),place:park,body:longDescription},{...newTripItem(cafe.label),place:cafe}];
    trip.days.push({...newTripDay(),items:[{...newTripItem(hotel.label+' → '+museum.label),body:longDescription,
      map:{from:hotel,to:museum,mode:'walking'}}]},newTripDay());
    await saveTripPlan(projectId,name,trip);
  },name);
  await page.reload({timeout:60000});
  await nav.getByRole('button',{name:'帮你管',exact:true}).click({timeout:30000});
  await page.getByRole('button',{name:'打开项目：'+name,exact:true}).click();
  await page.getByRole('button',{name:'行程攻略',exact:true}).click();
  await page.getByRole('button',{name:'地图',exact:true}).click();
  const editor=page.getByLabel('旅行攻略编辑器',{exact:true});
  const strip=editor.getByRole('navigation',{name:'成果目录'});
  const labels=editor.getByLabel('地图地点',{exact:true});
  const options=()=>labels.locator('option').allTextContents();
  await labels.waitFor();
  assert.deepEqual(await options(),['1. 海岸公园','2. 海边咖啡馆']);
  assert.deepEqual(await strip.getByRole('button').allTextContents(),['全程路线','Day 1','Day 2','Day 3']);
  const start=await strip.boundingBox();
  const left=editor.locator('.qtrip-scroll');
  await left.evaluate(el=>el.scrollTo(0,el.scrollHeight));
  assert.ok(await left.evaluate(el=>el.scrollTop>100));
  assert.ok(Math.abs((await strip.boundingBox()).y-start.y)<1);
  await strip.getByRole('button',{name:'Day 2',exact:true}).click();
  assert.deepEqual(await options(),['1. 海湾酒店','2. 海湾博物馆']);
  const places=editor.locator('.qsg-visits h4');
  const museum=places.getByRole('button',{name:'海湾博物馆'});
  await museum.click();
  assert.equal(await labels.locator('option:checked').textContent(),'2. 海湾博物馆');
  const preview=editor.getByRole('region',{name:'无底图路线预览'});
  await preview.getByRole('button',{name:'海湾博物馆',exact:true}).waitFor();
  // Ordered days fit every stop. Selecting a pin changes the active visit
  // without moving either endpoint off the fallback map.
  const overview=()=>preview.locator('.qd-route-outline-area').evaluate(el=>{
    const box=el.getBoundingClientRect();
    const circles=Array.from(el.querySelectorAll(':scope > svg circle'));
    const pins=Array.from(el.querySelectorAll('.qd-outline-pin'));
    return {glyphs:pins.map(p=>p.querySelector('svg')?.dataset.placeIcon),points:circles.map(c=>[+c.getAttribute('cx'),+c.getAttribute('cy')]),
      visible:pins.every(p=>{const r=p.getBoundingClientRect();return r.left>=box.left-1&&r.top>=box.top-1&&r.right<=box.right+1&&r.bottom<=box.bottom+1}),
      selected:pins.filter(p=>p.getAttribute('aria-pressed')==='true').map(p=>p.getAttribute('aria-label'))};
  });
  const dayOverview=await overview();
  assert.equal(dayOverview.points.length,2);
  assert.deepEqual(dayOverview.glyphs,['bed','landmark']);
  assert.ok(dayOverview.visible,'both stop labels remain fully visible');
  assert.deepEqual(dayOverview.selected,['海湾博物馆']);
  await places.getByRole('button',{name:'海湾酒店'}).click();
  assert.match(await labels.locator('option:checked').textContent(),/海湾酒店/);
  const nextOverview=await overview();
  assert.ok(nextOverview.visible);
  assert.deepEqual(nextOverview.selected,['海湾酒店']);
  assert.deepEqual(nextOverview.points,dayOverview.points);
  await strip.getByRole('button',{name:'Day 3',exact:true}).click();
  assert.equal(await labels.count(),0);
  await editor.locator('.qtrip-map-empty').waitFor();
  await strip.getByRole('button',{name:'Day 2',exact:true}).click();
  assert.deepEqual(await options(),['1. 海湾酒店','2. 海湾博物馆']);
  await strip.getByRole('button',{name:'全程路线',exact:true}).press('Enter');
  await editor.locator('[data-itinerary=overview]').waitFor();
  assert.deepEqual(await options(),['1. D1 · 海岸公园','2. D1 · 海边咖啡馆','3. D2 · 海湾酒店','4. D2 · 海湾博物馆']);
  const resize=async width=>{await page.setViewportSize({width,height:760})};
  await resize(650);
  const mobile=editor.getByLabel('切换行程地图',{exact:true});
  await mobile.waitFor();
  await mobile.selectOption({index:2});
  assert.deepEqual(await options(),['1. 海湾酒店','2. 海湾博物馆']);
  if(process.env.QD_CHECK_DIR)await page.screenshot({path:process.env.QD_CHECK_DIR+'/project-narrow.png'});
  await resize(1440);
  await strip.waitFor();
  // Start with a fresh reader so its first map uses the delayed desktop response.
  await page.getByRole('button',{name:'任务',exact:true}).click();
  await page.getByRole('button',{name:'资料与成果',exact:true}).click();
  await page.getByRole('button',{name:'行程攻略',exact:true}).click();
  await page.evaluate(()=>{
    window.tripMapRequests=0;
    // Keep the same note store when the delayed desktop bridge appears.
    // Day-card hydration can still finish between opening and closing the map.
    const key='quandeck.personal-knowledge.v1';
    window.tripFrameCalls=[];
    window.tripGuideCalls=[];
    window.quandeckDesktop={
      readKnowledge:async()=>localStorage.getItem(key),
      compareKnowledge:async(before,after)=>{
        if(before!==localStorage.getItem(key))return false;
        localStorage.setItem(key,after);
        return true;
      },
      googleNoteMapFrame:async input=>{
        // A pending day-cover lookup can arrive after we attach the host.
        // It must neither count as a map nor consume its one-shot resolver.
        if(input.purpose==='guide'){
          window.tripGuideCalls.push(input.from.label);
          throw Error('No photos available in this fixture');
        }
        window.tripFrameCalls.push({purpose:input.purpose||'map',stops:input.stops?.map(p=>p.label),from:input.from?.label});
        const url=location.origin+'/trip-map-reopen-frame/'+(++window.tripMapRequests);
        return new Promise(resolve=>{window.finishTripMap=()=>resolve(url);});
      },
    };
  });
  const toggle=page.getByRole('button',{name:'地图',exact:true});
  await toggle.click();
  const map=editor.locator('iframe[data-note-map-frame]');
  await page.waitForFunction(()=>window.tripMapRequests>=1);
  const opening=editor.locator('[data-map-opening] .qd-load-state[role=status]');
  await opening.waitFor();
  assert.match(await opening.innerText(),/打开行程地图/);
  await toggle.click();
  await toggle.click();
  assert.deepEqual(await page.evaluate(()=>window.tripFrameCalls),[
    {purpose:'map',stops:['海岸公园','海边咖啡馆'],from:'海岸公园'},
  ],'reopening during initialization reuses the pending request');
  // Leaving the reader must preserve its pending request and single-use frame.
  const reopen=async()=>{
    await page.getByRole('button',{name:'任务',exact:true}).click();
  await page.getByRole('button',{name:'资料与成果',exact:true}).click();
    await page.getByRole('button',{name:'行程攻略',exact:true}).click();
    await toggle.click();
  };
  await reopen();
  assert.equal(await page.evaluate(()=>window.tripMapRequests),1,'reopening the trip reader preserves the pending request');
  await page.evaluate(()=>window.finishTripMap());
  await map.contentFrame().getByText('地图已加载').waitFor();
  // A delivered iframe is still empty until the map renderer signals readiness.
  assert.equal(await opening.isVisible(),true);
  await map.contentFrame().locator('body').evaluate(el=>{
    el.dataset.viewport='manual-zoom';
    parent.postMessage({mapReady:true},location.origin);
  });
  await opening.waitFor({state:'detached'});
  const selectedDay=await strip.getByRole('button',{pressed:true}).textContent();
  const requestsBefore=await page.evaluate(()=>window.tripMapRequests);
  const loadsBefore=frameLoads;
  assert.equal(loadsBefore,1,'the one-use URL loaded only once');
  for (const close of [editor.getByRole('button',{name:'返回行程',exact:true}),toggle]) {
    await close.click();
    await map.waitFor({state:'hidden'});
    await toggle.click();
    await map.contentFrame().getByText('地图已加载').waitFor();
    assert.equal(await map.contentFrame().locator('body').getAttribute('data-viewport'),'manual-zoom');
    assert.equal(await page.evaluate(()=>window.tripMapRequests),requestsBefore);
    assert.equal(frameLoads,loadsBefore);
    assert.equal(await strip.getByRole('button',{pressed:true}).textContent(),selectedDay);
  }
  const guides=await page.evaluate(()=>window.tripGuideCalls);
  assert.deepEqual(guides,[...new Set(guides)],'day-cover queries are deduplicated as well');
  assert.ok(guides.every(label=>['海岸公园','海边咖啡馆','海湾博物馆','海湾酒店'].includes(label)));
  console.log('PASS day scope, sticky navigation, route endpoint focus, empty day, restoring the day overview, and retaining both pending and loaded maps');
});
