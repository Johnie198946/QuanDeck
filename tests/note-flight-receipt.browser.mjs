import assert from 'node:assert/strict';

import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const title='旅行航班回执测试';
const request='查机票，2034年2月4日从深圳或者香港出发，先到大阪，2月15日从东京或者大阪返程，按价格比较。';
const response=[
  '仅查到返程参考价，未确认具体班次。',
  '',
  '| 航段 | 查到的参考价 | 来源说明 |',
  '| --- | --- | --- |',
  '| 2月15日，东京成田 NRT → 香港 HKG | **US$213 单程** | 价格日历，需重新核价。[查看价格日历](https://example.org/fares) |',
].join('\n');
const leg=(from,to,date,number)=>({
  airline:'测试航空',number,from,to,departure:date+'T08:15',arrival:date+'T12:30',
});
const card={
  kind:'flights',from:'HKG',to:'KIX',date:'2034-02-04',returnDate:'2034-02-15',
  offers:[{price:2800,currency:'HKD',priceBasis:'每人往返',sourceUrl:'https://example.org/book',
    segments:[leg('HKG','KIX','2034-02-04','QA101')],returnSegments:[leg('NRT','HKG','2034-02-15','QA102')]}],
};
await withIsolatedPage({viewport:{width:1440,height:940},timezoneId:'Asia/Shanghai',serviceWorkers:'block'},async page=>{
  const origin=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  page.setDefaultTimeout(20000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(origin);
  const library=page.getByRole('button',{name:'帮你记',exact:true});
  await library.waitFor();
  const projectId=await page.evaluate(async ({title,request,response})=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {noteSelectionTaskKey}=await import('/src/data/noteTaskSource.ts');
    const noteId='test-flight',at=new Date().toISOString();
    localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,decisions:[],notes:[{
      id:noteId,title,body:request,revision:1,createdAt:at,updatedAt:at,attachments:[],history:[],expansions:[],
    }]}));
    const {projectId}=await api.createProject({name:title,outcomeNoteTemplate:'travel'});
    const source={noteId,lineIndex:0,selection:{quote:request,offset:0}};
    const {taskId}=await api.createTaskWithAttachments(request,[],projectId,{
      key:noteSelectionTaskKey(source,request),title,noteSource:source,dispatch:{agentId:'codex',logic:[]},
    });
    api.mutateRuntimeProject(projectId,project=>{
      const task=project.tasks[taskId],at=new Date().toISOString();
      task.sessionIds=['test'];
      project.sessions.test={id:'test',taskId,agentId:'codex',origin:'dispatch',title:'比较机票',tokens:null,step:null,
        subAgents:[],status:'paused',startedAt:at,lastActivity:at,dispatchPhase:'acknowledged',
        rounds:[{id:'answer',reply:response,at}],
        runtime:{runId:'trip-run',relay:true,purpose:'execution',projectId,taskId,reviewWaitInterrupted:true,
          stoppedConfirmed:true,finalReplyId:'answer',taskInputIds:[task.inputs[0].id]}};
    });
    return projectId;
  },{title,request,response});
  async function openComments(){
    await page.reload({timeout:60000});
    await library.click();
    await page.getByRole('button',{name:title,exact:true}).click();
    await page.getByRole('tab',{name:'批注与任务',exact:true}).click();
    await page.getByRole('tabpanel',{name:'批注与任务',exact:true}).waitFor();
    await page.locator('.qn-work-row[data-comment-kind=task] .qn-work-open').first().click();
  }
  async function setReply(reply,card){
    await page.evaluate(async ({projectId,reply,card})=>{
      const {localDataSource:api}=await import('/src/data/repository.ts');
      api.mutateRuntimeProject(projectId,project=>{
        const turn=project.sessions.test.rounds[0];
        turn.reply=reply;
        turn.travelCards=card?[card].flat():[];
      });
    },{projectId,reply,card});
    await openComments();
  }
  const answer=page.locator('[data-comment-kind="task"] .qn-work-text');
  const ticket=answer.locator('.qfc-agent');
  await openComments();
  await ticket.waitFor();
  const row=page.locator('.qn-work-row[data-comment-kind=task]').first();
  await row.getByRole('button',{name:'收起结果',exact:true}).click();
  await row.getByRole('button',{name:/^更多操作 · /}).click();
  await row.getByRole('button',{name:/^定位原文 · /}).click();
  await page.waitForFunction(text=>[...CSS.highlights.get('qd-recalled-passage')??[]]
    .some(range=>range.toString()===text),request);
  await row.locator('.qn-work-open').click();
  await ticket.waitFor();
  const original=answer.locator('.qnr-original-reply > summary');
  assert.equal(await answer.locator('.qnr-original-reply[open]').count(),0);
  await page.getByRole('button',{name:'查看当天全部航班'}).click();
  const followUp=page.getByRole('textbox',{name:'追问',exact:true});
  assert.match(await followUp.inputValue(),/全部航班.*暂无报价/);
  assert.match(await followUp.inputValue(),/航空公司、航班号、当地起降时间/);
  await followUp.fill('');
  await ticket.locator('summary').press('Enter');
  assert.match(await ticket.innerText(),/US\$213 单程/);
  assert.equal(await ticket.locator('.qfc-fare-reference a').getAttribute('href'),'https://example.org/fares');
  assert.equal(await ticket.getByRole('button',{name:/选这班|收藏到成果笔记|查看航班/}).count(),0);
  await ticket.getByRole('button',{name:'收藏到资料'}).waitFor();
  assert.equal(await ticket.locator('.qd-flight-row').count(),0);
  if(process.env.QUANDECK_UI_OUTPUT)await page.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/flight-prices.png'});
  await original.click();
  await answer.getByText('仅查到返程参考价，未确认具体班次。').waitFor();
  await answer.getByRole('link',{name:'查看价格日历'}).waitFor();

  await setReply('价格日历不代表实时余票。',{...card,offers:[],sourceUrl:'https://example.org/calendar',
    references:[{route:'东京 → 香港',fare:'HKD 1200 单程',detail:'仅返程日期'}]});
  await ticket.getByText('HKD 1200 单程').waitFor();
  await ticket.locator('summary').click();
  await original.click();
  assert.equal(await ticket.locator('.qfc-fare-reference a').getAttribute('href'),'https://example.org/calendar');
  assert.equal(await ticket.getByRole('button',{name:/选这班|收藏到成果笔记|查看航班/}).count(),0);
  await ticket.getByRole('button',{name:'收藏到资料'}).waitFor();
  await answer.getByText('价格日历不代表实时余票。').waitFor();

  await setReply('仅有日历价。',[
    {...card,offers:[],references:[
      {route:'香港 ↔ 大阪',fare:'HKD 2190 往返',airline:'示例航空',date:'2034-02-12',returnDate:'2034-02-19'},
      {route:'香港 ↔ 大阪',fare:'HKD 2310 往返',detail:'测试航空参考价，2月13日–18日。仅供参考。'}]},
    {...card,offers:[],references:[{route:'东京成田 → 香港',fare:'USD 230 单程',date:'2034-02-15'}]},
  ]);
  await ticket.waitFor();
  assert.equal(await ticket.count(),1);
  assert.equal(await ticket.locator('.qfc-fare-reference').count(),3);
  assert.equal(await ticket.locator('.qfc-reference-mismatch').count(),2);
  assert.doesNotMatch(await ticket.innerText(),/2034-02-04/);
  assert.doesNotMatch(await ticket.innerText(),/示例航空/);
  assert.match(await ticket.innerText(),/USD 230/);
  await ticket.locator('.qfc-other-dates > summary').press('Enter');
  assert.match(await ticket.innerText(),/示例航空/);
  assert.equal(await answer.locator('.qft-bound').count(),0);
  await page.getByRole('button',{name:'查看当天全部航班'}).waitFor();
  if(process.env.QUANDECK_UI_OUTPUT)await page.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/references.png'});
  await setReply('多航段日历参考。',{...card,offers:[],references:[
    {route:'甲地 → 乙地',fare:'HKD 990 单程',sourceUrl:'https://example.org/outbound'},
    {route:'丙地 → 甲地',fare:'HKD 1200 单程',sourceUrl:'https://example.org/inbound'}]});
  await ticket.getByText('HKD 990 单程').waitFor();
  assert.equal(await ticket.locator('.qfc-agent-query').count(),0);
  await ticket.locator('summary').last().press('Enter');
  assert.equal(await ticket.getByRole('link').getAttribute('href'),'https://example.org/inbound');
  await setReply('|去程|返程|合计/人|备注|\n|---|---|---|---|\n|A → B|C → A|USD 440|中转|');
  assert.match(await ticket.innerText(),/A → B · C → A/);
  await ticket.locator('summary').click();
  await ticket.getByRole('button',{name:'收藏到资料'}).click();
  await ticket.getByRole('button',{name:'已收藏'}).waitFor();
  assert.equal(await answer.locator('.qfc-confirmed').count(),0);
  await setReply('需要核对人数和行李。');
  await ticket.waitFor();
  await answer.getByText('需要核对人数和行李。').waitFor();
  assert.equal(await ticket.locator('.qfc-fare-reference').count(),0);

  const fallback=page.getByRole('button',{name:'请 Agent 整理成航班卡'});
  await fallback.click();
  const field=page.getByRole('textbox',{name:'追问',exact:true});
  assert.match(await field.inputValue(),/上一条回复中已有的航班信息/);
  assert.equal(await fallback.count(),0);
  await field.fill('我正在补充条件');
  assert.equal(await fallback.count(),0);
  await field.fill('');
  await fallback.waitFor();

  const prose='2034年6月1日去程 QA123 HKG 08:10 → SIN 12:00，6月3日返程 QA124 SIN 14:00 → HKG 18:00。往返含税 CNY 2200。';
  await setReply(prose);
  const full=answer.locator('.qfc-confirmed');
  await full.waitFor();
  assert.equal(await full.locator('.qft-bound').count(),2);
  assert.match(await full.innerText(),/QA124/);
  assert.equal(await fallback.count(),0);
  await setReply(prose.replace('往返含税','去程票价'));
  await fallback.waitFor();
  assert.equal(await full.count(),0);
  assert.match(await answer.innerText(),/去程票价/);
  const json='查询结果\n\x60\x60\x60json\n'+JSON.stringify(card)+'\n\x60\x60\x60\n以上价格未锁定。';
  await setReply(json);
  await full.waitFor();
  assert.match(await full.innerText(),/QA102/);
  assert.equal(await fallback.count(),0);
  await original.click();
  // The disclosure animates its content visibility. Check the visible text after opening.
  await answer.locator('.qnr-original-reply[open]').getByText(/以上价格未锁定/).first().waitFor();
  assert.match(await answer.innerText(),/以上价格未锁定/);

  await setReply('以下为往返报价。',card);
  const plans=answer.locator('.qfp-plans');
  const itinerary=plans.getByRole('region',{name:'航班行程'});
  await itinerary.waitFor();
  assert.equal(await itinerary.locator('.qft-bound').count(),2);
  assert.match(await itinerary.innerText(),/东京成田/);
  await itinerary.locator('.qft-details summary').last().press('Enter');
  await itinerary.getByText('NRT → HKG').waitFor();
  assert.match(await itinerary.innerText(),/QA102/);
  assert.equal(await plans.getByRole('button',{name:/查看航班|选这班/}).count(),0);
  await itinerary.getByRole('button',{name:'收藏到成果笔记'}).waitFor();
  if(process.env.QUANDECK_UI_OUTPUT)await page.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/flight-legs.png'});

  const pairedText=[
    '这里是很长的机票查询说明，详细内容可在原文中阅读。',
    '以下机票按 2034 年 3 月 20 日出发，1 成人经济舱，人民币含税价。',
    '## 机票价格对比',
    '|去程|返程|合计/人|备注|','|---|---|---|---|',
    '|新加坡 → 上海|上海 → 新加坡|¥4,100|往返直飞|',
    '|新加坡 → 上海|北京 → 新加坡|¥4,200|全程直飞|',
    '### 方案 X，¥4,100','示例航空，往返直飞。',
    '|日期|航班|起飞|到达|','|---|---|---|---|',
    '|3月20日|QA103|SIN 07:00|PVG 12:30|','|3月22日|QA104|PVG 18:00|SIN 23:30|',
    '[往返](https://example.org/round)',
    '### 方案 Y，¥4,200',
    '|日期|航班|起飞|到达|票价|','|---|---|---|---|---|',
    '|3月20日|QA103|SIN 07:00|PVG 12:30|¥2,000|','|3月22日|QA106|PEK 18:00|SIN 次日 01:30|¥2,200|',
    '[去程](https://example.org/dep) · [回程](https://example.org/ret)',
    '## 建议','另一班晚班机为 ¥4,500。','需要注意：','- 异地进出按两张单程相加。','- 需要另购托运行李。',
  ].join('\n');
  await setReply(pairedText);
  const choices=plans.locator('.qfp-option');
  await choices.nth(1).waitFor();
  assert.doesNotMatch(await plans.innerText(),/很长的机票查询说明|另一班晚班机/);
  assert.equal(await answer.locator('.qnr-original-reply[open]').count(),0);
  const advice=plans.locator('.qfp-advice > summary');
  await advice.press('Enter');
  assert.match(await plans.innerText(),/另一班晚班机/);
  await advice.press('Enter');
  const first=choices.first(),second=choices.nth(1);
  const [boxA,boxB]=await choices.evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().toJSON()));
  assert.equal(boxA.y,boxB.y);
  assert.ok(boxA.x+boxA.width<boxB.x && boxB.x+boxB.width<=1440);
  const times=await choices.evaluateAll(nodes=>nodes.map(el=>Array.from(el.querySelectorAll('.qft-endpoint time'),time=>time.getBoundingClientRect().top)));
  assert.deepEqual(times[0],times[1]);
  assert.equal(times[0][0],times[0][1]);
  assert.equal(times[0][2],times[0][3]);
  assert.match(await first.innerText(),/QA104/);
  assert.match(await second.innerText(),/QA106/);
  assert.match(await second.innerText(),/¥4,200/);
  assert.doesNotMatch(await second.innerText(),/4,500/);
  assert.equal(await second.locator('.qft-leg-fare').count(),2);
  assert.equal(await second.getByRole('link').count(),2);
  assert.equal(await second.locator('sup').textContent(),'+1');
  if(process.env.QUANDECK_UI_OUTPUT)await page.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/comparison.png'});
  await plans.locator('.qfp-more summary').press('Enter');
  assert.equal(await plans.locator('.qfp-row').count(),2);
  await plans.locator('.qfp-row').first().getByRole('button',{name:/查看方案 X/}).click();
  // The comparison switches views before focusing the card on the next frame.
  await first.and(page.locator(':focus')).waitFor();
  assert.ok(await first.evaluate(node=>node===document.activeElement));
  await second.locator('.qft-quote summary').click();
  assert.match(await second.innerText(),/另购托运行李/);
  await original.click();
  await answer.locator('.qnr-original-reply[open]').getByText(/很长的机票查询说明/).first().waitFor();
  assert.match(await answer.locator('.qnr-original-reply').innerText(),/很长的机票查询说明/);
  assert.match(await answer.locator('.qnr-original-reply').innerText(),/另一班晚班机/);
  await second.getByRole('button',{name:'收藏到成果笔记'}).click();
  await second.getByRole('button',{name:'已收藏'}).waitFor();
  await openComments();
  await second.getByRole('button',{name:'已收藏'}).waitFor();
  await first.getByRole('button',{name:'收藏到成果笔记'}).waitFor();

  await setReply('多组结构化结果。',[card,...['QA511','QA611'].map((number,i)=>({...card,offers:[
    {...card.offers[0],price:3000+i*500,segments:[leg('HKG','KIX','2034-02-04',number)]}]}))]);
  const schedule=plans.locator('.qfp-schedule-row');
  await schedule.nth(2).waitFor();
  assert.equal(await schedule.count(),3);
  await plans.getByRole('button',{name:'并排对比'}).click();
  await choices.nth(2).waitFor();
  assert.equal(await plans.count(),1);
  assert.equal(await choices.count(),3);
  await plans.getByRole('button',{name:'下一方案'}).press('Enter');
  await page.waitForFunction(()=>document.querySelector('.qn-work-text .qfp-rail').scrollLeft>0);
  assert.match(await choices.last().innerText(),/QA611/);
  await plans.getByRole('button',{name:'上一方案'}).click();
  await plans.evaluate(el=>el.style.width='305px');
  await page.waitForFunction(()=>document.querySelector('.qn-work-text .qfp-option').offsetWidth===305);
  assert.ok(await choices.evaluateAll(nodes=>nodes.every(el=>el.scrollWidth<=el.clientWidth)));
  await plans.getByRole('button',{name:'下一方案'}).click();
  await page.waitForFunction(()=>document.querySelector('.qn-work-text .qfp-rail').scrollLeft>=305);

  const timetable={kind:'flights',from:'HKG',to:'KIX',date:'2034-02-04',
    offers:Array.from({length:12},(_,i)=>({
      segments:[{...leg('HKG','KIX','2034-02-04',(i%2?'HX':'UO')+(810+i)),airline:i%2?'香港航空':'香港快运'}],
      ...(i%2?{}:{currency:'HKD',price:1700+i*20,priceBasis:'每人单程'}),
    }))};
  await setReply('本次能查到的班次，包括尚未报价的航班。',timetable);
  await schedule.nth(11).waitFor();
  assert.equal(await schedule.count(),12);
  assert.match(await schedule.last().innerText(),/香港航空 HX821/);
  assert.match(await schedule.last().innerText(),/价格待核对/);
  assert.match(await schedule.first().innerText(),/08:15.*12:30/);
  assert.ok(await schedule.evaluateAll(nodes=>nodes.every((n,i)=>!i || n.offsetTop>nodes[i-1].offsetTop)));
  const airlines=plans.getByRole('combobox',{name:'筛选航空公司'});
  await airlines.selectOption('香港航空');
  assert.equal(await schedule.count(),6);
  assert.doesNotMatch(await plans.locator('.qfp-schedule').innerText(),/香港快运/);
  await schedule.first().locator('summary').press('Enter');
  await plans.locator('.qfp-choice').first().getByRole('button',{name:'收藏到成果笔记'}).waitFor();
  await schedule.first().locator(':scope > summary').press('Enter');
  await airlines.selectOption('');
  await plans.scrollIntoViewIfNeeded();
  if(process.env.QUANDECK_UI_OUTPUT)await page.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/flight-list.png'});
  await plans.evaluate(el=>el.style.width='285px');
  assert.ok(await schedule.evaluateAll(nodes=>nodes.every(el=>el.scrollWidth<=el.clientWidth)));
  const separate={...card,offers:[
    {segments:[leg('HKG','KIX','2034-02-04','QA801')]},
    {returnSegments:[leg('KIX','HKG','2034-02-15','QA802')]},
    {returnSegments:[leg('KIX','HKG','2034-02-15','QA803')],price:800,currency:'HKD',priceBasis:'单程'},
  ]};
  await setReply('分程时间表',separate);
  const groups=plans.getByRole('group',{name:'按行程筛选'});
  await groups.getByRole('button',{name:'返程 2'}).click();
  assert.equal(await schedule.count(),2);
  assert.match(await schedule.first().innerText(),/QA802/);
  assert.match(await schedule.first().innerText(),/KIX → HKG/);
  assert.match(await schedule.first().innerText(),/02\/15/);
  assert.match(await schedule.last().innerText(),/HKD 800/);
  const pick=plans.locator('.qfp-choice').first();
  await pick.getByRole('button',{name:'收藏到成果笔记'}).click();
  await pick.getByRole('button',{name:'已收藏'}).waitFor();
  await openComments();
  await groups.getByRole('button',{name:'返程 2'}).click();
  await pick.getByRole('button',{name:'已收藏'}).waitFor();
  await plans.locator('.qfp-choice').last().getByRole('button',{name:'收藏到成果笔记'}).waitFor();

  await setReply(pairedText,{...card,offers:[],references:[{route:'香港 → 大阪',fare:'HKD 900 起'}]});
  await choices.nth(1).waitFor();
  assert.equal(await ticket.locator('.qfc-fare-reference').count(),1);
  assert.equal(await choices.count(),2);

  await setReply('去程与返程分别列出。',[
    {kind:'flights',from:'KIX',to:'HKG',date:card.returnDate,offers:[{segments:[leg('KIX','HKG',card.returnDate,'QA942')]}]},
    {kind:'flights',from:'HKG',to:'KIX',date:card.date,offers:[{segments:[leg('HKG','KIX',card.date,'QA941')]}]},
  ]);
  await groups.getByRole('button',{name:'返程 1'}).waitFor();
  assert.match(await schedule.first().innerText(),/QA941/);
  assert.match(await schedule.last().innerText(),/QA942/);
  assert.equal(await plans.locator('.qfp-collect').count(),2);

  await setReply('只提供了出发时间。',{kind:'flights',from:'HKG',to:'KIX',date:card.date,
    offers:[{airline:'测试航空',flightNumber:'QA761',departure:'15:50'}]});
  const partial=answer.locator('.qd-flight-row').filter({hasText:'QA761'});
  await partial.getByRole('button',{name:'收藏到资料'}).click();
  await partial.getByRole('button',{name:'已收藏'}).waitFor();

  card.offers[0].returnSegments[0].from='KIX';
  await setReply('由 Trip.com MCP 返回缓存参考价。',{...card,source:'trip-mcp',offers:[{
    ...card.offers[0],sourceUrl:'https://hk.trip.com/flights/showfarefirst?dcity=HKG&acity=KIX',
  }]});
  await plans.getByText(/Trip\.com 缓存参考价/).first().waitFor();
  assert.match(await plans.innerText(),/HKD 2,800/);
  assert.equal(await plans.getByRole('button',{name:'选这班'}).count(),0);
  if(process.env.QUANDECK_UI_OUTPUT)await page.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/trip-receipt.png'});
  await setReply('更新为原机场返程。',card);
  await plans.getByRole('button',{name:'选这班'}).waitFor();
  await plans.getByRole('button',{name:'查看航班'}).click();
  const dialog=page.getByRole('dialog',{name:'查航班'});
  await dialog.waitFor();
  assert.equal(await dialog.getByRole('region',{name:'参考航班'}).locator('.qd-flight-row').count(),1);
  await page.reload({timeout:60000});
  await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'帮你管',exact:true}).click();
  await page.getByRole('button',{name:'打开项目：'+title,exact:true}).click();
  await page.getByRole('button',{name:/^资料收藏/}).click();
  const inbound=page.locator('.qsc-flight .qfc-ticket').filter({hasText:'QA802'});
  await inbound.waitFor();
  assert.match(await inbound.innerText(),/返程/);
  assert.match(await inbound.innerText(),/价格待核对/);
  assert.match(await inbound.innerText(),/已收藏.*未预订/);
  await page.getByRole('button',{name:'资料与成果',exact:true}).click();
  await page.getByRole('button',{name:'行程攻略',exact:true}).click();
  const savedReturn=page.locator('.qsg-note-flights .qfc-ticket').filter({hasText:'QA802'});
  await savedReturn.waitFor();
  assert.match(await savedReturn.innerText(),/返程/);
  assert.deepEqual(errors,[]);
  console.log('Task comments preserve fare-only replies, empty results, actual return airports and complete flight selection.');
});
