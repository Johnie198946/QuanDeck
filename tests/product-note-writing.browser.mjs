import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

import {withBrowser} from './fixtures/isolated-chromium.mjs';
import {newLibraryNote} from './fixtures/workspace-ready.mjs';
const origin = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4319';
const output = process.env.QUANDECK_UI_OUTPUT || 'output/notes-evidence';
await mkdir(output, { recursive: true });
await withBrowser(async newPage=>{
  const options={viewport:{width:1440,height:900}};
  const page=await newPage(options);
  const context=page.context();
  page.setDefaultTimeout(11000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const nav = name => page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name, exact: true });
  const box = page.getByRole('textbox', { name: '笔记正文' });
  const heading = page.getByRole('textbox', { name: '笔记标题' });
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1') || '{}').notes || []);
  const noteButton = title => page.getByRole('button',{name:title,exact:true});
  async function showLibrary(target=page){
    const back=target.getByRole('main').getByRole('button',{name:'返回笔记库 · 帮你记',exact:true}).first();
    if(await back.isVisible())await back.click();
    const all=target.locator('.qr-ink-main').getByRole('button',{name:'笔记库',exact:true});
    const list=target.getByRole('searchbox',{name:'搜索笔记'});
    await all.or(list).first().waitFor();
    if(!await list.isVisible())await all.click();
    await list.waitFor();
  }
  async function openNote(title,target=page){
    await showLibrary(target);
    await target.getByRole('button',{name:title,exact:true}).click();
    await target.getByRole('textbox',{name:'笔记正文'}).waitFor();
  }
  async function verifyChange(before,after){
    const edits=await page.evaluate(async()=>{
      const {noteChanges}=await import('/src/data/knowledgeNotes.ts');
      const library=JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1'));
      const changes=noteChanges(library.notes.find(note=>note.id==='old-note'));
      const latest=changes.at(-1);
      return changes.filter(item=>item.at===latest.at && item.field==='正文');
    });
    // A single save can contain several edits if some characters are unchanged.
    assert.ok(edits.length);
    let value=before;
    for(const {offset=0,before:removed,after:inserted} of edits){
      assert.equal(value.slice(offset,offset+removed.length),removed);
      value=value.slice(0,offset)+inserted+value.slice(offset+removed.length);
    }
    assert.equal(value,after);
  }

  try {
    await page.addInitScript(() => {
      const key = 'quandeck.personal-knowledge.v1';
      if (localStorage.getItem(key)) return;
      const at = '2026-10-14T07:00:00.000Z';
      localStorage.setItem(key, JSON.stringify({ schema: 1, decisions: [], notes: [
        { id: 'old-note', title: '旧笔记', body: '旧正文', archivedAt: at, createdAt: at, updatedAt: at, revision: 2, attachments: [], expansions: [], history: [{ revision: 1, title: '旧笔记', body: '前一行', at }] },
        { id: 'remote-note', title: '旧图引用', body: '参照图\n\n![示意](https://example.test/sample.png)', createdAt: at, updatedAt: at, revision: 1, attachments: [], expansions: [], history: [] },
      ] }));
    });
    await page.clock.install();
    await page.goto(origin);
    await nav('帮你记').click();
    await openNote('旧笔记');
    assert.equal(await box.textContent(), '旧正文');
    assert.equal(await page.getByRole('button', { name: /归档|笔记选项|^保存$/ }).count(), 0);
    await verifyChange('前一行','旧正文');
    await openNote('旧图引用');
    await box.getByText('外部图片 · 示意', { exact: true }).waitFor();
    await box.focus();
    await box.evaluate(node => {
      const range = document.createRange();
      range.setStart(node.querySelector('p').firstChild, 0);
      range.collapse(true);
      getSelection().removeAllRanges(); getSelection().addRange(range);
    });
    await page.keyboard.insertText('看一下');
    await openNote('旧笔记');
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes.find(note => note.id === 'remote-note')?.body.includes('看一下'));
    assert.match((await saved()).find(note => note.id === 'remote-note').body, /!\[示意\]\(<https:\/\/example\.test\/sample\.png>\)/);

    // Select the body as soon as the new editor is mounted, before the next animation frame.
    await showLibrary();
    await page.evaluate(()=>{
      const observer=new MutationObserver(()=>{
        const field=document.querySelector('.qd-writer-content');
        if(!field)return;
        observer.disconnect();
        field.focus();
      });
      observer.observe(document.querySelector('main'),{childList:true,subtree:true});
    });
    await newLibraryNote(page);
    await page.clock.runFor(50);
    await page.keyboard.insertText('正文第一行');
    assert.equal(await box.textContent(), '正文第一行');
    assert.equal(await heading.inputValue(), '');
    await heading.fill('天文观测装备');
    await box.fill('检查电池和目镜');
    await heading.focus();
    assert.equal(await box.textContent(), '检查电池和目镜');
    await box.focus();
    await page.clock.fastForward(28_500);
    assert.equal((await saved()).some(note => note.title === '天文观测装备'), false);
    await page.clock.fastForward(1_500);
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes.some(note => note.title === '天文观测装备'));
    assert.equal((await saved()).find(note => note.title === '天文观测装备').body, '检查电池和目镜');

    await box.evaluate(node => {
      const range = document.createRange();
      range.selectNodeContents(node);
      getSelection().removeAllRanges();
      getSelection().addRange(range);
    });
    await page.getByRole('button', { name: '加粗', exact: true }).click();
    assert.equal(await box.locator('b,strong').textContent(), '检查电池和目镜');
    await page.getByRole('button', { name: '撤销', exact: true }).click();
    assert.equal(await box.locator('b,strong').count(), 0);
    await page.getByRole('button', { name: '重做', exact: true }).click();
    assert.equal(await box.locator('b,strong').textContent(), '检查电池和目镜');

    await box.evaluate(async node => {
      const range = document.createRange();
      range.selectNodeContents(node);
      range.collapse(false);
      getSelection().removeAllRanges(); getSelection().addRange(range);
      await new Promise(requestAnimationFrame);
      const canvas = document.createElement('canvas');
      canvas.width = 150; canvas.height = 90;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#edf6ff'; ctx.fillRect(0, 0, 150, 90);
      ctx.fillStyle = '#22548a'; ctx.fillText('VIEWFINDER', 15, 30); ctx.strokeRect(12, 40, 126, 30);
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      const transfer = new DataTransfer();
      transfer.items.add(new File([blob], '观测截图.png', { type: 'image/png' }));
      node.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
    });
    await page.waitForFunction(() => document.querySelector('.qd-writer-content img')?.naturalWidth === 150);
    assert.equal(await page.getByRole('region', { name: '附件' }).count(), 0);
    await openNote('旧笔记');
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes.find(note => note.title === '天文观测装备')?.attachments.length === 1);
    await openNote('天文观测装备');
    await page.waitForFunction(() => document.querySelector('.qd-writer-content img')?.naturalWidth === 150);
    assert.equal(await box.locator('b,strong').textContent(), '检查电池和目镜');
    const published = (await saved()).find(note => note.title === '天文观测装备');
    assert.match(published.body, new RegExp('attachment:' + published.attachments[0].id));
    assert.equal(published.history.length, 0);
    await showLibrary();
    const thumbnail = noteButton('天文观测装备').locator('img');
    await thumbnail.waitFor();
    assert.equal(await thumbnail.evaluate(img => img.naturalWidth || img.decode().then(() => img.naturalWidth)), 150);
    assert.equal(await noteButton('旧图引用').locator('img').count(), 0);
    await page.screenshot({ path: path.join(output, 'notes-editor.png'), animations: 'disabled' });
    // The recent list and the full directory use the same local cover.
    await nav('帮你记').click();
    await thumbnail.waitFor();
    assert.equal(await thumbnail.evaluate(async image=>{await image.decode();return image.naturalWidth}),150);
    assert.equal(await noteButton('旧图引用').locator('img').count(),0);
    await openNote('天文观测装备');

    await page.evaluate(() => {
      window.quandeckDesktop = {
        platform: 'darwin',
        readKnowledge: async () => localStorage.getItem('quandeck.personal-knowledge.v1'),
        shareKnowledgeNote: async input => { window.sharedNote = input; return true; },
      };
    });
    await page.getByRole('button', { name: '分享笔记' }).click();
    await page.waitForFunction(() => window.sharedNote);
    const shared = await page.evaluate(() => window.sharedNote);
    assert.equal(shared.noteId, published.id);
    assert.match(shared.text, /检查电池和目镜.*图片/s);
    assert.doesNotMatch(shared.text, /attachment:|blob:/);

    await page.reload();
    await nav('帮你记').click();
    await openNote('天文观测装备');
    await page.waitForFunction(() => document.querySelector('.qd-writer-content img')?.naturalWidth === 150);

    await openNote('旧笔记');
    await box.fill('更新后的文字');
    await nav('首页').click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes.find(note => note.id === 'old-note')?.body === '更新后的文字');
    await nav('帮你记').click();
    await openNote('旧笔记');
    await verifyChange('旧正文','更新后的文字');
    await box.fill('');
    await openNote('天文观测装备');
    await openNote('旧笔记');
    await verifyChange('更新后的文字','');

    await nav('首页').click();
    // On an empty home the quick action is available. Use its own isolated library.
    const blank=await newPage(options);
    await blank.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
    await blank.goto(origin);
    await blank.getByRole('button',{name:'帮你记 新建笔记'}).click();
    const empty=blank.getByRole('textbox',{name:'笔记正文'});
    await blank.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='笔记正文');
    assert.equal(await empty.textContent(),'');
    await blank.keyboard.insertText('首页直接记录');
    assert.equal(await empty.textContent(),'首页直接记录');
    await blank.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'首页',exact:true}).click();
    await blank.waitForFunction(()=>JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes.some(note=>note.body==='首页直接记录'));
    await blank.close();
    await nav('帮你记').click();
    await openNote('旧笔记');

    const second = await context.newPage();
    const other = second.getByRole('textbox', { name: '笔记正文' });
    await second.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    await second.goto(origin);
    await second.getByRole('button', { name: '帮你记', exact: true }).click();
    await openNote('旧笔记',second);
    await other.fill('另一窗口草稿');
    await box.fill('本窗口先保存');
    await nav('首页').click();
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes.find(note => note.id === 'old-note')?.body === '本窗口先保存');
    await second.getByRole('button', { name: '首页', exact: true }).click();
    await second.reload();
    await second.getByRole('button', { name: '帮你记', exact: true }).click();
    await openNote('旧笔记',second);
    assert.equal(await other.textContent(), '另一窗口草稿');
    assert.equal((await saved()).find(note => note.id === 'old-note').body, '本窗口先保存');
    await second.close();
    await nav('帮你记').click();
    await page.setViewportSize({ width: 360, height: 820 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await newLibraryNote(page);
    await heading.fill('小屏插图');
    await page.getByRole('toolbar', { name: '笔记格式' }).getByRole('button', { name: '插入', exact: true }).click();
    const picturePicker = page.waitForEvent('filechooser');
    await page.getByRole('dialog', { name: '插入内容' }).getByRole('button', { name: '图片', exact: true }).click();
    await (await picturePicker).setFiles('public/favicon.png');
    const insertedPicture = box.locator('img[data-note-image][alt="favicon.png"]');
    // The local preview can be replaced while decode() is pending. Verify both
    // the live insertion and a fresh decode from the committed attachment.
    await page.waitForFunction(() => {
      const note = JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes.find(item => item.title === '小屏插图');
      const file = note?.attachments.find(item => item.name === 'favicon.png');
      const image = document.querySelector('.qd-writer-content img[alt="favicon.png"]');
      return file && note.body.includes('(attachment:'+file.id+')') && image?.dataset.noteImage === file.id && image.naturalWidth > 0;
    });
    const width = await insertedPicture.evaluate(image => image.naturalWidth);
    await page.reload();
    await nav('帮你记').click();
    await openNote('小屏插图');
    await page.waitForFunction(() => document.querySelector('.qd-writer-content img[alt="favicon.png"]')?.naturalWidth > 0);
    assert.equal(await insertedPicture.evaluate(async image => { await image.decode(); return image.naturalWidth; }),width);
    assert.deepEqual(errors, []);
    console.log('Note editor: idle save, tab/focus retention, draft navigation, legacy archive access, preservation of external picture reference, rich formatting and undo/redo, inline photo across reload, share payload, exact change log, concurrent draft recovery, narrow layout and Insert > Picture passed');
  } catch (error) {
    await page.screenshot({ path: path.join(output, 'notes-failed.png'), animations: 'disabled' }).catch(() => {});
    throw error;
  }
});
