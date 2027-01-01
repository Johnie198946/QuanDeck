import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import {withBrowser} from './fixtures/isolated-chromium.mjs';
const origin = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4392';
await withBrowser(async newPage=>{
  const page = await newPage({ viewport: { width: 1260, height: 800 } });
  const errors = [];
  page.setDefaultTimeout(5000);
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    const at = '2026-11-26T03:00:00.000Z';
    const body = '核对活动场地\n\n准备观众提问\n\n与讲者确认时间';
    localStorage.setItem('quandeck.personal-knowledge.v1', JSON.stringify({ schema: 1, decisions: [], notes: [{
      id: 'quiet-sample', title: '展览准备', body, createdAt: at, updatedAt: at, revision: 1, attachments: [], history: [], expansions: [],
      todos: [{ id: 'todo-1', text:'核对活动场地', lineIndex: 0, createdAt: at, dueAt: at }],
    }]}));
  });
  await page.goto(origin);
  await page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name:'帮你记', exact:true }).click();
  await page.getByRole('button',{name:'展览准备',exact:true}).click();
  const editor = page.getByRole('textbox', { name: '笔记正文' });
  const add = page.getByRole('button', { name: /^to do · 设为待办/ });
  const send = page.getByRole('button', { name: '发送选段到项目' });
  const line = editor.getByText('准备观众提问', { exact: true });
  const existing = page.getByRole('checkbox', { name: /完成待办.*核对活动场地/ });

  async function selectLine(locator) {
    await locator.evaluate(node=>{
      const editor=node.closest('[contenteditable="true"]');
      editor.focus({preventScroll:true});
      const range=document.createRange();range.selectNodeContents(node);
      getSelection().removeAllRanges();getSelection().addRange(range);
    });
    await send.waitFor();
    await add.waitFor();
    assert.equal(await page.getByRole('group',{name:'选段操作'}).count(),1);
  }
  async function hidden() {
    assert.equal(await page.locator('.qd-note-transient-tools').count(),0);
    assert.equal(await send.count(), 0);
    assert.equal(await add.count(), 0);
    assert(await existing.isVisible(), 'existing todo remains usable while editing');
    assert(await page.locator('.qd-note-time').first().isVisible());
  }
  await line.hover();
  const box = await line.boundingBox();
  for (let i = 0; i < 8; i++) {
    await page.mouse.move(box.x + 8 + i * 4, box.y + box.height / 2);
    await page.waitForTimeout(140);
    await hidden();
  }
  await page.waitForTimeout(1050);
  await hidden();
  await page.mouse.move(4, 4);
  await page.waitForTimeout(1000);
  await hidden();

  async function caret(offset) {
    await editor.evaluate((root, offset) => {
      const node = root.lastElementChild.firstChild;
      root.focus();
      const range = new Range();
      range.setStart(node, offset === -1 ? node.length : offset);
      range.collapse(true);
      getSelection().removeAllRanges(); getSelection().addRange(range);
    }, offset);
  }
  await caret(2);
  await page.waitForTimeout(1050);
  await hidden();
  await caret(-1);
  await page.waitForTimeout(1050);
  await hidden();
  for (const text of ['和', '地', '点']) {
    await page.keyboard.insertText(text);
    await page.waitForTimeout(210);
    await hidden();
  }
  // The platform may spend several seconds composing a single Chinese character.
  await editor.dispatchEvent('compositionstart');
  await editor.dispatchEvent('compositionupdate', {data:'qu'});
  await page.waitForTimeout(1050);
  await hidden();
  await editor.dispatchEvent('compositionend', {data:'确'});
  await hidden();
  await selectLine(editor.getByText('与讲者确认时间和地点',{exact:true}));
  await send.focus();
  for(let i=0;i<5 && !await add.evaluate(button=>button===document.activeElement);i++) await page.keyboard.press('Tab');
  assert(await add.evaluate(button=>button===document.activeElement),'keyboard reaches selected line actions');
  await page.keyboard.press('Enter');
  await page.getByRole('checkbox', { name: /完成待办.*与讲者确认时间和地点/ }).waitFor();
  assert.equal(await page.locator('button[data-todo-id]').count(), 2);
  await selectLine(line);
  const target = await send.boundingBox();
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, {steps: 15});
  await page.mouse.down();
  await page.mouse.up();
  await page.getByRole('dialog', {name:'发送到项目'}).waitFor();
  await page.keyboard.press('Escape');
  await page.getByRole('dialog',{name:'发送到项目'}).waitFor({state:'hidden'});
  const measurements = [];
  const samples = [
    { name: '普通正文', width: 1260, zoom: 1, text: '傍晚到东门集合' },
    { name: '小窗口', width: 320, zoom: 1, text:'下周五参观展馆' },
    { name: '窄屏换行', width: 390, zoom: 1, text: '京都和大阪的行程需要一起安排，先确定车站与住宿，再确认集合时间。'.repeat(3) },
    { name: '放大正文', width: 1260, zoom: 1.25, text: '周六下午去看新展览' },
  ];
  for (const { name, width, zoom, text } of samples) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(zoom => { document.documentElement.style.zoom = String(zoom); }, zoom);
    await editor.fill(text);
    // Select text inside the paragraph. Selecting the editor also returns a full-width block rectangle.
    await selectLine(editor.locator('p').first());
    assert.equal(await page.evaluate(()=>getSelection().toString()),text);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const geometry=await editor.evaluate(el=>{
      const selection=getSelection().getRangeAt(0);
      const area=el.getBoundingClientRect();
      const lines=[...selection.getClientRects()].filter(line=>line.width && line.height), tools=document.querySelector('.qd-passage-actions').getBoundingClientRect();
      const bar=document.querySelector('.qds-format-pane .qd-writer-bar').getBoundingClientRect();
      const clear=box=>lines.every(quote=>box.bottom<=quote.top+1||box.top>=quote.bottom-1||box.right<=quote.left||box.left>=quote.right);
      return {rows:lines.length,clear:!!lines.length&&clear(tools)&&clear(bar),
        left:Math.min(tools.left-area.left,bar.left),right:Math.min(area.right-tools.right,innerWidth-bar.right),
        overlap:Math.min(Math.min(tools.bottom,bar.bottom)-Math.max(tools.top,bar.top),Math.min(tools.right,bar.right)-Math.max(tools.left,bar.left))};
    });
    assert(geometry.clear && geometry.overlap<=1,name+' 保留原文与按钮 '+JSON.stringify(geometry));
    assert(geometry.left>=-1 && geometry.right>=-1,name+' 操作不应超出编辑器 '+JSON.stringify(geometry));
    if (width === 390) assert(geometry.rows > 1);
    measurements.push({ name, ...geometry });
    if (name === '普通正文' && process.env.QUANDECK_UI_OUTPUT) {
      await mkdir(process.env.QUANDECK_UI_OUTPUT, {recursive:true});
      await page.locator('.qd-writer-sheet').screenshot({path:path.join(process.env.QUANDECK_UI_OUTPUT, 'line-action-spacing.png')});
    }
  }
  if (process.env.QUANDECK_UI_OUTPUT) {
    await writeFile(path.join(process.env.QUANDECK_UI_OUTPUT, 'line-action-spacing.json'), JSON.stringify(measurements,null,2)+'\n');
  }
  console.log(measurements);
  assert.deepEqual(errors, []);
  console.log('Passed unobtrusive editing, explicit selection, keyboard to-do, dispatch and non-overlapping tools.');
});
