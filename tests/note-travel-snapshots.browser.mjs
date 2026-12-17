import assert from 'node:assert/strict';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({viewport:{width:1440,height:960}});
const errors=[];
page.on('pageerror',error=>errors.push(error.message));
page.setDefaultTimeout(11000);
const title='保存旅行资料回归';
const key='quandeck.personal-knowledge.v1';
const out=process.env.QUANDECK_UI_OUTPUT;
try {
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173');
  const library=page.getByRole('button',{name:'帮你记',exact:true});
  await library.waitFor();
  await page.evaluate(({title,key})=>{
    const body='去港湾古城，住在哪里？',at=new Date().toISOString();
    const places=['海滨酒店','山景酒店','河谷酒店'].map((name,i)=>({name,description:'旅馆介绍',lat:30+i,lon:130+i}));
    const route={kind:'route',title:'机场至酒店',stops:[{id:'a',label:'海滨机场'},{id:'b',label:'海滨酒店'}],
      legs:[{from:'a',to:'b',mode:'walking'}]};
    const note={id:'harbour',title,body,revision:1,createdAt:at,updatedAt:at,attachments:[],history:[],
      expansions:[{id:'inns',at,selection:{quote:body,offset:0},question:body,answer:'先选择住宿地点。',
        travelCards:[{kind:'places',title:'住宿参考',places},route],sourceIds:[]}]};
    note.body+='\n\n~~~quandeck-route\n'+JSON.stringify({version:1,title:'机场至城区',
      stops:[{id:'a',label:'海滨机场',kind:'station',lat:30,lon:130},{id:'b',label:'海滨酒店',kind:'place',lat:31,lon:131}],
      legs:[{from:'a',to:'b',mode:'walking'}]})+'\n~~~';
    localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[note]}));
  },{title,key});
  await page.route('**/fixture-travel-map',route=>route.fulfill({contentType:'text/html',
    body:'<script>parent.postMessage({mapReady:true},location.origin);parent.postMessage({drawing:{pins:[[130,30],[131,31]]}},location.origin)</script>'}));
  async function open(delayBase=false) {
    await page.reload();
    await library.click();
    await page.evaluate(({key,delayBase})=>{
      window.calls={checks:[],maps:0,routes:0,guides:0,artwork:0};
      window.quandeckDesktop={
        readKnowledge:async()=>localStorage.getItem(key),
        compareKnowledge:async (prior,next)=>{
          if(prior!==localStorage.getItem(key))return false;
          localStorage.setItem(key,next);
          return true;
        },
        expandKnowledge:async input=>{
          if(input.notePurpose!=='place-check')throw Error('Unexpected purpose');
          const {name}=JSON.parse(input.selection.quote);
          window.calls.checks.push([input.noteId,name]);
          if(name==='河谷酒店'||window.forceError)throw Error('Agent unavailable');
          const facts=name==='海滨酒店'?[{kind:'hours',text:'下午三点可入住。',title:name,url:'https://example.org/inn'}]:[];
          return {answer:JSON.stringify({name,facts}),sourceIds:[]};
        },
        googleNoteMapFrame:async()=>{
          window.calls.maps++;
          if(delayBase && window.calls.maps===1)await new Promise((resolve,reject)=>{
            window.failBase=()=>reject(new Error('Temporary map failure'));
          });
          return location.origin+'/fixture-travel-map';
        },
        noteRouteChoices:async()=>{window.calls.routes++;return {routes:[{polyline:{geoJsonLinestring:{coordinates:[[130,30],[131,31]]}}}]};},
        notePlaceGuide:async()=>{window.calls.guides++;throw Error('Unexpected automatic check');},
        atlasArtGuides:async()=>{window.calls.artwork++;return [];},
      };
    },{key,delayBase});
    await page.getByRole('button',{name:title,exact:true}).click();
  }
  const map=page.getByRole('tab',{name:'地图',exact:true});
  const comments=page.getByRole('tab',{name:'批注',exact:true});
  const calls=()=>page.evaluate(()=>window.calls);
  const answer=page.getByRole('dialog',{name:'选段回答'});
  async function openAnswer(){
    await comments.click();
    await page.locator('[data-comment-id="answer:inns"].qn-comment-card').getByRole('button',{name:'回答详情'}).click();
    await answer.locator('.qs-stay-explorer').waitFor();
    assert.equal(await answer.locator('.qs-stay-tile').count(),3);
    // The map should only start when the reader reaches the directions.
    await answer.locator('.qr-directions').scrollIntoViewIfNeeded();
    await answer.locator('iframe[data-note-map-frame]').waitFor();
    assert.equal(await page.locator('.qd-writer-content iframe[data-note-map-frame]').count(),0,
      'choosing comments must not start an unrelated authored route in the editor');
  }
  await open();
  await map.click();
  await page.waitForFunction(key=>Object.values(JSON.parse(localStorage.getItem(key)).notes[0].travelSnapshots?.maps??{}).some(d=>d.pins[0] && d.journeys[0]?.routes?.length),key);
  await openAnswer();
  assert.deepEqual((await calls()).checks,[]);
  for(const name of ['海滨酒店','山景酒店','河谷酒店'])await answer.getByRole('button',{name:'请 Agent 查验 '+name}).click();
  await answer.getByText('已保存 1 条资料').waitFor();
  await answer.getByText('上次未找到可核实的信息。').waitFor();
  await answer.getByText('上次查验未完成。').waitFor();
  assert.equal((await calls()).checks.length,3);
  await open();
  await map.click();
  const panel=page.getByRole('tabpanel',{name:'地图',exact:true});
  const frame=panel.locator('iframe[data-note-map-frame]');
  await frame.waitFor();
  assert.deepEqual(await calls(),{checks:[],maps:1,routes:0,guides:0,artwork:0});
  assert.equal(await panel.getByRole('button',{name:'打开交互地图'}).count(),0);
  await openAnswer();
  await answer.getByText('已保存 1 条资料').click();
  await answer.getByText('下午三点可入住。').waitFor();
  await answer.getByText('上次未找到可核实的信息。').waitFor();
  await answer.getByText('上次查验未完成。').waitFor();
  assert.deepEqual(await calls(),{checks:[],maps:2,routes:0,guides:0,artwork:0});
  if(out)await answer.screenshot({path:out+'/note-snapshots.png'});
  await page.evaluate(()=>{window.forceError=true;});
  await answer.getByRole('button',{name:'重新查验 海滨酒店'}).click();
  await answer.getByText(/已保留原资料/).waitFor();
  assert.deepEqual((await calls()).checks,[['harbour','海滨酒店']]);
  await open();
  await openAnswer();
  await answer.getByText('已保存 1 条资料').click();
  await answer.getByText('下午三点可入住。').waitFor();
  assert.deepEqual(await calls(),{checks:[],maps:2,routes:0,guides:0,artwork:0});
  await answer.locator('iframe[data-note-map-frame]').evaluate(el=>{el.contentWindow.currentZoom=14;});
  await page.keyboard.press('Escape');
  await map.click();
  await frame.waitFor();
  assert.equal((await calls()).maps,2,
    'the sidebar and answer each opened once; returning to the sidebar reuses it');
  assert.equal(await frame.evaluate(el=>el.contentWindow.currentZoom),14,'the selected answer keeps its own live view');
  // A slow or failed SDK must keep the saved route visible the entire time.
  await open(true);
  await panel.getByText('正在恢复 Google 地图…').waitFor();
  await panel.locator('polyline').first().waitFor({state:'attached'});
  await page.evaluate(()=>window.failBase());
  await panel.getByText('暂时无法连接 Google 底图。',{exact:false}).waitFor();
  assert.equal(await panel.locator('polyline').count(),1);
  await panel.getByRole('button',{name:'重试底图'}).click();
  await frame.waitFor();
  await panel.locator('.qd-route-outline').waitFor({state:'detached'});
  assert.deepEqual(await calls(),{checks:[],maps:2,routes:0,guides:0,artwork:0});
  assert.deepEqual(errors,[]);
  console.log('PASS note-owned place results, empty and failed checks, explicit retry, live map restored on restart, fallback and retry without new route or place requests.');
} finally {await browser.close();}
