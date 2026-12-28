import assert from 'node:assert/strict';
const {chromium} = await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');

async function verifyAtlas(card, expectedScene, expectedLabels) {
  const atlas = card.locator('.qdr-atlas');
  assert.equal(await atlas.getAttribute('data-scene'),expectedScene);
  const artwork = atlas.locator('.qdr-atlas-image');
  await artwork.evaluate(async image=>{
    await image.decode();
    if(image.naturalWidth<300 || image.naturalHeight<100)throw Error('Missing map artwork');
  });
  const geometry = await atlas.evaluate(container=>{
    const bounds = container.getBoundingClientRect();
    const stages = Array.from(container.querySelectorAll('.qdr-stage'));
    const trace = container.querySelector('.qdr-route-trace');
    const matrix = trace.getScreenCTM();
    const length = trace.getTotalLength();
    const samples = Array.from({length:1001},(_,i)=>trace.getPointAtLength(i*length/1000).matrixTransform(matrix));
    return stages.map(label=>{
      const index = Number(label.dataset.stageIndex);
      const node = container.querySelector('.qdr-route-node[data-stage-index="'+index+'"]');
      const rect = label.getBoundingClientRect();
      const center = new DOMPoint(node.cx.baseVal.value,node.cy.baseVal.value).matrixTransform(node.getScreenCTM());
      return {
        text:label.innerText, role:label.dataset.role, index,
        visible:rect.width>0 && rect.height>0 && rect.left>=bounds.left-1 && rect.right<=bounds.right+1 &&
          rect.top>=bounds.top-1 && rect.bottom<=bounds.bottom+1,
        pathError:Math.min(...samples.map(p=>Math.hypot(center.x-p.x,center.y-p.y))),
        overlaps:stages.some(other=>{
          const second=other.getBoundingClientRect();
          return other!==label && second.right>rect.left+1 && second.left<rect.right-1 && second.top<rect.bottom-1 && second.bottom>rect.top+1;
        })
      };
    });
  });
  assert.equal(geometry.length,expectedLabels.length,'all four route stages are inside the illustration');
  assert.deepEqual(geometry.map(stage=>stage.role),['origin','via','via','destination']);
  for(const [i,stage] of geometry.entries()) {
    assert.match(stage.text,expectedLabels[i]);
    assert.equal(stage.index,i);
    assert.ok(stage.visible,'stage stays inside the image: '+stage.text);
    assert.ok(!stage.overlaps,'stage labels remain individually readable: '+stage.text);
    assert.ok(stage.pathError<2,'drawn route reaches its stage node: '+stage.text);
  }
  assert.equal(await card.locator('iframe').count(),0,'the illustration does not mount a second Google Maps frame');
}

const from = {label:'大阪梅田站',lat:34.7055139,lon:135.4983111,kind:'station'};
const to = {label:'京都站',lat:34.9854583,lon:135.7577556,kind:'station'};
const name = '日本旅行';
const browser = await chromium.launch({channel:'chrome',headless:true});
try {
  const page = await browser.newPage({viewport:{width:1440,height:860},locale:'zh-CN'});
  page.setDefaultTimeout(10000);
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173');
  const nav = page.getByRole('navigation',{name:'主导航'});
  await nav.waitFor({timeout:30000});
  await page.evaluate(async ({name,from,to})=>{
    const {localDataSource:api} = await import('/src/data/repository.ts');
    const {saveTripPlan} = await import('/ui/workbench/tripPlanStore.ts');
    const {emptyTripPlan,newTripItem,newTripDay} = await import('/src/data/tripPlan.ts');
    if(window.quandeckDesktop || (await api.listProjects()).length)throw Error('Requires an empty browser profile');
    const {projectId} = await api.createProject({name,outcomeNoteTemplate:'travel'});
    const trip = emptyTripPlan(name);
    trip.days.push({...newTripDay(),items:[{
      ...newTripItem('大阪梅田站 → 京都站'),
      body:[
        '办理出发手续后取车。',
        '驾车大致路线：从阪急大阪梅田站出发 → 驶上 **第二京阪道路** → 沿油小路通驶向京都市区 → 抵达京都站。',
        '[打开 Google 地图驾车导航](<https://www.google.com/maps/dir/?api=1&origin=34.7055139,135.4983111&destination=34.9854583,135.7577556&travelmode=driving>)',
        '到达后归还车辆。'
      ].join('\n\n'),
      map:{from,stops:[from,to],mode:'driving',legs:[{from:0,to:1,mode:'driving'}]}
    }]});
    await saveTripPlan(projectId,name,trip);
  },{name,from,to});
  await page.reload({timeout:60000});
  await nav.getByRole('button',{name:'帮你管',exact:true}).click();
  await page.getByRole('button',{name:'打开项目：'+name,exact:true}).click();
  await page.getByRole('button',{name:'行程攻略',exact:true}).click();

  const editor = page.getByLabel('旅行攻略编辑器',{exact:true});
  const card = editor.getByRole('region',{name:'驾车路线',exact:true});
  await card.waitFor();
  assert.equal(await card.count(),1);
  const copy = card.locator('xpath=ancestor::*[contains(@class,"qsg-visit-copy")][1]');
  const navLink = card.getByRole('link',{name:'Google 地图导航',exact:true});
  assert.equal(await copy.locator('a[href*="google.com/maps/dir/"]').count(),1,'the old directions link is replaced');
  assert.equal(await card.getByText('OSRM 路线估算',{exact:true}).count(),1,'a registered model estimate is attributed');
  assert.match(await card.locator('.qdr-metrics').innerText(),/约 54 分钟/);
  assert.match(await card.locator('.qdr-metrics').innerText(),/46.8 公里/);
  const verifyJapan = () => verifyAtlas(card,'umeda-kyoto',[/大阪梅田站/,/第二京阪道路/,/油小路通/,/京都站/]);
  await verifyJapan();
  assert.match(await copy.innerText(),/办理出发手续后取车。/);
  assert.match(await copy.innerText(),/到达后归还车辆。/);
  assert.equal(await copy.getByText(/驾车大致路线：从阪急大阪梅田站出发/).count(),0,'the old driving paragraph is replaced by the four map labels');

  const map = editor.getByRole('region',{name:'行程地图',exact:true});
  assert.equal(await map.count(),0);
  const middleStage = card.locator('.qdr-stage[data-stage-index="1"]');
  await middleStage.click();
  assert.equal(await card.locator('.qdr-step-detail strong').textContent(),'第二京阪道路');
  assert.equal(await map.count(),0,'an intermediate road has no invented map location');
  await middleStage.click();
  const originLabel=card.getByRole('button',{name:'起点：'+from.label,exact:true});
  const destinationLabel=card.getByRole('button',{name:'终点：'+to.label,exact:true});
  const originDot=card.locator('.qdr-node-hit[data-stage-index="0"]');
  const destinationDot=card.locator('.qdr-node-hit[data-stage-index="3"]');
  for(const [control,stop] of [[originDot,from],[destinationDot,to],[originLabel,from],[destinationLabel,to]]) {
    await control.click();
    const day = editor.getByRole('navigation',{name:'成果目录'}).getByRole('button',{pressed:true});
    assert.equal(await day.textContent(),'Day 2','the endpoint belongs to the second day');
    const selection = map.getByLabel('地图地点',{exact:true});
    assert.deepEqual(await selection.locator('option').allTextContents(),['1. 大阪梅田站','2. 京都站']);
    assert.match(await selection.locator('option:checked').textContent(),new RegExp(stop.label+'$'));
    const preview = map.getByRole('region',{name:'无底图路线预览'});
    const pin = preview.getByRole('button',{name:stop.label,pressed:true,exact:true});
    await pin.waitFor();
    // The fallback displays actual endpoint coordinates relative to the camera.
    await page.waitForFunction(()=>{
      const area = document.querySelector('.qtrip-map .qd-route-outline-area');
      if(!area)return false;
      const active = Array.from(area.querySelectorAll('.qd-outline-pin')).findIndex(pin=>pin.getAttribute('aria-pressed')==='true');
      const markerGroup = area.querySelectorAll('svg > g')[active];
      const marker = markerGroup?.querySelector('circle');
      if(!marker)return false;
      const bounds = area.getBoundingClientRect();
      return Math.hypot(+marker.getAttribute('cx')-bounds.width/2,+marker.getAttribute('cy')-bounds.height/2)<1.5;
    });
  }

  await verifyJapan();
  await page.setViewportSize({width:1150,height:860});
  await card.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const splitWidth=(await card.boundingBox()).width;
  const columnWidth=(await copy.boundingBox()).width;
  assert.ok(Math.abs(splitWidth-columnWidth)<2&&splitWidth>350&&splitWidth<470,'route card fills its narrow split column');
  if(process.env.QUANDECK_UI_OUTPUT)await page.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/driving-guide.png'});
  await verifyJapan();

  // Inspect the browser's actual new-tab request independently of Google's eventual redirect.
  // Set QUANDECK_LIVE_DIRECTIONS=1 to also load the public Google Maps destination.
  const context = page.context();
  if(!process.env.QUANDECK_LIVE_DIRECTIONS) {
    await context.route('https://www.google.com/maps/dir/**',route=>route.fulfill({contentType:'text/html',body:'<title>Directions target</title>'}));
  }
  const [request,tab] = await Promise.all([
    context.waitForEvent('request',r=>r.isNavigationRequest() && r.url().startsWith('https://www.google.com/maps/dir/')),
    context.waitForEvent('page'),
    navLink.click()
  ]);
  const target = new URL(request.url());
  assert.equal(target.searchParams.get('api'),'1');
  assert.equal(target.searchParams.get('origin'),from.lat+','+from.lon);
  assert.equal(target.searchParams.get('destination'),to.lat+','+to.lon);
  assert.equal(target.searchParams.get('travelmode'),'driving');
  if(process.env.QUANDECK_LIVE_DIRECTIONS) {
    const response = await request.response();
    assert.ok(response && response.status()>=200 && response.status()<400,'Google returned an HTTP success or redirect');
    console.log('Google Maps initial directions request HTTP',response.status());
  }
  await tab.close();
  console.log('PASS 日本旅行: four labels inside illustration, four road nodes on line, zoom to both endpoint dots and labels, correct day, one driving CTA; narrow split width',splitWidth+'px');
} finally {
  await browser.close();
}
