import assert from 'node:assert/strict';

const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({channel:'chrome',headless:true});
const title='航班收藏测试';
const request='找首尔出发去上海，北京或上海回程的机票。';
const response=[
  '按2033年6月6日出发，6月8日返回，1 成人经济舱，人民币含税。',
  '## 机票价格对比',
  '| 去程 | 返程 | 合计/人 | 备注 |',
  '| --- | --- | --- | --- |',
  '| 首尔 → 上海 | 上海 → 首尔 | ¥2,400 | 往返直飞 |',
  '| 首尔 → 上海 | 北京 → 首尔 | ¥2,560 | 全程直飞 |',
  '| 首尔 → 上海 | 北京 → 首尔 | ¥1,980 | 需中转 |',
  '### 方案 A，¥2,400',
  '| 日期 | 航班 | 起飞 | 到达 |',
  '| --- | --- | --- | --- |',
  '| 6月6日 | XY100 | ICN 08:30 | PVG 09:30 |',
  '| 6月8日 | XY102 | PVG 12:30 | ICN 14:45 |',
  '[查询往返](https://example.org/round)',
  '### 方案 B，¥2,560',
  '| 日期 | 航班 | 起飞 | 到达 | 票价 |',
  '| --- | --- | --- | --- | --- |',
  '| 6月6日 | XY100 | ICN 08:30 | PVG 09:30 | ¥1,300 |',
  '| 6月8日 | XY205 | PEK 22:30 | ICN 次日 01:45 | ¥1,260 |',
  '[去程查询](https://example.org/out) · [返程查询](https://example.org/back)',
  '### 建议',
  '若行程覆盖两个城市可考虑方案 B。',
  '注意：',
  '- 异地进出按两张单程计算，行李另计。',
].join('\n');

try {
  const page=await browser.newPage({viewport:{width:1440,height:940},timezoneId:'Asia/Shanghai'});
  page.setDefaultTimeout(8500);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173');
  const navigation=page.getByRole('navigation',{name:'主导航'});
  await navigation.waitFor();
  const navigate=name=>navigation.getByRole('button',{name,exact:true}).click();
  const {owner,projectId,taskId}=await page.evaluate(async ({title,request,response})=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {analysisNoteId}=await import('/src/data/projectAnalysisIdentity.ts');
    const {noteSelectionTaskKey}=await import('/src/data/noteTaskSource.ts');
    const {blankNote}=await import('/src/components/knowledge/noteDraft.ts');
    const {mutateKnowledge}=await import('/src/data/knowledgeStore.ts');
    const {emptyTripPlan,newTripDay}=await import('/src/data/tripPlan.ts');
    const {projectId}=await api.createProject({name:title,outcomeNoteTemplate:'travel'});
    const owner=analysisNoteId(projectId),noteId='flight-filing';
    const plan=emptyTripPlan(title);
    plan.revision=1;
    plan.schedule={startDate:'2033-06-05',dayCount:4,automaticIds:[],heldIdeaIds:[]};
    plan.days.push(newTripDay(),newTripDay(),newTripDay());
    await mutateKnowledge(l=>l.notes.push({...blankNote(owner),title,projectTripPlan:plan},{...blankNote(noteId),title,body:request}));
    const source={noteId,lineIndex:0,selection:{quote:request,offset:0}};
    const {taskId}=await api.createTaskWithAttachments(request,[],projectId,{
      key:noteSelectionTaskKey(source,request),title,noteSource:source,dispatch:{agentId:'codex',logic:[]},
    });
    api.mutateRuntimeProject(projectId,project=>{
      const task=project.tasks[taskId],at=new Date().toISOString();
      task.sessionIds=['test'];
      project.sessions.test={id:'test',taskId,agentId:'codex',origin:'dispatch',title:'航班报价',tokens:null,step:null,
        subAgents:[],status:'paused',startedAt:at,lastActivity:at,dispatchPhase:'acknowledged',
        rounds:[{id:'answer',reply:response,at}],
        runtime:{runId:'test-run',relay:true,purpose:'execution',projectId,taskId,reviewWaitInterrupted:true,
          stoppedConfirmed:true,finalReplyId:'answer',taskInputIds:[task.inputs[0].id]}};
    });
    return {owner,projectId,taskId};
  },{title,request,response});

  const openComments=async()=>{
    await page.reload({timeout:60000});
    await navigate('帮你记');
    await page.getByRole('button',{name:title,exact:true}).click();
    await page.getByRole('tab',{name:'批注与任务',exact:true}).click();
    await page.getByRole('tabpanel',{name:'批注与任务',exact:true}).waitFor();
    await page.locator('.qn-work-row[data-comment-kind=task] .qn-work-open').first().click();
  };
  const plans=page.locator('.qfp-plans:visible');
  const readOwner=()=>page.evaluate(async owner=>{
    const {readKnowledge}=await import('/src/data/knowledgeStore.ts');
    return (await readKnowledge()).notes.find(note=>note.id===owner);
  },owner);
  await openComments();
  const option=plans.locator('.qfp-option').filter({hasText:'方案 B'});
  await option.getByRole('button',{name:'收藏到成果笔记'}).press('Enter');
  await option.getByRole('button',{name:'已收藏',exact:true}).waitFor();
  await plans.locator('.qfp-more summary').click();
  const material=plans.locator('.qfp-row').filter({hasText:'需中转'});
  await material.getByRole('button',{name:'收藏到资料'}).click();
  await material.getByRole('button',{name:'已收藏',exact:true}).waitFor();

  await openComments();
  await plans.locator('.qfp-option').first().getByRole('button',{name:'收藏到成果笔记'}).waitFor();
  const saved=option.getByRole('button',{name:'已收藏',exact:true});
  await saved.waitFor();
  assert.equal(await saved.isDisabled(),true);
  await plans.locator('.qfp-more summary').click();
  assert.equal(await material.getByRole('button',{name:'已收藏',exact:true}).isDisabled(),true);
  const note=await readOwner();
  assert.equal(note.records.length,1);
  assert.match(note.records[0].body,/1,980/);
  assert.equal(note.records[0].receiptSource.taskId,taskId);
  const plan=note.projectTripPlan;
  assert.deepEqual(plan.days.map(day=>day.items.length),[0,1,0,0]);
  assert.equal(plan.revision,2);
  const fields=plan.days[1].items[0].flight;
  assert.equal(fields.collectionStatus,'saved');
  assert.equal(fields.sourceProjectId,projectId);
  assert.equal(fields.sourceTaskId,taskId);
  assert.equal(fields.sourceRunId,'test-run');
  assert.equal(fields.sourceRoundId,'answer');
  assert.equal(fields.sourceReceiptId,note.records[0].receiptSource.receiptId);
  const itinerary=JSON.parse(fields.itinerary);
  assert.equal(itinerary.returning.segments[0].from,'PEK');
  assert.equal(itinerary.returning.segments[0].arrival,'2033-06-09T01:45');
  assert.equal(itinerary.fare.price,2560);
  assert.deepEqual(itinerary.quote.sources.map(item=>item.url),['https://example.org/out','https://example.org/back']);
  assert.deepEqual(itinerary.quote.legFares,['¥1,300','¥1,260']);

  await navigate('项目管理');
  await page.getByRole('button',{name:'打开项目：'+title,exact:true}).click();
  await page.getByRole('button',{name:'资料与成果',exact:true}).click();
  const recent=page.locator('.qspace-recent').getByRole('button',{name:'ICN → PVG · PEK → ICN'});
  await recent.waitFor();
  await page.getByRole('button',{name:/^资料收藏/}).click();
  const listed=page.locator('.qsc-flight .qfc-ticket');
  await listed.waitFor();
  assert.equal(await listed.count(),1);
  assert.match(await listed.innerText(),/XY205/);
  assert.match(await listed.innerText(),/¥2,560/);
  await listed.locator('summary').first().click();
  assert.equal(await listed.locator('details[open]').count(),1);
  await page.locator('.qsc-flight .qsc-item').click();
  const reader=page.locator('.qsc-reader .qfc-ticket');
  await reader.waitFor();
  assert.match(await reader.innerText(),/已收藏.*未预订/);
  assert.equal(await reader.getByRole('link').count(),2);
  await page.getByRole('button',{name:'资料与成果',exact:true}).click();
  await page.getByRole('button',{name:'行程攻略',exact:true}).click();
  const ticket=page.locator('.qsg-visits .qfc-ticket');
  await ticket.waitFor();
  assert.match(await ticket.innerText(),/XY205/);
  assert.match(await ticket.innerText(),/已收藏.*未预订/);
  assert.equal(await ticket.getByRole('link').count(),2);
  await ticket.getByRole('button',{name:'查看来源任务'}).click();
  assert.deepEqual(errors,[]);
  console.log('Flight choices persist on the correct day after reload, with open jaw, two fare sources and a separate reference memo.');
} finally {
  await browser.close();
}
