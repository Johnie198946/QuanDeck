import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {installNoteBridge} from './note-dispatch-fixture.mjs';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const base=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const output=process.env.QUANDECK_UI_OUTPUT || 'output/automatic-routing';
await mkdir(output,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const button=(parent,name)=>parent.getByRole('button',{name,exact:true});
const goal='调研会场的交通条件，评估活动预算，核对场地容量，汇总成一份建议';
const noteTitle='活动筹备',secret='不要发送这里的私人联系方式。';
const projectName='六月分享会';
async function run(channel){
  const action=channel==='selection'?goal:'周六组织线下分享会，45 人参加。';
  const errors=[];
  const page=await browser.newPage({viewport:{width:1440,height:930},locale:'zh-CN'});
  const take=(element,name)=>element.screenshot({path:output+'/'+name+'.png',animations:'disabled'});
  page.setDefaultTimeout(12000);
  page.on('pageerror',e=>errors.push(e.message));
  try{
    await page.addInitScript(({noteTitle,action,secret})=>{
      const at=new Date().toISOString();
      localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,decisions:[],notes:[
        {id:'meeting',title:noteTitle,body:action+'\n\n'+secret,createdAt:at,updatedAt:at,revision:1,attachments:[],expansions:[],history:[]},
      ]}));
    },{noteTitle,action,secret});
    await installNoteBridge(page,{projectName,relayTasks:true,parallel:true,agentCount:3});
    await page.goto(base);
    const nav=page.getByRole('navigation',{name:'主导航'});
    const drawer=page.locator('dialog.qps-task-drawer');
    if(channel==='note'||channel==='pin'||channel==='selection'){
      await button(nav,'帮你记').click();
      const editor=page.getByRole('textbox',{name:'笔记正文'});
      if(!await editor.getByText(action,{exact:true}).isVisible())await page.getByRole('button',{name:new RegExp(noteTitle)}).first().click();
      await editor.getByText(action,{exact:true}).waitFor();
      const points=await editor.evaluate((el,text)=>{
        const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
        while(walker.nextNode())if(walker.currentNode.data.includes(text)){
          const node=walker.currentNode,start=node.data.indexOf(text);
          const range=new Range();range.setStart(node,start);range.setEnd(node,start+text.length);
          const r=range.getBoundingClientRect();return [r.left+1,r.right-1,r.top+r.height/2];
        }
      },action);
      await page.mouse.move(points[0],points[2]);await page.mouse.down();
      await page.mouse.move(points[1],points[2],{steps:10});await page.mouse.up();
      await button(page,'发送选段到帮你管').click();
      const dialog=page.locator('dialog.qd-handoff-dialog');
      if(channel!=='selection')await dialog.getByLabel('给 AI 的消息').fill(goal);
      assert.equal(await dialog.getByLabel('交给谁').inputValue(),'@auto');
      assert.equal(await dialog.locator('.qd-parallel-edit').count(),0);
      if(channel==='pin'){
        await dialog.getByLabel('交给谁').selectOption('antigravity');
        await button(dialog,'发给 Antigravity').click();
        await dialog.waitFor({state:'hidden'});
        const runs=await page.evaluate(()=>window.noteDispatchCalls);
        assert.deepEqual(runs.map(run=>run.agentId),['antigravity']);
        assert(!runs[0].parallelGroupId);
        return;
      }
      await take(dialog,'auto-'+channel);
      await button(dialog,'发送任务').click();
      await dialog.waitFor({state:'hidden'});
    }else if(channel==='home'||channel==='edit'){
      const board=page.getByRole('region',{name:'任务管理',exact:true});
      await button(board,'新建任务').click();
      const create=page.getByRole('dialog',{name:'新建任务'});
      await create.getByRole('combobox').selectOption({label:projectName});
      await button(create,'下一步').click();
      await create.getByLabel('任务名称').fill(goal);
      if(channel==='edit'){
        await create.getByLabel('执行方式').selectOption('@adjust');
        await create.locator('.qf-agent').first().click();
        await create.getByLabel('分工 1 的要求').fill('只查公共交通');
        await take(create,'auto-edit-first');
      }
      await button(create,'创建并执行').click();
      await create.waitFor({state:'hidden'});
      await drawer.locator('.qd-parallel-progress').waitFor();
      if(channel==='home')await take(drawer,'auto-home');
      const route=await page.evaluate(async()=>{
        const [project]=await window.noteDispatchRuntime.listProjects();
        return Object.values(project.tasks).find(t=>t.parallel)?.routing?.mode;
      });
      assert.equal(route,channel==='edit'?'manual':'auto');
    }else{
      await button(nav,'帮你管').click();
      const entry=page.locator('.qr-project-open').filter({hasText:projectName});
      if(await entry.isVisible())await entry.click();
      await button(page,'任务计划').click();
      const progress=page.getByRole('region',{name:'任务进展',exact:true});
      await button(progress,'新建任务').click();
      const create=page.getByRole('dialog',{name:'新建任务'});
      await create.getByLabel('任务名称').fill(goal);
      await take(create,'auto-create');
      await button(create,channel==='save'?'仅创建':'创建并执行').click();
      await create.waitFor({state:'hidden'});
      await drawer.waitFor();
      if(channel==='save'){
        assert.equal(await page.evaluate(()=>window.noteDispatchCalls.length),0);
        await take(drawer,'auto-ready');
        await button(drawer,'选择执行 Agent').click();
        await take(drawer,'auto-menu');
        await button(drawer,'调整分工').click();
        assert.equal(await drawer.locator('.qf-agent[data-state=selected]').count(),3);
        await drawer.locator('.qf-agent[data-agent=codex]').click();
        assert.match(await drawer.getByLabel('分工 1 的要求').inputValue(),/交通/);
        await take(drawer,'auto-override');
        await button(drawer,'取消分工').click();
        assert.equal(await page.evaluate(()=>window.noteDispatchCalls.length),0);
        return;
      }
    }
    await page.waitForFunction(()=>window.noteDispatchCalls.length===3);
    const runs=await page.evaluate(()=>window.noteDispatchCalls);
    assert.equal(new Set(runs.map(r=>r.agentId)).size,3);
    assert.equal(new Set(runs.map(r=>r.taskId)).size,1);
    assert(runs.every(r=>r.parallelGroupId===runs[0].parallelGroupId && r.workItemId));
    if(channel==='edit')assert.match(runs[0].prompt,/只查公共交通/);
    if(channel==='note'||channel==='selection')for(const r of runs)assert(r.prompt.includes(action) && !r.prompt.includes(secret));
    if(channel==='project'){
      await drawer.locator('.qd-parallel-progress').waitFor();
      await take(drawer,'auto-running');
      await page.evaluate(()=>window.exhaustQuota(0));
      await page.waitForFunction(()=>window.noteDispatchCalls.length===4);
      const takeover=await page.evaluate(()=>window.noteDispatchCalls[3]);
      assert.equal(takeover.agentId,'antigravity');assert.equal(takeover.workItemId,runs[0].workItemId);
      await take(drawer,'auto-takeover');
    }
    const extra=channel==='project'?1:0;
    await page.evaluate(async extra=>{
      await window.completePart(extra?3:0,'地铁直达，步行五分钟。');
      await window.completePart(1,'预算允许 4000 元。');
      await window.completePart(2,'东厅有 50 个座位。');
    },extra);
    await page.waitForFunction(n=>window.noteDispatchCalls.length===n,4+extra);
    const final=await page.evaluate(()=>window.noteDispatchCalls.at(-1));
    for(const s of ['五分钟','4000','50 个座位'])assert(final.prompt.includes(s));
    assert(!final.workItemId);
    const text='推荐东厅，座位足够，交通便利，费用在预算内。';
    await page.evaluate(([n,t])=>window.completePart(n,t),[3+extra,text]);
    if(channel==='project'){
      await drawer.getByText(text,{exact:false}).first().waitFor();
      assert.equal(await button(drawer,'合并结果').count(),0);
      await take(drawer,'auto-final');
    }
    assert.equal(await page.evaluate(()=>window.noteDispatchCalls.length),4+extra);
    assert.deepEqual(errors,[]);
  }catch(e){
    console.error(channel,(await page.locator('body').innerText()).slice(-600));
    await take(page,'auto-'+channel+'-error');
    throw e;
  }finally{await page.close();}
}
try {
  for (const channel of ['home','edit','project','note','selection','save','pin']){
    await run(channel);console.log('PASS automatic dispatch '+channel);
  }
}finally{await browser.close();}
