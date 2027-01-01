import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {seedNoteAgentSession} from './fixtures/note-agent-session.mjs';

import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {installMemoryClipboard} from './fixtures/memory-clipboard.mjs';
const origin = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const output = process.env.QUANDECK_UI_OUTPUT;
await withIsolatedPage({viewport:{width:1172, height:765}, timezoneId:'Asia/Shanghai', locale:'zh-CN',
  reducedMotion:'reduce'},async page=>{
  await page.addInitScript(installMemoryClipboard);
  const errors = [];
  page.setDefaultTimeout(6500);
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text().slice(0,250)); });
  async function screenshot(name) {
    if (!output) return;
    await mkdir(output, {recursive:true});
    await page.screenshot({path:join(output, 'review-' + name + '.png'), animations:'disabled'});
  }
  const report = page.locator('.qr-report');
  const nav = page.locator('[data-work-report-nav]');
  const tab = name => page.getByRole('tab',{name,exact:true});
  const button = name => report.getByRole('button',{name,exact:true});
  const key = name => page.keyboard.press(name);
  async function exportHtml(names = false) {
    await button('导出 HTML').click();
    if (names) {
      await report.locator('input[name=names]').check();
      await report.locator('input[name=behavior]').check();
    }
    const download = page.waitForEvent('download');
    await button('下载报告').click();
    return readFile(await (await download).path(), 'utf8');
  }
  async function checkWidth() {
    for (const item of ['.qr-report-reading','.qr-report-page','.q-work-progress-review']) {
      assert(await page.locator(item).evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'Overflow: ' + item);
    }
  }
  try {
    await page.clock.setFixedTime(new Date('2027-01-06T17:30:00+08:00'));
    await seedNoteAgentSession(page, {received:true, taskTitle:'京都周末安排',
      resultBody:'**已选择苍松旅馆**，入住日期待核对，尚未预订。\n\n上午到京都站。午餐在河畔街附近，店名待定。下午可选庭院漫步。'});
    await page.goto(origin);
    await nav.waitFor();
    await page.waitForFunction(() => !!window.inboxTest?.taskId);
    await page.evaluate(async () => {
      const {base, other, projectId, taskId} = window.inboxTest;
      const at = new Date().toISOString();
      const create = async (project, title, text, occurred = at, error) => {
        const result = await base.createTaskWithAttachments(title, [], project);
        if (!result.ok) throw Error(result.message);
        const id = result.taskId;
        await base.updateTaskTitle(id, title);
        base.mutateRuntimeProject(project, snapshot => {
          const task = snapshot.tasks[id];
          task.createdAt = occurred;
          task.personalRecords = [{id:'sample-'+id,at:occurred,text,progressOrigin:{kind:'project'}}];
          if (error) snapshot.collaboration.runs.issue = {id:'issue',key:id,purpose:'execution',status:'failed',error,
            lastHeartbeatAt:occurred,startedAt:occurred,executor:'agent',claimEpoch:1,specRevision:1,leaseExpiresAt:occurred,reservedTokens:0,actualTokens:null};
        });
      };
      await create(other,'展架样品','原来用透明玻璃，因为反光影响阅读，已确认改用磨砂玻璃。周五送达。');
      await create(projectId,'首日交通','原来打算抵达就去植物园。考虑到夜航抵达，因为带着行李，建议改为先存行李，再步行到旅馆。下午可以去植物园。','2027-01-05T04:00:00Z');
      await create(projectId,'住宿区域','原先考虑住机场附近，已决定改为住车站附近。入住日期待核对。');
      await create(projectId,'返程路线','原来准备直达机场，因为直达班次取消，需要携带大件行李，且末班车时间受限，现改为提前转车，车次待确认。');
      for (const name of ['场馆调研','展区标识','讲解手册','现场测试']) {
        const id = (await base.createProject({name})).projectId;
        await create(id, name+'安排', '确认了负责人。', '2027-01-02T04:00:00Z', name === '场馆调研' ? '场馆连接超时' : undefined);
      }
      window.reviewInputs = [];
      window.quandeckDesktop.readActivityReview=async()=>({
        days:{}, reports:{}, retryReason:'', usage:{
          '2026-12-31':{home:{seconds:999,clicks:1,controls:{}}},
          '2027-01-01':{notes:{seconds:180,clicks:1,controls:{}},home:{seconds:15,clicks:2,controls:{}}},
          '2027-01-02':{notes:{seconds:0,clicks:4,controls:{}}},
          '2027-01-04':{projects:{seconds:918,clicks:11,controls:{}}},
          '2027-01-05':{notes:{seconds:521,clicks:19,controls:{}}},
          '2027-01-06':{home:{seconds:1002,clicks:30,controls:{}}},
          '2027-01-07':{ideas:{seconds:10,clicks:12,controls:{}}},
        }
      });
      window.quandeckDesktop.generateReportBrief = async input => {
        window.reviewInputs.push(input);
        if (window.breakReport) return {items:[{refs:[9999]}]};
        const travel = input.sources.find(row => row.detail.includes('苍松旅馆'));
        const submitted = input.sources.find(row => row.event === '提交成果' && row.detail.includes('苍松旅馆'));
        const sample = input.sources.find(row => row.detail.includes('磨砂玻璃'));
        const luggage = input.sources.find(row => row.detail.includes('先存行李'));
        const items = [], shifts = [];
        const add = (kind,title,text,highlight,tone,...sources) => {
          if (sources.every(Boolean)) items.push({kind,title,text,highlight,tone,refs:sources.map(row => row.ref)});
        };
        add('project','京都首日选好住处','选择了苍松旅馆，入住日期待核对。','苍松旅馆','jade',travel);
        add('step','核对入住日期和房型','先确认抵达时间，再查可订房型。','确认抵达时间','blue',travel);
        add('project','确定展架材质','已确认使用磨砂玻璃，周五送达。','磨砂玻璃','jade',sample);
        add('step','周五签收样品','先检查外观，再确认批次。','检查外观','blue',sample);
        if (input.period === 'day') {
          add('topic','首日接驳与住宿','从京都站出发，入住日期尚待核对。','入住日期尚待核对','amber',travel);
          add('hotel','苍松旅馆','已选择苍松旅馆，尚未预订。','预订','jade',travel);
          add('place','京都站','上午在京都站抵达。','上午','blue',travel);
          add('food','河畔街','午餐待选店。','待选店','amber',travel);
          add('play','庭院漫步','下午可选庭院漫步。','可选','blue',travel);
        } else if (input.period === 'week') {
          add('overview','行程更新','京都首日从安排接驳转向确认住宿，入住日期待定。','入住日期待定','amber',travel,luggage);
          add('overview','样品进展','展架改用磨砂玻璃，等待周五送样。','磨砂玻璃','jade',sample);
          add('milestone','确认寄存安排','先存行李。','先存行李','blue',luggage);
          add('milestone','已选旅馆','住宿已选，待确认。','住宿已选','jade',travel);
          add('milestone','确认材质','磨砂玻璃。','磨砂玻璃','jade',sample);
          const stay = input.sources.find(row => row.detail.includes('住机场附近'));
          const train = input.sources.find(row => row.detail.includes('直达班次取消'));
          const point = (source, text, quote=text) => ({ref:source.ref,text,quote});
          if (luggage && stay && train && sample) shifts.push(
            {topic:'首日安排',status:'suggested',before:point(luggage,'抵达就去植物园'),after:point(luggage,'先存行李，再步行到旅馆','建议改为先存行李，再步行到旅馆'),
              reasons:[point(luggage,'夜航抵达','考虑到夜航抵达'),point(luggage,'带着行李','因为带着行李')],effects:[point(luggage,'下午可以去植物园')]},
            {topic:'首晚住宿',status:'decided',before:point(stay,'住机场附近'),after:point(stay,'住车站附近','已决定改为住车站附近'),
              reasons:[],effects:[point(stay,'入住日期待核对')]},
            {topic:'返程路线',status:'pending',before:point(train,'直达机场'),after:point(train,'提前转车，车次待确认'),
              reasons:[point(train,'直达班次取消','因为直达班次取消'),point(train,'携带大件行李','需要携带大件行李'),point(train,'末班车时间受限')],effects:[]},
            {topic:'展架材质',status:'decided',before:point(sample,'透明玻璃'),after:point(sample,'磨砂玻璃','已确认改用磨砂玻璃'),
              reasons:[point(sample,'反光影响阅读','因为反光影响阅读')],effects:[point(sample,'周五送达')]});
        } else {
          add('delivery','行程草案','已提交京都周末安排。','京都周末安排','jade',submitted);
          add('overview','项目进展','首日行程和展架样品都有进展。','展架样品','blue',travel,sample);
          add('follow','待确认','确认旅馆入住日期和房型。','房型','amber',travel);
        }
        return {items,shifts};
      };
      if (!taskId) throw Error('fixture incomplete');
    });
    await nav.click();
    const source = report.locator('.qr-report-source');
    await report.locator('.q-review-place').first().waitFor();
    assert.equal(await report.locator('.q-review-place').count(),4);
    await report.getByText('首日接驳与住宿',{exact:true}).waitFor();
    await checkWidth();
    await screenshot('day');
    const dayExport = await exportHtml();
    assert.match(dayExport, /核对入住日期和房型/);
    assert.match(dayExport, /行程条目/);
    assert(!dayExport.includes('**已选择苍松旅馆**'));
    await button('复制日报').click();
    assert.match(await page.evaluate(() => navigator.clipboard.readText()), /先确认抵达时间/);
    await report.locator('.q-review-place').first().click();
    await source.locator('[data-answer-highlight="amber"]').filter({hasText:'尚未预订'}).first().waitFor();
    await source.locator('summary').filter({hasText:'原文摘录'}).click();
    await source.locator('.qn-note-excerpt strong').filter({hasText:'已选择苍松旅馆'}).first().waitFor();
    await screenshot('source');
    await key('Escape');
    await page.waitForFunction(() => document.activeElement.matches('.q-review-place'));
    await tab('日报').focus();
    await key('ArrowRight');
    await report.locator('.q-review-fish').waitFor();
    const changes = report.getByRole('region',{name:'思路与需求变化'});
    const branches = changes.locator('.q-shift-branch button');
    const result = changes.locator('.q-review-result');
    const choose = name => changes.getByRole('button',{name,exact:true});
    const checkGraph = async count => {
      await changes.locator('.q-shift-graph[data-count="'+count+'"]').waitFor();
      assert.equal(await branches.count(),count);
      const overlap = await changes.locator('.q-shift-graph').evaluate(graph=>{
        const rects = [...graph.querySelectorAll('button')].map(b=>b.getBoundingClientRect());
        const area = graph.getBoundingClientRect();
        return rects.some((a,i)=>a.left < area.left - 1 || a.right > area.right + 1 ||
          rects.slice(i+1).some(b=>a.left<b.right && b.left<a.right && a.top<b.bottom && b.top<a.bottom));
      });
      assert.equal(overlap,false);
      await checkWidth();
    };
    await checkGraph(2);
    assert.equal(await changes.locator('.q-shift-graph').getAttribute('data-tone'),'blue');
    assert(await branches.first().evaluate(button => getComputedStyle(button).backgroundColor !== 'rgba(0, 0, 0, 0)'));
    await checkWidth();
    await screenshot('week');
    if (output) await changes.screenshot({path:join(output,'shift-advice.png')});
    await branches.first().focus();
    await key('Enter');
    await source.locator('[data-answer-highlight="blue"]').filter({hasText:'考虑到夜航抵达'}).waitFor();
    await source.locator('summary').filter({hasText:'原文摘录'}).click();
    await source.locator('.qn-note-excerpt').filter({hasText:'考虑到夜航抵达'}).waitFor();
    await screenshot('week-reason');
    await key('Escape');
    await page.waitForFunction(()=>document.activeElement.closest('.q-shift-branch'));
    await branches.last().click();
    await source.locator('[data-answer-highlight="blue"]').filter({hasText:'因为带着行李'}).waitFor();
    assert.doesNotMatch(await source.locator('.q-review-detail').innerText(),/夜航/);
    await key('Escape');
    await choose('首晚住宿').click();
    await checkGraph(0);
    assert.match(await result.innerText(),/已决定/);
    assert.doesNotMatch(await changes.innerText(),/夜航|植物园/);
    await screenshot('week-no-reason');
    if (output) await changes.screenshot({path:join(output,'shift-decision.png')});
    await changes.locator('.q-shift-effect').click();
    await source.getByText('住宿区域',{exact:true}).waitFor();
    await key('Escape');
    await choose('返程路线').click();
    await checkGraph(3);
    assert.match(await result.innerText(),/待核对/);
    for (const width of [1512,1172,980,820,640,520,390,320]) {
      await page.setViewportSize({width,height:900});
      await checkGraph(3);
      if (output) await changes.screenshot({path:join(output,'shift-'+width+'.png')});
    }
    await changes.getByRole('combobox',{name:'切换议题'}).selectOption({label:'首晚住宿'});
    await checkGraph(0);
    await changes.getByRole('combobox',{name:'切换项目'}).selectOption({label:'工作安排'});
    await checkGraph(1);
    await changes.getByRole('combobox',{name:'切换项目'}).selectOption({label:'旅行计划'});
    await page.setViewportSize({width:1172,height:765});
    await choose('工作安排').click();
    await checkGraph(1);
    await result.getByText('磨砂玻璃').waitFor();
    await choose('查看原文').click();
    await source.getByText('展架样品',{exact:true}).waitFor();
    await key('Escape');
    const safe = await exportHtml();
    assert(!/京都|展架|旅馆|磨砂玻璃|夜航抵达|车次待确认/.test(safe));
    const named = await exportHtml(true);
    assert.match(named,/展架改用磨砂玻璃/);
    assert.match(named,/先存行李，再步行到旅馆/);
    assert.match(named,/直达班次取消/);
    assert.match(named,/住车站附近/);
    assert.doesNotMatch(named,/原来打算抵达就去植物园/);
    await choose('旅行计划').click();
    await checkGraph(2);
    await tab('月报').click();
    await report.locator('.q-review-line').first().waitFor();
    await checkWidth();
    await screenshot('month');
    const usageToggle=report.getByText('全部记录与使用统计',{exact:true});
    await usageToggle.click();
    const activity=report.getByRole('slider',{name:'每日前台活跃时长'});
    await activity.waitFor();
    assert.match(await activity.getAttribute('aria-valuetext'),/1 月 6 日，16 分 42 秒，30 次点击/);
    await activity.press('Home');
    assert.match(await activity.getAttribute('aria-valuetext'),/1 月 1 日，3 分 15 秒，3 次点击/);
    await activity.press('ArrowRight');
    assert.match(await activity.getAttribute('aria-valuetext'),/1 月 2 日，0 秒，4 次点击/);
    await activity.press('ArrowRight');
    assert.match(await activity.getAttribute('aria-valuetext'),/1 月 3 日，当天没有记录/);
    assert.equal(await report.locator('.qr-ribbon-cursor i').count(),0);
    await activity.press('End');
    await activity.hover({position:{x:9,y:32}});
    assert.equal(await activity.inputValue(),'0');
    const track=await activity.boundingBox();
    await page.mouse.down();
    await page.mouse.move(track.x+track.width-9,track.y+32,{steps:18});
    await page.mouse.up();
    assert.equal(await activity.inputValue(),'5');
    await page.emulateMedia({reducedMotion:'reduce'});
    assert.equal(await report.locator('.qr-ribbon-cursor').evaluate(el=>getComputedStyle(el).transitionDuration),'0s');
    await page.emulateMedia({reducedMotion:'no-preference'});
    await activity.press('End');
    await report.locator('.qr-activity-ribbon').screenshot({path:join(output||'output','activity-ribbon.png'),animations:'disabled'});
    await usageToggle.click();
    await report.locator('.q-review-filter').click();
    assert.equal(await report.locator('.q-review-entry').count(),1);
    const monthExport = await exportHtml();
    assert.doesNotMatch(monthExport,/qr-activity-ribbon|每日前台活跃时长/);
    assert.match(monthExport,/讲解手册/);
    assert.match(monthExport,/核对入住日期和房型/);
    assert(!monthExport.includes('**已选择苍松旅馆**'));
    await report.locator('.q-review-filter').click();
    await report.locator('.q-review-expand').click();
    assert.equal(await report.locator('.q-review-entry').count(),6);
    await report.locator('.q-review-bars button').first().click();
    await source.waitFor();
    await key('Escape');
    for (const name of ['月报','周报','日报']) {
      await page.setViewportSize({width:520,height:865});
      await tab(name).click();
      await checkWidth();
      await screenshot('narrow-'+name);
    }
    await page.setViewportSize({width:1172,height:765});
    await button('Agent 概述').click();
    assert.equal(await report.locator('.q-review-place').count(),0);
    await button('Agent 概述').click();
    await report.locator('.q-review-place').first().waitFor();
    await page.evaluate(() => { window.breakReport = true; });
    await button('重新归纳').click();
    await button('重试 Agent 概述').waitFor();
    assert.equal(await report.locator('.q-review-place').count(),0);
    await page.evaluate(() => { window.breakReport = false; });
    await button('重试 Agent 概述').click();
    await report.locator('.q-review-place').first().waitFor();
    await button('编辑汇报').click();
    await report.getByRole('checkbox',{name:/京都周末安排/}).uncheck();
    await button('保存草稿').click();
    await report.getByText('确定展架材质',{exact:true}).waitFor();
    const data = await page.evaluate(() => window.reviewInputs.at(-1));
    assert(!JSON.stringify(data).includes('苍松旅馆'));
    await button('复制日报').click();
    assert(!/苍松旅馆/.test(await page.evaluate(() => navigator.clipboard.readText())));
    await button('定稿').click();
    const calls = await page.evaluate(() => window.reviewInputs.length);
    await tab('周报').click();
    await tab('日报').click();
    await report.getByText('确定展架材质',{exact:true}).waitFor();
    assert.equal(await page.evaluate(() => window.reviewInputs.length), calls);
    assert.doesNotMatch(await exportHtml(),/苍松旅馆/);
    await tab('周报').click();
    await page.evaluate(() => { window.savedReportAgent=window.quandeckDesktop.generateReportBrief; window.quandeckDesktop.generateReportBrief = input => new Promise(resolve => {
      window.replyToPrevious = () => resolve({items:[{kind:'overview', title:'前一期', text:'不得显示前一期的概述', highlight:'前一期', tone:'blue', refs:[1]}]});
    }); });
    await button('重新归纳').click();
    await page.waitForFunction(() => !!window.replyToPrevious);
    await button('上一期').click();
    await page.evaluate(() => window.replyToPrevious());
    assert.equal(await report.getByText('不得显示前一期的概述').count(),0);
    await page.evaluate(()=>{window.quandeckDesktop.generateReportBrief=window.savedReportAgent;});
    await button('下一期').click();
    // Returning to the original week restores its own response. Regenerate the illustrated fixture before freezing it.
    await button('重新归纳').click();
    await checkGraph(2);
    await button('定稿').click();
    await report.getByText('已定稿',{exact:true}).waitFor();
    await tab('日报').focus();
    await key('Home');
    assert.equal(await tab('日报').getAttribute('aria-selected'), 'true');
    await page.reload();
    await nav.click();
    await report.getByText('确定展架材质',{exact:true}).waitFor();
    assert.equal(await report.locator('.q-review-place').count(),0);
    await tab('周报').click();
    await checkGraph(2);
    await choose('首晚住宿').click();
    await checkGraph(0);
    await result.click();
    await source.locator('[data-answer-highlight="jade"]').filter({hasText:'已决定改为住车站附近'}).waitFor();
    await source.locator('summary').filter({hasText:'原文摘录'}).click();
    await source.locator('.qn-note-excerpt').filter({hasText:'已决定改为住车站附近'}).waitFor();
    await key('Escape');
    assert.equal(await button('重新归纳').count(),0);
    assert.deepEqual(errors, []);
    console.log('PASS Agent reports, 0–3 reasons, topics, projects, source focus, eight widths, private export, retry and frozen day/week reload');
  } catch (error) {
    await screenshot('error');
    console.error(errors, await page.evaluate(() => window.reviewInputs?.map(input => [input.period,input.sources.map(row => [row.title,row.event])])), error);
    throw error;
  }
});
