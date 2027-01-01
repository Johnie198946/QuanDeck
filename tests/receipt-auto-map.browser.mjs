import {bindTestLibrary,openProjectReading} from './fixtures/open-project-reading.mjs';
import assert from 'node:assert/strict';
import {withBrowser} from './fixtures/isolated-chromium.mjs';
const origin=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
await withBrowser(async newPage=>{
  const page=await newPage({viewport:{width:1440,height:900}});
  page.setDefaultTimeout(10000);
  // Use the exact local source Vite loaded for the application, including its
  // HMR version. A separate import URL creates an unsubscribed repository.
  let repository;
  page.on('request',request=>{
    if (new URL(request.url()).pathname==='/src/data/repository.ts') repository=request.url();
  });
  const title='地图回执测试',body='查一下海湾的游玩地点和路线。';
  await page.goto(origin);
  await page.getByRole('button',{name:'帮你记',exact:true}).waitFor();
  const ids=await page.evaluate(async ({title,body,repository})=>{
    const {localDataSource:api}=await import(repository);
    const {noteSelectionTaskKey}=await import('/src/data/noteTaskSource.ts');
    const noteId='map-receipt-test',at=new Date().toISOString();
    const {projectId}=await api.createProject({name:'海湾地图测试'});
    localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,decisions:[],notes:[{
      id:noteId,specProjectId:projectId,title,body,revision:1,createdAt:at,updatedAt:at,attachments:[],history:[],expansions:[],
      annotations:[{id:'comment',at,text:'关注开馆时间'}],
    }]}));
    const source={noteId,lineIndex:0,selection:{quote:body,offset:0}};
    const {taskId}=await api.createTaskWithAttachments(body,[],projectId,{
      key:noteSelectionTaskKey(source,body),title:'海湾景点',noteSource:source,dispatch:{agentId:'codex',logic:[]},
    });
    return {projectId,taskId};
  },{title,body,repository});
  await page.reload();
  const library=page.getByRole('button',{name:'帮你记',exact:true});
  await library.click();
  await page.route('**/fixture-note-map',route=>route.fulfill({contentType:'text/html',body:'<script>parent.postMessage({mapReady:true},location.origin)</script>'}));
  await page.evaluate(()=>{
    window.receiptMapCalls=[];
    window.quandeckDesktop={
      googleNoteMapFrame: async (input,unlock)=>{
        window.receiptMapCalls.push({input,unlock:!!unlock});
        return location.origin+'/fixture-note-map';
      },noteRouteChoices:async()=>({routes:[]}),
    };
  });
  await bindTestLibrary(page);
  const comments=page.getByRole('tab',{name:'工作',exact:true});
  const map=page.getByRole('tab',{name:'地图',exact:true});
  await openProjectReading(page,title);
  assert.equal(await comments.getAttribute('aria-selected'),'true');
  await page.evaluate(async ({projectId,taskId,repository})=>{
    const {localDataSource:api}=await import(repository);
    api.mutateRuntimeProject(projectId,project=>{
      const sid='map-session',rid='map-round',at=new Date().toISOString();
      const task=project.tasks[taskId];task.sessionIds=[sid];
      const reply='### 1. 海湾博物馆｜推荐景点\n\n参观常设展。\n\n### 2. 海湾公园｜海滨散步\n\n沿海步行。\n\n[驾车路线](https://www.google.com/maps/dir/?api=1&origin=West+Pier&destination=East+Gate&travelmode=driving)';
      project.sessions[sid]={id:sid,taskId,agentId:'codex',origin:'dispatch',title:'海湾景点',tokens:null,step:null,subAgents:[],status:'paused',startedAt:at,lastActivity:at,dispatchPhase:'acknowledged',rounds:[{id:rid,reply,at}],runtime:{runId:'test-map-run',relay:true,purpose:'execution',projectId,taskId,reviewWaitInterrupted:true,stoppedConfirmed:true,finalReplyId:rid,taskInputIds:[task.inputs[0].id]}};
    });
  },{...ids,repository});
  await page.waitForFunction(()=>window.receiptMapCalls.some(call=>call.input.stops?.length===4));
  assert.equal(await map.getAttribute('aria-selected'),'true');
  const calls=await page.evaluate(()=>window.receiptMapCalls);
  const last=calls.at(-1);
  assert.deepEqual(last.input.stops.map(stop=>stop.label),['海湾博物馆','海湾公园','West Pier','East Gate']);
  assert.deepEqual(last.input.legs,[{from:2,to:3,mode:'driving'}]);
  assert.ok(calls.every(call=>!call.unlock));
  await comments.click();
  await page.locator('.qn-work-row[data-comment-kind=task] .qn-work-open').first().click();
  await page.evaluate(async ({projectId,repository})=>{
    const {localDataSource:api}=await import(repository);
    api.mutateRuntimeProject(projectId,project=>{project.sessions['map-session'].runtime.confirmedReplyId='map-round';});
  },{...ids,repository});
  await page.getByRole('heading',{name:'项目任务 已完成 1/1'}).waitFor();
  const persisted=await page.evaluate(async({projectId,repository})=>{
    const {localDataSource:api}=await import(repository);
    return (await api.getProjectSnapshot(projectId)).sessions['map-session'].runtime.confirmedReplyId;
  },{...ids,repository});
  assert.equal(persisted,'map-round');
  assert.equal(await comments.getAttribute('aria-selected'),'true');
  await page.getByRole('button',{name:'返回笔记库'}).click();
  await openProjectReading(page,title);
  await page.getByRole('tabpanel',{name:'地图',exact:true}).locator('iframe[title="Google 地图"]').waitFor();
  assert.equal(await map.getAttribute('aria-selected'),'true');
  console.log('Incoming receipt selected the map with four places and one real route; manual comment tab survived confirmation; reopening restored the map.');
});
