import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {openWorkspace} from './fixtures/workspace-ready.mjs';
import {installNoteBridge} from './note-dispatch-fixture.mjs';

import {withIsolatedContexts} from './fixtures/isolated-chromium.mjs';
await withIsolatedContexts(async newContext=>{
  const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
  const out=process.env.QUANDECK_UI_OUTPUT||'output/note-connections';
  await mkdir(out,{recursive:true});
  const context=await newContext({viewport:{width:1380,height:868},locale:'zh-CN',timezoneId:'Asia/Shanghai',reducedMotion:'reduce'});
  assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
  const page=await context.newPage();
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  const title='参观准备情况',task='校对演示计划',project='新客户拓展',privateLine='家庭照片备份';
  const other='独立的演练事项',separate='核对展厅桌牌',goal='编制一页提纲',key='quandeck.personal-knowledge.v1';
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(15000);
  const button=(name,root=page)=>root.getByRole('button',{name,exact:typeof name==='string'});
  const dialog=name=>page.getByRole('dialog',{name,exact:true});
  const nav=page.getByRole('navigation',{name:'主导航'});
  const connections=dialog('项目与参考资料');
  const edit=dialog('安排工作');
  const back=()=>button('关联笔记《'+title+'》').first().click();
  const shot=async name=>page.screenshot({path:join(out,name+'.png'),animations:'disabled'});
  const read=()=>page.evaluate(async key=>({
    note:JSON.parse(localStorage.getItem(key)).notes.find(n=>n.id==='event-plan'),
    tasks:Object.values((await window.noteDispatchStore.load()).tasks),calls:window.noteDispatchCalls.length,
  }),key);
  async function open(){
    await button('帮你记',nav).click();
    if(!await button('安排工作').isVisible())await button(title).first().click();
    await button('安排工作').waitFor();
  }
  async function links(){
    await button(/^所属项目/).first().press('Enter');
    await button('任务与日程',connections).press('Enter');
    await connections.getByLabel('搜索任务和日程').waitFor();
  }
  async function widths(prefix){
    for(const width of [320,390,768,1024,1440]){
      await page.setViewportSize({width,height:840});
      const header=page.locator('header:visible').filter({has:button('安排工作')}).last();
      await header.waitFor();
      assert.equal(await header.getByRole('button',{name:/任务与日程|关联任务与日程|项目任务与进展|快速写进展|写日程|成稿预览/}).count(),0);
      assert.doesNotMatch(await header.innerText(),/已存本机/);
      assert.equal(await button('安排工作',header).count(),1);
      const issue=await header.evaluate(el=>{
        const bounds=el.getBoundingClientRect();
        return [...el.children].filter(x=>x.tagName==='BUTTON'&&x.offsetWidth).flatMap(x=>{
          const rect=x.getBoundingClientRect();
          return rect.top<bounds.top-1||rect.bottom>bounds.bottom+1||rect.right>innerWidth+1||rect.left<0?[x.textContent]:[];
        });
      });
      assert.deepEqual(issue,[],prefix+' '+width+'px toolbar');
      if(width===390||width===1440)await shot(prefix+'-'+width);
    }
  }
  try {
    await installNoteBridge(page,{projectName:project});
    await page.addInitScript(({key,task,title,privateLine,separate})=>{
      if(localStorage.getItem(key))return;
      const at=new Date().toISOString(),dueAt=new Date(Date.now()-27*3600*1000).toISOString();
      const body=[privateLine,task,'# 第一版','不要采用的口径','暂不外传 password=fixture-only-excerpt','模拟口令：fixture-only-secret','## 版本二','从华北客户开始，先确认演示路线。','按 35% 的预约率估算。'].join('\n\n');
      const basic={createdAt:at,updatedAt:at,attachments:[],history:[],expansions:[],revision:5};
      const note={...basic,id:'event-plan',title,body,
        studio:{kind:'note',seed:privateLine+'\n\n'+task,manual:true,fromExisting:true,turns:[],clips:[],favorites:[]},
        todos:[{id:'other',text:privateLine,lineIndex:0,dueAt:at,createdAt:at},{id:'job',text:task,lineIndex:2,dueAt,createdAt:at,scheduleLine:task}]};
      const independent={...basic,id:'elsewhere',title:'场地检查',body:separate,todos:[{id:'other',text:separate,lineIndex:0,dueAt:at,createdAt:at}]};
      localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[note,independent]}));
    },{task,key,title,privateLine,separate});
    await openWorkspace(page,origin);await button('帮你记',nav).waitFor();
    await page.evaluate(async({task,key,other})=>{
      const api=window.noteDispatchStore;
      const {noteTaskKey}=await import('/src/data/noteTaskSource.ts');
      const p=await api.load(),note=JSON.parse(localStorage.getItem(key)).notes[0],id=p.project.id;
      const result=await api.createTaskWithAttachments(task,[],id,{key:noteTaskKey(note.id,2,task),title:'日程待办 · 旧标题',
        noteSource:{noteId:note.id,todoId:'job',lineIndex:2},sourceDueAt:note.todos[1].dueAt,
        organization:{expectedRevision:p.projectPlanning?.revision??0,personal:true}});
      if(!result.ok)throw Error(result.message);
      const version=(await api.load()).collaboration.tasks[result.taskId].version;
      const end=await api.endTask(id,result.taskId,undefined,version,{manual:'complete'});
      if(!end.ok)throw Error(end.message);
      const saved=await api.createTaskWithAttachments(other,[],id);
      if(!saved.ok)throw Error(saved.message);
    },{task,key,other});
    await openWorkspace(page);await open();
    const initial=await read();
    await widths('personal');
    await links();
    assert.equal(await connections.locator('.qnc-item').count(),2);
    assert.equal(await connections.getByText('已完成',{exact:true}).count(),2);
    await shot('links');
    await button(/^打开日程 校对/).click();
    await button('回到笔记').first().waitFor();
    assert.match(await page.locator('.qh-agenda-detail').innerText(),/已完成/);
    await shot('completed-calendar');
    await button('回到笔记').first().click();
    await links();
    await button('打开任务 '+task).press('Enter');
    // One source can be both the linked note and the scheduled task's original
    // line. Keep one link with the current title and the exact schedule target.
    const scheduleNote=button('关联笔记《'+title+'》');
    await scheduleNote.waitFor();
    assert.equal(await scheduleNote.count(),1);
    assert.equal(await button('帮你记 · 日程原文').count(),0);
    assert((await scheduleNote.getAttribute('title')).includes(title));
    assert.equal(await scheduleNote.getAttribute('title'),title+' · '+task);
    await shot('completed-task');await scheduleNote.click();
    assert.deepEqual((await read()).tasks,initial.tasks);
    console.log('PASS completed task and historical schedule -> current note title, no duplicate work.');

    await links();
    const search=connections.getByLabel('搜索任务和日程');
    await search.fill('展厅桌牌');
    await button(/^关联日程 核对展厅/).click();
    await search.fill('演练');
    await button('关联任务 '+other).click();
    await page.keyboard.press('Escape');
    await connections.waitFor({state:'detached'});
    assert.equal((await read()).note.relatedWork,undefined);
    await links();
    await button('关联任务 '+other).click();
    await connections.getByLabel('关联类型').selectOption('schedule');
    await button(/^关联日程 核对展厅/).press('Enter');
    await button('确认',connections).click();
    await connections.waitFor({state:'detached'});
    await openWorkspace(page);await open();
    const saved=await read();
    assert.equal(saved.note.relatedWork.length,2);
    assert.equal(saved.note.studio.work,undefined);
    assert.deepEqual(saved.tasks,initial.tasks);
    assert.deepEqual(saved.note.todos,initial.note.todos);
    await links();await button('打开任务 '+other).click();await back();
    await links();await button(/^打开日程 核对展厅/).click();await back();
    await links();await button('移除关联任务 '+other).click();await button(/^移除关联日程 核对展厅/).click();
    await button('确认',connections).click();await connections.waitFor({state:'detached'});
    assert.equal((await read()).note.relatedWork,undefined);
    assert.deepEqual((await read()).tasks,initial.tasks);
    console.log('PASS links-only search, filters, cancel, persist, both reverse links, remove without deletion.');

    await links();await button('新建日程',connections).click();
    const composer=page.locator('dialog.qr-schedule-composer');
    await composer.getByPlaceholder('需要做什么？').fill('提前确认演示设备');
    await composer.locator('[type=submit]').click();
    await connections.waitFor({state:'detached'});
    await links();
    await button(/^打开日程 提前确认演示/).click();
    await button('来源笔记《'+title+'》').click();
    await links();await button('选择已有项目 '+project).click();
    await connections.getByText(/整篇笔记将出现在/).waitFor();
    await shot('membership');await button('确认',connections).press('Enter');
    await connections.waitFor({state:'detached'});
    await page.locator('.qdw-root').waitFor();
    await widths('project');
    const assigned=await read();
    assert.equal(assigned.note.body,initial.note.body);
    assert.deepEqual(assigned.note.todos,initial.note.todos);
    assert.deepEqual(assigned.tasks,initial.tasks);
    await page.locator('.qdw-root .breadcrumb').click();
    await button('打开所属项目').click();
    const book=button('打开项目文档 '+title);
    await book.waitFor();
    assert.ok(!(await book.innerText()).includes(privateLine));
    await shot('project-library');await book.click();
    await button('安排工作').waitFor();
    console.log('PASS new appointment, explicit project confirmation, unchanged reminders, project book and return.');

    assert.equal(await button('交给 Agent').count(),0);
    assert.equal(await button('持续跟进').count(),0);
    await button('安排工作').press('Enter');
    await edit.getByLabel('希望交付什么？').fill(goal);
    await button('取材与要求',edit).click();
    await edit.getByLabel('搜索正文和素材').fill('暂不外传');
    await button(/暂不外传/,edit).click();
    await edit.getByLabel('搜索正文和素材').fill('模拟口令');
    await button(/模拟口令/,edit).click();
    await button('全部脱敏并预览',edit).click();
    const maskedPreview=await edit.locator('.qprep-preview').innerText();
    assert.ok(!maskedPreview.includes('fixture-only'));
    assert.equal(maskedPreview.match(/已隐藏/g)?.length,2);
    assert.ok((await read()).note.body.includes('fixture-only-secret'));
    await shot('masked-preview');
    await button('还原摘录',edit).click();
    await button(/^移除摘录 模拟口令/,edit).click();
    await button('定位摘录',edit).click();
    await button('转为脱敏文本',edit).click();
    assert.equal(await edit.getByLabel('想法',{exact:true}).inputValue(),'暂不外传 [已隐藏]');
    await edit.getByLabel('想法',{exact:true}).fill('');
    await edit.getByLabel('按章节取材').selectOption({index:2});
    await button(/^加入本节/,edit).click();
    assert.equal(await edit.locator('.qprep-cut').count(),3);
    assert.ok(!(await edit.locator('.qprep-stack').innerText()).includes('不要采用的口径'));
    await shot('section');
    await button(/^转为可编辑材料/,edit).first().click();
    await edit.getByLabel('想法',{exact:true}).fill('');
    for(let i=0;i<2;i++)await button(/^移除摘录/,edit).first().click();
    await edit.getByLabel('按章节取材').selectOption('');
    await edit.getByLabel('搜索正文和素材').fill('华北');
    await button(/从华北客户开始/,edit).click();
    await button('方法',edit).click();await edit.getByLabel('方法',{exact:true}).fill('用问题带出建议');
    await edit.getByLabel('搜索正文和素材').fill('35%');
    await button('数据与参考',edit).click();await button(/按 35%/,edit).click();
    await page.keyboard.press('Escape');
    await button('继续编辑',edit).click();
    await button('保存草稿',edit).click();await edit.waitFor({state:'detached'});
    assert.equal((await read()).calls,0);
    await openWorkspace(page);await open();
    await button('安排工作').click();await edit.waitFor();
    assert.equal(await edit.getByLabel('希望交付什么？').inputValue(),goal);
    await shot('preparation');
    await page.setViewportSize({width:390,height:844});
    await shot('preparation-390');
    assert.equal(await button('预览任务',edit).count(),0);
    await button(/^取材与要求/,edit).click();
    const cuts=edit.locator('.qprep-stack');
    assert.match(await cuts.innerText(),/华北客户/);
    const category=edit.getByRole('group',{name:'材料分类'});
    await button(/^方法 · 1$/,category).click();
    assert.equal(await edit.getByLabel('方法',{exact:true}).inputValue(),'用问题带出建议');
    await button(/^数据与参考 · 1$/,category).click();
    assert.match(await cuts.innerText(),/35%/);
    const content=JSON.stringify((await read()).note.taskPreparation);
    for(const term of [goal,'华北客户','35%','用问题带出建议'])assert.ok(content.includes(term));
    assert.ok(!content.includes(privateLine)&&!content.includes('不要采用的口径'));
    await button('收起取材与要求',edit).click();
    await edit.locator('.qprep-project').click();
    await edit.getByLabel('目标项目',{exact:true}).waitFor();
    await shot('confirm-390');
    await edit.locator('.qprep-project').click();
    assert.ok(await edit.getByLabel('目标项目',{exact:true}).isHidden());
    await edit.locator('.qprep-project').click();
    assert.equal(await page.locator('dialog.qd-handoff-dialog').count(),0);
    await page.setViewportSize({width:1440,height:868});
    assert.equal((await read()).calls,0);
    assert.equal(await edit.getByLabel('目标项目',{exact:true}).inputValue(),assigned.note.studio.work.owner.project);
    await shot('confirm');
    assert.equal(await button('立即执行',edit).count(),0);
    assert.equal(await edit.getByLabel('执行时间').count(),0);
    assert.equal(await edit.getByLabel('执行方式').inputValue(),'@auto');
    await button('发送任务',edit).click();await edit.waitFor({state:'detached'});
    await page.waitForFunction(()=>window.noteDispatchCalls.length===1);
    const prompt=await page.evaluate(()=>window.noteDispatchCalls[0].prompt);
    for(const term of [goal,'华北客户','35%','用问题带出建议'])assert.ok(prompt.includes(term));
    assert.ok(!prompt.includes(privateLine)&&!prompt.includes('不要采用的口径')&&!prompt.includes('fixture-only-excerpt'));
    const sent=await read();
    assert.equal(sent.tasks.length,initial.tasks.length+1);
    assert.deepEqual(sent.note.todos,initial.note.todos);
    assert.ok(sent.tasks.some(t=>t.title===goal&&t.inputs.some(i=>i.noteSource?.prepared)));
    await links();await button('打开任务 '+goal).waitFor();
    assert.match(await button('打开任务 '+goal).innerText(),/Codex/);
    const executor=page.getByLabel('搜索任务和日程');
    await executor.fill('Codex');
    assert.ok(await button('打开任务 '+task).isHidden());
    assert.ok(await button('打开任务 '+goal).isVisible());
    await executor.fill('');await shot('receipt');
    await page.keyboard.press('Escape');
    await button('安排工作').click();
    const original=button(/打开原任务/,edit);
    await original.waitFor();
    assert.match(await original.innerText(),/编制一页提纲/);
    assert.equal(await button('发送任务',edit).count(),0);
    const goalField=edit.getByLabel('希望交付什么？');
    await goalField.fill(goal+'第二版');
    await button('发送任务',edit).waitFor();
    assert.equal(await original.count(),0);
    assert.ok(await goalField.evaluate(el=>el===document.activeElement));
    await goalField.fill(goal);
    await original.waitFor();
    assert.ok(await goalField.evaluate(el=>el===document.activeElement));
    await shot('reuse');
    await original.press('Enter');
    await edit.waitFor({state:'detached'});
    await page.locator('dialog.qps-task-drawer').waitFor();
    assert.equal(await dialog('发送到项目').count(),0);
    assert.equal((await read()).calls,1);
    assert.equal((await read()).tasks.length,sent.tasks.length);
    assert.deepEqual(errors,[]);
    console.log('PASS persisted preparation, mobile review, precise Agent inputs, receipts and idempotent send.');
  } catch(e){
    console.error((await page.locator('body').innerText()).slice(-620));await shot('error');throw e;
  }
});
