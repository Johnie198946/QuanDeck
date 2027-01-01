import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {newLibraryNote,openIdeaCanvas} from './fixtures/workspace-ready.mjs';
const origin = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4319';
const output = process.env.QUANDECK_UI_OUTPUT || 'output/product/knowledge-browser';
await mkdir(output, { recursive: true });
await withIsolatedPage({viewport:{width:1440,height:900}}, async page=>{
  page.setDefaultTimeout(11000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  const nav = name => page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name, exact: true });
  const box = () => page.getByRole('textbox', { name: '笔记正文' });
  const waitForAutoSave = () => page.clock.fastForward(30_200);
  async function newNote(title, original) {
    await nav('帮你记').click();
    await newLibraryNote(page);
    await page.getByRole('textbox', { name: '笔记标题' }).fill(title);
    await box().fill(original);
    await waitForAutoSave();
    await page.waitForFunction(({title,original})=>JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes
      .some(note=>note.title===title && note.body.includes(original.split('\n')[0])),{title,original});
  }
  try {
    await page.clock.install();
    await page.goto(origin);
    await nav('帮你记').click();
    await page.locator('.qds-start:not(.compact)').waitFor();
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('quandeck:show-notes', { detail: {
      text: '京都红叶路线，12 月出行。\n预算：3000 元\n参考链接 https://example.org/kyoto', files: [
        new File(['原始文字'], 'source.txt', { type: 'text/plain' }),
      ],
    } })));
    const attachment = box().getByRole('group', { name: '附件预览 · source.txt' });
    await attachment.waitFor();
    await page.getByRole('textbox', { name: '笔记标题' }).fill('京都红叶路线');
    await waitForAutoSave();
    const reference = box().getByRole('link', { name: /example\.org\/kyoto/ });
    assert.equal(await reference.getAttribute('href'), 'https://example.org/kyoto');
    await attachment.getByText('原始文字', { exact: true }).waitFor();
    await newNote('京都红叶路线备选', '另一份京都红叶路线。\n预算：4500 元\n参考链接 https://example.org/kyoto');
    const stats = await page.evaluate(async () => {
      const {localDataSource} = await import('/src/data/repository.ts');
      const projects = await localDataSource.listProjects();
      return { projects: projects.length, tasks: projects.flatMap(item => Object.keys(item.tasks)).length };
    });
    assert.deepEqual(stats, { projects: 0, tasks: 0 });
    await openIdeaCanvas(page);
    await page.getByRole('region', { name: '灵感逻辑', exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: '知识图谱', exact: true }).count(), 0);
    await page.screenshot({ path: path.join(output, 'ideas-canvas.png'), animations: 'disabled' });
    await nav('帮你记').click();
    await page.getByRole('button',{name:'京都红叶路线',exact:true}).click();
    await page.getByRole('textbox', { name: '笔记标题' }).waitFor();
    assert.equal(await page.getByRole('button', { name: '打开本篇图谱', exact: true }).count(), 0);
    const fixture = await page.evaluate(async () => {
      const {localDataSource: api} = await import('/src/data/repository.ts');
      const first = await api.createProject({ name: '地下水治理方案', description: '水文地质资料' });
      const second = await api.createProject({ name: '供水规划', description: '独立项目' });
      return { first: first.projectId, second: second.projectId };
    });
    assert.ok(fixture.first && fixture.second);
    await page.reload();
    await nav('首页').waitFor();
    await page.keyboard.press('Control+k');
    const search = page.getByRole('textbox', { name: '搜索项目、笔记、任务或成果' });
    await search.fill('帮我找地下水治理方案');
    await search.press('Enter');
    await page.getByRole('button', { name: /地下水治理方案.*水文地质资料/ }).waitFor();
    await search.fill('京都红叶路线');
    await search.press('Enter');
    await page.getByRole('list', { name: '查找结果' }).getByRole('button', { name: /京都红叶路线/ }).first().waitFor();
    assert.equal(await page.getByRole('list', { name: '查找结果' }).getByRole('button', { name: /笔记 · 个人笔记/ }).count(), 2);
    await page.screenshot({ path: path.join(output, 'knowledge-search.png'), animations: 'disabled' });
    await page.getByRole('list', { name: '查找结果' }).getByRole('button', { name: /^京都红叶路线 / }).first().click();
    await box().waitFor();
    await page.waitForFunction(() => document.querySelector('.qd-note-title')?.value === '京都红叶路线');
    await page.evaluate(() => {
      window.quandeckDesktop = {
        platform: 'darwin',
        readKnowledge: async () => localStorage.getItem('quandeck.personal-knowledge.v1'),
        compareKnowledge: async (old, data) => {
          if (old !== localStorage.getItem('quandeck.personal-knowledge.v1')) return false;
          localStorage.setItem('quandeck.personal-knowledge.v1', data);
          return true;
        },
        expandKnowledge: async input => {
          window.testReadOnlyNoteInputs ??= [];
          window.testReadOnlyNoteInputs.push(input);
          const additional = input.question.includes('https://example.org/kyoto') ? { sources: [{ url: 'https://example.org/kyoto', title: '京都模拟资料', excerpt: '这段正文带有引用证据。', checkedAt: '2026-11-24T09:00:00.000Z' }] } : {};
          return { answer: input.selection.quote + ' · 测试返回', sourceIds: [input.noteId + '@' + input.revision], ...additional };
        },
      };
    });
    async function ask(readSources) {
      await box().focus();
      await box().evaluate(element => {
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        for (let text = walker.nextNode(); text; text = walker.nextNode()) {
          const offset = text.data.indexOf('京都红叶路线');
          if (offset < 0) continue;
          const range = document.createRange();
          range.setStart(text, offset); range.setEnd(text, offset + '京都红叶路线'.length);
          getSelection().removeAllRanges(); getSelection().addRange(range);
          return;
        }
        throw Error('selected note does not match expected original');
      });
      assert.equal(await box().evaluate(() => getSelection().toString()), '京都红叶路线');
      await page.getByRole('button', { name: '就这段提问' }).click();
      await page.getByRole('textbox', { name: '补充问题' }).fill(readSources?'请参考 https://example.org/kyoto':'具体了解这段');
      await page.getByRole('region',{name:'就这段提问'}).getByRole('button',{name:'发送问题'}).click();
      await page.waitForFunction(n=>JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes
        .find(note=>note.title==='京都红叶路线')?.expansions.length===n,readSources?2:1);
    }
    await ask(false);
    await page.getByText('京都红叶路线 · 测试返回', { exact: true }).waitFor();
    assert.deepEqual(await page.evaluate(() => Object.keys(window.testReadOnlyNoteInputs[0]).sort()), ['cancellable','noteContext','noteId','notePurpose','question','requestId','revision','selection']);
    await ask(true);
    await page.getByText('查阅来源 · 1 条', { exact: true }).click();
    await page.getByRole('link', { name: '京都模拟资料', exact: true }).waitFor();
    const second=await page.evaluate(()=>window.testReadOnlyNoteInputs[1]);
    assert.equal(second.question,'请参考 https://example.org/kyoto');
    assert.equal(second.selection.quote,'京都红叶路线');
    assert.equal(second.publicLinks,undefined);
    await page.screenshot({ path: path.join(output, 'knowledge-note.png'), animations: 'disabled' });
    await page.setViewportSize({ width: 360, height: 820 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.deepEqual(errors, []);
    console.log('Browser knowledge: automatic draft save, attachment, no tasks, direct canvas and removed graph controls, dual-scope search, anchored assistant and optional citation mock and 360 px passed');
  } catch (error) { await page.screenshot({ path: path.join(output, 'knowledge-failed.png') }).catch(() => {}); throw error; }
});
