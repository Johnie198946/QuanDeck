/** Exercise returned work on a busy overview without changing the original versions or the next-step count. */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import { withIsolatedPage } from './fixtures/isolated-chromium.mjs';
const url = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const out = process.env.QUANDECK_UI_OUTPUT || 'output/project-review-journey';
await mkdir(out, { recursive: true });
await withIsolatedPage(
  { locale: 'zh-CN', reducedMotion: 'reduce', viewport: { width: 1440, height: 930 } },
  async (page) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.setDefaultTimeout(14000);
    await page.route('**/*', (r) => (new URL(r.request().url()).origin === url ? r.continue() : r.abort()));
    const name = '巡检工作周报';
    const first = '逐项核对本周设备清单';
    const latest = '确认 2 号机位检查记录';
    const pending = '整理试点进展和复测安排';
    const feedback =
      '复测日期需要明确。\n' +
      '请把现场记录中已经签字和等待复测的设备分开列出。'.repeat(9) +
      '\n请保留上次测试的签字时间。';
    await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 });
    const ids = await page.evaluate(
      async ({ name, first, latest, pending, feedback }) => {
        const { localDataSource: api } = await import('/src/data/repository.ts');
        if (window.quandeckDesktop || (await api.listProjects()).length)
          throw Error('Empty browser profile required');
        const ok = (r) => {
          if (!r.ok) throw Error(r.message);
          return r;
        };
        const projectId = ok(await api.createProject({ name })).projectId;
        const source = () => api.getProjectSnapshot(projectId);
        async function task(title) {
          return ok(
            await api.createTaskWithAttachments(title, [], projectId, undefined, 'manual', {
              background: title,
              criteria: ['逐个列出签字时间和待复测日期'],
              deliverable: '设备检查表',
              plan: '核对原始记录',
            }),
          ).taskId;
        }
        async function submit(taskId, title) {
          ok(
            await api.saveTaskOutput({
              taskId,
              projectId,
              title,
              body: '工作记录 · ' + title,
              status: 'published',
              requireIdle: true,
            }),
          );
        }
        async function review(taskId, note, verdict = 'accepted') {
          const ledger = (await source()).collaboration,
            unit = ledger.tasks[taskId];
          const spec = ledger.specs.find((s) => s.key === taskId && s.revision === unit.specRevision);
          ok(
            await api.collaborate({
              type: 'review',
              projectId,
              taskId,
              expectedVersion: unit.version,
              idempotencyKey: 'review-' + taskId,
              payload: {
                verdict,
                note,
                submissionId: unit.latestSubmissionId,
                checks: spec.criteria.map(() => verdict === 'accepted'),
              },
            }),
          );
        }
        const a = await task(first),
          b = await task(latest),
          c = await task(pending);
        await submit(b, '机位记录');
        await submit(a, '签字清单');
        await review(a, '签字记录齐全。');
        await review(b, '机位与清单一致。');
        await submit(c, '试点周报');
        await review(c, feedback, 'needs_changes');
        for (let i = 0; i < 5; i++) await task('补充第 ' + (i + 1) + ' 项台账');
        return { projectId, a, b, c };
      },
      { name, first, latest, pending, feedback },
    );
    const overview = page.locator('.qdesk-overview:visible');
    const drawer = page.locator('dialog.qps-task-drawer[open]');
    const button = (scope, label) => scope.getByRole('button', { name: label, exact: typeof label === 'string' });
    const entry = button(overview, '打开任务：' + pending);
    const approvals = overview.getByRole('group', { name: '最近验收', exact: true });
    const approved = (title) => button(approvals, '打开原任务：' + title + '，v1 已验收');
    const initial = async () => {
      await page.reload({ waitUntil: 'networkidle', timeout: 60000 });
      await button(page, '帮你管').click();
      if (!(await overview.isVisible()))
        await button(page, '打开项目：' + name)
          .first()
          .click();
      await entry.waitFor();
      assert.equal(await overview.locator('.qdesk-next').count(), 4);
      assert.match(await overview.locator('.qdesk-next').first().innerText(), /已退回 · 待修改/);
      await approved(latest).waitFor();
      assert.equal(await approved(first).count(), 0);
      assert.equal(await button(overview, '打开任务：' + latest).count(), 0);
    };
    const fit = async (region) => assert(await region.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
    const focus = async (element) =>
      element.evaluate(
        (el) =>
          new Promise((done, reject) => {
            let frames = 0;
            function check() {
              if (document.activeElement === el) return done(true);
              if (++frames > 60) return reject(Error('Lost focus on ' + el.textContent));
              requestAnimationFrame(check);
            }
            check();
          }),
      );
    await initial();
    await entry.click();
    const notice = drawer.getByRole('region', { name: '修改意见', exact: true });
    await drawer.getByRole('tab', { name: '目标与验收', selected: true }).waitFor();
    const toggle = notice.locator('summary');
    assert.match(await toggle.innerText(), /展开全文/);
    await toggle.press('Enter');
    assert.equal(await toggle.innerText(), '收起全文');
    assert.equal(await notice.locator('p').innerText(), feedback);
    for (const width of [1440, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 840 });
      await fit(drawer);
      await fit(notice);
      await fit(drawer.getByRole('tabpanel'));
      await drawer.screenshot({ path: join(out, 'feedback-' + width + '.png') });
    }
    await toggle.press('Enter');
    assert.match(await toggle.innerText(), /展开全文/);
    assert.equal(await notice.locator('p').isVisible(), false);
    await page.keyboard.press('Escape');
    await drawer.waitFor({ state: 'hidden' });
    await focus(entry);
    const expand = button(approvals, '另有 1 项已验收任务');
    await expand.press('Enter');
    await approved(first).scrollIntoViewIfNeeded();
    await fit(approvals);
    await fit(approved(first));
    await fit(approved(latest));
    await page.screenshot({ path: join(out, 'approved-narrow.png') });
    for (const [title, note] of [
      [first, '签字记录齐全。'],
      [latest, '机位与清单一致。'],
    ]) {
      const link = approved(title);
      await link.press('Enter');
      await drawer.getByRole('heading', { name: title, exact: true }).waitFor();
      await drawer.getByRole('region', { name: '已验收', exact: true }).getByText(note, { exact: true }).waitFor();
      assert.equal(await button(drawer, '修改成果').count(), 0);
      await page.keyboard.press('Escape');
      await drawer.waitFor({ state: 'hidden' });
      await focus(link);
    }
    await button(approvals, '收起').click();
    await page.setViewportSize({ width: 1280, height: 800 });
    await initial();
    for (const link of [approved(latest), entry]) {
      const box = await link.boundingBox();
      assert(box && box.y >= 0 && box.y + box.height <= 800, '验收入口和首项待修改任务应同时可见');
    }
    await page.screenshot({ path: join(out, 'overview.png') });
    const facts = await page.evaluate(async (id) => {
      const { localDataSource: api } = await import('/src/data/repository.ts');
      const snapshot = await api.getProjectSnapshot(id);
      return [
        Object.keys(snapshot.tasks).length,
        Object.keys(snapshot.sessions).length,
        snapshot.collaboration.submissions.length,
        snapshot.collaboration.reviews.length,
      ];
    }, ids.projectId);
    assert.deepEqual(facts, [8, 0, 3, 3]);
    assert.deepEqual(errors, []);
    console.log(
      'PASS eight tasks, reverse acceptance order, long feedback, keyboard, narrow views, exact tasks, reload and no side effects',
    );
  },
);
