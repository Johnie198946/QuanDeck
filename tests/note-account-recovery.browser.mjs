import assert from 'node:assert/strict';
import {installNoteBridge} from './note-dispatch-fixture.mjs';
import {withBrowser} from './fixtures/isolated-chromium.mjs';
await withBrowser(async newPage=>{
const output=process.env.QUANDECK_UI_OUTPUT;
const title='展览日程', request='请重新安排会场布置时间。';

async function verify(retryInDrawer) {
  const page=await newPage({viewport:{width:1440,height:900},locale:'zh-CN'});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(7500);
  await page.route('**/*',r=>new URL(r.request().url()).origin===(process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173')?r.continue():r.abort());
  await installNoteBridge(page,{projectName:title,relayTasks:true});
  await page.addInitScript(({title,request})=>{
    const at=new Date().toISOString();
    const note={id:'hall',title,body:request,revision:1,createdAt:at,updatedAt:at,attachments:[],expansions:[],history:[]};
    localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,notes:[note],decisions:[]}));
    window.rejectNextDispatch='Agent 连接准备超时（account/read）';
  },{title,request});
  const button=(where,name)=>where.getByRole('button',{name,exact:true});
  await page.goto(process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173');
  await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'帮你记',exact:true}).click();
  await button(page,title).click();
  const editor=page.getByRole('textbox',{name:'笔记正文'});
  await editor.evaluate(root=>{
    root.focus();
    const range=new Range();range.selectNodeContents(root);
    getSelection().removeAllRanges();getSelection().addRange(range);
  });
  await button(page,'发送选段到项目').click();
  const send=page.getByRole('dialog',{name:'发送到项目'});
  await button(send,'发送任务').click();
  await button(page,'重试派发原任务').waitFor();
  const reason='读取 Codex 账户信息超时，任务尚未发送。请稍后重试。';
  assert.ok((await page.locator('dialog[open]').innerText()).includes(reason));
  assert.equal(await page.evaluate(()=>window.noteDispatchCalls.length),1);
  if (!retryInDrawer) {
    await button(page,'重试派发原任务').focus();
    await page.keyboard.press('Enter');
  } else {
    await button(page.getByRole('dialog',{name:'派发需要处理'}),'查看任务').click();
    const drawer=page.locator('dialog.qps-task-drawer[open]');
    await drawer.waitFor();
    await drawer.getByText('任务处理',{exact:true}).click();
    await drawer.getByText(reason,{exact:true}).first().waitFor();
    assert.ok(await button(drawer,'重试发送').isEnabled());
    assert.ok(await button(drawer,'重试任务').isEnabled());
    assert.ok(await button(drawer,'废止任务').isEnabled());
    assert.match(await drawer.innerText(),/未发送/);
    assert.doesNotMatch(await drawer.innerText(),/account\/read|受理结果未知|请先停止|执行中断/);
    const retry=button(drawer,'重试发送');
    const colors=await retry.evaluate(el=>{
      const style=getComputedStyle(el);
      return [style.color,style.backgroundColor];
    });
    assert.notEqual(colors[1],'rgba(0, 0, 0, 0)','a portalled primary button must have its own background');
    assert.notEqual(colors[0],colors[1],'retry text must be visible');
    if(output)await page.screenshot({path:output+'/account-retry.png'});
    await button(drawer,'重试发送').click();
  }
  await page.waitForFunction(()=>window.noteDispatchCalls.length===2);
  await page.waitForFunction(async()=>Object.values((await window.noteDispatchStore.load()).sessions).some(s=>s.dispatchPhase==='acknowledged'));
  const state=await page.evaluate(async()=>{
    const snapshot=await window.noteDispatchStore.load();
    return {tasks:Object.keys(snapshot.tasks).length,calls:window.noteDispatchCalls};
  });
  assert.equal(state.tasks,1);
  assert.equal(state.calls.length,2);
  const [first,retry]=state.calls;
  assert.equal(first.taskId,retry.taskId);
  assert.notEqual(first.dispatchId,retry.dispatchId);
  assert.ok(retry.relay && retry.prompt.includes(request));
  assert.equal(retry.sourceSessionId,undefined);
  assert.deepEqual(errors,[]);
  console.log('PASS',retryInDrawer?'drawer':'note','retry after metadata timeout reuses the saved task');
  await page.context().close();
}

  await verify(true);
  await verify(false);
});
