import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';
import path from 'node:path';
import {seedNoteAgentSession} from './fixtures/note-agent-session.mjs';

const {chromium} = await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const origin = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const output = process.env.QUANDECK_UI_OUTPUT;
const browser = await chromium.launch({channel:'chrome', headless:true});
try {
  const page = await browser.newPage({viewport:{width:1440,height:920}, timezoneId:'Asia/Shanghai', locale:'zh-CN', reducedMotion:'reduce',
    permissions:['clipboard-read', 'clipboard-write']});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(6500);
  await page.clock.setFixedTime(new Date('2027-01-06T17:30:00+08:00'));
  await seedNoteAgentSession(page, {received:true, taskTitle:'核对车站至酒店的接驳路线',
    resultBody:'**东出口可直达酒店**，步行约 6 分钟。带行李的客人可在北广场乘坐接驳车。'});
  await page.goto(origin);
  const report = page.locator('.qr-report[data-period=day]');
  const nav = page.locator('[data-work-report-nav]');
  await nav.waitFor();
  await page.waitForFunction(() => !!window.inboxTest?.taskId);
  await page.evaluate(async () => {
    const {base, other} = window.inboxTest;
    const at = new Date().toISOString();
    const create = async (title, text) => {
      const result = await base.createTaskWithAttachments(text, [], other);
      if (!result.ok) throw Error(result.message);
      await base.updateTaskTitle(result.taskId, title);
      return result.taskId;
    };
    const meeting = await create('确认新展厅的样板和交付日期', '请协调两家供应商的打样和交付时间。');
    const catalog = await create('更新参展手册', '整理展区动线和交通信息。');
    const sample = await create('确定试装场地', '为展台确定试装场地。');
    base.mutateRuntimeProject(other, s => {
      s.tasks[meeting].completion = {at,reason:'manual'};
      s.tasks[meeting].personalRecords = [{id:'update',at,progressOrigin:{kind:'project'},text:'已确定使用磨砂玻璃，供应商承诺周五交付首套样板。'}];
      const ledger = s.collaboration;
      ledger.tasks[meeting].status = 'done';
      ledger.checkpoints.push({id:'guide',key:catalog,runId:'run',at,completed:['已补充三条入场路线，完成中英文校对。'],remaining:['周四前将新版手册交给设计部门排版'],note:''});
      ledger.runs.run = {id:'run',key:sample,purpose:'execution',status:'paused',error:'原场地周五暂停开放，需要场馆方确认备用展厅。',lastHeartbeatAt:at,startedAt:at,executor:'agent',claimEpoch:1,specRevision:1,leaseExpiresAt:at,reservedTokens:0,actualTokens:null};
    });
  });
  await nav.click();
  const capture = async name => {
    if (!output) return;
    await mkdir(output, {recursive:true});
    await page.screenshot({path:path.join(output,'daily-' + name + '.png')});
  };
  await report.waitFor();
  await report.getByText('确认新展厅的样板和交付日期', {exact:true}).waitFor();
  await report.getByText(/东出口可直达酒店/).waitFor();
  await report.getByText(/原场地周五暂停开放/).waitFor();
  await report.getByText(/周四前将新版手册/).waitFor();
  assert.equal(await report.getByText(/本期 .* 项项目任务有推进记录/).count(), 0);
  await capture('report');
  const route = report.locator('.qr-day-topic').filter({hasText:'东出口'});
  await route.click();
  const source = report.locator('.qr-report-source');
  await source.getByText('相关记录').waitFor();
  await source.locator('.qr-report-fact').first().click();
  await source.getByText('提交成果',{exact:true}).waitFor();
  await capture('evidence');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.activeElement.matches('.qr-day-topic'));
  await report.getByText('编辑汇报').click();
  await report.locator('[name=summary]').fill('样板已定，试装场地仍需协调。');
  await report.getByLabel('下一步与待拍板').fill('请负责人明早确定备用展厅。');
  await report.getByRole('checkbox',{name:/接驳路线/}).uncheck();
  await report.getByText('保存草稿').click();
  assert.equal(await route.count(),0);
  await report.getByText('复制日报').click();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(text,/请负责人明早确定备用展厅/);
  assert.doesNotMatch(text,/东出口|请协调两家|接驳路线/);
  await report.getByText('定稿',{exact:true}).click();
  await report.getByText('已定稿',{exact:true}).waitFor();
  await report.getByText('导出 HTML').click();
  const download = page.waitForEvent('download');
  await report.getByText('下载报告').click();
  const html = await readFile(await (await download).path(),'utf8');
  assert.match(html,/样板已定/);
  assert.doesNotMatch(html,/东出口|请协调两家|接驳路线/);
  await page.getByRole('tab',{name:'周报'}).click();
  await page.getByRole('tab',{name:'日报'}).click();
  await report.getByText('已定稿',{exact:true}).waitFor();
  assert.equal(await route.count(), 0);
  await page.setViewportSize({width:760,height:820});
  await capture('narrow');
  assert(await report.locator('.qr-report-reading').evaluate(e => e.scrollWidth <= e.clientWidth + 1));
  assert.deepEqual(errors, []);
  console.log('PASS daily report, evidence, selection, copy, finalization and export');
} finally {
  await browser.close();
}
