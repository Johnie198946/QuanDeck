import assert from 'node:assert/strict';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const origin=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
await withIsolatedPage({viewport:{width:1440,height:900},locale:'zh-CN',reducedMotion:'reduce'},async page=>{
await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
const capture=async name=>{
  if(process.env.QUANDECK_UI_OUTPUT)await page.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/stay-'+name+'.png'});
};
try{
  page.setDefaultTimeout(10000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('https://stays.test/**',route=>route.fulfill({contentType:'image/svg+xml',
    body:'<svg xmlns="http://www.w3.org/2000/svg" width="310" height="240"><rect width="310" height="240" fill="#b5cdbe"/></svg>'}));
  await page.route('**/fixture-note-map',route=>route.fulfill({contentType:'text/html',body:
    '<style>body{background:#eef1ec;display:grid;place-items:center;height:90vh}</style>'+
    '<button onclick="parent.postMessage({stop:1},location.origin)">第二家</button>'+
    '<script>addEventListener("message",e=>{if(e.data.camera)parent.postMessage({cameraTest:e.data},location.origin)});parent.postMessage({mapReady:true},location.origin)</script>'}));
  const title='湖畔周末',body='想住有温泉的旅馆，看看客房和餐食。';
  const places=['松林旅馆','湖边山庄','云上温泉','溪畔旅馆'].map((name,i)=>({
    name,sourceUrl:'https://stays.test/'+i,address:'湖畔路 '+(i+1)+' 号',lat:35+i*.01,lon:135+i*.02,
    stay:{spring:['natural','none','unknown','natural'][i],room:'和洋室 · 湖景 · 38㎡',bath:i===1?'公共大浴场':'露天浴池',
      access:'距车站步行 8 分钟',meals:'会席晚餐和日式早餐',amenities:['行李寄存','接送'],
      photos:['room','bath','meal'].map(kind=>({url:'https://stays.test/'+i+'/'+kind+'.jpg',kind,sourceUrl:'https://stays.test/'+i}))}
  }));

  const key='quandeck.personal-knowledge.v1';
  await page.goto(origin);
  const notes=page.getByRole('button',{name:'帮你记',exact:true});
  await notes.waitFor();
  await page.evaluate(({key,body,title,places})=>{
    const at=new Date().toISOString();
    const note={id:'stay-test',title,body,revision:1,updatedAt:at,createdAt:at,attachments:[],history:[],expansions:[
      {id:'stays',at,selection:{quote:body,offset:0},question:body,answer:'湖畔旅馆位置与设施。',
        travelCards:[{kind:'places',title:'湖畔住宿',places}],sourceIds:[]},
    ]};
    localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[note]}));
  },{key,body,title,places});
  await page.reload();
  await notes.click();
  await page.evaluate(()=>{
    window.receiptMapCalls=[];window.cameras=[];
    addEventListener('message',e=>{if(e.data?.cameraTest)window.cameras.push(e.data.cameraTest);});
    window.quandeckDesktop={
      googleNoteMapFrame:async input=>{window.receiptMapCalls.push(input);return location.origin+'/fixture-note-map';},
      noteRouteChoices:async()=>({routes:[]}),notePlaceGuide:async()=>{throw Error('测试详情限额');},
    };
  });
  await page.getByRole('button',{name:title,exact:true}).click();

  await page.getByRole('tab',{name:'批注与任务',exact:true}).click();
  await page.locator('.qn-comment-pin[data-comment-id="answer:stays"]').click();
  await page.locator('[data-work-turn="answer:stays"]').waitFor();
  const view=page.locator('.qn-work-result').getByRole('button',{name:'回答详情',exact:true});
  await view.click();
  const answer=page.getByRole('dialog',{name:'选段回答'});
  const grid=answer.locator('.qs-stay-explorer');
  const pane=page.getByRole('dialog',{name:'地点详情'});
  await grid.waitFor();
  const tiles=grid.locator('.qs-stay-tile');
  assert.equal(await tiles.count(),4);
  const glyphs=locator=>locator.locator('svg[data-place-icon],svg[data-transport-icon]')
    .evaluateAll(nodes=>nodes.map(n=>n.dataset.placeIcon||n.dataset.transportIcon));
  assert.deepEqual(await glyphs(grid.locator('.qs-stay-filters')),['onsen']);
  assert.deepEqual(await glyphs(tiles.first().locator('.qs-stay-lines')),['bed','onsen','fork-knife']);
  assert.deepEqual(await glyphs(tiles.first().locator('.qs-stay-image-label')),['bed']);
  assert.equal(await grid.locator('.qs-stay-name').count(),4);
  assert.match(await tiles.nth(1).innerText(),/非温泉/);
  assert.match(await tiles.nth(2).innerText(),/温泉待核实/);
  await tiles.first().locator('img').evaluate(el=>el.decode());
  await capture('grid');
  await tiles.first().getByRole('button',{name:/下一张/}).click();
  await tiles.first().getByText('浴池',{exact:true}).waitFor();
  assert.deepEqual(await glyphs(tiles.first().locator('.qs-stay-image-label')),['onsen']);
  const locate=i=>tiles.nth(i).getByRole('button',{name:/地图定位/}).click();
  await locate(3);

  await pane.waitFor();
  await page.waitForFunction(()=>window.receiptMapCalls.some(input=>input.stops?.length===4));
  const data=await page.evaluate(()=>window.receiptMapCalls.at(-1));
  assert.deepEqual(data.stops.map(p=>p.label),places.map(p=>p.name));
  assert.deepEqual(data.legs,[]);
  assert(data.showSequence && data.stops.every(p=>p.glyph==='bed'&&p.kind==='hotel'&&p.lat));
  const selected=pane.locator('.qs-stay-identity');
  assert.match(await selected.innerText(),/溪畔旅馆/);
  assert.deepEqual(await glyphs(selected),['bed']);
  assert.equal(await selected.locator('.qs-stay-marker b').textContent(),'4');
  assert.deepEqual(await glyphs(pane.locator('.qs-stay-tabs')),['map-pin','bed']);
  assert.deepEqual(await glyphs(pane.locator('.qs-stay-address')),['map-pin','walking']);
  assert.match(await pane.locator('.qs-stay-address').innerText(),/湖畔路 4 号/);
  assert.equal(await pane.locator('.qr-document-route').count(),0);
  assert((await pane.locator('.qr-context-map-frame').boundingBox()).height>250);
  await capture('located');
  await page.frameLocator('.qr-context-map-frame iframe').getByRole('button',{name:'第二家'}).click();
  await selected.getByText(/湖边山庄/).waitFor();

  await pane.getByRole('button',{name:'客房与设施',exact:true}).click();
  await pane.getByRole('button',{name:'上一家旅馆'}).click();
  const facts=pane.locator('.qs-stay-facts');
  await facts.waitFor();
  assert.match(await facts.innerText(),/天然温泉/);
  assert.deepEqual(await glyphs(facts.locator('dl')),['bed','onsen','fork-knife','walking']);
  assert.match(await facts.innerText(),/行李寄存/);
  await facts.locator('.qs-stay-film button').nth(2).click();
  await facts.getByText(/3 \/ 3/).waitFor();
  assert.deepEqual(await glyphs(facts.locator('.qs-stay-image-label')),['fork-knife']);
  await capture('rooms');
  await pane.getByRole('button',{name:'下一家旅馆'}).click();
  assert.match(await facts.innerText(),/非温泉/);
  await pane.getByRole('button',{name:'全部 4 家'}).click();
  await page.waitForFunction(()=>window.cameras.at(-1)?.camera==='overview');
  const pickerList=pane.locator('.qs-stay-picker');
  assert.deepEqual(await glyphs(pickerList),['bed','bed','bed','bed']);
  assert.deepEqual(await pickerList.locator('.qs-stay-marker b').allTextContents(),['1','2','3','4']);
  await capture('picker');
  await pickerList.getByRole('button',{name:/云上温泉/}).press('Enter');
  await selected.getByText(/云上温泉/).waitFor();
  await pane.getByRole('button',{name:'全部 4 家'}).click();

  await page.keyboard.press('Escape');
  await pane.waitFor({state:'hidden'});
  await view.click();
  await grid.getByRole('button',{name:'只看天然温泉'}).click();
  assert.equal(await tiles.count(),2);
  await locate(1);
  await page.waitForFunction(()=>window.receiptMapCalls.at(-1).stops.length===2);
  assert.deepEqual(await page.evaluate(()=>window.receiptMapCalls.at(-1).stops.map(p=>p.label)),[places[0].name,places[3].name]);
  await selected.getByText(/溪畔旅馆/).waitFor();
  assert.equal(await selected.locator('.qs-stay-marker b').textContent(),'2');
  for(const width of [390,320]){
    await page.setViewportSize({width,height:844});
    await capture('phone-'+width);
    assert(await pane.locator('.qs-stay-nav').evaluate(node=>{
      const buttons=Array.from(node.querySelectorAll('button'),b=>b.getBoundingClientRect().top);
      return node.scrollWidth<=node.clientWidth+1&&Math.max(...buttons)-Math.min(...buttons)<5;
    }));
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    assert.deepEqual(await glyphs(selected),['bed']);
  }
  await page.keyboard.press('Escape');
  await pane.waitFor({state:'hidden'});
  assert.equal(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).notes[0].body,key),body);
  assert.deepEqual(errors,[]);
  console.log('PASS stay cards, room/bath/meal artwork, map selection, numbered picker, filters, keyboard and 390/320px layouts.');
}catch(error){
  await capture('failure');
  console.log((await page.locator('body').innerText()).slice(-450));
  console.log(await page.evaluate(()=>window.receiptMapCalls?.slice(-2).map(c=>c.stops?.map(p=>p.label))));
  throw error;
}
});
