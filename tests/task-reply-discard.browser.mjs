import {seedRelayReceipts} from './relay-receipts.fixture.mjs';
import {seedNoteAgentSession} from './fixtures/note-agent-session.mjs';
import assert from 'node:assert/strict';

import {withBrowser} from './fixtures/isolated-chromium.mjs';
const origin = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const noteTitle = '阿布扎比旅行';
const taskTitles = ['使用互联网核实这些价格','核实公告并交付 HTML 汇报'];
await withBrowser(async newPage=>{
  const page = await newPage({
    viewport:{width:1440,height:900}, timezoneId:'Asia/Dubai', locale:'zh-CN',
  });
  const onlyLocal=route=>new URL(route.request().url()).origin===origin?route.continue():route.abort();
  await page.route('**/*',onlyLocal);
  page.setDefaultTimeout(6500);
  const errors = [];
  page.on('pageerror',error=>errors.push(error.message));
  let repository=origin+'/src/data/repository.ts';
  page.on('request',request=>{
    if (new URL(request.url()).pathname === '/src/data/repository.ts') repository = request.url();
  });
  await page.clock.setFixedTime(new Date('2026-12-11T18:10:00+04:00'));
  await page.goto(origin,{timeout:60000});
  const schedule = page.getByRole('region',{name:'日程',exact:true});
  const board = page.getByRole('region',{name:'任务管理',exact:true});
  await schedule.waitFor({timeout:45000});

  await seedRelayReceipts(page,{repository,noteTitle,taskTitles,fromHome:true});
  const navigation=page.getByRole('navigation',{name:'主导航'});
  const go=name=>navigation.getByRole('button',{name,exact:true}).click();
  const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
  const row=(scope,index=0)=>button(scope,'查看任务 '+taskTitles[index]);
  const filter=label=>board.getByRole('navigation',{name:'筛选任务状态'}).getByRole('button',{name:new RegExp('^'+label)}).click();
  const result=page.getByRole('region',{name:'任务结果'});
  const drawer=page.locator('dialog.qps-task-drawer[open]');
  const modal=page.getByRole('dialog',{name:'废止任务？',exact:true});
  const actions=scope=>scope.getByRole('group',{name:'处理任务回复'});
  const more=scope=>scope.locator('summary[aria-label="更多任务操作"]');
  const discard=scope=>scope===drawer?scope.getByRole('button',{name:/^废止任务 · /}):button(actions(scope),'废止任务');
  async function checkActions(scope) {
    const pair=actions(scope);
    await button(pair,'确认并完成').waitFor();
    assert.equal(await pair.count(),1);
    const buttons=pair.getByRole('button');
    if(scope===drawer||scope===result){
      assert.deepEqual(await buttons.allTextContents(),['确认并完成']);
      assert.equal(await discard(scope).count(),0);
      assert.equal(await scope.getByRole('button',{name:/^完成任务/}).count(),0);
      assert.ok(await buttons.evaluate(b=>b.getBoundingClientRect().right<=innerWidth));
      return;
    }
    await discard(scope).waitFor();
    assert.deepEqual(await buttons.allTextContents(),['确认并完成','废止任务']);
    const [first,second]=await buttons.evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().toJSON()));
    assert.ok(Math.abs(first.y-second.y)<1,'both buttons stay on one line during focus transitions');
    assert.ok(Math.abs(first.height-second.height)<1);
    assert.ok(first.x+first.width<second.x && second.x+second.width<=page.viewportSize().width);
    assert.equal(await scope.getByText('查看相关任务',{exact:true}).count(),0);
  }
  async function checkCancel(scope,escape=false) {
    await checkActions(scope);
    if(scope===drawer)await more(scope).press('Enter');
    const trigger=discard(scope);
    if (escape) await trigger.press('Enter');
    else await trigger.click();
    await modal.getByText(taskTitles[0],{exact:true}).waitFor();
    await button(modal,'取消').and(page.locator(':focus')).waitFor();
    assert.equal(await modal.getByRole('button').count(),2);
    assert.equal(await modal.getByRole('alert').count(),0);
    assert.equal(await button(modal,'确认废止').isEnabled(),true);
    if (escape) await page.keyboard.press('Escape');
    else await button(modal,'取消').click();
    await modal.waitFor({state:'hidden'});
    await (scope===drawer?more(scope):trigger).and(page.locator(':focus')).waitFor();
  }
  const entry=button(schedule,'查看日程 '+taskTitles[0]);
  await entry.click();
  const reading=page.getByRole('dialog',{name:taskTitles[0],exact:true}).and(page.locator('.qh-agenda-dialog'));
  await button(actions(reading),'确认并完成').waitFor();
  assert.equal(await discard(reading).count(),0);
  await reading.locator('summary[aria-label="更多日程操作"]').press('Enter');
  await button(reading,'打开任务').click();
  await reading.waitFor({state:'hidden'});
  await checkCancel(drawer);
  await page.keyboard.press('Escape');
  await drawer.waitFor({state:'hidden'});
  await filter('待处理');
  await row(board).click();
  await checkCancel(drawer,true);
  for(const width of [320,390,540,1440]) {
    await page.setViewportSize({width,height:width===1440?900:700});
    await checkActions(drawer);
    if (width===320) await checkCancel(drawer);
  }
  await page.setViewportSize({width:900,height:740});
  await page.evaluate(()=>{document.documentElement.style.zoom='1.5';});
  await checkActions(drawer);
  await more(drawer).click();
  await discard(drawer).click({trial:true});
  const menu=await drawer.locator('.qps-task-options-panel').boundingBox();
  assert.ok(menu.x>=0 && menu.y>=0 && menu.x+menu.width<=900 && menu.y+menu.height<=740,JSON.stringify(menu));
  await discard(drawer).click();
  await modal.waitFor();
  for(const region of [drawer,modal]) {
    const box=await region.boundingBox();
    assert.ok(box.x>=0 && box.y>=0 && box.x+box.width<=900 && box.y+box.height<=740,JSON.stringify(box));
  }
  await button(modal,'取消').click();
  await page.evaluate(()=>{document.documentElement.style.zoom='1';});
  await page.setViewportSize({width:1440,height:900});
  await drawer.getByRole('tab',{name:'任务处理'}).click();
  await checkActions(drawer);
  assert.equal(await button(drawer,'结束任务').count(),0);
  await page.keyboard.press('Escape');
  await drawer.waitFor({state:'hidden'});
  async function openNote() {
    await go('帮你记');
    await button(page,noteTitle).click();
    await page.getByRole('tab',{name:'批注与任务',exact:true}).click();
    const head=page.locator('.qn-work-row').filter({hasText:taskTitles[0]}).locator('.qn-work-open');
    if(await head.getAttribute('aria-expanded')!=='true')await head.click();
    await result.waitFor();
  }
  await openNote();
  await checkActions(result);
  const receipt=page.locator('.qn-work-row').filter({hasText:taskTitles[0]});
  await button(receipt,'收起结果').click();
  await button(receipt,'更多操作 · '+taskTitles[0]).click();
  await button(receipt,'查看回执').click();
  const messages=page.locator('.qr-message-list');
  await checkCancel(messages);
  await checkActions(messages);
  await discard(messages).click();
  await modal.getByRole('textbox',{name:'废止说明（可选）'}).fill('  报价已过期  ');
  await button(modal,'确认废止').click();
  await modal.waitFor({state:'hidden'});
  await messages.getByText('已废止',{exact:true}).waitFor();
  assert.equal(await actions(messages).count(),0);
  await page.reload({timeout:60000});
  await filter('已完成');
  await row(board).getByText('已废止',{exact:true}).waitFor();
  await entry.getByText('已废止',{exact:true}).waitFor();
  await row(board).click();
  await drawer.getByText('已废止',{exact:true}).first().waitFor();
  assert.equal(await actions(drawer).count(),0);
  await drawer.getByRole('tab',{name:'任务处理'}).click();
  await drawer.getByText('废止记录',{exact:true}).waitFor();
  await drawer.getByText('报价已过期',{exact:true}).waitFor();
  await page.keyboard.press('Escape');
  await drawer.waitFor({state:'hidden'});
  await filter('待处理');
  assert.equal(await row(board).count(),0);
  await row(board,1).getByText('待确认',{exact:true}).waitFor();
  await go('帮你管');
  await page.getByRole('button',{name:'打开项目：'+noteTitle,exact:true}).click();
  const progress=page.getByRole('region',{name:'任务进展',exact:true});
  await page.getByRole('navigation',{name:'项目空间页面'}).getByRole('button',{name:'看板',exact:true}).click();
  await progress.locator('.qpw-archive summary').click();
  const finished=progress.getByRole('region',{name:'废止记录',exact:true});
  assert.equal(await row(progress.getByRole('region',{name:'已完成',exact:true})).count(),0,'discarded work is never counted as completed');
  await row(finished).waitFor();
  assert.match(await row(finished).getAttribute('aria-description'),/已废止/);
  await row(progress,1).click();
  await checkActions(drawer);
  await more(drawer).click();
  await discard(drawer).click();
  await button(modal,'确认废止').press('Enter');
  await modal.waitFor({state:'hidden'});
  await drawer.getByText('已废止',{exact:true}).first().waitFor();
  await page.keyboard.press('Escape');
  await drawer.waitFor({state:'hidden'});
  await row(finished,1).waitFor();
  assert.match(await row(finished,1).getAttribute('aria-description'),/已废止/);
  await go('帮你记');
  await button(page,noteTitle).click();
  await page.getByRole('tab',{name:'批注与任务',exact:true}).click();
  assert.equal(await page.locator('.qn-work-row[data-comment-kind=task]').count(),0,'discarded tasks leave the active work list');
  assert.equal(await page.getByRole('button',{name:/新动态/}).count(),0);
  await button(page.locator('.qds-header'),'更多').click();
  await page.locator('.qr-reply-trigger').click();
  await page.locator('.qr-reply-inbox').getByRole('button',{name:/全部记录/}).click();
  const retained=messages.locator('.qnr-record').filter({hasText:taskTitles[0]}).first();
  await retained.locator('.qnr-record-head').click();
  await retained.getByText('已废止',{exact:true}).first().waitFor();
  assert.equal(await actions(retained).count(),0);
  await retained.getByText('请保留预约凭证。',{exact:true}).first().waitFor();
  const stored=await page.evaluate(()=>{
    const [project]=Object.values(JSON.parse(localStorage.getItem('quandeck.projects.v1')).projects);
    return [0,1].map(index=>{
      const session=project.sessions['session-'+index],id=session.taskId;
      const task=project.tasks[id],ledger=project.collaboration;
      return {closure:task.manualClosure,accepted:!!ledger.tasks[id].acceptedArtifactId,completed:!!task.completion,
        confirmed:!!session.runtime.confirmedReplyId,status:ledger.tasks[id].status,
        events:ledger.events.filter(e=>e.taskKey===id && ['relay_reply_confirmed','task_ended'].includes(e.type)).map(e=>e.type)};
    });
  });
  for (const [index,{closure,...state}] of stored.entries()) {
    assert.deepEqual(state,{accepted:false,completed:false,confirmed:false,status:'cancelled',events:['task_ended']});
    assert.deepEqual(closure.discardedReply,{sessionId:'session-'+index,runId:'run-'+index,roundId:'reply-'+index});
    assert.equal(closure.note,index===0?'报价已过期':undefined);
  }
  // The native bridge can have a live process behind a finished reply. A failed
  // stop must leave the user's draft intact for an explicit retry on that turn.
  const live=await newPage({viewport:{width:1280,height:850}});
  await live.route('**/*',onlyLocal);
  live.setDefaultTimeout(8000);
  live.on('pageerror',error=>errors.push(error.message));
  await seedNoteAgentSession(live,{received:true,relayTasks:true});
  await live.goto(origin);
  const home=live.getByRole('region',{name:'任务管理',exact:true});
  await home.getByRole('button',{name:/^查看任务 /}).click();
  const panel=live.locator('dialog.qps-task-drawer[open]');
  await more(panel).click();
  await panel.getByRole('button',{name:/^废止任务 · /}).click();
  const confirmation=live.getByRole('dialog',{name:'废止任务？',exact:true});
  await confirmation.getByText(/将先停止此任务关联的/).waitFor();
  await live.evaluate(()=>{
    const test=window.inboxTest;
    test.controls=[];
    test.beforeControl=(id,action,payload)=>{
      test.controls.push([id,action,payload.discardReplyId]);
      if (test.controls.length===1) throw Error('会话临时离线');
    };
  });
  const description=confirmation.getByRole('textbox');
  await description.fill('行程取消');
  await button(confirmation,'停止并废止').click();
  await confirmation.getByRole('alert').filter({hasText:'会话临时离线'}).waitFor();
  assert.equal(await description.inputValue(),'行程取消');
  await button(confirmation,'停止并废止').click();
  await confirmation.waitFor({state:'hidden'});
  await panel.getByText('已废止',{exact:true}).first().waitFor();
  const execution=await live.evaluate(async()=>{
    const {base,projectId,taskId,controls,runs}=window.inboxTest;
    const snapshot=await base.getProjectSnapshot(projectId);
    return {controls,runs:runs.length,note:snapshot.tasks[taskId].manualClosure.note};
  });
  assert.deepEqual(execution,{controls:[['run0','stop','v1'],['run0','stop','v1']],runs:1,note:'行程取消'});
  assert.deepEqual(errors,[]);
  console.log('PASS: 任务与笔记只保留确认，废止收进更多，回执保留独立操作、键盘取消与焦点、消息及项目废止、保留回复、刷新与未读状态');
});
