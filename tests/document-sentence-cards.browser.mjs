import assert from 'node:assert/strict';
import {recordDirectly} from './fixtures/existing-conversation.mjs';

import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const origin = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4389';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
await withIsolatedPage({viewport:{width:1172,height:765},locale:'zh-CN',serviceWorkers:'block'},async page=>{
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  page.setDefaultTimeout(7000);
  const error = [];
  page.on('pageerror', (e) => error.push(e.message));
  const button = (name, root = page) => root.getByRole('button', { name, exact: true });
  const writer = page.locator('.qd-writer-content');
  const maker = page.locator('dialog.qsentence-maker[open]');
  const modalSource = maker.getByRole('textbox');
  const submit = () => maker.locator('.qsentence-submit').click();
  const document = page.locator('.qds-doc');
  const note = '沿雪线慢行 · 资料整理';
  const headings = ['旅途灵感', '从车窗看雪', '交通备忘', '清晨拍摄', '返程备选', '预留时间'];
  const todo = '待办：核对车次；准备手套；检查电池';
  const metric = '单笔开户用时从 18 分钟降至 11 分钟，样本 40 笔';
  const select = async (root, text) => {
    const el = root.getByText(text, { exact: true });
    await el.scrollIntoViewIfNeeded();
    await el.evaluate((node) => {
      if (node.isContentEditable) node.closest('[contenteditable=true]').focus({ preventScroll: true });
      const selection = window.getSelection(),
        range = node.ownerDocument.createRange();
      range.selectNodeContents(node);
      selection.removeAllRanges();
      selection.addRange(range);
      node.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
  };
  const reopen = async () => {
    await button('首页').click();
    await button('帮你记').click();
    await button(note).click();
  };

  await page.goto(origin);
  await button('帮你记').first().click({timeout:45000});
  await page
    .locator('.qds-start:not(.compact)').getByLabel('写下想法')
    .fill([note, ...headings, todo, metric, '文末'].join('\n\n'));
  await recordDirectly(page.locator('.qds-start:not(.compact)'));
  await button('排版与插入').click();
  await button('更多排版').click();
  await writer.waitFor();
  const bar = page.locator('.qd-writer-bar');
  const list = page.locator('.qdh-menu:popover-open');
  for (const [i, h] of headings.entries()) {
    await select(writer, h);
    await button('段落样式', bar).click();
    await list.waitFor();
    assert.equal(await list.locator('[data-style^=h]').count(), 6);
    if (i % 2 === 0) await page.keyboard.press(String(i + 1));
    else await list.locator('[data-style=h' + (i + 1) + ']').click();
    await writer
      .locator('h' + (i + 1))
      .filter({ hasText: h })
      .waitFor();
  }
  await select(writer, todo);
  await button('一句话成卡', bar).click();
  assert.equal(await modalSource.inputValue(), todo);
  await button('换版式', maker).click();
  let count = 0;
  for (const group of ['旅行', '研究报告', '工作汇报', '基础']) {
    await button(group, maker).click();
    count += (await maker.locator('.qsentence-layouts button').count()) - 1;
  }
  assert.equal(count, 23);
  await button('返回预览', maker).click();
  await submit();
  await button('准备手套', writer).click();
  await writer.getByText('1 / 3', { exact: true }).waitFor();
  await reopen();
  await button('排版与插入').click();
  await button('更多排版').click();
  assert.equal(await button('准备手套', writer).getAttribute('aria-pressed'), 'true');
  assert.deepEqual(await writer.locator('h1,h2,h3,h4,h5,h6').allInnerTexts(), headings);
  await button('编辑待办清单卡片', writer).click();
  await modalSource.fill('待办：准备手套；买便当；检查电池；核对车次');
  await submit();
  await writer.getByText('1 / 4', { exact: true }).waitFor();
  assert.equal(await button('准备手套', writer).getAttribute('aria-pressed'), 'true');
  assert.equal(await button('买便当', writer).getAttribute('aria-pressed'), 'false');
  await button('完成',page.locator('.qds-format-pane')).click();
  await writer.waitFor({state:'hidden'});
  // The document toolbar and plain text editor are now in the travel
  // workspace. Use the saved text and edited card as a completed guide.
  await button('首页').click();
  await page.evaluate(async title=>{
    const {readKnowledge}=await import('/src/data/knowledgeStore.ts');
    const {editStudio}=await import('/src/data/studioStore.ts');
    const saved=(await readKnowledge()).notes.find(n=>n.title===title);
    await editStudio(saved.id,({title,body},studio)=>{
      studio.kind='travel';
      studio.generated={title,body};
    });
  },note);
  await page.reload();
  await button('帮你记').click();
  await button(note).click();
  await document.locator('.qsentence-card').waitFor();
  await select(document, metric);
  const shelf = page.locator('.qds-shelf');
  await button('一句话成卡', shelf).click();
  assert.equal(await modalSource.inputValue(), metric);
  assert.match(await maker.locator('.qsentence-delta').innerText(), /减少 7 分钟\s*约 38.9%/);
  await button('保留原文', maker).click();
  await submit();
  await document.locator('[data-template=measure]').waitFor();
  assert.equal(await document.getByText(metric, { exact: true }).count(), 1);
  await button('撤销正文修改').click();
  await document.locator('[data-template=measure]').waitFor({ state: 'hidden' });
  await button('段落样式', shelf).click();
  await list.locator('[data-style=h6]').click();
  await page.getByLabel('新标题', { exact: true }).fill('新的小节');
  await button('添加标题').click();
  await document.locator('h6').filter({ hasText: '新的小节' }).waitFor();
  await shelf.locator('.qds-edit-text').click();
  const editor = page.locator('dialog.qds-writing[open]');
  await editor.waitFor();
  assert.equal(await editor.locator('textarea').count(), 2);
  for (const input of await editor.locator('textarea').all())
    assert.doesNotMatch(await input.inputValue(), /quandeck|"checks"/);
  // With a card in the middle, the last field must retain its intrinsic height.
  const readingPane = editor.locator('.qdh-edit-body');
  const checkFields = async () => {
    await page.waitForFunction(() => {
      const fields = [...window.document.querySelectorAll('.qdh-edit-body textarea')];
      return fields.length > 0 && fields.every(t => t.clientHeight + 1 >= t.scrollHeight);
    });
    assert.equal(await readingPane.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
  };
  await checkFields();
  const tail = editor.locator('textarea').last();
  const savedTail = await tail.inputValue();
  await tail.fill(savedTail + '\n\n' + '长文的卡片后面也可以接着写。'.repeat(180));
  await checkFields();
  await page.setViewportSize({ width: 822, height: 640 });
  await checkFields();
  assert.equal(await readingPane.evaluate(el => el.scrollHeight > el.clientHeight), true);
  await tail.fill(savedTail);
  await page.setViewportSize({ width: 1172, height: 765 });
  await button('预览', editor).click();
  await editor.locator('h6').filter({ hasText: '新的小节' }).waitFor();
  await page.keyboard.press('Escape');
  await editor.waitFor({ state: 'hidden' });
  await reopen();
  await document.locator('h6').filter({ hasText: '新的小节' }).waitFor();
  assert.equal(await button('准备手套', document).getAttribute('aria-pressed'), 'true');
  assert.deepEqual(error, []);
  console.log(
    'PASS · Document headings, keyboard, all 23 layouts, insertion, undo, plain text editor, reload and task checks.',
  );
});
