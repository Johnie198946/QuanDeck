import assert from 'node:assert/strict';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const origin=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const browser=await chromium.launch({channel:'chrome',headless:true});
try {
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  const imageUrl='https://photos.example.test/landmark.jpg', guideUrl='https://guide.example.test/landmark';
  const reply='## 地标\n\n![地标全景]('+imageUrl+')\n\n[参观信息]('+guideUrl+')。（[照片来源]('+guideUrl+'/photos)）';
  let requests=0, fail=true;
  const picture=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="teal"/></svg>');
  await page.route(imageUrl,route=>{
    requests++;
    return fail ? route.fulfill({status:404,body:''}) : route.fulfill({contentType:'image/svg+xml',body:picture});
  });
  await page.goto(origin);
  await page.getByRole('button',{name:'帮你记',exact:true}).waitFor();
  await page.evaluate(async reply=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {noteSelectionTaskKey}=await import('/src/data/noteTaskSource.ts');
    const at=new Date().toISOString(), noteId='photo-test', body='请查询景点并附照片';
    const note={id:noteId,title:'地点配图测试',body,revision:1,createdAt:at,updatedAt:at,attachments:[],history:[],expansions:[]};
    localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,decisions:[],notes:[note]}));
    const {projectId}=await api.createProject({name:'配图测试'});
    const source={noteId,lineIndex:0,selection:{quote:body,offset:0}};
    const {taskId}=await api.createTaskWithAttachments(body,[],projectId,{key:noteSelectionTaskKey(source,body),title:'景点配图',noteSource:source,dispatch:{agentId:'codex',logic:[]}});
    const projectsKey='quandeck.projects.v1';
    const library=JSON.parse(localStorage.getItem(projectsKey)), project=library.projects[projectId];
    const task=project.tasks[taskId], sid='session', rid='reply';
    task.sessionIds=[sid];
    project.sessions[sid]={id:sid,taskId,agentId:'codex',origin:'dispatch',title:'查询结果',tokens:null,step:null,subAgents:[],status:'paused',startedAt:at,lastActivity:at,dispatchPhase:'acknowledged',
      rounds:[{id:rid,reply,at}],runtime:{runId:'synthetic',relay:true,purpose:'execution',projectId,taskId,reviewWaitInterrupted:true,stoppedConfirmed:true,finalReplyId:rid,taskInputIds:[task.inputs[0].id]}};
    localStorage.setItem(projectsKey,JSON.stringify(library));
  },reply);
  await page.reload();
  await page.getByRole('button',{name:'帮你记',exact:true}).click();
  await page.getByRole('button',{name:'地点配图测试',exact:true}).click();
  const receipt=page.getByRole('textbox',{name:'笔记正文'}).locator('.qnr-inline-receipt');
  await receipt.locator('.qnr-record[data-kind="回复"] .qnr-record-head').click();
  const retry=receipt.getByRole('button',{name:'重新加载图片',exact:true});
  await retry.waitFor();
  assert.ok(requests>0,'the first image request needs no button press');
  fail=false;
  await retry.click();
  const photo=receipt.getByRole('img',{name:'地标全景'});
  await photo.evaluate(img=>img.decode());
  const size=await photo.evaluate(img=>({width:img.clientWidth,height:img.clientHeight,available:img.closest('.qd-markdown-paragraph').clientWidth}));
  assert.ok(Math.abs(size.width-size.available)<=2 && Math.abs(size.width/size.height-4/3)<.02,JSON.stringify(size));
  assert.equal(await receipt.getByText(/照片来源|图片来源/).count(),0);
  assert.equal(await receipt.getByRole('link',{name:'参观信息'}).getAttribute('href'),guideUrl);
  assert.doesNotMatch(await receipt.innerText(),/（\s*）/u);
  await receipt.getByRole('button',{name:'放大图片：地标全景'}).click();
  const preview=page.getByRole('dialog',{name:'地标全景'});
  await preview.getByRole('button',{name:'放大图片',exact:true}).click();
  assert.match(await preview.innerText(),/125%/);
  await preview.getByRole('button',{name:'关闭图片'}).click();
  console.log('Inline note reply requests images automatically, retries failed loads, fills the reply width at its natural aspect ratio, omits photo credits and keeps ordinary links and zoom.',size);
} finally {await browser.close();}
