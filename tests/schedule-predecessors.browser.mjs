import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {openWorkspace} from './fixtures/workspace-ready.mjs';
import {installNoteBridge} from './note-dispatch-fixture.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const out=process.env.QUANDECK_UI_OUTPUT||'output/schedule-predecessors';
await mkdir(out,{recursive:true});
const title='拟定展览手册提纲',prior='核对首批借展清单';

await withIsolatedPage({viewport:{width:1440,height:880},timezoneId:'Asia/Shanghai',locale:'zh-CN',reducedMotion:'reduce'},async page=>{
  page.setDefaultTimeout(18000);
  const errors=[];
  page.on('pageerror',error=>{console.error(error.message);errors.push(error.message)});
  page.on('response',r=>{if(r.status()>=400)console.warn(r.status(),r.url().slice(0,120));});
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  await installNoteBridge(page,{projectName:'校园展览'});
  await openWorkspace(page,origin);
  const ids=await page.evaluate(async({title,prior})=>{
    const api=window.noteDispatchStore;
    const {noteTaskKey}=await import('/src/data/noteTaskSource.ts');
    const {project:{id}}=await api.load();
    const check=result=>{if(!result.ok)throw Error(result.message);return result};
    const add=async text=>check(await api.createTaskWithAttachments(text,[],id,undefined,'manual')).taskId;
    const finish=async(text,manual)=>{
      const taskId=await add(text);
      check(await api.endTask(id,taskId,undefined,(await api.load()).collaboration.tasks[taskId].version,{manual}));
      return taskId;
    };
    const done=await finish(prior,'complete');
    await finish('已废止的选址方案','discard');
    const pending=await add('预订下次评审场地');
    const noteId='exhibition',todoId='outline',at=new Date().toISOString();
    const name='日程待办';
    localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,decisions:[],notes:[{
      id:noteId,title:name,body:title,revision:1,createdAt:at,updatedAt:at,attachments:[],history:[],expansions:[],
      todos:[{id:todoId,text:title,lineIndex:0,createdAt:at,dueAt:at}]}]}));
    const task=check(await api.createTaskWithAttachments(title,[],id,{
      key:noteTaskKey(noteId,0,title),title:name,noteSource:{noteId,todoId,lineIndex:0},sourceDueAt:at,
      organization:{expectedRevision:(await api.load()).projectPlanning?.revision??0,personal:true}
    })).taskId;
    return {task,done,pending};
  },{title,prior});
  const sheet=page.locator('dialog.qps-task-drawer:modal');
  const edit=sheet.getByRole('button',{name:'编辑排期：'+title,exact:true});
  const dialog=page.getByRole('dialog',{name:'任务排期',exact:true});
  const select=dialog.getByRole('combobox',{name:'排期前置任务'});
  const checkCompact=async()=>{
    assert.equal(await dialog.getByText('最近的项目任务',{exact:true}).count(),0);
    assert.equal(await dialog.getByText('调整前置任务时会提示顺延，派工方式保持不变').count(),0);
    assert.equal(await dialog.getByRole('button',{name:new RegExp(prior)}).count(),0);
  };
  const read=()=>page.evaluate(async({task,done})=>{
    const snapshot=await window.noteDispatchStore.load();
    return {link:snapshot.projectPlanning?.scheduleAfter?.[task]??null,
      deps:snapshot.collaboration.tasks[task].dependencies,manual:snapshot.tasks[done].manualClosure?.manual};
  },ids);
  const save=async()=>{
    await dialog.getByRole('button',{name:'保存排期'}).click();
    await dialog.waitFor({state:'hidden'});
  };
  const open=async()=>{
    await openWorkspace(page);
    await page.getByRole('region',{name:'任务管理',exact:true}).getByRole('button',{name:'查看任务 '+title,exact:true}).click();
    await edit.click();
    await dialog.waitFor();
  };
  await open();
  assert.equal(await select.inputValue(),'');
  assert.deepEqual(await select.locator('option').evaluateAll(nodes=>nodes.map(node=>node.value)),['',ids.done,ids.pending]);
  await checkCompact();
  assert.match(await select.locator('option').nth(1).innerText(),new RegExp('已手动完成.*'+prior));
  await dialog.screenshot({path:join(out,'schedule-history.png'),animations:'disabled'});
  await select.selectOption(ids.done);
  assert.equal(await select.inputValue(),ids.done);
  assert.equal((await read()).link,null,'choosing a source does not save it');
  await dialog.getByRole('button',{name:'取消',exact:true}).press('Enter');
  await dialog.waitFor({state:'hidden'});
  await edit.press('Enter');
  assert.equal(await select.inputValue(),'');
  await select.selectOption(ids.done);
  await save();
  assert.deepEqual(await read(),{link:ids.done,deps:[],manual:'complete'});
  await open();
  assert.equal(await select.inputValue(),ids.done);
  await checkCompact();
  assert(await dialog.getByText('前置任务尚无计划结束日期。',{exact:true}).isVisible());
  await page.setViewportSize({width:390,height:680});
  assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await dialog.screenshot({path:join(out,'schedule-history-narrow.png'),animations:'disabled'});
  await select.selectOption('');
  await save();
  assert.deepEqual(await read(),{link:null,deps:[],manual:'complete'});
  assert.deepEqual(errors,[]);
  console.log('PASS project schedule history · note task, keyboard, pointer, cancel, save, reload, narrow window and unlink');
});
