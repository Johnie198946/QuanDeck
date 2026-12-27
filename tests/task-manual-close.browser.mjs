import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { seedNoteAgentSession } from './fixtures/note-agent-session.mjs';

const { chromium } = await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const origin = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4989';
const output = process.env.QUANDECK_UI_OUTPUT || 'output/task-close-reading/home';
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', headless: true });

async function assertFits(dialog, scenario) {
  const overflowing = await dialog.evaluate(el => {
    const box = el.getBoundingClientRect();
    const failures = [];
    if (box.left < -1 || box.right > window.innerWidth + 1) failures.push('dialog outside viewport');
    for (const node of el.querySelectorAll('section, header, footer, div, form, fieldset, details, summary, p, h2, h3, label, textarea, input, select, button, pre')) {
      if (!node.checkVisibility()) continue;
      const rect = node.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      const tooWide = rect.right > box.right + 1 || rect.left < box.left - 1;
      // Single-line native inputs scroll internally. Reading blocks and action buttons must wrap.
      const readingBlock = node.matches('section,header,footer,form,fieldset,p,h2,h3,summary,label,button');
      const hiddenText = readingBlock && node.clientWidth > 0 && node.scrollWidth > node.clientWidth + 2 &&
        (getComputedStyle(node).overflowX !== 'visible' || [...node.childNodes].some(child => {
          if (child.nodeType !== Node.TEXT_NODE || !child.textContent.trim()) return false;
          const range = document.createRange();
          range.selectNodeContents(child);
          return [...range.getClientRects()].some(r => r.right > rect.right + 2);
        }));
      if (tooWide || hiddenText) failures.push([node.tagName, node.className, node.textContent.trim().slice(0, 35),
        { scroll: node.scrollWidth, client: node.clientWidth, right: rect.right, limit: box.right }]);
    }
    return failures;
  });
  assert.deepEqual(overflowing, [], scenario);
}

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 850 } });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const sourcePath = '/project/' + 'kanazawa-travel-'.repeat(12) + 'report.md';
  const firstSentence = '路线说明包含抵达后的车站换乘方式、售票时间、寄存位置以及晚间回程选择，方便抵达后在同一份文档里核对所有细节。';
  const body = firstSentence + '\n\n资料位置 ' + sourcePath;
  const title = '核对车站换乘说明和回程时间，确认周末出行的替代路线';
  await seedNoteAgentSession(page, { received: true, taskTitle: title, resultBody: body });
  await page.goto(origin);
  const board = page.getByRole('region', { name: '任务管理', exact: true });
  await board.getByRole('button', { name: /^查看任务 / }).click();
  const dialog = page.locator('dialog.qps-task-drawer[open]');
  const management = dialog.getByRole('tab',{name:'任务处理',exact:true});
  await management.click();
  const detail = dialog.locator('.qi-detail');
  await detail.getByText('提修改意见', { exact: true }).click();
  const reply = detail.getByRole('form', { name: '回复成果' });
  await reply.getByRole('textbox').fill('请核对报告 ' + sourcePath);
  await reply.getByRole('button', { name: '继续修改' }).click();
  await page.waitForFunction(() => window.inboxTest.runs.length === 2);
  const end = dialog.getByRole('button', { name: '结束任务', exact: true });
  await dialog.getByText(/请先停止当前执行/).first().waitFor();
  assert.equal(await end.isDisabled(), true, 'A live execution must be stopped before closing');

  await page.evaluate(async () => {
    const { base, api, projectId, runs, finish, emit } = window.inboxTest;
    const snap = await base.getProjectSnapshot(projectId);
    const session = Object.values(snap.sessions).find(s => s.runtime?.runId === runs[1].runId);
    const blocker = { schemaVersion: 'quandeck.runtime.v1', kind: 'blocker', idempotencyKey: 'missing-location',
      binding: session.runtime.collaboration, payload: { reason: '请补充到站时间。' } };
    await finish(runs[1], 'missing-location', '<quandeck-submission>' + JSON.stringify(blocker) + '</quandeck-submission>');
    // Native completed executions retain the verified process stop receipt.
    emit(runs[1], { status: 'paused', stoppedConfirmed: true });
    await api.flushRuntime();
  });
  await detail.getByRole('button', { name: '标记提醒已处理' }).click();
  await end.waitFor();
  const resume = detail.getByText('继续原任务', { exact: true });
  await resume.click();
  const materials = detail.getByRole('form', { name: '补充任务材料' });
  const note = '现在已经是最新。本任务结束';
  await materials.getByRole('textbox').fill(note);
  const lastRequest = detail.locator('summary').filter({ hasText: '上次要求' });
  await lastRequest.click();
  await detail.getByText('请核对报告 ' + sourcePath, { exact: true }).waitFor();
  for (const [width, height, zoom] of [[1280, 850, 1], [590, 720, 1], [320, 690, 1], [900, 740, 1.5]]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(z => { document.documentElement.style.zoom = String(z); }, zoom);
    await assertFits(dialog, 'Reply panel width ' + width + ' zoom ' + zoom);
  }
  await page.setViewportSize({ width: 390, height: 760 });
  await page.evaluate(() => { document.documentElement.style.zoom = '1'; });
  const full = detail.getByText('查看完整成果', { exact: true });
  await full.click();
  const resultDialog = page.getByRole('dialog',{name:'查看成果',exact:true});
  await resultDialog.getByText('资料位置 ' + sourcePath, { exact: true }).waitFor();
  await assertFits(resultDialog.locator('.qmr-document-view'), 'Full result wraps a long path on narrow screen');
  await page.keyboard.press('Escape');
  await resultDialog.waitFor({state:'hidden'});
  await lastRequest.click();
  await materials.getByText('附加材料', { exact: true }).click();
  await assertFits(dialog, 'Expanded materials on narrow screen');
  await materials.getByText('附加材料', { exact: true }).click();
  await dialog.screenshot({ path: path.join(output, 'task-reading-narrow.png') });
  await page.setViewportSize({ width: 1280, height: 850 });

  await end.click();
  const closeNote = dialog.getByRole('textbox', { name: /结束说明/ });
  assert.equal(await closeNote.inputValue(), note);
  assert.equal(await materials.getByRole('button', { name: '发送并继续原任务' }).isVisible(), false);
  await closeNote.fill('临时改写，取消后保留原回复。');
  await dialog.getByRole('button', { name: '取消', exact: true }).click();
  await materials.getByRole('textbox').waitFor();
  assert.equal(await materials.getByRole('textbox').inputValue(), note);
  await end.click();
  assert.equal(await closeNote.inputValue(), note);
  await dialog.screenshot({ path: path.join(output, 'task-close-confirm.png') });
  await dialog.getByRole('button', { name: '确认结束', exact: true }).click();
  await dialog.getByText(note, { exact: true }).first().waitFor();
  assert.equal(await resume.isVisible(), false);
  assert.equal(await end.isVisible(), false);
  const result = await page.evaluate(async () => {
    const { base, runs, projectId, taskId, other } = window.inboxTest;
    const snap = await base.getProjectSnapshot(projectId);
    const { selectProductAttention } = await import('/src/data/productAttention.ts');
    return { runs: runs.length, closure: snap.tasks[taskId].manualClosure, verdicts: snap.collaboration.reviews.map(r => r.verdict),
      accepted: snap.collaboration.tasks[taskId].acceptedArtifactId, artifacts: snap.collaboration.artifacts.map(a => a.body),
      reminders: selectProductAttention([snap]).filter(r => r.taskId === taskId).length, foreignTasks: Object.keys((await base.getProjectSnapshot(other)).tasks).length };
  });
  assert.equal(result.runs, 2, 'Ending generated a new Agent run');
  assert.equal(result.closure.note, note);
  assert.ok(result.closure.at);
  assert.deepEqual(result.verdicts, ['needs_changes']);
  assert.ok(!result.accepted);
  assert.deepEqual(result.artifacts, [body]);
  assert.equal(result.reminders, 0);
  assert.equal(result.foreignTasks, 0);
  await page.reload();
  await board.getByRole('navigation',{name:'筛选任务状态'}).getByRole('button',{name:/^已完成/}).click();
  await board.getByRole('button', { name: /^查看任务 / }).click();
  await management.click();
  await dialog.getByText(note, { exact: true }).first().waitFor();
  assert.equal(await detail.getByRole('button', { name: '重试发送' }).isVisible(), false);
  assert.equal(await detail.getByText('提修改意见', { exact: true }).isVisible(), false);
  await dialog.evaluate(el => Promise.allSettled(el.getAnimations({subtree:true})
    .filter(a => a.effect?.getComputedTiming().endTime < Infinity).map(a => a.finished)));
  await assertFits(dialog, 'Persisted local closure');
  await dialog.screenshot({ path: path.join(output, 'task-closed.png') });
  assert.deepEqual(errors, []);
  console.log('PASS: local closure retains the returned receipt, reply draft, project scope, and note across reload; no Agent run or acceptance. Long text and expanded forms fit 320–1280px and 150% zoom.');
} finally {
  await browser.close();
}
