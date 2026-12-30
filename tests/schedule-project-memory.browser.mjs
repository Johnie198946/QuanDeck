import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {openWorkspace} from './fixtures/workspace-ready.mjs';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';

const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
const out=process.env.QUANDECK_UI_OUTPUT||'output/schedule-project-memory';
await mkdir(out,{recursive:true});
await withIsolatedPage({timezoneId:'Asia/Shanghai',locale:'zh-CN',viewport:{width:1440,height:875}},async page=>{
  const errors=[];
  page.on('pageerror',error=>{errors.push(error.message);console.error(error.message)});
  page.on('response',response=>{if(response.status()>=400)console.error(response.status(),response.url())});
  page.setDefaultTimeout(24000);
  await page.route(u=>u.origin!==url,route=>route.abort());
  const button=(name,root=page)=>root.getByRole('button',{name,exact:true});
  const picker=page.getByRole('dialog',{name:'项目与参考资料'});
  const title='日程待办 · 2031-04-09';
  const name='春季展览';
  await page.clock.setFixedTime(new Date('2031-04-09T08:15:00+08:00'));
  await openWorkspace(page,url);
  const ids=await page.evaluate(async name=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {createScheduleTodo,mutateKnowledge}=await import('/src/data/knowledgeStore.ts');
    const {updateNote}=await import('/src/data/knowledgeNotes.ts');
    const {projectId}=await api.createProject({name});
    const other=(await api.createProject({name:'秋季展览'})).projectId;
    const ref=await createScheduleTodo('复核展架样稿','2031-04-09','13:30','Asia/Shanghai','proof',45,{association:{projectId}});
    await mutateKnowledge(library=>{
      const i=library.notes.findIndex(n=>n.id===ref.noteId);
      const note=library.notes[i];
      library.notes[i]=updateNote(note,{title:note.title,body:note.body+'\n\n另记在本篇的文字'},new Date().toISOString());
    });
    return {...ref,projectId,other};
  },name);
  const chip=page.locator('.qds-trip-owner');
  const open=async()=>{
    await openWorkspace(page);
    await button('帮你记',page.getByRole('navigation',{name:'主导航'})).click();
    if(!await chip.isVisible())await button(title).first().click();
    await chip.waitFor();
  };
  await open();
  const state=await page.evaluate(async ids=>{
    const {readKnowledge}=await import('/src/data/knowledgeStore.ts');
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const note=(await readKnowledge()).notes.find(n=>n.id===ids.noteId);
    return {linked:note.todos[0].association?.projectId===ids.projectId,unrelatedActive:(await api.load()).project.id===ids.other,
      explicit:!!note.studio?.work?.owner,header:document.querySelector('.qds-trip-owner').textContent};
  },ids);
  assert.deepEqual(state,{linked:true,unrelatedActive:true,explicit:false,header:name});
  await page.screenshot({path:join(out,'schedule-note.png'),animations:'disabled'});
  assert.equal((await chip.innerText()).trim(),name);
  await chip.focus();
  await page.keyboard.press('Enter');
  await picker.waitFor();
  await button('选择已有项目 '+name,picker).waitFor();
  await picker.getByText(/日程已关联.*春季展览/).waitFor();
  await page.keyboard.press('Escape');
  await picker.waitFor({state:'hidden'});
  assert(await chip.evaluate(el=>el===document.activeElement));
  await open();
  assert.equal((await chip.innerText()).trim(),name);
  await chip.click();
  await button('选择已有项目 '+name,picker).click();
  await picker.getByText(/整篇笔记将出现在/).waitFor();
  await page.keyboard.press('Escape');
  await picker.waitFor({state:'hidden'});
  // Follow the same path from a passage in the reader. Capture the pending
  // request before the simulated reply and reopen from persisted storage.
  await button('完成').click();
  const doc=page.locator('.qds-doc');
  await doc.waitFor();
  await page.getByRole('tab',{name:'对话',exact:true}).click();
  const passage='另记在本篇的文字';
  await doc.getByText(passage,{exact:true}).evaluate(node=>{
    const range=new Range(),selection=getSelection();
    range.selectNodeContents(node);
    selection.removeAllRanges();selection.addRange(range);
    node.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));
  });
  await button('带选段追问').waitFor();
  assert.equal((await chip.innerText()).trim(),name);
  await page.screenshot({path:join(out,'schedule-selection.png'),animations:'disabled'});
  await button('带选段追问').click();
  const key='quandeck.personal-knowledge.v1';
  await page.evaluate(({key,shape})=>{
    if(window.quandeckDesktop)throw Error('Expected a fresh test context');
    window.captured=[];
    window.quandeckDesktop={
      readKnowledge:async()=>localStorage.getItem(key),
      compareKnowledge:async(before,next)=>{
        if(localStorage.getItem(key)!==before)return false;
        localStorage.setItem(key,next);return true;
      },
      composeStudio:async input=>{
        const {requestId,noteId,revision,mode}=input;
        const note=JSON.parse(localStorage.getItem(key)).notes.find(n=>n.id===noteId);
        window.captured.push({input,pending:note.studio.turns.at(-1)});
        return {requestId,noteId,revision,mode,at:new Date().toISOString(),sourceIds:[noteId+'@'+revision],
          stats:[],raw:'模拟答复',shape:{...shape,answer:'模拟答复'}};
      }
    };
  },{key,shape:readTravelReceipt({})});
  const field=page.getByRole('textbox',{name:'继续梳理',exact:true});
  await field.fill('按这个项目的约定还需要确认什么？');
  await field.press('Enter');
  const turn=await page.waitForFunction(({key,id})=>{
    const sent=JSON.parse(localStorage.getItem(key)).notes.find(n=>n.id===id)?.studio?.turns.at(-1);
    return sent?.error||sent?.result?.shape.answer;
  },{key,id:ids.noteId});
  assert.equal(await turn.jsonValue(),'模拟答复');
  const requests=await page.evaluate(()=>window.captured);
  assert.equal(requests.length,1);
  const {input,pending}=requests[0];
  assert.ok(!input.direct&&!input.workspace&&!pending.result&&pending.scheduleStamp);
  assert.equal(pending.id,input.requestId);
  assert.equal(pending.memoryScope,JSON.stringify([ids.projectId,'']));
  assert.ok(input.question.includes(passage));
  await open();
  assert.equal((await chip.innerText()).trim(),name);
  // Verify the other end of the link before any progress exists. The project
  // has no tasks, and the day note also contains unrelated private prose.
  await openWorkspace(page);
  await button('写项目进展',page.getByRole('region',{name:'当天项目进展',exact:true})).click();
  await button('项目记忆',page.getByRole('dialog',{name:'项目进展',exact:true})).click();
  const board=page.getByRole('dialog',{name:'项目记忆',exact:true});
  await button('协作黑板',board).click();
  await board.getByLabel('切换记忆项目').selectOption(ids.projectId);
  const section=board.getByRole('region',{name:'关联日程',exact:true});
  await section.getByText('复核展架样稿',{exact:true}).waitFor();
  assert.match(await section.innerText(),/2031-04-09 13:30/);
  assert.doesNotMatch(await board.innerText(),/另记在本篇|日程进展/);
  assert.match(await board.innerText(),/已完成 0 \/ 0/);
  await section.scrollIntoViewIfNeeded();
  await board.screenshot({path:join(out,'schedule-board.png'),animations:'disabled'});
  await board.getByLabel('切换记忆项目').selectOption(ids.other);
  await section.waitFor({state:'hidden'});
  assert.doesNotMatch(await board.innerText(),/复核展架样稿|另记在本篇/);
  await page.evaluate(async ids=>{
    const {createScheduleTodo,readKnowledge}=await import('/src/data/knowledgeStore.ts');
    const extra=await createScheduleTodo('核对灯光','2031-04-09','15:00','Asia/Shanghai','lights',0,{association:{projectId:ids.other}});
    const record=(await readKnowledge()).notes.find(n=>n.id===ids.noteId);
    if(extra.noteId!==ids.noteId||record.studio?.work?.owner)throw Error('Unexpected document ownership');
  },ids);
  await open();
  assert.equal((await chip.innerText()).trim(),'2 个日程项目');
  await chip.click();
  for(const label of [name,'秋季展览'])await button('选择已有项目 '+label,picker).waitFor();
  await picker.getByText(/日程各自保留原关联/).waitFor();
  await page.keyboard.press('Escape');
  assert.deepEqual(errors,[]);
  console.log('Calendar note, project picker, passage question, reload, shared date and project blackboard passed');
});
