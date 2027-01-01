/** Returned tasks stay in their original project when opened from notes or the home board. */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { withIsolatedPage } from './fixtures/isolated-chromium.mjs';
const url = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const out = process.env.QUANDECK_UI_OUTPUT || 'output/project-review-links';
await mkdir(out, { recursive: true });
await withIsolatedPage({ locale: 'zh-CN', viewport: { width: 1280, height: 800 } }, async (page) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.route('**/*', (r) => (new URL(r.request().url()).origin === url ? r.continue() : r.abort()));
  const goal = '确认试点机位本周验收结果';
  const name = '设备验收周报';
  const note = '确认现场签字记录后，请补充复测安排。';
  const body = '本周共验收 12 台，其中 10 台已签字。';
  await page.goto(url, { waitUntil: 'networkidle', timeout: 50000 });
  const ids = await page.evaluate(
    async ({ goal, name, note, body }) => {
      const { localDataSource: api } = await import('/src/data/repository.ts');
      const { noteTaskKey } = await import('/src/data/noteTaskSource.ts');
      const ok = (r) => {
        if (!r.ok) throw Error(r.message);
        return r;
      };
      if (window.quandeckDesktop || (await api.listProjects()).length) throw Error('Empty test profile required');
      const at = new Date().toISOString(),
        noteId = 'shift',
        todoId = 'pilot',
        title = '检查日志';
      localStorage.setItem(
        'quandeck.personal-knowledge.v1',
        JSON.stringify({
          schema: 1,
          decisions: [],
          notes: [
            {
              id: noteId,
              title,
              body: goal,
              revision: 1,
              createdAt: at,
              updatedAt: at,
              attachments: [],
              history: [],
              expansions: [],
              todos: [{ id: todoId, lineIndex: 0, text: goal, dueAt: at, createdAt: at }],
            },
          ],
        }),
      );
      const projectId = ok(await api.createProject({ name })).projectId;
      const taskId = ok(
        await api.createTaskWithAttachments(
          goal,
          [],
          projectId,
          {
            key: noteTaskKey(noteId, 0, goal),
            title,
            noteSource: { noteId, todoId, lineIndex: 0 },
            sourceDueAt: at,
            organization: { expectedRevision: 0, name: '本周', personal: true },
          },
          'manual',
          { background: goal, criteria: ['写出所有签字情况'], deliverable: '本周进展', plan: '对照检查日志' },
        ),
      ).taskId;
      ok(
        await api.saveTaskOutput({
          taskId,
          projectId,
          title: '进度小结',
          body,
          status: 'published',
          requireIdle: true,
        }),
      );
      const ledger = (await api.getProjectSnapshot(projectId)).collaboration,
        unit = ledger.tasks[taskId];
      const spec = ledger.specs.find((s) => s.key === taskId && s.revision === unit.specRevision);
      ok(
        await api.collaborate({
          type: 'review',
          projectId,
          taskId,
          expectedVersion: unit.version,
          idempotencyKey: 'feedback-' + taskId,
          payload: {
            verdict: 'needs_changes',
            note,
            submissionId: unit.latestSubmissionId,
            checks: spec.criteria.map(() => false),
          },
        }),
      );
      const other = ok(await api.createProject({ name: '另一项目' })).projectId;
      ok(await api.switchProject(other));
      return { projectId, taskId, other };
    },
    { goal, name, note, body },
  );
  const button = (region, label) => region.getByRole('button', { name: label, exact: typeof label === 'string' });
  const nav = page.getByRole('navigation', { name: '主导航' });
  const drawer = page.locator('dialog.qps-task-drawer[open]');
  const action = button(drawer, '修改成果');
  const active = () =>
    page.evaluate(() => JSON.parse(localStorage.getItem('quandeck.projects.v1')).activeProjectId);
  await page.reload({ waitUntil: 'networkidle', timeout: 50000 });
  await button(nav, '首页').click();
  const board = page.getByRole('region', { name: '任务管理', exact: true });
  await button(board, '查看任务 ' + goal).click();
  await drawer.waitFor();
  await drawer.getByRole('region', { name: '修改意见' }).getByText(note).waitFor();
  await drawer.getByRole('tab', { name: '目标与验收', selected: true }).waitFor();
  assert.equal(await active(), ids.other);
  const resume = button(drawer, '切换到原项目改稿');
  await resume.waitFor();
  assert.equal(await action.count(), 0);
  assert.equal(await drawer.getByRole('status', { name: '任务遇阻提示' }).count(), 0);
  await page.screenshot({ path: join(out, 'home.png') });
  await button(drawer, '关闭任务面板').click();
  await button(nav, '帮你记').click();
  await page.locator('.qr-library-link[data-library-id="shift"]').click();
  await button(page, '查看任务 · ' + goal).click();
  const result = page.getByRole('region', { name: '任务结果' });
  await result.getByText(body, { exact: true }).waitFor();
  const opened = page.locator('[data-work-current="true"]').filter({ has: result });
  await button(opened, '查看任务详情').click();
  await drawer.getByRole('region', { name: '修改意见' }).getByText(note).waitFor();
  await drawer.getByRole('tab', { name: '目标与验收', selected: true }).waitFor();
  assert.equal(await active(), ids.other);
  await resume.waitFor();
  assert.equal(await action.count(), 0);
  await page.screenshot({ path: join(out, 'note.png') });
  await resume.press('Enter');
  const editor = page.locator('dialog.qd-output-dialog:visible');
  const text = editor.getByLabel('结果内容');
  await editor.waitFor();
  assert.equal(await text.inputValue(), body);
  assert.equal(await active(), ids.projectId);
  await page.screenshot({ path: join(out, 'edit.png') });
  const revised = body + '另外两台周五上午 10 点复测。';
  await text.fill(revised);
  await button(editor, '存草稿').click();
  await editor.waitFor({ state: 'hidden' });
  await button(drawer, '关闭任务面板').click();
  await page.reload({ waitUntil: 'networkidle', timeout: 50000 });
  await button(nav, '首页').click();
  await button(board, '查看任务 ' + goal).click();
  await button(drawer, '继续成果草稿').click();
  assert.equal(await text.inputValue(), revised);
  await button(editor, '关闭成果编辑').click();
  await editor.waitFor({ state: 'hidden' });
  const audit = await page.evaluate(({ projectId, other }) => {
    const { projects } = JSON.parse(localStorage.getItem('quandeck.projects.v1'));
    const p = projects[projectId],
      q = projects[other];
    return {
      original: Object.values(p.outputs).find((o) => o.status === 'published').body,
      drafts: Object.values(p.outputs)
        .filter((o) => o.status === 'draft')
        .map((o) => o.body),
      versions: p.collaboration.artifacts.length,
      reviews: p.collaboration.reviews.length,
      otherOutputs: Object.values(q.outputs || {}).length,
      otherTasks: Object.values(q.tasks).length,
      sessions: Object.keys(p.sessions).length + Object.keys(q.sessions).length,
    };
  }, ids);
  assert.deepEqual(audit, {
    original: body,
    drafts: [revised],
    versions: 1,
    reviews: 1,
    otherOutputs: 0,
    otherTasks: 0,
    sessions: 0,
  });
  console.log(
    'PASS home, notes, no implicit switch, explicit task-scoped revision, draft restore and project isolation',
  );
  assert.deepEqual(errors, []);
});
