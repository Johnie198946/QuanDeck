// Use a real local project, isolated transport and the same material fixture
// as the home, batch, parallel and project-entry tests.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {installNoteBridge} from './note-dispatch-fixture.mjs';
import {chosen,controls,goal,materialsLibrary,other,project,title} from './project-task-materials.browser.mjs';

const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const out=process.env.QUANDECK_UI_OUTPUT||'output/project-task-journey';
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const answer='现场总结：首场开放座位八十个。';
const method='先说结论，再列出未决事项。';

async function scenario(mode){
  const page=await browser.newPage({viewport:{width:mode==='draft'?820:1440,height:850},locale:'zh-CN',reducedMotion:'reduce'});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(15000);
  const {button,hit,drawer,create,picker,summary,shot,fit,chapter}=controls(page,out);
  const calls=()=>page.evaluate(()=>window.noteDispatchCalls);
  const state=()=>page.evaluate(()=>window.noteDispatchStore.load());
  const reopen=async()=>{
    await page.reload({timeout:60000});
    await button('打开项目：'+project).first().click({timeout:45000});
    await summary.waitFor();
    assert.equal((await calls()).length,0);
  };
  const dispatched=()=>page.waitForFunction(()=>window.noteDispatchCalls.length===1);
  try{
    await page.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort());
    await page.addInitScript(library=>{
      const key='quandeck.personal-knowledge.v1';
      if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify(library));
    },materialsLibrary());
    await installNoteBridge(page,{projectName:project,withBrief:true,relayTasks:true,agentCount:1,multiTurn:true});
    await page.goto(url,{timeout:60000});
    await button('打开项目：'+project).first().click({timeout:45000});
    if(mode==='receipt')await page.evaluate(async()=>{
      const api=window.quandeckDesktop,source=await api.readKnowledge(),library=JSON.parse(source);
      const note=library.notes.find(n=>n.id==='file-note'),t=note.todos[0];
      const projectId=(await window.noteDispatchStore.load()).project.id,at=new Date().toISOString();
      t.completedAt=at;
      t.outcome={at,projectId,text:'库房的两把钥匙已经归还。',url:'https://example.org/receipt',files:[note.attachments[0]]};
      for(const [id,title,target,done] of [['foreign','另一个项目','other',true],['pending','未完成的工作',projectId,false]]){
        const lineIndex=note.body.split('\n').length;
        note.body+='\n'+title;
        note.todos.push({id,text:title,lineIndex,createdAt:at,dueAt:at,...(done&&{completedAt:at}),
          outcome:{at,projectId:target,text:'其他记录不应被带入'}});
      }
      if(!await api.compareKnowledge(source,JSON.stringify(library)))throw Error('receipt setup failed');
      window.dispatchEvent(new CustomEvent('quandeck:personal-knowledge'));
    });
    await hit('添加第一项任务',summary);
    const field=create.getByLabel('任务名称');
    const criteria=['revise','withdraw','clear'].includes(mode);
    const edit=criteria||mode==='edit'||mode==='remove';
    const remove=mode==='remove'||mode==='withdraw'||mode==='clear';
    const original=remove?'参考我的笔记按场次整理。':'供场地主管汇报使用。';
    const changed=mode==='clear'?'':remove?'改为直接起草模板。':'请按我的笔记核对人数。';
    await field.fill(mode==='plan'||edit?'整理放映场次':goal);
    if(mode==='receipt'){
      await hit('项目资料',create);
      const options=picker.locator('[aria-label="可选项目资料"] button');
      const source=options.filter({hasText:'提醒我去取钥匙'});
      await source.waitFor();
      assert.equal(await options.filter({hasText:/另一个项目|未完成的工作/}).count(),0);
      assert.match(await source.innerText(),/日程结果.*1 份原件/);
      await source.click();await hit('确认素材',picker);
      await hit('仅创建',create);await drawer.waitFor();
      const [task]=Object.values((await state()).tasks);
      assert.deepEqual(task.attachments.map(a=>a.name),['budget.csv']);
      await hit('关闭任务面板',drawer);await reopen();
      await hit('打开任务：'+goal,summary);
      await hit('启动任务',drawer);await dispatched();
      const [sent]=await calls();
      assert.equal(sent.taskId,task.id);
      assert.equal(sent.prompt.split('库房的两把钥匙已经归还。').length,2);
      assert(sent.prompt.includes('https://example.org/receipt')&&sent.prompt.includes('budget.csv'));
      assert(!sent.prompt.includes(other)&&!sent.prompt.includes(chosen)&&!sent.prompt.includes('其他记录不应被带入'));
      return;
    }
    if(mode==='method'){
      await hit('文字或文件',create);
      await hit('方法',picker.getByRole('group',{name:'材料分类'}));
      await picker.getByRole('textbox',{name:'方法',exact:true}).fill(method);
      await hit('确认素材',picker);
      await button('选择笔记',create).waitFor();
    }else{
      await hit('补充要求',create);
      if(mode==='plan')await create.getByLabel('方案',{exact:true}).fill('参考我最近的笔记');
      else await create.getByLabel(criteria?'交付标准':'任务背景',{exact:true}).fill(original);
      if(mode==='delivery')await create.getByLabel('交付标准',{exact:true}).fill('请逐场核对座位数，提交可验收的正式记录。');
    }
    if(mode==='draft'){
      await hit('选择笔记',create);await chapter();await hit('确认素材',picker);
      await picker.waitFor({state:'hidden'});await page.keyboard.press('Escape');
      const discard=page.getByRole('dialog',{name:'放弃新建任务？'});
      await hit('取消',discard);
      assert.equal(await field.inputValue(),goal);
      await create.locator('.qtm-pinned').filter({hasText:title}).waitFor();
      await fit(create);
      await hit('关闭',create);await hit('放弃修改',discard);
      await create.waitFor({state:'hidden'});
      assert.deepEqual(Object.keys((await state()).tasks),[]);
      assert.deepEqual(await calls(),[]);
      return;
    }
    const saved=mode==='retry'||mode==='delivery'||edit;
    if(saved){
      await hit('仅创建',create);
      await drawer.waitFor();
      if(edit){
        await hit(criteria?'编辑验收标准':'编辑任务背景',drawer);
        const form=criteria?drawer.locator('.qbc-criteria-editor'):drawer.getByRole('form',{name:'编辑任务背景'});
        const text=form.getByRole('textbox').first();
        await text.fill(changed);
        const start=button('启动任务',drawer);
        assert(await start.isDisabled(),'Do not run against an earlier version of the card');
        if(mode==='revise'||mode==='edit'){
          const guard=page.getByRole('dialog',{name:'放弃任务修改？'});
          await text.press('Escape');await hit('取消',guard);
          assert.equal(await text.inputValue(),changed);
          await hit('关闭任务面板',drawer);await guard.waitFor();
          await page.keyboard.press('Escape');await guard.waitFor({state:'hidden'});
          assert.equal(await text.inputValue(),changed);
          assert.deepEqual(await calls(),[]);
          await shot('guard-'+mode);
        }
        await hit('保存',form);
        await form.waitFor({state:'hidden'});
        await hit('关闭任务面板',drawer);await reopen();
        await hit('打开任务：整理放映场次',summary);
        if(changed)await drawer.getByText(changed,{exact:true}).waitFor();
        else assert(!(await drawer.locator('[data-brief-section=criteria]').innerText()).includes(original));
      }
      if(mode==='retry')await page.evaluate(()=>window.rejectNextDispatch='现场连接暂不可用');
      await hit('启动任务',drawer);
    }else await field.press('Control+Enter');
    if(remove){
      await dispatched();
      const [send]=await calls();
      assert(!send.prompt.includes(original)&&!send.prompt.includes(chosen));
      if(changed)assert.equal(send.prompt.split(changed).length,2);
      return;
    }
    await picker.getByText('要参考哪篇笔记？',{exact:true}).waitFor();
    assert.equal((await calls()).length,0);
    const ids=Object.keys((await state()).tasks);
    assert.equal(ids.length,saved?1:0);
    if(mode==='method'){
      await hit('不加原文，直接开始',picker);
      await dispatched();
      const [send]=await calls();
      assert(send.prompt.includes(method)&&!send.prompt.includes(chosen)&&!send.prompt.includes(other));
      return;
    }
    await chapter();
    await hit(saved?'保存并开始':'创建并执行',picker);
    await dispatched();await picker.waitFor({state:'hidden'});
    const [first]=await calls();
    assert.equal(first.prompt.split(chosen).length,2);
    assert(!first.prompt.includes(other));
    if(edit){
      assert(!first.prompt.includes(original));
      assert.equal(first.prompt.split(changed).length,2);
      assert((await state()).tasks[ids[0]].originalTitle.includes(original),'original request stays in history');
      return;
    }
    if(mode==='background')assert.equal(first.prompt.split(original).length,2);
    if(!saved)return;
    assert.equal(first.taskId,ids[0]);
    if(mode==='retry'){
      await button('重试任务',drawer).waitFor();
      assert.equal(await button('重试任务',drawer).innerText(),'重试任务');
      assert.equal(await drawer.locator('.qps-task-issue').filter({hasText:'现场连接暂不可用'}).count(),1);
      await hit('关闭任务面板',drawer);await reopen();
      await hit('打开任务：'+goal,summary);
      await hit('重试任务',drawer);await dispatched();
      const sent=await calls();
      assert.equal(sent.length,1);
      assert.equal(sent[0].taskId,first.taskId);
      assert.equal(sent[0].prompt.split(chosen).length,2);
      assert(!sent[0].prompt.includes(other));
      assert.deepEqual(Object.keys((await state()).tasks),ids);
      return;
    }
    await page.evaluate(async text=>{
      const runId='isolated-run',at=new Date().toISOString();
      const emit=(sequence,event)=>window.noteDispatchEmit({id:runId+'-'+sequence,sequence,sessionId:'isolated-session',runId,at,...event});
      emit(1,{status:'running'});
      emit(2,{status:'done',turnCompleted:true,stoppedConfirmed:true,reply:{id:'summary',text}});
      await window.noteDispatchRuntime.flushRuntime();
    },answer);
    await button('确认回复',drawer).first().waitFor();
    assert.match(await drawer.locator('.qps-activity li').last().innerText(),/首场开放座位八十个/);
    await hit('关闭任务面板',drawer);
    const task=button('打开任务：'+goal,summary);
    assert.match(await task.innerText(),/回复待确认/);
    await task.click();await button('确认回复',drawer).first().click();
    await button('提交成果',drawer).waitFor();
    assert.equal((await state()).collaboration.submissions.length,0);
    await hit('提交成果',drawer);
    const editor=page.locator('dialog.qd-output-dialog:visible');
    const body=editor.getByLabel('结果内容');
    assert.equal(await body.inputValue(),'');
    await hit('使用已确认回复',editor);
    assert.equal(await body.inputValue(),answer);
    assert.equal(await button('使用已确认回复',editor).count(),0);
    const revised=answer+'请会务组核实。';
    await body.fill(revised);await page.keyboard.press('Escape');
    await hit('取消',page.getByRole('dialog',{name:'放弃成果修改？'}));
    assert.equal(await body.inputValue(),revised);
    await hit('存草稿',editor);await editor.waitFor({state:'hidden'});
    await hit('关闭任务面板',drawer);await reopen();
    assert.match(await task.innerText(),/已确认回复 · 待交付/);
    await hit('提交成果',summary.locator('.qdl-panel'));
    assert.equal(await body.inputValue(),revised);
    assert.equal(await button('使用已确认回复',editor).count(),0);
    await hit('提交待验收',editor);await editor.waitFor({state:'hidden'});
    const record=await state();
    assert.deepEqual(Object.keys(record.tasks),ids);
    assert.equal(record.collaboration.submissions.length,1);
    assert.equal(record.collaboration.reviews.length,0);
    assert.equal(record.collaboration.tasks[ids[0]].status,'in_review');
    await shot('after-confirm-and-submit');
  }catch(error){await shot('failure-'+mode).catch(()=>{});throw error}
  finally{await page.close();assert.deepEqual(errors,[])}
}
try{
  for(const mode of ['receipt','background','method','plan','draft','edit','remove','revise','withdraw','clear','retry','delivery']){
    await scenario(mode);
    console.log('PASS',mode);
  }
}finally{await browser.close()}
