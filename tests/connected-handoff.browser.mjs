// Exercise live selection, the real project command bridge and receipt rendering together.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {installNoteBridge} from './note-dispatch-fixture.mjs';
import {pickWorkLink} from './fixtures/pick-work-link.mjs';

const url=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
const out=process.env.QUANDECK_UI_OUTPUT;
if(out)await mkdir(out,{recursive:true});
const ids=[
  ['codex','Codex'],['workbuddy','WorkBuddy'],['claude','Claude Code'],['dsh','DeepSeek Harness'],
  ['hermes','Hermes'],['antigravity','Antigravity'],['custom-editor','文稿编辑','antigravity'],
  ['custom-writer','写作专用','codex'],
];
const title='起草开放日启动会发言',projectName='开放日筹备';
const button=(root,name)=>root.getByRole('button',{name,exact:true});
await withIsolatedPage({viewport:{width:1344,height:820},locale:'zh-CN',timezoneId:'Asia/Shanghai',reducedMotion:'reduce'},async page=>{
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(10000);
  await page.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort());
  await installNoteBridge(page,{projectName,relayTasks:true,multiTurn:true,parallel:true,withBrief:true,agentProfiles:ids.slice(1)});
  await page.addInitScript(ids=>{
    const profiles=[...ids,['cursor','Cursor'],['opencode','OpenCode']].map(([id,name,tool=id])=>({
      id:'config-'+id,tool,agentId:id,displayName:name,scope:'application',projectPath:'/isolated/validation',
      connectionId:'app-'+id,capabilities:{dispatch:!['cursor','opencode'].includes(id)},
    }));
    window.liveProfiles=profiles;
    window.changeConnections=excluded=>{
      window.liveProfiles=profiles.filter(p=>p.agentId!==excluded);
      window.dispatchEvent(new Event('quandeck:gateway-tested'));
    };
    localStorage.setItem('quandeck.configured-agents.v1',JSON.stringify(profiles.map(p=>
      p.agentId==='workbuddy'?{...p,capabilities:undefined}:p)));
    window.addEventListener('DOMContentLoaded',()=>{
      window.quandeckDesktop.agentGateway=async path=>path==='/v1/connections'?{connections:window.liveProfiles}:{};
      window.dispatchEvent(new Event('quandeck:agent-configured'));
    });
  },ids);
  const drawer=page.locator('dialog.qps-task-drawer:visible').last();
  const change=drawer.getByLabel('选择执行 Agent',{exact:true});
  const current=()=>change.locator('option:checked').textContent();
  const trigger=drawer.locator('.qd-task-agent').filter({has:page.getByLabel('选择执行 Agent',{exact:true})});
  const execute=button(drawer,'使用新 Agent 执行');
  const live=drawer.locator('.qps-stream-agent');
  const image=async root=>root.locator('img').first().evaluate(async img=>{await img.decode();return img.currentSrc;});
  const calls=()=>page.evaluate(()=>window.noteDispatchCalls);
  const shot=async key=>{if(out)await page.screenshot({path:out+'/'+key+'.png',animations:'disabled',scale:'css'});};
  try{
    await page.goto(url,{timeout:60000});
    await button(page,'添加日程').click({timeout:60000});
    const todo=page.getByRole('dialog',{name:'新建待办'});
    await todo.getByLabel('待办内容').fill(title);
    await pickWorkLink(todo,'待办所属项目',projectName);
    await button(todo,'创建待办').click();
    await todo.waitFor({state:'hidden'});
    await button(page,'查看日程 '+title).waitFor();
    const card=page.getByRole('button',{name:new RegExp('查看任务 .*'+title)}).first();
    if(!await card.isVisible())await page.getByRole('region',{name:'任务管理',exact:true}).getByRole('button',{name:/^待处理/}).click();
    await card.click();
    await change.click();
    await change.locator('option[value="custom-writer"]').waitFor({state:'attached'});
    assert.equal(await change.inputValue(),'@auto');
    assert.doesNotMatch(await change.textContent(),/Cursor|OpenCode/);
    const logo=new Map();
    for(const [id,name,tool=id] of ids){
      const option=change.locator('option[value="'+id+'"]');
      assert.equal(await option.textContent(),name);
      const src=await option.evaluate(el=>new URL(JSON.parse(getComputedStyle(el,'::before').backgroundImage.slice(4,-1)),location.href).href);
      if(logo.has(tool))assert.equal(logo.get(tool),src);
      logo.set(tool,src);
    }
    assert.equal(new Set(logo.values()).size,6);
    await shot('agents');
    await page.keyboard.press('Escape');
    await change.selectOption('codex');
    await button(drawer,'启动任务').click();
    const picker=page.getByRole('dialog',{name:'选择任务素材'});
    if(await picker.isVisible())await button(picker,'不加素材，直接开始').click();
    await page.waitForFunction(()=>window.noteDispatchCalls.length===1);
    assert.equal(await image(live),logo.get('codex'));
    const initial=(await calls())[0];
    await page.evaluate(({projectId,taskId})=>window.noteDispatchStore.mutateRuntimeProject(projectId,d=>{
      d.project.notebookMemory={quotes:[],discussions:[],conversations:[
        {noteId:'n',turnId:'public',tasks:[taskId],at:new Date().toISOString(),request:'以天文馆亲子活动为主'},
        {noteId:'q',turnId:'other',tasks:['other'],at:new Date().toISOString(),request:'隔壁项目预算'},
      ]};
    }),initial);
    const order=[...ids.slice(1),ids[0]];
    for(const [i,[id,name,tool=id]] of order.entries()){
      // Leave the last reply in its ordinary waiting_reply state. No artificial restart.
      const text='第 '+(i+1)+' 版开场白，欢迎各位家长。';
      await page.evaluate(([i,text])=>window.completePart(i,text),[i,text]);
      await live.waitFor({state:'hidden'});
      if(i===7){
        await drawer.getByRole('button',{name:/^日程 · /}).click();
        const agenda=page.locator('dialog.qh-agenda-dialog:visible');
        await page.getByText(text,{exact:false}).first().waitFor();
        await agenda.locator('summary[aria-label=更多日程操作]').click();
        await button(agenda,'帮你记 · 日程原文').click();
        const source=page.locator('.qn-work-slot:visible');
        await source.first().waitFor();
        assert.equal(await source.count(),1);
        assert.match(await source.first().innerText(),/第 8 版开场白/);
        await source.getByRole('button',{name:/查看回复/}).click();
        assert.equal((await calls()).length,8);
      }
      await change.selectOption(id);
      await execute.waitFor();
      assert.equal(await image(trigger),logo.get(tool));
      assert.equal(await current(),name);
      assert.equal((await calls()).length,i+1);
      if(i===0){
        await page.evaluate(()=>window.changeConnections('workbuddy'));
        await change.locator('option[value=""]').waitFor({state:'attached'});
        assert.equal(await current(),'重新选择 Agent');
        assert(await execute.isDisabled());
        assert.equal(await change.locator('option[value="'+id+'"]').count(),0);
        await page.evaluate(()=>window.changeConnections());
        await change.selectOption(id);
        assert.equal((await calls()).length,1);
      }
      await execute.click();
      await page.waitForFunction(count=>window.noteDispatchCalls.length===count,i+2);
      const sent=(await calls()).at(-1);
      assert.equal(sent.agentId,id);
      assert.equal(sent.taskId,initial.taskId);
      assert.equal(sent.connectionId,id==='codex'?'isolated':'isolated-'+id);
      for(const part of [title,text,'天文馆亲子活动','默认只给最终正文','原授权不转移'])assert(sent.prompt.includes(part),part);
      assert.doesNotMatch(sent.prompt,/隔壁项目预算/);
      await page.evaluate(async n=>{
        await window.reportStep(n,{label:'任务执行'});
        await window.reportStep(n,{label:'核对活动地点 '+n});
      },i+1);
      await drawer.getByText('核对活动地点 '+(i+1),{exact:true}).first().waitFor();
      assert.equal(await image(live),logo.get(tool));
      assert.equal(await drawer.locator('.qps-stream-phase strong').innerText(),name);
      assert.equal(await live.locator('[data-provider]').getAttribute('data-provider'),tool);
      assert.equal(await image(trigger),logo.get(tool));
      if(i===0||id.startsWith('custom-'))await shot('active-'+id);
      if(i===3){
        await button(drawer,'关闭任务面板').click();
        await card.click();
        assert.equal(await image(live),logo.get(tool));
        assert.equal(await current(),name);
      }
    }
    await button(drawer,'暂停任务').click();
    const replacement=drawer.getByLabel('选择接手 Agent');
    await replacement.waitFor();
    await change.selectOption('workbuddy');
    assert.equal(await replacement.inputValue(),'workbuddy');
    await replacement.selectOption('custom-editor');
    assert.equal(await current(),'文稿编辑');
    assert.equal((await calls()).length,9);
    await page.evaluate(()=>window.changeConnections('custom-editor'));
    await button(drawer,'重新选择接手人').waitFor();
    assert(await button(drawer,'重新选择接手人').isDisabled());
    await replacement.selectOption('claude');
    assert.equal(await current(),'Claude Code');
    await page.evaluate(()=>window.changeConnections());
    await replacement.selectOption('custom-editor');
    await button(drawer,'让 文稿编辑 接手').click();
    await page.waitForFunction(()=>window.noteDispatchCalls.length===10);
    assert.equal((await calls())[9].connectionId,'isolated-custom-editor');
    assert.equal(await image(live),logo.get('antigravity'));
    await page.evaluate(()=>window.requestPermission(9));
    const permission=drawer.locator('.qd-permission-link');
    await button(permission,'前往权限设置').waitFor();
    assert.equal(await image(permission),logo.get('antigravity'));
    assert.match(await permission.innerText(),/文稿编辑/);
    assert.equal(await change.count(),0);
    assert.equal(await page.evaluate(()=>!!window.answeredPermission),false);
    await button(drawer,'关闭任务面板').click();
    const slot=page.locator('.qn-work-slot:visible');
    await slot.getByRole('button',{name:/打开任务/}).click();
    assert.equal(await image(permission),logo.get('antigravity'));
    await button(drawer,'关闭任务面板').click();
    await button(page.getByRole('navigation',{name:'主导航'}),'首页').click();
    await button(page,'查看日程 '+title).waitFor();
    if(!await card.isVisible())await page.getByRole('region',{name:'任务管理',exact:true}).getByRole('button',{name:/^待处理/}).click();
    await card.click();
    assert.equal(await image(permission),logo.get('antigravity'));
    assert.equal((await calls()).length,10);
    assert.deepEqual(errors,[]);
    await shot('reopened');
    console.log('PASS eight connected identities, two discussion-only exclusions, normal replies, note and calendar, disconnection, paused handoff, actual transport, permissions and reopen.');
  }catch(error){
    console.error((await drawer.innerText({timeout:1200}).catch(()=>'' )).slice(-900));
    await shot('error');
    throw error;
  }
});
