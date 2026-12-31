import assert from 'node:assert/strict';
import { installNoteBridge } from './note-dispatch-fixture.mjs';

import {withBrowser} from './fixtures/isolated-chromium.mjs';
await withBrowser(async newPage=>{
const url = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const key = 'quandeck.personal-knowledge.v1';
const first = '会场安排：', second = '联系布展人员。', request = '请补充搬运时间';
const title = '会场记录';
const prefix = '| 设备 | 数量 |\n| --- | --- |\n| 音箱 | 待定 |\n\n**会场安排：** 不要发送这段。\n\n---\n\n';
const answer = '**会场安排：** 旧版内容。\n\n**联系布展人员。** 原定上午。';
const old = '**会场安排：**\n\n**\n**\n\n**联系布展人员。** 请补充搬运时间';

async function verify(kind) {
  const page = await newPage({viewport:{width:1560,height:940}});
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',r=>new URL(r.request().url()).origin===(process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173')?r.continue():r.abort());
  await installNoteBridge(page,{projectName:'布展计划'});
  const body = prefix + (kind === 'legacy' ? old : '待补充');
  await page.addInitScript(({body,title,key,answer,offset})=>{
    if (localStorage.getItem(key)) return;
    const at = new Date().toISOString();
    const selection = {offset, before:body.slice(offset-28,offset), quote:body.slice(offset), after:''};
    const expansions = [{id:'reply', at, selection, question:'如何安排布展？', answer, sourceIds:[]}];
    const note = {id:'hall',title,body,revision:1,createdAt:at,updatedAt:at,expansions,attachments:[],history:[]};
    localStorage.setItem(key, JSON.stringify({schema:1,notes:[note],decisions:[]}));
  },{body,title,key,answer,offset:prefix.length});
  const editor = page.getByRole('textbox',{name:'笔记正文'});
  const send = page.getByRole('button',{name:'发送选段到项目'});
  async function open() {
    await page.goto(url);
    await page.getByRole('button',{name:'帮你记',exact:true}).click();
    await page.getByRole('button',{name:title,exact:true}).click();
    await editor.waitFor();
  }
  const select = (from,to=from,mode='range') => editor.evaluate((root,{from,to,mode})=>{
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walk.nextNode()) {
      if (!walk.currentNode.parentElement.closest('[contenteditable=false]')) nodes.push(walk.currentNode);
    }
    const a = nodes.findLast(n=>n.data.includes(from)), b = nodes.findLast(n=>n.data.includes(to));
    const start = a.data.lastIndexOf(from), end = b.data.lastIndexOf(to)+to.length;
    root.focus();
    if (mode === 'caret') getSelection().collapse(b,end);
    else if (mode === 'drag') {
      return [[a,start],[b,end-1]].map(([n,i],k)=>{
        const range = new Range();
        range.setStart(n,i); range.setEnd(n,i+1);
        const box = range.getBoundingClientRect();
        return [k ? box.right-1 : box.left+1, box.top+box.height/2];
      });
    } else getSelection().setBaseAndExtent(a,start,b,end);
  },{from,to,mode});

  await open();
  if (kind !== 'legacy') {
    await page.getByRole('tab',{name:'批注与任务',exact:true}).click();
    await page.locator('.qn-comment-pin[data-comment-id="answer:reply"]').click();
    await page.locator('.qn-work-result').getByText('原文与反馈',{exact:true}).click();
    await page.locator('.qn-work-result').getByRole('button',{name:'全文替换原选段'}).click();
    await editor.getByText(second,{exact:true}).waitFor();
    await select('原定上午。');
    await page.keyboard.insertText(request);
    await select(' 旧版内容。');
    await page.keyboard.press('Backspace');
    await select(first,first,'caret');
    await page.keyboard.press(kind === 'join' ? 'Delete' : 'Enter');
  }

  if (kind === 'join') {
    await select(first,request.slice(0,-1));
    await page.keyboard.press('Shift+ArrowRight');
  } else {
    const [a,b] = await select(first,request,'drag');
    await page.mouse.move(...a); await page.mouse.down();
    await page.mouse.move(...b,{steps:10}); await page.mouse.up();
  }
  await page.locator('.qds-format-pane .qd-writer-bar').waitFor();
  await send.waitFor();
  assert.ok(await page.getByRole('button',{name:'就这段提问'}).isVisible());
  assert.equal(await page.evaluate(()=>getSelection().toString().replace(/\s/gu,'')),first+second+request);
  if (process.env.QUANDECK_UI_OUTPUT) await page.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/selection-'+kind+'.png'});
  await send.click();
  const dialog = page.getByRole('dialog',{name:'发送到项目'});
  await dialog.waitFor();
  const saved = await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).notes[0].body,key);
  if (kind === 'legacy') assert.equal(saved,body,'opening the note does not rewrite old content');
  else assert.doesNotMatch(saved,/\*\*\n\*\*|\*{4}|旧版内容|原定上午/u);
  await dialog.getByRole('button',{name:'发送任务',exact:true}).click();
  await page.locator('.qd-note-send-receipt').waitFor();
  const {calls,input} = await page.evaluate(async ()=>{
    const snapshot = await window.noteDispatchStore.load();
    return {calls:window.noteDispatchCalls,input:Object.values(snapshot.tasks)[0].inputs[0]};
  });
  assert.equal(calls.length,1);
  // The project ledger retains the exact Markdown reference independently of
  // the task message, which should contain the edited visible paragraphs.
  const anchor = input.noteSource.selection;
  assert.equal(anchor.offset,saved.lastIndexOf(first),'the repeated heading must point to the edited occurrence');
  assert.equal(anchor.quote,saved.slice(anchor.offset));
  const prompt = calls[0].prompt;
  assert.equal(input.text.split('\n').slice(1).join('\n'), first+(kind === 'join' ? '' : '\n\n')+second+' '+request);
  assert.ok(prompt.includes(input.text));
  assert.doesNotMatch(prompt,/不要发送这段|旧版内容|原定上午/u);
  await open();
  const back = await editor.evaluate(async (root,{anchor,saved})=>{
    const {resolveNoteRange}=await import('/src/components/knowledge/noteSelectionRange.ts');
    const range = resolveNoteRange(root,document.querySelector('[data-note-source]'),saved,anchor);
    return range?.toString().replace(/\s/gu,'');
  },{anchor,saved});
  assert.equal(back,first+second+request);
  assert.deepEqual(errors,[]);
  await page.context().close();
  console.log('PASS',kind,'selection, isolated dispatch and source after reopen');
}

  for (const kind of ['enter','join','legacy']) await verify(kind);
});
