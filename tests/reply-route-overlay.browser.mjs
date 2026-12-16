import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import path from 'node:path';

const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const origin=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const out=process.env.QUANDECK_UI_OUTPUT || 'output/route-answer';
const emptyTransit=process.env.TEST_ROAD==='1';
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
  await mkdir(out,{recursive:true});
  const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});
  const failures=[];
  page.on('pageerror',error=>{failures.push(error.message);console.error(error.message);});
  page.setDefaultTimeout(8000);
  const title='关西行程',body='从关西机场坐巴士到酒店的路线';
  const names=['关西机场第1航站楼','近铁难波站西口（OCAT大楼）','大阪蒙特利格拉斯米尔酒店'];
  const btn=(name,scope=page)=>scope.getByRole('button',{name,exact:true});
  const open=btn(title), comments=page.getByRole('tab',{name:'批注',exact:true});
  const map=page.getByRole('tabpanel',{name:'地图',exact:true});
  const frame=map.locator('iframe[data-note-map-frame]');
  let repository;
  page.on('request',r=>{if(new URL(r.url()).pathname==='/src/data/repository.ts')repository=r.url();});
  await page.route('**/fixture-reply-route',route=>route.fulfill({contentType:'text/html',body:
    '<!doctype html><div id="stops"></div><script>parent.postMessage({mapReady:true},location.origin);'+
    'addEventListener("message",e=>{if(e.data?.journeys){document.querySelector("#stops").textContent="paths "+e.data.journeys.length}})</script>'}));
  await page.goto(origin);
  await btn('帮你记').waitFor();
  const ids=await page.evaluate(async ({title,body,repository})=>{
    const {localDataSource:api}=await import(repository);
    const {noteSelectionTaskKey}=await import('/src/data/noteTaskSource.ts');
    const noteId='reply-route',at=new Date().toISOString();
    localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,decisions:[],notes:[{
      id:noteId,title,body,revision:1,createdAt:at,updatedAt:at,attachments:[],history:[],expansions:[],
      annotations:[{id:'unrelated',at,text:'查看酒店'}],
    }]}));
    const {projectId}=await api.createProject({name:'关西旅行'});
    const source={noteId,lineIndex:0,selection:{quote:body,offset:0}};
    const {taskId}=await api.createTaskWithAttachments(body,[],projectId,{
      key:noteSelectionTaskKey(source,body),title:'查看路线',noteSource:source,dispatch:{agentId:'codex',logic:[]},
    });
    return {projectId,taskId};
  },{title,body,repository});
  async function start(){
    await page.reload();
    await btn('帮你记').click();
    await open.waitFor();
    await page.evaluate(emptyTransit=>{
      const key='quandeck.personal-knowledge.v1';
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
    },emptyTransit);
    await open.click();
  }
  await start();
  await comments.click();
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
  assert.equal(first.frames.length,1);
  assert.deepEqual(first.frames[0].stops.map(p=>p.label),names);
  assert.equal(first.frames[0].showSequence,true);
  assert.deepEqual(first.legs.map(leg=>[leg.mode,leg.transitMode??null]),[['transit','BUS'],['walking',null],...(emptyTransit?[['driving',null]]:[])]);
  assert.ok(first.legs.every(leg=>[leg.from,leg.to].every(p=>Number.isFinite(p.lat)&&Number.isFinite(p.lon))));
  await page.waitForFunction(()=>Object.values(JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes[0].travelSnapshots?.maps??{}).some(x=>x.journeys.length===2 && x.journeys.every(leg=>leg.routes.length)));
  const comment=page.locator('.qn-comment-body').filter({hasText:'巴士到 OCAT'}).first();
  await comments.click();
  await comment.locator('iframe[data-note-map-frame]').waitFor();
  await btn('查看路线',comment).click();
  await frame.waitFor();
  await comments.click();
  await comment.getByRole('link',{name:'打开 Google 地图查看路线'}).click();
  await frame.waitFor();
  assert.deepEqual(await calls(),first);
  await btn('返回笔记库').click();
  await open.click();
  await frame.waitFor();
  assert.deepEqual(await calls(),first);
  await start();
  await map.getByText(/已保存的地图/).first().waitFor();
  assert.equal(await map.locator('polyline').count(),2);
  assert.equal(await map.getByText(/橙线为道路参考/).count(),emptyTransit?1:0);
  assert.deepEqual(await calls(),{frames:[],legs:[]});
  await page.screenshot({path:path.join(out,'reply-route-restart.png')});
  await comments.click();
  await comment.locator('.qd-route-outline').waitFor();
  assert.deepEqual(await calls(),{frames:[],legs:[]});
  await btn('打开交互地图',comment).click();
  await comment.locator('iframe[data-note-map-frame]').waitFor();
  await comment.frameLocator('iframe[data-note-map-frame]').getByText('paths 2').waitFor();
  assert.equal((await calls()).frames.length,1);
  assert.deepEqual((await calls()).legs,[]);
  assert.deepEqual(failures,[]);
  console.log('PASS receipt + Maps link + tab switch + note revisit: 1 map and '+first.legs.length+' provider calls. Reload: 2 persisted paths, 0 new calls.');
} finally {await browser.close();}
