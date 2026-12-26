import assert from 'node:assert/strict';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';
import {pickWorkLink} from './fixtures/pick-work-link.mjs';

const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({channel:'chrome',headless:true});
const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const page=await browser.newPage({viewport:{width:1440,height:872},locale:'zh-CN',timezoneId:'Asia/Shanghai',reducedMotion:'reduce'});
const errors=[],key='quandeck.personal-knowledge.v1';
page.setDefaultTimeout(10000);
page.on('pageerror',e=>errors.push(e.message));
await page.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort());
const shot=async(name,area=page)=>{
  const dir=process.env.QUANDECK_UI_OUTPUT;
  if(dir)await area.screenshot({path:dir+'/agenda-'+name+'.png',animations:'disabled'});
};
const button=(name,area=page)=>area.getByRole('button',{name,exact:typeof name==='string'});
const dialog=name=>page.getByRole('dialog',{name,exact:true});
const notes=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k))?.notes||[],key);
const home=page.locator('.qds-start.compact'),input=home.getByLabel('写下想法',{exact:true});
const primary=home.locator('.qds-capture-action button'),override=home.getByLabel('更改本次操作');
const propose=async(text,label)=>{
  await input.fill(text);
  assert.equal(await primary.count(),1);
  assert.equal((await primary.innerText()).trim(),label,text);
};
const install=async()=>{
  await input.waitFor();
  await page.evaluate(k=>{
    if(window.quandeckDesktop)throw Error('Expected a fresh browser profile');
    const caught=async()=>{sessionStorage.setItem('unexpected-agent','1');throw Error('Unexpected Agent request')};
    window.quandeckDesktop={
      readKnowledge:async()=>localStorage.getItem(k),
      compareKnowledge:async(before,after)=>{
        if(localStorage.getItem(k)!==before)return false;
        localStorage.setItem(k,after);return true;
      },
      onNoteAnswerProgress:()=>()=>{},composeStudio:caught,askWorkspaceChat:caught,answerNote:caught,
    };
  },key);
};
const title='青穗工坊到现场调研',first='已经通知青穗准备展品，等馆长确认竹编灯笼的样式';
const update='馆长也想看青穗工坊的装置效果，让我尽量安排周二下午，但是周三青穗同事才到，我预计周四才能给馆长看';
const progress=dialog('写进展'),record=dialog(title),create=dialog('新建待办');
const open=async()=>{
  await button('2032-09-15，有日程').click();
  await button('查看日程 '+title).click();
  await record.waitFor();
};
const close=()=>button('关闭详情',record).click();
const candidates=progress.getByRole('group',{name:'相关日程和任务'});
const candidate=button(/青穗工坊到现场调研.*周三 10:00/,candidates);
const append=button('追加到日程',progress);
const snapshot=async()=>{
  const all=await notes();
  assert.equal(all.length,1);
  assert.equal(all[0].todos.length,1);
  assert.equal(all[0].body,title);
  assert.equal(all[0].studio,undefined);
  assert.equal(all[0].todos[0].completedAt,undefined);
  assert.equal(all[0].todos[0].dueAt,'2032-09-15T02:00:00.000Z');
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('unexpected-agent')),null);
  assert.equal(await page.evaluate(async()=>{
    const {LocalWorkdeckDataSource}=await import('/src/data/repository.ts');
    return (await new LocalWorkdeckDataSource().listProjects()).length;
  }),0);
  return all[0].todos[0];
};
try{
  await page.clock.setFixedTime(new Date('2032-09-13T10:00:00+08:00'));
  await page.goto(url);
  await install();
  await propose('写日程：周三上午十点'+title,'写日程');
  await input.press('Enter');
  await button('选择待办日期，2032-09-15',create).waitFor();
  await button('选择待办时间，10:00',create).waitFor();
  assert.equal(await create.getByLabel('待办内容').inputValue(),title);
  await button('创建待办',create).click();
  await create.waitFor({state:'hidden'});
  await open();
  await button('写进展',record).click();
  await record.getByLabel('进展内容').fill(first);
  await button('保存进展',record).click();
  await record.getByText(first,{exact:true}).waitFor();
  await close();
  const before=await snapshot();
  await page.reload();await install();
  await propose(update,'写进展');
  await override.selectOption('ask');
  assert.equal((await primary.innerText()).trim(),'一起梳理');
  await override.selectOption('');
  await button('写进展',home.locator('.qds-capture-action')).waitFor();
  const start=Date.now();
  await input.press('Enter');
  await candidate.waitFor();
  console.log('Local Enter to visible suggestion (ms)',Date.now()-start);
  assert.equal(await candidates.getByRole('button').count(),1);
  assert.ok((await candidate.innerText()).includes(first));
  assert.equal(await progress.getByLabel('进展内容').inputValue(),update);
  assert.ok(await progress.getByLabel('进展内容').evaluate(e=>e===document.activeElement));
  assert.equal(await append.count(),0);
  await shot('suggestion',progress);
  await page.keyboard.press('Escape');
  await progress.waitFor({state:'hidden'});
  assert.ok(await input.evaluate(el=>document.activeElement===el));
  assert.equal(await input.inputValue(),update);
  assert.deepEqual(await snapshot(),before);
  await primary.click();
  await candidate.click();
  assert.deepEqual(await snapshot(),before);
  await button('移除 '+title,progress).click();
  await candidate.press('Enter');
  await shot('selected',progress);
  await append.dblclick();
  await record.waitFor();
  await record.getByText(update,{exact:true}).waitFor();
  await button('全部 2 条',record).click();
  await record.getByText(first,{exact:true}).waitFor();
  await shot('saved',record);
  await close();
  const after=await snapshot();
  assert.equal(after.id,before.id);
  assert.deepEqual(after.progress.map(v=>v.text),[first,update]);
  assert.ok(after.progress[1].keptTime&&!after.progress[1].scheduledFor);
  assert.equal(await input.inputValue(),'');
  await page.reload();await install();
  await open();
  await record.getByText(update,{exact:true}).waitFor();
  await button('全部 2 条',record).click();
  await record.getByText(first,{exact:true}).waitFor();
  await close();
  assert.deepEqual(await snapshot(),after);
  console.log('Single standalone item, explicit selection, cancel, guarded double click, detail and reload passed');

  const continuation='馆长周四下午有时间了，可以给他看了';
  await propose(continuation,'写进展');
  await input.press('Enter');
  await candidate.waitFor();
  assert.ok((await candidate.innerText()).includes('与上次预计的日期一致'));
  assert.ok((await candidate.innerText()).includes('我预计周四才能给馆长看'));
  assert.equal(await candidate.locator('.lastProgress').getAttribute('title'),update);
  assert.equal(await append.count(),0);
  await shot('continuation',progress);
  await candidate.press('Enter');
  assert.deepEqual(await snapshot(),after);
  await append.dblclick();
  await record.getByText(continuation,{exact:true}).waitFor();
  await close();
  await page.reload();await install();
  const resumed=await snapshot();
  assert.deepEqual(resumed.progress.map(v=>v.text),[first,update,continuation]);
  assert.equal(resumed.id,before.id);
  assert.ok(resumed.progress[2].keptTime&&!resumed.progress[2].scheduledFor);
  await propose('对方同意了','写进展');
  await primary.click();
  await button('从日程选择',progress).waitFor();
  assert.equal(await candidates.count(),0);
  await page.keyboard.press('Escape');
  await progress.waitFor({state:'hidden'});
  assert.equal(await input.inputValue(),'对方同意了');
  await input.fill('');
  assert.deepEqual(await snapshot(),resumed);
  console.log('Pronoun follow-up survived reload, one confirmed append and no rescheduling');

  await button('打开帮你记').click();
  const library=page.locator('.qds-start:not(.compact)');
  const field=library.getByLabel('写下想法',{exact:true});
  const linked='竹编灯笼改好了';
  await field.fill(linked);
  await button('写进展',library.locator('.qds-capture-action')).click();
  await candidate.click();
  await progress.getByLabel('进展内容').press('Control+Enter');
  await progress.waitFor({state:'hidden'});
  assert.equal(await field.inputValue(),'');
  assert.deepEqual((await snapshot()).progress.map(v=>v.text),[first,update,continuation,linked]);
  await button('首页',page.getByRole('navigation',{name:'主导航'})).click();
  await propose('写进展：确认了展位','写进展');
  await primary.click();
  await button('从日程选择',progress).click();
  assert.equal(await button('同步到项目任务',progress).count(),0);
  const search=progress.getByRole('combobox');
  await search.fill('灯笼');
  const matches=progress.getByRole('option').filter({hasText:title});
  await matches.waitFor();
  await button('上周有记录',progress).click();
  assert.equal(await matches.count(),0);
  await button('上周有记录',progress).click();
  await matches.waitFor();
  await search.press('Enter');
  await append.waitFor();
  assert.equal(await progress.getByLabel('同时新建笔记').isChecked(),false);
  await progress.getByLabel('同时新建笔记').check();
  await button('写入并同步日程',progress).waitFor();
  await button('取消',progress).click();
  await propose('请结合青穗工坊的最新进展分析排期','一起梳理');
  await propose('我想去京都玩五天，做一份旅行攻略','探索地点');
  await propose('青穗工坊年度活动规划','记下');
  console.log('Library history-only match, manual search and explicit Agent, travel and title priorities passed');

  // Open an ordinary conversation from an earlier release. The reply is
  // deliberately different from the user's statement.
  const question='青穗工坊的灯光支架已到，另外两箱还在路上';
  const old=await page.evaluate(async({question,shape})=>{
    const {blankNote}=await import('/src/components/knowledge/noteDraft.ts');
    const {createStudio,editStudio}=await import('/src/data/studioStore.ts');
    const note=await createStudio(blankNote(),question,false,false,'项目管理');
    await editStudio(note.id,(n,s)=>{
      const at=new Date().toISOString(),id='earlier';
      s.turns.push({id,mode:'note',question,at,result:{requestId:id,noteId:n.id,mode:'note',revision:n.revision,at,
        shape,raw:'synthetic',sourceIds:[n.id+'@'+n.revision],stats:[{provider:'codex',requestId:id,model:'synthetic-default'}]}});
    });
    return note.id;
  },{question,shape:readTravelReceipt({answer:'建议先整理物料。',title:'布展协作'})});
  const original=(await notes()).find(n=>n.id===old);
  await page.reload();await install();
  await page.locator('.qh-resume button').filter({hasText:question}).first().click();
  const chat=page.locator('.qds-chat');
  const message=chat.getByLabel('继续梳理',{exact:true});
  await message.waitFor();
  assert.equal(await chat.locator('[aria-label^="写作工具"]').count(),0);
  await message.fill('写进展');
  await message.press('Enter');
  assert.equal(await progress.getByLabel('进展内容').inputValue(),question);
  await candidate.click();
  await append.click();
  await progress.waitFor({state:'hidden'});
  const recovered=await notes();
  assert.equal(recovered.length,2);
  assert.equal(recovered.find(n=>n.id===old).body,original.body);
  assert.deepEqual(recovered.find(n=>n.id===old).studio.turns,original.studio.turns);
  assert.equal(recovered.find(n=>n.todos?.length).todos[0].progress.at(-1).text,question);
  assert.equal(await message.inputValue(),'');
  await message.fill('写进展');
  await button('发送',chat).click();
  await dialog('项目进展').waitFor();
  await pickWorkLink(dialog('项目进展'),'具体日程',title);
  assert.equal(await dialog('项目进展').getByLabel('写项目进展',{exact:true}).inputValue(),'');
  await button('关闭项目进展').click();
  await button('首页',page.getByRole('navigation',{name:'主导航'})).click();
  console.log('Historical correction uses the original statement once and preserves the conversation');

  await propose('灯具采购工作笔记','记下');
  await input.press('Enter');
  const para=page.getByLabel('正文段落 1',{exact:true});
  const passage='青穗工坊把新的灯笼送到了。';
  await para.fill(passage);
  await para.press('ControlOrMeta+a');
  await button('记进展').click();
  const selection=dialog('将选段记为进展');
  assert.equal(await selection.getByLabel('进展内容').isEditable(),false);
  await button(/青穗工坊到现场调研.*周三 10:00/,selection).waitFor();
  await button('查看全部日程和任务',selection).click();
  assert.equal(await button('同步到项目任务',selection).count(),0);
  await pickWorkLink(selection,'从日程选择',title);
  await button('记录到本次日程',selection).click();
  await selection.waitFor({state:'hidden'});
  assert.equal(await para.innerText(),passage);
  assert.equal(await page.locator('.paper .excerpt.progress').count(),0);
  assert.equal((await notes()).find(n=>n.todos?.length).todos[0].progress.at(-1).text,passage);
  const composer=page.locator('#work-prompt');
  await composer.fill('写进展：青穗工坊已确认所有款式');
  await composer.press('Enter');
  await candidate.click();
  await progress.getByLabel('同时写入笔记正文').uncheck();
  await button('记录到本次日程',progress).click();
  await progress.waitFor({state:'hidden'});
  assert.equal(await composer.inputValue(),'');
  assert.equal((await notes()).find(n=>n.todos?.length).todos[0].progress.at(-1).text,'青穗工坊已确认所有款式');
  await button('首页',page.getByRole('navigation',{name:'主导航'})).click();
  console.log('Selected passage and explicit editor command append to the same schedule without a second paragraph');

  await page.evaluate(async t=>{
    const {createScheduleTodo}=await import('/src/data/knowledgeStore.ts');
    await createScheduleTodo(t,'2032-09-16','11:00','Asia/Shanghai');
  },title);
  await propose(update,'写进展');
  await input.press('Enter');
  await button(/青穗工坊到现场调研.*周四 11:00/,candidates).waitFor();
  assert.equal(await candidates.getByRole('button').count(),2);
  for(const width of [1024,390,320]){
    await page.setViewportSize({width,height:720});
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    assert.ok(await progress.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&
      [...el.querySelectorAll('.modalBody,.tree,.tree button,footer')].every(node=>
        node.scrollWidth<=node.clientWidth+1&&(!node.matches('button')||node.scrollHeight<=node.clientHeight+1)
      )),String(width));
  }
  await shot('narrow',progress);
  await candidate.click();
  await page.evaluate(async()=>{
    const {mutateKnowledge}=await import('/src/data/knowledgeStore.ts');
    await mutateKnowledge(l=>{l.notes.find(n=>n.title.includes('2032-09-15')).todos[0].completedAt=new Date().toISOString()});
  });
  await progress.getByRole('alert').waitFor();
  assert.equal(await append.isDisabled(),true);
  assert.equal(await progress.getByLabel('进展内容').inputValue(),update);
  await button('移除 '+title,progress).click();
  assert.equal(await candidates.getByRole('button').count(),1);
  await button('取消',progress).click();
  assert.equal((await notes()).find(n=>n.title.includes('2032-09-16')).todos[0].progress,undefined);
  await page.setViewportSize({width:1440,height:872});
  const eventTitle='流光展厅开幕彩排',eventUpdate='流光展厅已经安排好照明';
  const event=await page.evaluate(async title=>{
    const {LocalWorkdeckDataSource}=await import('/src/data/repository.ts');
    const api=new LocalWorkdeckDataSource();
    const {projectId}=await api.createProject({name:'布展计划'});
    const planId=await api.addPlan({title,date:'2032-09-17',start:'11:20',kind:'fixed',minutes:45,calendarEvent:{}},projectId);
    return {projectId,planId};
  },eventTitle);
  await page.reload();await install();
  await propose(eventUpdate,'写进展');
  await primary.click();
  await button(/流光展厅开幕彩排.*布展计划/,progress).click();
  await append.click();
  await dialog(eventTitle).getByText(eventUpdate,{exact:true}).waitFor();
  const savedPlan=await page.evaluate(async({projectId,planId})=>{
    const {LocalWorkdeckDataSource}=await import('/src/data/repository.ts');
    return (await new LocalWorkdeckDataSource().getProjectSnapshot(projectId)).plans.find(p=>p.id===planId);
  },event);
  assert.equal(savedPlan.start,'11:20');
  assert.equal(savedPlan.minutes,45);
  assert.equal(savedPlan.progress.length,1);
  assert.equal(savedPlan.progress[0].text,eventUpdate);
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('unexpected-agent')),null);
  assert.deepEqual(errors,[]);
  console.log('Ambiguity, date labels, narrow layout and stale choice without silent retargeting passed');
} catch(e) {
  await shot('error');
  console.error((await page.locator('body').innerText()).slice(0,850));throw e;
} finally {await browser.close()}
