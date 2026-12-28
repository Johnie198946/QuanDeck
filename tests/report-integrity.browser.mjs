import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {seedNoteAgentSession} from './fixtures/note-agent-session.mjs';

const {chromium} = await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const url = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const folder = process.env.QUANDECK_UI_OUTPUT;
const browser = await chromium.launch({headless:true});
try {
  const ctx = await browser.newContext({viewport:{width:1280,height:910},locale:'zh-CN',timezoneId:'Asia/Shanghai',reducedMotion:'reduce'});
  try {
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.setDefaultTimeout(12000);
    await page.clock.setFixedTime(new Date('2026-12-25T17:30:00+08:00'));
    await seedNoteAgentSession(page, {received:true, taskTitle:'回访问题清单', resultBody:'提交整理后的清单，等待评审。',
      activityReview:{days:{}, reports:{}, usage:{}, retryReason:''}});
    await page.addInitScript(() => {
      let clipboard = '';
      Object.defineProperty(navigator,'clipboard',{configurable:true, value:{
        writeText:async text => {clipboard = String(text)}, readText:async () => clipboard,
      }});
      window.generated = [];
      window.quandeckDesktop.generateReportBrief = async input => {
        window.generated.push(input);
        const ref = input.sources.find(row => row.detail.includes('千单成本'))?.ref;
        return {items:ref ? [{kind:input.period === 'day' ? 'project' : 'overview', title:'取得突破',
          text:'实测千单成本已降至 28 元。', highlight:'28 元', tone:'jade', refs:[ref]}] : []};
      };
    });
    await page.goto(url);
    await page.waitForFunction(() => !!window.inboxTest?.taskId);
    const memo = '私记标记_M13', updated = '更正后的口径_P99', published = '同口径数据_P17';
    await page.evaluate(async ({memo, published}) => {
      const {base, other} = window.inboxTest;
      async function task(title) {
        const r = await base.createTaskWithAttachments(title, [], other);
        if (!r.ok) throw Error(r.message);
        await base.updateTaskTitle(r.taskId, title);
        return r.taskId;
      }
      const id = window.reportSample = await task('复核单据');
      const closed = await task('停止旧版方案');
      const omitted = await task('排除的课题');
      const entries = [
        await base.addTaskInput(other, id, published + '。目标是把千单成本降至 28 元，目前尚未实测。', 'p17', [],
          {personal:true, progressOrigin:{kind:'project'}, nextStep:'核对抽样范围'}),
        await base.addTaskInput(other, id, memo, 'm13', [], {personal:true}),
        await base.addTaskInput(other, omitted, '单独可取消的进展_T08', 't08', [], {personal:true,progressOrigin:{kind:'project'}}),
      ];
      if (!entries.every(e => e.ok)) throw Error('Expected fixture records');
      base.mutateRuntimeProject(other, s => {
        s.tasks[closed].manualClosure = {manual:'complete', at:new Date().toISOString(), note:'此版本不再执行，尚未验收'};
      });
    }, {memo, published});
    const report = page.locator('.qr-report');
    const tab = name => page.getByRole('tab', {name, exact:true});
    const button = name => report.getByRole('button', {name, exact:true});
    const safe = text => {
      assert(!text.includes(memo), 'Private memo crossed report boundary');
      assert(!text.includes('实测千单成本已降至'), 'Invalid measurement crossed report boundary');
    };
    async function download(names = false, behavior = false, sources = false) {
      await button('导出 HTML').click();
      for (const [key, enabled] of Object.entries({names, behavior, sources})) {
        if (enabled) await report.locator('input[name=' + key + ']').check();
      }
      const pending = page.waitForEvent('download');
      await button('下载报告').click();
      const html = await readFile(await (await pending).path(), 'utf8');
      safe(html);
      assert.match(html, /<img alt=""[^>]+src="data:image\/webp;base64,/);
      assert.doesNotMatch(html, /<script\b|<iframe\b|src="(?:https?:|file:)|<button\b/);
      return html;
    }
    async function copy() {
      await button('复制日报').click();
      const value = await page.evaluate(() => navigator.clipboard.readText());
      safe(value);
      return value;
    }
    async function checkChart(period) {
      await page.waitForFunction(period => window.generated.some(g => g.period === period), period);
      const chart = report.locator('.qr-landscape');
      const mark = chart.getByRole('button').first();
      await mark.focus();
      await page.keyboard.press('Enter');
      await report.locator('.qr-report-source').waitFor();
      safe(await report.locator('.qr-report-source').innerText());
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => document.activeElement.closest('.qr-landscape'));
      safe(await report.innerText());
      for (const width of [1440, 1140, 970, 861, 797, 560, 390, 320]) {
        await page.setViewportSize({width, height:920});
        const bad = await chart.evaluate(el => [el, ...el.querySelectorAll('button,.qr-landscape-key,.qr-landscape-week,.qr-landscape-day,.qr-landscape-month')]
          .filter(x => x.scrollWidth > x.clientWidth + 2).map(x => [x.className,x.scrollWidth,x.clientWidth]));
        assert.deepEqual(bad, [], period + ' chart overflow at ' + width + 'px ' + JSON.stringify(bad));
      }
      await page.setViewportSize({width:1280,height:910});
    }
    async function preview(period, html) {
      const offline = await browser.newContext({viewport:{width:1100,height:890}, locale:'zh-CN', javaScriptEnabled:false});
      try {
        const doc = await offline.newPage();
        await doc.setContent(html);
        await doc.locator('.spread img').waitFor();
        assert(await doc.locator('.spread img').evaluate(img => img.complete && img.naturalWidth > 0));
        if (folder) {
          await mkdir(folder,{recursive:true});
          await doc.screenshot({path:join(folder,'offline-' + period + '.png')});
          await writeFile(join(folder, 'offline-' + period + '.html'), html);
        }
        await doc.setViewportSize({width:360,height:770});
        assert(await doc.locator('.spread').evaluate(e => e.scrollWidth <= e.clientWidth + 1));
      } finally {await offline.close()}
    }
    await page.locator('[data-work-report-nav]').click();
    await report.locator('.qr-day').waitFor();
    await checkChart('day');
    const text = await copy();
    assert(text.includes(published));
    assert.match(text, /停止旧版方案（手动结束）/);
    const basic = await download();
    assert(basic.includes(published));
    await preview('day', basic);
    await tab('周报').click();
    await checkChart('week');
    const anonymous = await download();
    assert(!anonymous.includes(published) && !anonymous.includes('复核单据'));
    assert(!anonymous.includes('class="plot"'));
    await download(true, true);
    const named = await download(true, true, true);
    assert(named.includes(published));
    await preview('week', named);
    await button('定稿').click();
    await report.getByText('已定稿', {exact:true}).waitFor();
    const frozenWeek = await download(true,true,true);
    await tab('月报').click();
    await checkChart('month');
    const month = await download();
    const manual = [...month.matchAll(/<article>([\s\S]*?)<\/article>/g)].find(m => m[1].includes('停止旧版方案'))?.[1] || '';
    assert.match(manual, /手动结束/);
    assert.doesNotMatch(manual, /任务完成|验收通过/);
    assert(month.lastIndexOf('结束与废止', month.indexOf(manual)) >= 0);
    await preview('month', month);
    await button('定稿').click();
    await report.getByText('已定稿', {exact:true}).waitFor();
    const frozenMonth = await download(false,false,true);
    assert(frozenMonth.includes(published));
    assert(!await page.evaluate(q => JSON.stringify(window.generated).includes(q), memo));

    await tab('日报').click();
    await button('编辑汇报').click();
    await report.getByRole('checkbox',{name:/排除的课题/}).uncheck();
    await button('保存草稿').click();
    const saved = await copy();
    assert(!saved.includes('单独可取消的进展'));
    await button('定稿').click();
    await report.getByText('已定稿', {exact:true}).waitFor();
    const frozen = await download(false,false,true);
    assert(!frozen.includes('单独可取消的进展'));
    await tab('周报').click();
    await tab('日报').click();
    await report.getByText('已定稿', {exact:true}).waitFor();
    assert.equal(await report.locator('.qr-report-delta').count(), 0);
    await page.evaluate(updated => {
      const {base,other} = window.inboxTest;
      base.mutateRuntimeProject(other, s => {
        s.tasks[window.reportSample].personalRecords.find(r => r.progressOrigin).text = updated;
      });
    }, updated);
    await report.locator('.qr-report-pinned').waitFor();
    assert.equal(await copy(), saved);
    assert.equal(await download(false,false,true), frozen);
    await report.locator('.qr-report-delta summary').click();
    await report.locator('.qr-report-delta button').first().click();
    await report.locator('.qr-report-source').getByText(updated,{exact:true}).waitFor();
    await page.keyboard.press('Escape');
    await tab('周报').click();
    await report.locator('.qr-report-pinned').waitFor();
    assert.equal(await download(true,true,true), frozenWeek);
    await tab('月报').click();
    await report.locator('.qr-report-pinned').waitFor();
    assert.equal(await download(false,false,true), frozenMonth);
    await tab('日报').click();
    await button('继续修订').click();
    await button('保存草稿').click();
    const revised = await download();
    assert(revised.includes(updated) && !revised.includes(published));
    await button('定稿').click();
    await report.getByText('已定稿', {exact:true}).waitFor();
    await page.evaluate(() => {
      const {base, other} = window.inboxTest;
      base.mutateRuntimeProject(other, s => {
        const row = s.tasks[window.reportSample].personalRecords.find(r => r.progressOrigin);
        delete row.progressOrigin;
      });
    });
    await report.locator('.qr-report-locked').waitFor();
    assert(await button('复制日报').isDisabled());
    assert(await button('导出 HTML').isDisabled());
    assert(!(await report.innerText()).includes(updated));
    for (const name of ['周报','月报']) {
      await tab(name).click();
      await report.locator('.qr-report-locked').waitFor();
      assert(await button('导出 HTML').isDisabled());
      assert(!(await report.innerText()).includes(published));
    }
    assert.deepEqual(errors, []);
    console.log('PASS report integrity · personal/public, goal validation, 3 interactive charts × 8 widths, offline HTML, manual ending, frozen copy and all three exports, revision and revoked access');
  } finally {await ctx.close()}
} finally {await browser.close()}
