import assert from 'node:assert/strict';
import { join } from 'node:path';
import { mkdir } from 'node:fs/promises';
import { withIsolatedPage } from './fixtures/isolated-chromium.mjs';
const origin = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const output = process.env.QUANDECK_UI_OUTPUT || 'output/task-focus';
await mkdir(output, { recursive: true });
await withIsolatedPage({ locale: 'zh-CN', reducedMotion: 'reduce' }, async (page) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(12000);
  const button = (name, scope = page) => scope.getByRole('button', { name, exact: typeof name === 'string' });
  const key = async (name, scope) => {
    const b = button(name, scope);
    await b.focus();
    await b.press('Enter');
  };
  const fit = async (el) =>
    assert(
      await el.evaluate((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.x >= -1 && r.right <= innerWidth + 1 && e.scrollWidth <= e.clientWidth + 1;
      }),
      await el.getAttribute('aria-label'),
    );
  const focusIn = async (el) => {
    await el.waitFor();
    await el.evaluate(
      (e) =>
        new Promise((done, fail) => {
          let i = 0;
          function next() {
            if (e.contains(document.activeElement)) return done(true);
            if (i++ > 60) return fail(Error('No focus in ' + e.tagName));
            requestAnimationFrame(next);
          }
          next();
        }),
    );
  };
  const db = () =>
    page.evaluate(async () => {
      const db = JSON.parse(localStorage.getItem('quandeck.projects.v1'));
      return db.projects[db.activeProjectId];
    });
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === origin ? r.continue() : r.abort()));
  await page.goto(origin, { timeout: 65000 });
  const project = '汇报任务的键盘操作',
    title = '整理这周的关键进展';
  await button('新建项目').first().press('Enter');
  await page.getByLabel('项目名称', { exact: true }).fill(project);
  await key('创建项目');
  const summary = page.locator('.qdesk-overview:visible'),
    create = page.getByRole('dialog', { name: '新建任务' }),
    drawer = page.locator('.qps-task-drawer:visible');
  await key('添加第一项任务', summary);
  const field = create.getByLabel('任务名称');
  await focusIn(field);
  await field.fill(title);
  await key('选择笔记', create);
  const picker = page.getByRole('dialog', { name: '选择任务素材' });
  await focusIn(picker);
  await page.keyboard.press('Escape');
  await picker.waitFor({ state: 'hidden' });
  await focusIn(create);
  assert.equal(await field.inputValue(), title);
  await key('创建任务', create);
  await focusIn(drawer);
  assert.equal(Object.keys((await db()).tasks).length, 1);
  assert.equal(Object.keys((await db()).sessions).length, 0);
  assert.equal(await page.getByText('请在桌面版连接 Agent 后使用 AI 精简标题，原文已保留').count(), 0);
  assert.equal(await drawer.getByRole('button', { name: '成果地图' }).count(), 0);
  assert.equal(await drawer.locator('.qd-composer-wrap').count(), 0);
  await key('提交成果', drawer);
  const editor = page.locator('dialog.qd-output-dialog:visible');
  await focusIn(editor);
  assert.equal(await editor.getByRole('checkbox').count(), 0);
  assert.equal(await button('提交并完成任务', editor).count(), 0);
  const body = editor.getByLabel('结果内容');
  await body.fill('候选说明，等待核对。');
  await key('存草稿', editor);
  await editor.waitFor({ state: 'hidden' });
  await focusIn(drawer);
  const state = await db();
  assert.equal(Object.values(state.outputs).filter((o) => o.status === 'draft').length, 1);
  assert(!Object.values(state.tasks)[0].completion);
  assert.equal(Object.keys(state.sessions).length, 0);
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 814 });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await page.screenshot({ path: join(output, 'drawer-' + width + '.png') });
    await fit(button('关闭任务面板', drawer));
    await fit(button('继续成果草稿', drawer));
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  }
  await key('关闭任务面板', drawer);
  await drawer.waitFor({ state: 'hidden' });
  const old = button('打开任务：' + title, summary);
  await old.press('Enter');
  await focusIn(drawer);
  await key('继续成果草稿', drawer);
  await focusIn(editor);
  assert.equal(await body.inputValue(), '候选说明，等待核对。');
  await page.keyboard.press('Escape');
  await editor.waitFor({ state: 'hidden' });
  await focusIn(drawer);
  await page.keyboard.press('Escape');
  await drawer.waitFor({ state: 'hidden' });
  await focusIn(old);
  assert.equal(Object.keys((await db()).sessions).length, 0);
  await page.setViewportSize({ width: 1280, height: 900 });
  await key('查看全部任务', summary);
  const list = page.locator('.qpw[data-mode="tasks"]');
  await list.getByLabel('按任务状态筛选').selectOption({ label: '已完成' });
  await list.getByText('没有符合条件的任务').waitFor();
  await key('新建任务', list);
  await focusIn(field);
  const second = '在空筛选下创建第二项';
  await field.fill(second);
  await key('创建任务', create);
  await focusIn(drawer);
  await drawer.getByRole('heading', { name: second, exact: true }).waitFor();
  await drawer.getByText('补充预期成果与验收要求', { exact: true }).press('Enter');
  await key('编辑验收标准', drawer);
  const criteria = drawer.getByLabel('每行一条验收标准，留空由 AI 判断');
  await focusIn(criteria);
  await criteria.fill('核对项目目标和实际交付内容。');
  await key('保存', drawer.locator('.qbc-criteria-editor'));
  await criteria.waitFor({ state: 'hidden' });
  await key('关闭任务面板', drawer);
  await drawer.waitFor({ state: 'hidden' });
  await key('概览', page.getByRole('navigation', { name: '项目空间页面' }));
  await key('新建任务', summary);
  await focusIn(field);
  await field.fill('从概览创建第三项');
  await key('创建任务', create);
  await focusIn(drawer);
  assert.equal(Object.keys((await db()).tasks).length, 3);
  assert.equal(Object.keys((await db()).sessions).length, 0);
  assert.deepEqual(errors, []);
  console.log(
    'PASS keyboard create, cancel material picker, draft save, no dispatch or completion, reopen draft, filtered creation, edit criteria, return focus and five widths.',
  );
});
