import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {installNoteBridge} from './note-dispatch-fixture.mjs';

import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const out=process.env.QUANDECK_UI_OUTPUT||'output/project-continuation';
await mkdir(out,{recursive:true});
await withIsolatedPage({timezoneId:'Asia/Shanghai',locale:'zh-CN',viewport:{width:1440,height:900}},async page=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(8500);
  const projectName='声场调试',task='核对两轮测试';
  const button=(name,root=page)=>root.getByRole('button',{name,exact:typeof name==='string'});
  const shot=name=>page.screenshot({path:join(out,'continuation-'+name+'.png'),animations:'disabled'});
  const desk=page.locator('.qpm-view:visible');
  const panel=page.getByRole('dialog',{name:task,exact:true});
  const banner=desk.locator('.qpm-uploaded');
  const calls=()=>page.evaluate(()=>window.noteDispatchCalls);
  async function file(name,content){
    await desk.getByLabel('上传项目资料').setInputFiles({name,mimeType:'text/csv',buffer:Buffer.from(content)});
    await banner.getByText(new RegExp(name)).first().waitFor();
  }
  async function finish(run,text){
    await page.evaluate(async({run,text})=>{
      const emit=(sequence,event)=>window.noteDispatchEmit({id:run+'-'+sequence,sequence,sessionId:'isolated-session',runId:run,
        at:new Date().toISOString(),...event});
      emit(1,{status:'running'});
      emit(2,{status:'done',turnCompleted:true,stoppedConfirmed:true,reply:{id:run+'-result',text}});
      await window.noteDispatchRuntime.flushRuntime();
    },{run,text});
  }
  try {
    await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
    await installNoteBridge(page,{projectName,multiTurn:true});
    await page.goto(origin);
    await button('打开项目：'+projectName).click();
    await button('成果笔记').click();
    // Exercise the actual bridge, file selection and commands. Only transport and
    // the native file store are replaced with isolated in-memory test doubles.
    await page.evaluate(()=>{
      const host=window.quandeckDesktop;
      const originals=new Map();
      const save=host.saveAttachment;
      host.saveAttachment=async(id,file)=>{
        if(id!=='personal-knowledge')return save(id,file);
        const ref=crypto.randomUUID();
        originals.set(ref,file);
        return {id:ref,name:file.name,type:file.type,size:file.bytes.byteLength};
      };
      window.copies=[];
      host.copyCanvasFile=async(noteId,ref,id)=>{
        const note=JSON.parse(await host.readKnowledge()).notes.find(note=>note.id===noteId);
        if(!note?.records?.some(r=>r.project?.id===id&&r.attachments.some(a=>a.id===ref)))throw Error('原件不在当前项目');
        const file=originals.get(ref);
        window.copies.push({id,ref,text:new TextDecoder().decode(file.bytes)});
        return save(id,{...file,contentAddressed:true});
      };
    });
    await file('首轮.csv','场次,分贝\n1,71');
    await button('用此资料建任务',banner).click();
    const create=page.getByRole('dialog',{name:'新建任务'});
    await create.getByLabel('任务名称').fill(task);
    await create.getByLabel('输出物').fill('分贝变化表');
    await button('创建任务',create).click();
    await panel.waitFor();
    assert.equal((await calls()).length,0);
    await button('启动任务',panel).click();
    await page.waitForFunction(()=>window.noteDispatchCalls.length===1);
    const first=(await calls())[0];
    assert.match(first.prompt,/首轮\.csv/);
    await finish('isolated-run','第一次记录为 71 分贝。请提供第二轮数据。');
    await button('关闭任务面板',panel).click();
    await file('复测.csv','场次,分贝\n2,64');
    assert.equal((await calls()).length,1);
    await button('继续已有任务',banner).click();
    const dialog=page.getByRole('dialog',{name:'继续已有任务'});
    await button(/核对两轮测试/,dialog).click();
    await dialog.getByRole('textbox').fill('按第二轮数据更新分贝变化表。');
    await shot('confirm');
    await button('交给 Agent 继续',dialog).click();
    await panel.waitFor();
    await page.waitForFunction(()=>window.noteDispatchCalls.length===2);
    const second=(await calls())[1];
    assert.equal(second.taskId,first.taskId);
    assert.equal(second.projectId,first.projectId);
    assert.equal(second.sourceSessionId,'isolated-session');
    assert.match(second.prompt,/按第二轮数据更新分贝变化表/);
    assert.match(second.prompt,/复测\.csv/);
    const evidence=await page.evaluate(async id=>{
      const snapshot=(await window.noteDispatchStore.listProjects())[0];
      const inputs=snapshot.tasks[id].inputs;
      const {taskInputDeliveryState}=await import('/src/data/projections/projectSpaceTaskActivity.ts');
      return {copies:window.copies,input:inputs.at(-1),count:inputs.length,delivery:taskInputDeliveryState(snapshot,snapshot.tasks[id].id,undefined,inputs.at(-1).id)};
    },first.taskId);
    assert.equal(evidence.count,1);
    assert.equal(evidence.delivery,'accepted');
    assert.equal(evidence.input.attachments[0].name,'复测.csv');
    assert.equal(evidence.input.materialRefs.length,1);
    assert.deepEqual(evidence.copies.map(item=>item.text),['场次,分贝\n1,71','场次,分贝\n2,64']);
    await finish('isolated-run-1','第二次为 64 分贝，较第一次降低 7 分贝。');
    await shot('received');
    await button('关闭任务面板',panel).click();
    await desk.locator('.qpm-live').getByText(/较第一次降低 7 分贝/).first().waitFor();
    await file('核对.csv','场次,分贝\n3,65');
    await button('继续已有任务',banner).click();
    await button(/核对两轮测试/,dialog).click();
    await dialog.getByRole('textbox').fill('把第三次核对数据列入表中。');
    // Refuse one transport action without losing the stored input. A retry must
    // resolve the original input, rather than creating a second task or receipt.
    await page.evaluate(()=>{
      const host=window.quandeckDesktop,send=host.command;
      host.command=async(name,args)=>{
        if(['replyToResult','controlSession','retryDispatch','dispatchProjectTask'].includes(name)){
          host.command=send;
          return {ok:false,message:'模拟临时连接中断'};
        }
        return send(name,args);
      };
    });
    await button('交给 Agent 继续',dialog).click();
    await panel.getByText('尚无受理回执',{exact:true}).waitFor();
    assert.equal((await calls()).length,2);
    await shot('pending');
    await button('重新发送',panel).click();
    await page.waitForFunction(()=>window.noteDispatchCalls.length===3);
    await button('重新发送',panel).waitFor({state:'hidden'});
    const retry=(await calls()).at(-1);
    assert.equal(retry.taskId,first.taskId);
    assert.equal(retry.sourceSessionId,'isolated-session');
    assert.match(retry.prompt,/把第三次核对数据列入表中/);
    assert.match(retry.prompt,/核对\.csv/);
    assert.equal(await page.evaluate(async id=>(await window.noteDispatchStore.listProjects())[0].tasks[id].inputs.length,first.taskId),2);
    assert.deepEqual(errors,[]);
    console.log('PASS selected originals, explicit dispatch, same task and session, failed submission retained, retry without duplication');
  } catch(error){
    await shot('error');
    console.error(errors,await page.locator('body').innerText().then(t=>t.slice(-700)));
    throw error;
  }
});
