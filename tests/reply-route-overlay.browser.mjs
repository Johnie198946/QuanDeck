import {openProjectReading} from './fixtures/open-project-reading.mjs';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import path from 'node:path';

import {withBrowser} from './fixtures/isolated-chromium.mjs';
const origin=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const out=process.env.QUANDECK_UI_OUTPUT || 'output/route-answer';
const emptyTransit=process.env.TEST_ROAD==='1';
await withBrowser(async newPage=>{
  await mkdir(out,{recursive:true});
  const page=await newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});
  try {
  const failures=[];
  page.on('pageerror',error=>{failures.push(error.message);console.error(error.message);});
  page.setDefaultTimeout(8000);
  const title='关西行程',body='从关西机场坐巴士到酒店的路线';
  const names=['关西机场第1航站楼','近铁难波站西口（OCAT大楼）','大阪蒙特利格拉斯米尔酒店'];
  const btn=(name,scope=page)=>scope.getByRole('button',{name,exact:true});
  const comments=page.getByRole('tab',{name:'工作',exact:true});
  const map=page.getByRole('tabpanel',{name:'地图',exact:true});
  const frame=map.locator('iframe[data-note-map-frame]');
  let repository;
  page.on('request',r=>{if(new URL(r.url()).pathname==='/src/data/repository.ts')repository=r.url();});
  await page.route('**/fixture-reply-route',route=>route.fulfill({contentType:'text/html',body:
    '<!doctype html><div id="stops"></div><script>parent.postMessage({mapReady:true,replaceable:true},location.origin);'+
    'addEventListener("message",e=>{const {replaceRoute,routeToken,journeys}=e.data;const area=document.querySelector("#stops");'+
    'if(replaceRoute){area.textContent="";parent.postMessage({fixtureLayer:replaceRoute},location.origin);parent.postMessage({mapReady:true,replaceable:true,routeToken},location.origin)}'+
    'if(journeys){area.textContent="paths "+journeys.length}})</script>'}));
  await page.goto(origin);
  await btn('帮你记').waitFor();
  const ids=await page.evaluate(async ({title,body,repository})=>{
    const {localDataSource:api}=await import(repository);
    const {noteSelectionTaskKey}=await import('/src/data/noteTaskSource.ts');
    const noteId='reply-route',at=new Date().toISOString();
    const {projectId}=await api.createProject({name:'关西旅行'});
    localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,decisions:[],notes:[{
      id:noteId,specProjectId:projectId,title,body,revision:1,createdAt:at,updatedAt:at,attachments:[],history:[],expansions:[],
      annotations:[{id:'unrelated',at,text:'查看酒店'}],
    }]}));
    const source={noteId,lineIndex:0,selection:{quote:body,offset:0}};
    const {taskId}=await api.createTaskWithAttachments(body,[],projectId,{
      key:noteSelectionTaskKey(source,body),title:'查看路线',noteSource:source,dispatch:{agentId:'codex',logic:[]},
    });
    return {projectId,taskId};
  },{title,body,repository});
  async function start(online=true){
    await page.reload();
    await btn('帮你记').click();
    await page.evaluate(({emptyTransit,online})=>{
      Object.defineProperty(navigator,'onLine',{configurable:true,value:online});
      const key='quandeck.personal-knowledge.v1';
      window.layers=[];
      window.addEventListener('message',event=>{if(event.data?.fixtureLayer)window.layers.push(event.data.fixtureLayer);});
      window.calls={frames:[],legs:[]};
      window.quandeckDesktop={...window.quandeckDesktop,
        readKnowledge:async()=>localStorage.getItem(key),
        compareKnowledge:async(old,raw)=>{if(localStorage.getItem(key)!==old)return false;localStorage.setItem(key,raw);return true;},
        googleNoteMapFrame:async route=>{
          if(route.purpose)throw Error('no place metadata');
          window.calls.frames.push(route);
          return location.origin+'/fixture-reply-route';
        },
        noteRouteChoices:async query=>{
          window.calls.legs.push(query);
          if(emptyTransit && query.mode==='transit')return {source:'Google Maps',routes:[]};
          const {from:a,to:b}=query;
          return {source:'Google Maps',routes:[{polyline:{geoJsonLinestring:{coordinates:[[a.lon,a.lat],[(a.lon+b.lon)/2,(a.lat+b.lat)/2],[b.lon,b.lat]]}}}]};
        },
      };
    },{emptyTransit,online});
    await openProjectReading(page,title);
  }
  const documentId=()=>frame.evaluate(node=>node.contentWindow.documentId??=crypto.randomUUID());
  await start();
  await comments.waitFor();
  await page.evaluate(async({projectId,taskId,repository,names})=>{
    const {localDataSource:api}=await import(repository);
    api.mutateRuntimeProject(projectId,project=>{
      const sid='test-route-session',rid='test-route-round',at=new Date().toISOString();
      const task=project.tasks[taskId];task.sessionIds=[sid];
      const reply='巴士到 OCAT 后步行至酒店。\n\n[打开 Google 地图查看路线](https://www.google.com/maps/dir/?api=1&origin=KIX&destination=Hotel&travelmode=transit)';
      const travelCards=[{kind:'route',title:'关西机场 → OCAT → 酒店',stops:names.map((label,i)=>({id:String(i),label})),
        legs:[{from:'0',to:'1',mode:'bus',label:'机场巴士'},{from:'1',to:'2',mode:'walking'}]}];
      project.sessions[sid]={id:sid,taskId,agentId:'codex',origin:'dispatch',title:'关西路线',tokens:null,step:null,subAgents:[],status:'paused',startedAt:at,lastActivity:at,dispatchPhase:'acknowledged',
        rounds:[{id:rid,reply,at,travelCards}],runtime:{runId:'test-route-run',relay:true,purpose:'execution',projectId,taskId,reviewWaitInterrupted:true,stoppedConfirmed:true,finalReplyId:rid,taskInputIds:[task.inputs[0].id]}};
    });
  },{...ids,repository,names});
  await frame.waitFor();
  await frame.contentFrame().getByText('paths 2').waitFor();
  const calls=()=>page.evaluate(()=>window.calls);
  const first=await calls();
  const firstDocument=await documentId();
  assert.equal(first.frames.length,1);
  assert.deepEqual(first.frames[0].stops.map(p=>p.label),names);
  assert.equal(first.frames[0].showSequence,true);
  assert.deepEqual(first.legs.map(leg=>[leg.mode,leg.transitMode??null]),[['transit','BUS'],['walking',null],...(emptyTransit?[['driving',null]]:[])]);
  assert.ok(first.legs.every(leg=>[leg.from,leg.to].every(p=>Number.isFinite(p.lat)&&Number.isFinite(p.lon))));
  await page.waitForFunction(()=>Object.values(JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes.find(n=>n.id==='reply-route').travelSnapshots?.maps??{}).some(x=>x.journeys.length===2 && x.journeys.every(leg=>leg.routes.length)));
  const receipt=page.locator('.qn-work-text').filter({hasText:'巴士到 OCAT'}).first();
  const preview=receipt.locator('.q-map-static').first();
  const openWork=async()=>{
    await comments.click();
    const row=page.locator('.qn-work-row[data-comment-kind=task] .qn-work-open').first();
    if(await row.getAttribute('aria-expanded')!=='true')await row.click();
  };
  await openWork();
  await preview.waitFor();
  assert.equal(await receipt.locator('iframe').count(),0,'the main note renders a saved figure without a second live map');
  assert.equal(await preview.locator('polyline').count(),2);
  await btn('查看路线',receipt).click();
  await frame.waitFor();
  await openWork();
  await receipt.getByRole('link',{name:'打开 Google 地图查看路线'}).click();
  await frame.waitFor();
  assert.deepEqual(await calls(),first);
  await btn('返回笔记库').click();
  await openProjectReading(page,title);
  await frame.waitFor();
  assert.deepEqual(await calls(),first);
  assert.equal(await documentId(),firstDocument,'the document itself survived the move');
  await start();
  // A renderer restart has no iframe to unpark. Restore the live layer
  // without a manual opt-in and reuse both saved segments, including road references.
  await frame.contentFrame().getByText('paths 2').waitFor();
  assert.equal(await map.getByRole('button',{name:'打开交互地图'}).count(),0);
  assert.equal(await map.getByRole('combobox').count(),0,'one route needs no switcher');
  assert.equal((await calls()).frames.length,1);
  assert.deepEqual((await calls()).legs,[]);
  const restoredDocument=await documentId();
  assert.notEqual(restoredDocument,firstDocument);
  await page.screenshot({path:path.join(out,'reply-route-restart.png')});
  await openWork();
  await preview.waitFor();
  assert.equal(await preview.locator('polyline').count(),2);
  assert.equal(await preview.locator('iframe').count(),0);
  await page.getByRole('tab',{name:'地图',exact:true}).click();
  await frame.contentFrame().getByText('paths 2').waitFor();
  assert.equal(await documentId(),restoredDocument);
  assert.equal((await calls()).frames.length,1);
  assert.deepEqual((await calls()).legs,[]);
  // An interrupted save left only the last walk missing. Never request
  // the bus segment again, even when it was saved as a road reference.
  const bus=await page.evaluate(()=>{
    const key='quandeck.personal-knowledge.v1';
    const data=JSON.parse(localStorage.getItem(key));
    const route=Object.values(data.notes.find(n=>n.id==='reply-route').travelSnapshots.maps).find(item=>item.journeys.length===2);
    route.journeys[1]={routes:[]};
    localStorage.setItem(key,JSON.stringify(data));
    return route.journeys[0];
  });
  await start();
  await frame.contentFrame().getByText('paths 2').waitFor();
  const repaired=await page.waitForFunction(()=>{
    const maps=JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes.find(n=>n.id==='reply-route').travelSnapshots.maps;
    return Object.values(maps).find(item=>item.journeys.length===2 && item.journeys[1].routes.length);
  });
  assert.deepEqual((await repaired.jsonValue()).journeys[0],bus);
  assert.deepEqual((await calls()).legs.map(leg=>leg.mode),['walking']);
  assert.equal((await calls()).frames.length,1);
  await start(false);
  await map.getByText(/离线地图/).first().waitFor();
  assert.equal(await map.locator('polyline').count(),2);
  assert.equal(await map.getByText(/橙线为道路参考/).count(),emptyTransit?1:0);
  assert.deepEqual(await calls(),{frames:[],legs:[]});
  await page.screenshot({path:path.join(out,'saved-offline.png')});
  await page.evaluate(()=>{
    Object.defineProperty(navigator,'onLine',{configurable:true,value:true});
    window.dispatchEvent(new Event('online'));
  });
  await frame.contentFrame().getByText('paths 2').waitFor();
  assert.equal((await calls()).frames.length,1);
  assert.deepEqual((await calls()).legs,[]);
  assert.deepEqual(first.frames[0].stops.map(p=>p.glyph),['airplane','train','bed']);
  // A second answer has several alternatives. The first airport route must
  // not remain selected while the reader is looking at the hotel route.
  await page.getByRole('tab',{name:'地图',exact:true}).click();
  const targets=['大阪格兰比亚大酒店地图地点','梅田百货商场','中之岛公园','花园餐厅'];
  const startLabel='JR 大阪站地图地点';
  await page.evaluate(async({projectId,repository,targets,startLabel})=>{
    const {localDataSource:api}=await import(repository);
    api.mutateRuntimeProject(projectId,project=>{
      const session=project.sessions['test-route-session'];
      const at=new Date().toISOString(),id='new-hotel';
      const travelCards=targets.map((label,i)=>({kind:'route',provider:'google',title:startLabel+' → '+label,
        stops:[{id:'start',label:startLabel,lat:34.702,lon:135.495},{id:'end',label,lat:34.7025+i/1000,lon:135.496+i/1000}],
        legs:[{from:'start',to:'end',mode:'walking',minutes:i+1,distanceMeters:56+i*100}]}));
      session.rounds.push({id,reply:'大阪站周边的步行路线',at,travelCards});
      session.runtime.finalReplyId=id;
      session.lastActivity=at;
    });
  },{...ids,repository,targets,startLabel});
  const latest=page.locator('.qnr-inline-receipt .qnr-record[data-latest]').first();
  await latest.filter({hasText:'大阪站周边的步行路线'}).waitFor();
  if(await latest.getAttribute('data-expanded')!=='true')await latest.locator('.qnr-record-head').click();
  const cards=latest.locator('.qr-directions');
  const selected=map.getByRole('combobox').locator('option:checked');
  const focus=async i=>{
    const card=cards.nth(i);
    await card.locator('.q-map-static').waitFor();
    assert.equal(await card.locator('iframe').count(),0);
    const previous=await selected.textContent();
    const old=await calls();
    await card.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    await page.waitForTimeout(260);
    assert.equal(await selected.textContent(),previous,'scrolling does not change an explicitly chosen map');
    assert.deepEqual(await calls(),old,'a cached figure cannot trigger map requests');
    await card.getByRole('button',{name:'查看路线',exact:true}).click();
    await page.waitForFunction(label=>document.querySelector('.qr-document-route option:checked')?.textContent.includes(label),targets[i]);
    await frame.contentFrame().getByText('paths 1').waitFor();
    assert.ok((await selected.innerText()).includes(targets[i]));
    const state=await calls();
    const views=[...state.frames,...await page.evaluate(()=>window.layers)].filter(f=>f.to?.label===targets[i]);
    assert.ok(views.length>0);
    assert.equal(state.frames.length,1,'one interactive layer shared by all saved cards');
    assert.equal(state.legs.filter(leg=>leg.to.label===targets[i]).length,1,'do not bill a second route query');
    assert.deepEqual(views[0].stops.map(stop=>stop.glyph),['train',['bed','shopping-bag','park','fork-knife'][i]]);
  };
  await focus(0);
  await page.screenshot({path:path.join(out,'two-surfaces.png')});
  await focus(1);await focus(2);await focus(3);
  const count=(await calls()).legs.length;
  await focus(1);
  assert.equal((await calls()).legs.length,count);
  await openWork();
  await page.locator('.qn-work-text .qr-directions').first().evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await page.waitForTimeout(320);
  assert.equal(await comments.getAttribute('aria-selected'),'true','scrolling a result must not dismiss work');
  await page.getByRole('tab',{name:'地图',exact:true}).click();
  await focus(0);
  await cards.first().getByRole('button',{name:'查看路线',exact:true}).click();
  await frame.contentFrame().getByText('paths 1').waitFor();
  assert.equal((await calls()).legs.length,count);
  // The manual selector shows a short counter but keeps the full accessible
  // option labels. Restore the selection even after the renderer is gone.
  await start();
  const chooser=map.getByRole('combobox',{name:'选择路线'});
  await chooser.waitFor();
  const labels=await chooser.locator('option').allTextContents();
  const destination=labels.find(text=>text.endsWith(targets[2]));
  assert.ok(destination);
  await chooser.selectOption({label:destination});
  await frame.contentFrame().getByText('paths 1').waitFor();
  const preference=await page.evaluate(()=>localStorage.getItem('quandeck.note-map-selection.v1'));
  assert.match(preference,/^\[\["[a-f0-9]{64}","[a-f0-9]{64}"\]\]$/);
  await start();
  await frame.contentFrame().getByText('paths 1').waitFor();
  assert.equal(await selected.textContent(),destination);
  assert.equal((await calls()).frames.length,1);
  assert.equal((await calls()).frames[0].to.label,targets[2]);
  assert.deepEqual((await calls()).legs,[]);
  const finalId=await documentId();
  const control=map.locator('.qr-document-route');
  for(const width of [1440,1060,390,320]){
    await page.setViewportSize({width,height:900});
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    await chooser.focus();
    const visible=await control.evaluate(el=>{
      const r=el.getBoundingClientRect(), target=el.querySelector('select');
      return r.width<=145 && r.top>=0 && r.right<=innerWidth &&
        document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===target;
    });
    assert.ok(visible,'compact switcher is reachable at '+width);
    await page.screenshot({path:path.join(out,'routes-'+width+'.png')});
  }
  await page.setViewportSize({width:1440,height:900});
  await btn('展开地图').click();
  await btn('退出全屏地图').click();
  assert.equal(await documentId(),finalId);
  assert.equal((await calls()).frames.length,1);
  assert.deepEqual((await calls()).legs,[]);
  assert.deepEqual(failures,[]);
  console.log('PASS cached routes, five POI categories, explicit activation and manual tab preference');
  console.log('PASS receipt + Maps link + tab switch + note revisit: 1 map and '+first.legs.length+' provider calls. Restart and reconnect each restored 1 live map, 2 persisted paths, 0 new route queries.');
} catch(e){
  if(!page.isClosed()){
    console.error(await page.evaluate(()=>[...document.querySelectorAll('.qnr-record,.qr-directions,.qr-document-route')].map(el=>[el.className,el.getAttribute('data-expanded'),el.getAttribute('data-reading-route'),el.innerText.slice(0,56)])));
    await page.screenshot({path:path.join(out,'failure.png')});
  }
  throw e;
  }
});
