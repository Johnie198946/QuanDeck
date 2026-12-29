import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {installNoteBridge} from './note-dispatch-fixture.mjs';
import {chosen,controls,goal,materialsLibrary,project} from './project-task-materials.browser.mjs';

import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const root=process.env.QUANDECK_UI_OUTPUT||'output/project-agenda-status';
for(const formal of [false,true])await withIsolatedPage({viewport:{width:1512,height:875},locale:'zh-CN',timezoneId:'Asia/Shanghai',reducedMotion:'reduce'},async page=>{
  const out=root+(formal?'/delivery':'/reply');
  await mkdir(out,{recursive:true});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(12000);
  const {button,hit,drawer,create,summary,picker,chapter,shot}=controls(page,out);
  const nav=page.getByRole('navigation',{name:'主导航'});
  const agenda=page.getByRole('region',{name:'日程',exact:true});
  const board=page.getByRole('region',{name:'任务管理',exact:true});
  const calendarRow=button('查看日程 '+goal,agenda);
  const card=button('查看任务 '+goal,board);
  const widths=async(label,stage)=>{
    for (const width of [1024,390]) {
      await page.setViewportSize({width,height:844});
      await calendarRow.getByText(label,{exact:true}).waitFor();
      await card.getByText(label,{exact:true}).waitFor();
      for (const badge of [calendarRow.locator('.qh-entry-status'),card.locator('em')]) {
        assert(await badge.evaluate(el=>el.clientWidth+1>=el.scrollWidth&&el.getBoundingClientRect().right<=innerWidth+1),stage+' at '+width);
      }
      await shot(stage+'-'+width);
    }
    await page.setViewportSize({width:1512,height:875});
  };
  const status=async(label,stage)=>{
    await calendarRow.waitFor();
    await card.getByText(label,{exact:true}).waitFor();
    await page.mouse.move(2,2);
    await page.locator('.qd-toasts > *').first().waitFor({state:'hidden'});
    await shot(stage);
    const badge=calendarRow.locator('.qh-entry-status');
    const summary=card.locator('em');
    assert.equal(await badge.innerText(),label,stage);
    assert.equal(await summary.innerText(),label,stage);
    assert.match(await card.getAttribute('aria-description'),new RegExp(label));
    const color=el=>getComputedStyle(el).color;
    assert.equal(await badge.evaluate(color),await summary.evaluate(color),stage+' color');
    assert.equal(await calendarRow.count(),1);
    assert.equal(await card.count(),1);
    await calendarRow.press('Enter');
    const detail=page.locator('dialog.qh-agenda-dialog:visible');
    await detail.getByText(label,{exact:true}).first().waitFor();
    await page.keyboard.press('Escape');
    await detail.waitFor({state:'hidden'});
    await card.press('Enter');
    const taskBadge=drawer.locator('.qps-task-status:visible').first();
    await taskBadge.waitFor();
    assert.equal((await taskBadge.innerText()).trim(),label,stage+' drawer');
    assert.equal(await taskBadge.evaluate(color),await badge.evaluate(color),stage+' drawer color');
    if (label==='受阻') {
      await drawer.getByText('Antigravity 已暂停',{exact:true}).waitFor();
      await drawer.getByRole('tab',{name:/任务成果/}).click();
      await drawer.getByRole('article',{name:'任务回复'}).getByText('已确认回复',{exact:true}).waitFor();
      await drawer.getByRole('tab',{name:'任务处理'}).click();
      await button('继续执行',drawer).waitFor();
      assert.equal(await button('已确认',drawer).count(),0);
      await shot(stage+'-drawer');
    }
    await hit('关闭任务面板',drawer);
    await drawer.waitFor({state:'hidden'});
    await hit('展开任务管理',board);
    await hit('任务列表',board);
    assert.equal(await card.locator('.qh-record-status').innerText(),label,stage+' expanded list');
    assert.equal((await card.getAttribute('aria-description'))?.split('，')[0],label,stage+' list description');
    await hit('任务看板',board);
    const lane=board.locator('.qhb-lane').filter({has:button('查看任务 '+goal)});
    await lane.waitFor();
    assert.equal((await card.getAttribute('aria-description'))?.split('，')[0],label,stage+' board description');
    assert.equal(await lane.getAttribute('aria-label'),label,stage+' lane status');
    await hit('收起任务管理',board);
    await card.locator('em').waitFor();
  };
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  await page.addInitScript(library=>{
    const key='quandeck.personal-knowledge.v1';
    if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify(library));
  },materialsLibrary());
  await installNoteBridge(page,{projectName:project,withBrief:true,relayTasks:true,parallel:true,agentCount:formal?2:1});
  try {
    await page.goto(origin,{timeout:60000});
    await button('帮你管',nav).click({timeout:45000});
    await hit('打开项目：'+project,page.locator('main.qdesk:visible'));
    await hit('添加第一项任务',summary);
    await create.getByLabel('任务名称').fill(goal);
    if(formal){
      await hit('补充要求',create);
      await create.getByLabel('交付标准',{exact:true}).fill('正式提交逐场座位核对表供验收。');
    }
    await hit('选择笔记',create);
    await chapter();
    await hit('确认素材',picker);
    await hit('仅创建',create);
    if(formal){
      await hit('选择执行 Agent',drawer);
      await hit('Antigravity',drawer.locator('.qps-agent-options'));
    }
    await button('启动任务',drawer).press('Enter');
    await page.waitForFunction(()=>window.noteDispatchCalls.length===1);
    await page.evaluate(()=>window.reportStep(0,{completed:1,total:3,label:'核对场次'}));
    assert((await page.evaluate(()=>window.noteDispatchCalls[0].prompt)).includes(chosen));
    await hit('关闭任务面板',drawer);
    await hit('首页',nav);
    await status('进行中','running');
    assert.match(await card.innerText(),/看进展/);
    await widths('进行中','running');
    await page.evaluate(()=>window.requestPermission(0));
    await status('待确认','permission');
    assert.match(await card.innerText(),/查看请求/);
    await card.click();
    await hit('前往权限设置',drawer);
    const settings=page.getByRole('dialog',{name:'我的设置'});
    await settings.getByRole('region',{name:'操作授权'}).getByRole('button',{name:/取消请求/}).click();
    await page.waitForFunction(()=>window.answeredPermission?.payload.approvalOptionId==='cancel');
    await hit('关闭我的设置',settings);
    await hit('关闭任务面板',drawer);
    await status('进行中','resumed');
    await page.evaluate(()=>window.completePart(0,'首场开放座位八十个。'));
    await status('待确认','reply');
    assert.match(await card.innerText(),/查看回复/);
    await card.click();
    await hit(formal?'确认回复':'确认并完成',drawer);
    const expected=formal?'进行中':'已完成';
    await drawer.locator('.qps-task-status').filter({hasText:expected}).waitFor();
    assert.equal(await button('已确认',drawer).count(),0);
    await hit('关闭任务面板',drawer);
    const showCompleted=async()=>{
      if(formal)return;
      await board.getByRole('button',{name:/^待处理/}).click();
      assert.equal(await card.count(),0);
      await board.getByRole('button',{name:/^已完成/}).click();
    };
    await showCompleted();
    await status(expected,'confirmed');
    await widths(expected,'confirmed');
    if(formal){
      await page.evaluate(()=>window.interruptReview(0));
      await status('受阻','interrupted');
      assert.match(await card.innerText(),/查看原因/);
      await widths('受阻','interrupted');
    }
    assert.equal(await page.evaluate(()=>window.noteDispatchCalls.length),1);
    await page.reload({timeout:60000});
    await calendarRow.waitFor({timeout:45000});
    await showCompleted();
    await status(formal?'受阻':expected,'reopened');
    if(formal)assert.deepEqual(await page.evaluate(async()=>{
      const snap=await window.noteDispatchStore.load();
      const run=Object.values(snap.sessions)[0];
      return [run.status,!!run.runtime.confirmedReplyId,snap.collaboration.submissions.length];
    }),['paused',true,0]);
    assert.deepEqual(await page.evaluate(async()=>{
      const snap=await window.noteDispatchStore.load();
      const tasks=Object.values(snap.tasks);
      return [tasks.length,tasks[0].owner,tasks[0].sessionIds.length,snap.plans.length,snap.collaboration.reviews.length,window.noteDispatchCalls.length,
        tasks[0].personalRecords?.filter(r=>r.progressOrigin?.kind==='reply').length??0];
    }),[1,'me',1,1,0,0,formal?0:1]);
    assert.deepEqual(errors,[]);
    console.log('Project dispatch, live agenda, card, details, reply, confirmation and reload passed',expected);
  }catch(error){await shot('failure').catch(()=>{});throw error;}
});
