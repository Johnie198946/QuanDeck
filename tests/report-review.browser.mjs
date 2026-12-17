import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {seedNoteAgentSession} from './fixtures/note-agent-session.mjs';

const {chromium} = await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const origin = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const output = process.env.QUANDECK_UI_OUTPUT;
const browser = await chromium.launch({channel: 'chrome', headless: true});
const page = await browser.newPage({viewport:{width:1172, height:765}, timezoneId:'Asia/Shanghai', locale:'zh-CN',
  permissions:['clipboard-read', 'clipboard-write'], reducedMotion:'reduce'});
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
        task.personalRecords = [{id:'sample',at:occurred,text,progressOrigin:{kind:'project'}}];
        if (error) snapshot.collaboration.runs.issue = {id:'issue',key:id,purpose:'execution',status:'failed',error,
          lastHeartbeatAt:occurred,startedAt:occurred,executor:'agent',claimEpoch:1,specRevision:1,leaseExpiresAt:occurred,reservedTokens:0,actualTokens:null};
      });
    };
    await create(other,'展架样品','磨砂玻璃样品已确认，周五送达。');
    await create(projectId,'首日交通','抵达后先存行李，再步行到旅馆。','2027-01-05T04:00:00Z');
    for (const name of ['场馆调研','展区标识','讲解手册','现场测试']) {
      const id = (await base.createProject({name})).projectId;
      await create(id, name+'安排', '确认了负责人。', '2027-01-02T04:00:00Z', name === '场馆调研' ? '场馆连接超时' : undefined);
    }
    window.reviewInputs = [];
    window.quandeckDesktop.generateReportBrief = async input => {
      window.reviewInputs.push(input);
      if (window.breakReport) return {items:[{refs:[9999]}]};
      const travel = input.sources.find(row => row.detail.includes('苍松旅馆'));
      const submitted = input.sources.find(row => row.event === '提交成果' && row.detail.includes('苍松旅馆'));
      const sample = input.sources.find(row => row.detail.includes('磨砂玻璃'));
      const luggage = input.sources.find(row => row.detail.includes('先存行李'));
      const items = [];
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
        add('change','交通','上午到站，先寄存行李。','先寄存行李','blue',luggage);
        add('change','午餐','区域已定，店名待选。','店名待选','amber',travel);
        add('change','首晚住宿','已选苍松旅馆。','已选','jade',travel);
        add('change','下午活动','庭院漫步可选。','可选','blue',travel);
        add('result','抵达日安排','寄存行李后再出发。','寄存行李','jade',travel,luggage);
        add('change','材质','确定使用磨砂玻璃。','磨砂玻璃','jade',sample);
        add('change','时间','周五送达。','周五','blue',sample);
        add('result','准备签收','周五收样。','周五','blue',sample);
      } else {
        add('delivery','行程草案','已提交京都周末安排。','京都周末安排','jade',submitted);
        add('overview','项目进展','首日行程和展架样品都有进展。','展架样品','blue',travel,sample);
        add('follow','待确认','确认旅馆入住日期和房型。','房型','amber',travel);
      }
      return {items};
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
  await checkWidth();
  await screenshot('week');
  await report.locator('.q-review-changes').getByRole('button',{name:'工作安排'}).click();
  await report.locator('.q-review-result').getByText('准备签收').waitFor();
  await report.locator('.q-review-fish > div button').first().click();
  await source.getByText('材质',{exact:true}).waitFor();
  await key('Escape');
  const safe = await exportHtml();
  assert(!/京都|展架|旅馆|磨砂玻璃/.test(safe));
  const named = await exportHtml(true);
  assert.match(named,/展架改用磨砂玻璃/);
  assert.match(named,/寄存行李后再出发/);
  await tab('月报').click();
  await report.locator('.q-review-line').first().waitFor();
  await checkWidth();
  await screenshot('month');
  await report.locator('.q-review-filter').click();
  assert.equal(await report.locator('.q-review-entry').count(),1);
  const monthExport = await exportHtml();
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
  await page.evaluate(() => { window.quandeckDesktop.generateReportBrief = input => new Promise(resolve => {
    window.replyToPrevious = () => resolve({items:[{kind:'overview', title:'前一期', text:'不得显示前一期的概述', highlight:'前一期', tone:'blue', refs:[1]}]});
  }); });
  await button('重新归纳').click();
  await page.waitForFunction(() => !!window.replyToPrevious);
  await button('上一期').click();
  await page.evaluate(() => window.replyToPrevious());
  assert.equal(await report.getByText('不得显示前一期的概述').count(),0);
  await tab('日报').focus();
  await key('Home');
  assert.equal(await tab('日报').getAttribute('aria-selected'), 'true');
  await page.reload();
  await nav.click();
  await report.getByText('确定展架材质',{exact:true}).waitFor();
  assert.equal(await report.locator('.q-review-place').count(),0);
  assert.deepEqual(errors, []);
  console.log('PASS Agent report summary, four categories, evidence, fishbone, month filter, resize, redaction, retry and freeze');
} catch (error) {
  await screenshot('error');
  console.error(errors, await page.evaluate(() => window.reviewInputs?.map(input => [input.period,input.sources.map(row => [row.title,row.event])])), error);
  throw error;
} finally { await browser.close(); }
