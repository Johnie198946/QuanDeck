import assert from 'node:assert/strict';

const { chromium } = await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173');
  const nav = page.getByRole('navigation', { name: '主导航' });
  await nav.waitFor();
  const noteTitle = '目录回归笔记';
  const projectName = '目录回归项目';
  await page.evaluate(async ({ noteTitle, projectName }) => {
    const { localDataSource } = await import('/src/data/repository.ts');
    const { mutateKnowledge } = await import('/src/data/knowledgeStore.ts');
    const project = await localDataSource.createProject({ name: projectName, description: '目录摘要' });
    if (!project.ok) throw Error(project.message);
    const at = new Date().toISOString();
    await mutateKnowledge(library => library.notes.push({
      id: 'directory-contract', title: noteTitle, body: '笔记正文摘要', createdAt: at, updatedAt: at,
      attachments: [], history: [], expansions: [], revision: 1
    }));
  }, { noteTitle, projectName });
  await page.reload();

  const newTask = page.getByRole('button', { name: '新建任务', exact: true });
  await newTask.click();
  const form = page.getByRole('dialog', { name: '新建任务' });
  await form.waitFor();
  assert.equal(await form.locator('select').evaluate(el => el === document.activeElement), true);
  await page.keyboard.press('Escape');
  await form.waitFor({ state: 'hidden' });
  assert.equal(await newTask.evaluate(el => el === document.activeElement), true);

  await nav.getByRole('button', { name: '帮你记', exact: true }).click();
  const note = page.getByRole('button', { name: noteTitle, exact: true });
  await note.waitFor();
  assert.equal(await note.locator('.qdir-summary').innerText(), '笔记正文摘要');
  assert.equal(await note.locator('.qdir-picture').count(), 1);
  assert.equal(await note.locator('button').count(), 0);
  const remove = page.getByRole('button', { name: '删除笔记「' + noteTitle + '」' });
  await remove.focus();
  await remove.press('Enter');
  const confirm = page.getByRole('dialog').filter({ has: page.getByRole('button', { name: '取消', exact: true }) });
  await confirm.waitFor();
  assert.equal(await confirm.getByRole('button', { name: '取消', exact: true }).evaluate(el => el === document.activeElement), true);
  await page.mouse.click(2, 2);
  await confirm.waitFor({ state: 'hidden' });
  assert.equal(await remove.evaluate(el => el === document.activeElement), true);

  await nav.getByRole('button', { name: '项目管理', exact: true }).click();
  const project = page.getByRole('button', { name: '打开项目：' + projectName });
  await project.waitFor();
  assert.match(await project.getAttribute('title'),/目录摘要/);
  assert.equal(await project.locator('.qdesk-folder,.qdesk-thumb').count(), 1);
  assert.equal(await project.locator('button').count(), 0);
  const menu=page.getByRole('button',{name:'更多操作：'+projectName});
  await menu.click();
  const pin = page.getByRole('button', { name: '固定项目', exact: true });
  await pin.click();
  await menu.click();
  assert.equal(await page.getByRole('button', { name: '取消固定' }).getAttribute('aria-pressed'), 'true');
  await page.keyboard.press('Escape');
  await project.focus();
  await project.press('Enter');
  await project.waitFor({ state: 'hidden' });
  assert.deepEqual(errors, []);
  console.log('PASS distinct project and note entries, independent card actions, dialog dismissal, destructive-action focus and focus restoration.');
} finally {
  await browser.close();
}
