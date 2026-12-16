import assert from 'node:assert/strict';

const {chromium} = await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const origin = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const noteTitle = '阿布扎比旅行';
const fromHome=process.env.QUANDECK_CONFIRM_FROM_HOME==='1';
const taskTitles = [fromHome?'使用互联网核实这些价格':'查询好玩的地方并附照片','核实公告并交付 HTML 汇报'];
const browser = await chromium.launch({channel:'chrome',headless:true});

try {
  const page = await browser.newPage({
    viewport:{width:1440,height:900}, timezoneId:'Asia/Dubai', locale:'zh-CN',
  });
  page.setDefaultTimeout(6500);
  const errors = [];
  page.on('pageerror',error=>errors.push(error.message));
  let repository;
  page.on('request',request=>{
    if (new URL(request.url()).pathname === '/src/data/repository.ts') repository = request.url();
  });
  await page.clock.setFixedTime(new Date('2026-12-11T18:10:00+04:00'));
  await page.goto(origin);
  const schedule = page.getByRole('region',{name:'日程',exact:true});
  const board = page.getByRole('region',{name:'任务管理',exact:true});
  await schedule.waitFor();

  // Seed persisted relay records, including an acknowledged reply from the previous app version.
  // The other reply is acknowledged through the real note control below.
  await page.evaluate(async ({repository,noteTitle,taskTitles,fromHome})=>{
    const {localDataSource:api} = await import(repository);
    const {noteDefaultDelivery}=await import('/src/data/noteRequirement.ts');
    const {noteSelectionTaskKey} = await import('/src/data/noteTaskSource.ts');
    if (window.quandeckDesktop || (await api.listProjects()).length) throw Error('Expected an isolated browser profile');
    const noteId = 'abu-dhabi-itinerary';
    const at = new Date().toISOString();
    localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({
      schema:1,decisions:[],notes:[{id:noteId,title:noteTitle,body:taskTitles.join('\n'),
        createdAt:at,updatedAt:at,revision:1,attachments:[],expansions:[],history:[]}],
    }));
    const itinerary = [
      '已整理本次查询的结果。', '',
      '| 日期 | 参观地点 | 开放时间 | 建议停留 | 换乘站点 | 预约说明 |',
      '|---|---|---|---|---|---|',
      ...Array.from({length:18},(_,i)=>'| 12 月 '+(i+1)+' 日 | 展览馆 '+(i+1)+' | 09:00 – 18:00 | 2 小时 | 博物馆站 | 提前一天预约 |'),
      '', '请保留预约凭证。',
    ].join('\n');
    const created = await api.createProject({name:noteTitle,timeZone:'Asia/Dubai'});
    if (!created.ok) throw Error(created.message);
    const {projectId} = created;
    for (const [index,title] of taskTitles.entries()) {
      const offset = index ? taskTitles[0].length+1 : 0;
      const source = {noteId,lineIndex:index,selection:{quote:title,offset}};
      const registration = await api.createTaskWithAttachments(title,[],projectId,{
        key:noteSelectionTaskKey(source,title),title,noteSource:source,dispatch:{agentId:'codex',logic:[]},
      });
      if (!registration.ok) throw Error(registration.message);
      const {taskId} = registration;
      await api.mutateRuntimeProject(projectId,project=>{
        const sid = 'session-'+index;
        const rid = 'reply-'+index;
        const task = project.tasks[taskId];
        task.sessionIds = [sid];
        if(fromHome && !index){
          const spec=project.collaboration.specs.find(s=>s.key===taskId);
          if(!spec)throw Error('Task requirement is missing');
          spec.reason='note-requirement';
          spec.goal=title;
          spec.criteria=[title];
          task.owner='agent';
          task.brief={background:'',plan:'',criteria:[],deliverable:noteDefaultDelivery};
        }
        project.sessions[sid] = {id:sid,taskId,agentId:'codex',origin:'dispatch',title,
          tokens:null,step:null,subAgents:[],status:'paused',startedAt:at,lastActivity:at,
          dispatchPhase:'acknowledged',rounds:[{id:rid,reply:index ? '[阅读汇报](briefing.html)' : itinerary,at}],
          runtime:{runId:'run-'+index,relay:true,purpose:'execution',projectId,taskId,
            reviewWaitInterrupted:true,stoppedConfirmed:true,finalReplyId:rid,
            ...(index===0 && !fromHome && {confirmedReplyId:rid}),taskInputIds:[task.inputs[0].id]},
        };
      });
    }
  },{repository,noteTitle,taskTitles,fromHome});
  await page.reload();
  const navigation = page.getByRole('navigation',{name:'主导航'});
  const states = board.getByRole('navigation',{name:'筛选任务状态'});
  const boardRow = title=>board.getByRole('button',{name:'查看任务 '+title,exact:true});
  async function filter(label) {
    await states.getByRole('button',{name:new RegExp('^'+label)}).click();
  }
  async function checkHome(done) {
    await schedule.getByText((2-done)+' 项待办 · '+done+' 项已完成',{exact:true}).waitFor();
    const scheduleRow = title=>schedule.getByRole('button',{name:'查看日程 '+title,exact:true});
    assert.equal(await schedule.getByRole('button',{name:/已完成记录|^AI 任务/}).count(),0);
    const rows = schedule.getByRole('list',{name:'日程事项',exact:true});
    assert.equal(await rows.getByRole('listitem').count(),2);
    for (const title of taskTitles.slice(0,done)) {
      await scheduleRow(title).getByText('已完成',{exact:true}).waitFor();
    }
    if (done===1) {
      await scheduleRow(taskTitles[1]).getByText('回复待确认',{exact:true}).waitFor();
      await filter('待处理');
      await boardRow(taskTitles[1]).getByText('回复待确认',{exact:true}).waitFor();
    }
    await filter('待开始');
    assert.equal(await boardRow(taskTitles[0]).count(),0);
    assert.equal(await boardRow(taskTitles[1]).count(),0);
    await filter('已完成');
    for (const title of taskTitles.slice(0,done)) await boardRow(title).waitFor();
    assert.equal(await boardRow(taskTitles[1]).count(),done===2 ? 1 : 0);
  }
  async function checkProject(done) {
    await navigation.getByRole('button',{name:'帮你管',exact:true}).click();
    await page.locator('.qr-project-open').filter({hasText:noteTitle}).click();
    const progress=page.getByRole('region',{name:'任务进展',exact:true});
    assert.equal(await progress.locator('.qhb-filters').count(),0);
    for (const [index,title] of taskTitles.entries()) {
      const lane=progress.getByRole('region',{name:index<done?'已完成':'待处理',exact:true});
      await lane.getByRole('button',{name:'查看任务 '+title,exact:true}).waitFor();
      if (index>=done) await lane.getByText('回复待确认',{exact:true}).waitFor();
    }
    if(done===1) {
      await progress.getByRole('button',{name:'查看任务 '+taskTitles[1]}).waitFor();
      await progress.getByRole('button',{name:'任务列表',exact:true}).click();
      await progress.getByRole('region',{name:'待处理'}).getByRole('button',{name:'查看任务 '+taskTitles[1]}).waitFor();
    }
    await navigation.getByRole('button',{name:'首页',exact:true}).click();
  }
  if(fromHome){
    await filter('待处理');
    await boardRow(taskTitles[0]).click();
    const card=page.locator('dialog.qps-task-drawer');
    await card.getByRole('button',{name:'确认回复',exact:true}).click();
    await card.getByRole('button',{name:'已确认',exact:true}).waitFor();
    await page.keyboard.press('Escape');
    await card.waitFor({state:'hidden'});
    await page.reload();
  }
  await checkHome(1);
  // Open an actual completed relay task and resize the same reading dialog.
  const entry = schedule.getByRole('button',{name:'查看日程 '+taskTitles[0],exact:true});
  await entry.press('Enter');
  const dialog = page.getByRole('dialog',{name:taskTitles[0],exact:true});
  const close = dialog.getByRole('button',{name:'关闭详情'});
  const table = dialog.getByRole('table');
  await table.waitFor();
  const desktop = await dialog.boundingBox();
  assert.ok(desktop.width > 900 && desktop.width < page.viewportSize().width);
  assert.ok(await table.evaluate(el=>el.scrollWidth<=el.parentElement.clientWidth+1));
  for (const width of [1024,390]) {
    await page.setViewportSize({width,height:640});
    const box=await dialog.boundingBox();
    assert.ok(box.width < desktop.width && box.x>=10 && box.y>=10 && box.x+box.width<=width-10);
    const body=dialog.locator('.q-progress-body');
    assert.ok(await body.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    const top=(await close.boundingBox()).y;
    const end=dialog.getByText('请保留预约凭证。',{exact:true});
    await end.scrollIntoViewIfNeeded();
    assert.ok(await body.evaluate(el=>el.scrollTop>0));
    assert.equal((await close.boundingBox()).y,top);
  }
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  await entry.and(page.locator(':focus')).waitFor();
  await page.setViewportSize({width:1440,height:900});
  await checkProject(1);
  await navigation.getByRole('button',{name:'帮你记',exact:true}).click();
  await page.getByRole('button',{name:noteTitle,exact:true}).click();
  const receipt = page.getByRole('region',{name:'任务回执 · '+taskTitles[1],exact:true});
  await page.getByRole('tab',{name:'批注',exact:true}).click();
  await receipt.locator('.qnr-record-head').click();
  assert.equal(await receipt.getByRole('button',{name:'在批注中继续'}).count(),0);
  const comment=page.locator('.qn-comment-card[data-active="true"]');
  await receipt.locator('.qnr-record-head').getByText('待确认',{exact:true}).waitFor();
  await comment.locator('.qn-comment-meta').getByRole('button',{name:'确认这次回复',exact:true}).press('Enter');
  await comment.locator('header').getByText('已确认回复',{exact:true}).waitFor();
  assert.equal(await comment.locator('.qn-receipt-new').count(),0,'confirmed replies never display an unread control');
  assert.equal(await page.getByRole('button',{name:/新动态/}).count(),0,'cross-page confirmations clear note notifications');
  assert.equal(await comment.getByRole('button',{name:/确认.*回复/}).count(),0);
  assert.equal(await comment.getByText('基于选段',{exact:false}).count(),0);
  await receipt.locator('.qnr-record-head').getByText('已确认',{exact:true}).waitFor();
  await navigation.getByRole('button',{name:'首页',exact:true}).click();
  await checkHome(2);
  await page.reload();
  await checkProject(2);
  await checkHome(2);
  const snapshot=await page.evaluate(async(repository)=>{
    const {localDataSource:api}=await import(repository);
    const {exportCollaboration}=await import('/src/data/collaboration.ts');
    const [s]=await api.listProjects();
    const register=JSON.parse(exportCollaboration(s).json).taskRegister;
    return {open:register.openKeys.length,states:register.rows.map(r=>[r.state,r.accepted]),
      confirmations:s.collaboration.events.filter(e=>e.type==='relay_reply_confirmed').length};
  },repository);
  assert.deepEqual(snapshot,{open:0,states:[['query_complete',false],['query_complete',false]],confirmations:fromHome?2:1});
  // Follow a registered relay link from the project task, then check the same draft in its report tab.
  const html = '<html><body><h1>核对范围</h1><p>参展变化</p><p id="target">参展变化</p></body></html>';
  await page.evaluate(html=>{
    window.quandeckDesktop={previewRunAttachment:async(runId,path)=>{
      if(runId!=='run-1' || path!=='briefing.html')throw Error('Wrong report');
      return {kind:'html',name:'briefing.html',path,html,size:html.length};
    }};
  },html);
  await boardRow(taskTitles[1]).click();
  const drawer=page.locator('dialog.qps-task-drawer');
  await drawer.getByRole('tab',{name:'进展记录'}).click();
  await drawer.getByRole('button',{name:/预览附件/}).click();
  const viewer=page.locator('dialog.qd-inline-attachment-dialog');
  await viewer.frameLocator('iframe.qd-html-document').locator('#target').evaluate(element=>{
    const range=element.ownerDocument.createRange();
    range.selectNodeContents(element);
    const selection=element.ownerDocument.getSelection();selection.removeAllRanges();selection.addRange(range);
  });
  await viewer.getByRole('button',{name:'标记选段'}).click();
  await viewer.getByRole('textbox',{name:'选段注释'}).fill('核实第二处');
  await viewer.getByRole('button',{name:'加入回复'}).click();
  await viewer.waitFor({state:'hidden'});
  const chips=drawer.getByRole('list',{name:'随回复发送的 HTML 批注'});
  await drawer.getByRole('button',{name:'1 条批注',exact:true}).hover();
  await chips.getByText('核实第二处').waitFor();
  await drawer.getByRole('tab',{name:'任务成果'}).click();
  await drawer.getByRole('button',{name:'1 条批注',exact:true}).hover();
  await chips.getByText('核实第二处').waitFor();
  await drawer.getByRole('tab',{name:'进展记录'}).click();
  await drawer.getByRole('textbox',{name:'记录进展或补充任务要求'}).fill('请复核');
  await drawer.getByRole('button',{name:'提交给 AI'}).click();
  // The web fixture has no native Agent. Production hands off this exact persisted task input.
  await page.waitForFunction(()=>Object.values(JSON.parse(localStorage.getItem('quandeck.projects.v1')).projects)
    .some(p=>Object.values(p.tasks).some(t=>t.inputs.some(i=>i.id.startsWith('qps-send-') && i.text.includes('核实第二处')))));
  const submitted=await page.evaluate(()=>Object.values(JSON.parse(localStorage.getItem('quandeck.projects.v1')).projects)
    .flatMap(p=>Object.values(p.tasks).flatMap(t=>t.inputs.filter(i=>i.id.startsWith('qps-send-')).map(i=>({task:t.title,text:i.text})))));
  assert.equal(submitted.length,1);
  assert.equal(submitted[0].task,taskTitles[1]);
  assert(submitted[0].text.startsWith('请复核'));
  const [mark]=JSON.parse(submitted[0].text.slice(submitted[0].text.indexOf('[{')));
  assert.equal(mark.document.runId,'run-1');assert.equal(mark.document.path,'briefing.html');
  assert.equal(mark.quote,'参展变化');assert.equal(mark.startOffset,8);assert.equal(mark.endOffset,12);
  assert.deepEqual(mark.start.path,[2]);assert.match(mark.document.version,/^[a-f0-9]{64}$/);
  const routed=await page.evaluate(async title=>{
    const {sendProjectSpaceTaskInput}=await import('/src/data/projectTaskInput.ts');
    const projects=Object.values(JSON.parse(localStorage.getItem('quandeck.projects.v1')).projects);
    const target=projects.find(p=>Object.values(p.tasks).some(t=>t.title===title));
    const task=Object.values(target.tasks).find(t=>t.title===title);
    const input=task.inputs.find(i=>i.id.startsWith('qps-send-'));
    const session=target.sessions[input.annotationSource.sessionId];
    const controls=[];
    // Capture the Agent command on the live route, using an isolated transport that acknowledges this input.
    const commands={mode:'live',listProjects:async()=>projects,controlSession:async(id,op,payload)=>{
      controls.push({id,op,payload});
      session.runtime.taskInputIds.push(payload.inputId);
      return {ok:true};
    }};
    const send=()=>sendProjectSpaceTaskInput(commands,target.project.id,task.id,undefined,input.id);
    await send();
    session.runtime.taskInputIds=session.runtime.taskInputIds.filter(id=>id!==input.id);
    session.runtime.runId='superseding-run';
    let stale='';
    try{await send();}catch(e){stale=e.message;}
    return {controls,stale,source:input.annotationSource};
  },taskTitles[1]);
  assert.deepEqual(routed.source,{sessionId:'session-1',runId:'run-1'});
  assert.equal(routed.controls.length,1);assert.equal(routed.controls[0].id,'session-1');
  assert.equal(routed.controls[0].op,'reply');assert.equal(routed.controls[0].payload.prompt,submitted[0].text);
  assert.match(routed.stale,/原执行已变化/);
  assert.deepEqual(errors,[]);
  console.log('PASS: 回执确认、日程和看板、刷新持久化、任务 HTML 批注、来源校验与 Agent 命令');
} finally {
  await browser.close();
}
