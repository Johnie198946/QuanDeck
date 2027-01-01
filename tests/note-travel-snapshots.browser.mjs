import {openProjectReading} from './fixtures/open-project-reading.mjs';
import assert from 'node:assert/strict';
import {withBrowser} from './fixtures/isolated-chromium.mjs';
await withBrowser(async newPage=>{
  const page=await newPage({viewport:{width:1440,height:960}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(11000);
  const title='保存旅行资料回归';
  const key='quandeck.personal-knowledge.v1';
  const out=process.env.QUANDECK_UI_OUTPUT;
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173');
  const library=page.getByRole('button',{name:'帮你记',exact:true});
  await library.waitFor();
  await page.evaluate(async ({title,key})=>{
    const body='去港湾古城，住在哪里？',at=new Date().toISOString();
    const places=['海滨酒店','山景酒店','河谷酒店'].map((name,i)=>({name,description:'旅馆介绍',lat:30+i,lon:130+i}));
    const route={kind:'route',title:'机场至酒店',stops:[{id:'a',label:'海滨机场'},{id:'b',label:'海滨酒店'}],
      legs:[{from:'a',to:'b',mode:'walking'}]};
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {projectId}=await api.createProject({name:'港湾地图核对'});
    const note={id:'harbour',specProjectId:projectId,title,body,revision:1,createdAt:at,updatedAt:at,attachments:[],history:[],
      expansions:[{id:'inns',at,selection:{quote:body,offset:0},question:body,answer:'先选择住宿地点。',
        travelCards:[{kind:'places',title:'住宿参考',places},route],sourceIds:[]}]};
    const {placeCheckKey,combinePlaceCheck}=await import('/src/data/noteTravelSnapshots.ts');
    note.travelSnapshots={places:{
      [placeCheckKey({label:'海滨酒店',lat:30,lon:130})]:combinePlaceCheck(undefined,{facts:[{kind:'hours',text:'下午三点可入住。',title:'海滨酒店',url:'https://example.org/inn'}]}),
    }};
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
        expandKnowledge:async input=>{window.calls.checks.push(input.notePurpose);throw Error('Unexpected Agent call');},
        googleNoteMapFrame:async()=>{
          window.calls.maps++;
          if(delayBase && window.calls.maps===1)await new Promise((resolve,reject)=>{
            window.failBase=()=>reject(new Error('Temporary map failure'));
          });
          return location.origin+'/fixture-travel-map';
        },
        noteRouteChoices:async()=>{window.calls.routes++;return {routes:[{polyline:{geoJsonLinestring:{coordinates:[[130,30],[130.5,30.8],[131,31]]}}}]};},
        notePlaceGuide:async()=>{window.calls.guides++;throw Error('Unexpected automatic check');},
        atlasArtGuides:async()=>{window.calls.artwork++;return [];},
      };
    },{key,delayBase});
    await openProjectReading(page,title);
  }
  const map=page.getByRole('tab',{name:'地图',exact:true});
  const comments=page.getByRole('tab',{name:'工作',exact:true});
  const calls=()=>page.evaluate(()=>window.calls);
  const answer=page.getByRole('dialog',{name:'选段回答'});
  async function openAnswer(){
    await comments.click();
    await page.locator('.qn-work-row[data-comment-kind=question] .qn-work-open').first().click();
    await page.locator('[data-work-turn="answer:inns"]').waitFor();
    await page.locator('.qn-work-result').getByRole('button',{name:'回答详情'}).click();
    await answer.locator('.qs-stay-explorer').waitFor();
    assert.equal(await answer.locator('.qs-stay-tile').count(),3);
    await answer.locator('.qr-directions .q-map-static').scrollIntoViewIfNeeded();
    assert.equal(await answer.locator('iframe[data-note-map-frame]').count(),0);
    assert.equal(await page.locator('.qd-writer-content iframe[data-note-map-frame]').count(),0);
    assert.equal(await answer.getByRole('button',{name:/查验/}).count(),0);
    await answer.getByText('已保存 1 条资料').click();
    await answer.getByText('下午三点可入住。').waitFor();
    const before=await calls();
    for(let i=0;i<5;i++){
      await answer.locator('.qs-stay-tile').first().scrollIntoViewIfNeeded();
      await answer.locator('.qr-directions').scrollIntoViewIfNeeded();
    }
    assert.deepEqual(await calls(),before);
  }
  await open();
  await map.click();
  await page.waitForFunction(key=>Object.values(JSON.parse(localStorage.getItem(key)).notes.find(n=>n.id==='harbour').travelSnapshots?.maps??{}).some(d=>d.pins[0] && d.journeys[0]?.routes?.length),key);
  await openAnswer();
  assert.deepEqual((await calls()).checks,[]);
  await open();
  await map.click();
  const panel=page.getByRole('tabpanel',{name:'地图',exact:true});
  const frame=panel.locator('iframe[data-note-map-frame]');
  await frame.waitFor();
  await frame.evaluate(el=>{el.contentWindow.currentZoom=14;});
  assert.deepEqual(await calls(),{checks:[],maps:1,routes:0,guides:0,artwork:0});
  assert.equal(await panel.getByRole('button',{name:'打开交互地图'}).count(),0);
  await openAnswer();
  if(out)await answer.screenshot({path:out+'/note-snapshots.png'});
  await page.keyboard.press('Escape');
  await map.click();
  await frame.waitFor();
  assert.deepEqual(await calls(),{checks:[],maps:1,routes:0,guides:0,artwork:0});
  assert.equal(await frame.evaluate(el=>el.contentWindow.currentZoom),14,'the sidebar keeps its own live view');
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
  console.log('PASS note-owned place results, read-only evidence without Agent controls, offline static cards, live map restored on restart, fallback and retry without new route or place requests.');
});
