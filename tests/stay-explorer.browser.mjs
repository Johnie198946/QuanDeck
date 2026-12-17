import assert from 'node:assert/strict';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const origin=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({viewport:{width:1440,height:900}});
const capture=async name=>{
  if(process.env.QUANDECK_UI_OUTPUT)await page.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/'+name+'.png'});
};
try{
  page.setDefaultTimeout(10000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  let repository;
  page.on('request',request=>{
    if(new URL(request.url()).pathname==='/src/data/repository.ts')repository=request.url();
  });
  await page.route('https://stays.test/**',route=>route.fulfill({contentType:'image/svg+xml',
    body:'<svg xmlns="http://www.w3.org/2000/svg" width="310" height="240"><rect width="310" height="240" fill="#b5cdbe"/></svg>'}));
  await page.route('**/fixture-note-map',route=>route.fulfill({contentType:'text/html',body:
    '<style>body{background:#eef1ec;display:grid;place-items:center;height:90vh}</style>'+
    '<button onclick="parent.postMessage({stop:1},location.origin)">第二家</button>'+
    '<script>addEventListener("message",e=>{if(e.data.camera)parent.postMessage({cameraTest:e.data},location.origin)});parent.postMessage({mapReady:true},location.origin)</script>'}));
  const title='湖畔周末',body='想住有温泉的旅馆，看看客房和餐食。';
  await page.goto(origin);
  const notes=page.getByRole('button',{name:'帮你记',exact:true});
  await notes.waitFor();
  const ids=await page.evaluate(async ({repository,title,body})=>{
    const {localDataSource:api}=await import(repository);
    const {noteSelectionTaskKey}=await import('/src/data/noteTaskSource.ts');
    const noteId='stay-test',at=new Date(Date.now()-60000).toISOString();
    localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,decisions:[],notes:[{
      id:noteId,title,body:body+'\n\n周日去湖边散步。\n\n在车站旁边吃午饭。',revision:1,createdAt:at,updatedAt:at,attachments:[],history:[],expansions:[],
      annotations:[{id:'comment',at,text:'比较含餐和接送'}],
    }]}));
    const {projectId}=await api.createProject({name:title});
    const source={noteId,lineIndex:0,selection:{quote:body,offset:0}};
    const {taskId}=await api.createTaskWithAttachments(body,[],projectId,{
      key:noteSelectionTaskKey(source,body),title:'温泉旅馆比较',noteSource:source,dispatch:{agentId:'codex',logic:[]},
    });
    return {projectId,taskId};
  },{title,body,repository});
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
  const comments=page.getByRole('tab',{name:'批注',exact:true});
  await comments.click();
  const places=['松林旅馆','湖边山庄','云上温泉','溪畔旅馆'].map((name,i)=>({
    name,sourceUrl:'https://stays.test/'+i,address:'湖畔路 '+(i+1)+' 号',lat:35+i*.01,lon:135+i*.02,
    stay:{spring:['natural','none','unknown','natural'][i],room:'和洋室 · 湖景 · 38㎡',bath:i===1?'公共大浴场':'露天浴池',
      access:'距车站步行 8 分钟',meals:'会席晚餐和日式早餐',amenities:['行李寄存','接送'],
      photos:['room','bath','meal'].map(kind=>({url:'https://stays.test/'+i+'/'+kind+'.jpg',kind,sourceUrl:'https://stays.test/'+i}))}
  }));
  await page.evaluate(async ({projectId,taskId,repository,places})=>{
    const {localDataSource:api}=await import(repository);
    api.mutateRuntimeProject(projectId,project=>{
      const sid='stay-session',rid='stay-final',now=Date.now(),at=new Date(now-500).toISOString();
      const task=project.tasks[taskId];task.sessionIds=[sid];
      const prev={id:'old-reply',at:new Date(now-2000).toISOString(),reply:'上一轮去机场的路线。'.repeat(70),travelCards:[
        {kind:'places',title:'沿途景点',places:[{name:'旧机场',lat:10,lon:14},{name:'城市公园',lat:14,lon:18}]}]};
      const result={id:rid,at,reply:'可以先比较前两家的客房。'.repeat(35),travelCards:[{kind:'places',title:'湖畔住宿',places}]};
      project.sessions[sid]={id:sid,taskId,agentId:'codex',origin:'dispatch',title:task.title,tokens:null,step:null,
        subAgents:[],status:'paused',startedAt:prev.at,lastActivity:at,dispatchPhase:'acknowledged',rounds:[prev,result],
        runtime:{runId:'stay-run',relay:true,purpose:'execution',projectId,taskId,reviewWaitInterrupted:true,stoppedConfirmed:true,
          publicReplyIds:[prev.id,rid],finalReplyId:rid,taskInputIds:[task.inputs[0].id]}};
    });
  },{...ids,repository,places});
  const pane=page.locator('.qr-note-context'),editor=page.getByRole('textbox',{name:'笔记正文'});
  const grid=editor.locator('.qs-stay-explorer');
  await page.waitForFunction(()=>window.receiptMapCalls.some(input=>input.stops?.length===4));
  const data=await page.evaluate(()=>window.receiptMapCalls.at(-1));
  assert.deepEqual(data.stops.map(p=>p.label),places.map(p=>p.name));
  assert.deepEqual(data.legs,[]);
  assert(data.showSequence && data.stops.every(p=>p.glyph==='bed'&&p.kind==='hotel'&&p.lat));
  if(!await grid.isVisible())await editor.locator('.qnr-record[data-latest] .qnr-record-head').first().click();
  await grid.waitFor();
  const tiles=grid.locator('.qs-stay-tile');
  assert.equal(await tiles.count(),4);
  assert.equal(await grid.locator('.qs-stay-name').count(),4);
  assert.match(await tiles.nth(1).innerText(),/非温泉/);
  assert.match(await tiles.nth(2).innerText(),/温泉待核实/);
  assert(await tiles.first().locator('img').evaluate(el=>el.complete&&el.naturalWidth>0));
  await capture('grid');
  await tiles.first().getByRole('button',{name:/下一张/}).click();
  await tiles.first().getByText('浴池',{exact:true}).waitFor();
  const locate=i=>tiles.nth(i).getByRole('button',{name:/地图定位/}).click();
  await locate(3);
  await page.waitForFunction(()=>window.cameras.at(-1)?.camera==='stop'&&window.cameras.at(-1)?.focusStop===3);
  const selected=pane.locator('.qs-stay-identity');
  assert.match(await selected.innerText(),/溪畔旅馆/);
  assert.match(await pane.locator('.qs-stay-address').innerText(),/湖畔路 4 号/);
  assert.equal(await pane.locator('.qr-document-route').count(),0);
  assert((await pane.locator('.qr-context-map-frame').boundingBox()).height>400);
  await capture('located');
  await page.frameLocator('.qr-context-map-frame iframe').getByRole('button',{name:'第二家'}).click();
  await selected.getByText(/湖边山庄/).waitFor();
  await tiles.first().getByRole('button',{name:/查看客房与设施/}).click();
  const facts=pane.locator('.qs-stay-facts');
  await facts.waitFor();
  assert.match(await facts.innerText(),/天然温泉/);
  assert.match(await facts.innerText(),/行李寄存/);
  await facts.locator('.qs-stay-film button').nth(2).click();
  await facts.getByText(/3 \/ 3/).waitFor();
  await capture('rooms');
  await pane.getByRole('button',{name:'下一家旅馆'}).click();
  assert.match(await facts.innerText(),/非温泉/);
  await pane.getByRole('button',{name:'全部 4 家'}).click();
  await page.waitForFunction(()=>window.cameras.at(-1)?.camera==='overview');
  assert.equal(await page.evaluate(()=>window.receiptMapCalls.filter(call=>call.stops.length===4).length),1);
  await grid.getByRole('button',{name:'只看天然温泉'}).click();
  assert.equal(await tiles.count(),2);
  await page.waitForFunction(()=>window.receiptMapCalls.at(-1).stops.length===2);
  assert.deepEqual(await page.evaluate(()=>window.receiptMapCalls.at(-1).stops.map(p=>p.label)),[places[0].name,places[3].name]);
  await grid.getByRole('button',{name:'看地图'}).click();
  await page.setViewportSize({width:390,height:844});
  await pane.getByRole('button',{name:'返回笔记地图'}).click();
  await locate(1);
  await selected.getByText(/溪畔旅馆/).waitFor();
  assert((await pane.locator('.qr-context-map-frame').boundingBox()).height>360);
  await capture('phone');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await pane.getByRole('button',{name:'返回笔记地图'}).click();
  await page.setViewportSize({width:1440,height:900});
  await comments.click();
  const picker=pane.getByRole('combobox',{name:'选择历史回复'});
  await picker.waitFor();
  assert.equal(await pane.locator('.qn-question-turn').count(),1);
  await pane.getByRole('button',{name:'上一轮',exact:true}).click();
  await pane.locator('.qn-comment-body').getByText(/上一轮去机场/).first().waitFor();
  await pane.getByRole('button',{name:'回到最新',exact:true}).click();
  await pane.locator('.qn-key-points').first().waitFor();
  assert.equal(await pane.locator('.qs-stay-grid').count(),0);
  await pane.getByRole('button',{name:'在正文查看'}).click();
  await grid.waitFor();
  await capture('annotation');
  await pane.getByRole('button',{name:'继续对话'}).click();
  const chat=pane.getByRole('region',{name:'笔记对话'});
  await chat.waitFor();
  assert.equal(await chat.locator('article[data-turn]').count(),2);
  assert.equal(await pane.getByRole('tab',{name:'对话'}).getAttribute('aria-selected'),'true');
  await page.evaluate(async ({projectId,taskId,repository})=>{
    const {localDataSource:api}=await import(repository);
    api.mutateRuntimeProject(projectId,p=>{
      const s=p.sessions['stay-session'],task=p.tasks[taskId],now=Date.now();
      task.inputs.push({id:'qps-send-follow',text:'可以比较一下晚餐吗？',at:new Date(now).toISOString(),attachments:[]});
      s.runtime.taskInputIds.push('qps-send-follow');
      s.rounds.push({id:'progress-a',at:new Date(now+1).toISOString(),reply:'临时进度一'},
        {id:'progress-b',at:new Date(now+2).toISOString(),reply:'临时进度二'});
    });
  },{...ids,repository});
  await pane.getByText('已收到回执',{exact:true}).waitFor();
  assert.equal(await pane.getByText(/已收到(执行)?回执/).count(),1);
  assert.equal(await pane.getByText(/临时进度|返回了一条回复/).count(),0);
  await capture('chat');
  await comments.click();
  await picker.waitFor();
  await page.evaluate(()=>{delete window.quandeckDesktop;});
  const focus=page.getByRole('button',{name:'专注写作',exact:true});
  await editor.evaluate(editor=>{
    const walker=document.createTreeWalker(editor,NodeFilter.SHOW_TEXT);
    let node;
    while((node=walker.nextNode())){
      if(!node.textContent.includes('周日去湖边散步'))continue;
      editor.focus();getSelection().collapse(node,2);node.parentElement.scrollIntoView({block:'center'});return;
    }
    throw Error('No editable sentence');
  });
  await focus.click();
  assert.equal(await pane.isVisible(),false);
  assert.equal(await editor.locator('.qnr-inline-receipt').first().isVisible(),false);
  assert.equal(await editor.evaluate(el=>document.activeElement===el&&getSelection().anchorOffset===2),true);
  await page.keyboard.insertText('傍晚');
  assert.match(await editor.innerText(),/周日傍晚去湖边散步/);
  await capture('writing');
  await page.keyboard.press('Escape');
  await pane.waitFor();
  await picker.waitFor();
  assert.match(await editor.innerText(),/周日傍晚去湖边散步/);
  await page.getByRole('button',{name:'返回笔记库'}).click();
  await page.getByRole('button',{name:title,exact:true}).click();
  await editor.waitFor();
  assert.match(await editor.innerText(),/周日傍晚去湖边散步/);
  const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes[0]);
  assert.equal(saved.body.includes('周日傍晚去湖边散步'),true);
  assert.doesNotMatch(saved.body,/湖畔住宿|临时进度|松林旅馆/);
  assert.deepEqual(errors,[]);
  console.log('Stay cards, availability caveats, photo controls and isolated camera pass on desktop and phone.');
}catch(error){
  await capture('failure');
  console.log((await page.locator('body').innerText()).slice(-450));
  console.log(await page.evaluate(()=>window.receiptMapCalls?.slice(-2).map(c=>c.stops?.map(p=>p.label))));
  throw error;
}finally{await browser.close();}
