import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {installNoteBridge} from './note-dispatch-fixture.mjs';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const base=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const output=process.env.QUANDECK_UI_OUTPUT || 'output/automatic-routing';
await mkdir(output,{recursive:true});
assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/);
const button=(parent,name)=>parent.getByRole('button',{name,exact:true});
const goal='调研会场的交通条件，评估活动预算，核对场地容量，汇总成一份建议';
const noteTitle='活动筹备',secret='不要发送这里的私人联系方式。';
const projectName='六月分享会';
// The same flow is used on three different surfaces. Check actual painted
// positions to catch a light-on-light label or a logo detached from its route.
async function checkFlow(parent,editable=false){
  const stage=parent.locator('.qf-stage');
  await stage.waitFor();
  await stage.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const issues=await stage.evaluate((el,editable)=>{
    const errors=[];
    if(getComputedStyle(el).backgroundColor!=='rgb(255, 255, 255)')errors.push('background');
    const rect=el.getBoundingClientRect();
    const rails=el.querySelectorAll('.qf-rail');
    const luminance=node=>{
      const rgb=getComputedStyle(node).color.match(/[0-9]+/g).slice(0,3).map(x=>Number(x)/255)
        .map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
      return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];
    };
    el.querySelectorAll('.qf-agent').forEach((agent,i)=>{
      const lens=agent.querySelector('.qf-lens').getBoundingClientRect();
      const rail=rails[i],end=rail.getPointAtLength(rail.getTotalLength()).matrixTransform(rail.getScreenCTM());
      if(Math.abs(end.x-lens.left-lens.width/2)>2 || Math.abs(end.y-lens.top-lens.height/2)>2)errors.push('detached lens '+i);
      const caption=agent.querySelector('.qf-caption').getBoundingClientRect();
      const main=agent.querySelector(editable?'strong':'.qf-duty').getBoundingClientRect();
      if(editable && (main.top<lens.bottom || caption.top<main.bottom-1))errors.push('overlap '+i);
      if(!editable && (main.left<lens.right || main.right>caption.left && main.bottom>caption.top))errors.push('role '+i);
      if(caption.right>rect.right+1 || caption.bottom>rect.bottom+1)errors.push('outside '+i);
      for(const node of agent.querySelectorAll('strong,.qf-caption,.qf-duty')){
        if(1.05/(luminance(node)+.05)<4.5)errors.push('low contrast '+node.innerText);
      }
    });
    return errors;
  },editable);
  assert.deepEqual(issues,[]);
}
function run(channel){
  const action=channel==='selection'?goal:'周六组织线下分享会，45 人参加。';
  const errors=[];
  return withIsolatedPage({viewport:{width:1440,height:930},locale:'zh-CN'},page=>exercise(page,channel,action,errors));
}
async function exercise(page,channel,action,errors){
  await page.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
  const take=async(element,name)=>{
    await page.waitForFunction(()=>Array.from(document.querySelectorAll('.qd-master details[open]'))
      .every(el=>Number(getComputedStyle(el,'::details-content').opacity)>.99));
    return element.screenshot({path:output+'/'+name+'.png',animations:'disabled'});
  };
  page.setDefaultTimeout(12000);
  page.on('pageerror',e=>errors.push(e.message));
  try{
    await page.addInitScript(({noteTitle,action,secret})=>{
      const at=new Date().toISOString();
      localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,decisions:[],notes:[
        {id:'meeting',title:noteTitle,body:action+'\n\n'+secret,createdAt:at,updatedAt:at,revision:1,attachments:[],expansions:[],history:[]},
      ]}));
    },{noteTitle,action,secret});
    const decisionPlan={coordinator:'A1',criteria:['核实 45 人的实际容量'],backups:['A2','A3'],
      assignments:['调研会场的交通条件','评估活动预算','核对场地容量'].map((instruction,i)=>({agent:'A'+(i+1),instruction,quote:instruction}))};
    const corrections=channel==='master-only'?[
      {source:1,round:1,keep:['场地基础价 3000 元'],reason:'只采纳基础价',instruction:'核实含税总额'},
      {source:1,round:2,reason:'税率没有依据',instruction:'对照当月的含税凭据'},
      {source:1,round:3,reason:'没有拿到新凭据',instruction:'补齐税价证据'},
    ]:channel==='repair'?[{source:2,instruction:'核实含税总额，预算不超过四千元'}]:undefined;
    await installNoteBridge(page,{projectName,relayTasks:true,parallel:true,agentCount:3,decisionPlan,corrections});
    await page.goto(base);
    const nav=page.getByRole('navigation',{name:'主导航'});
    await nav.waitFor({timeout:60000});
    const drawer=page.locator('dialog.qps-task-drawer');
    if(channel==='note'||channel==='pin'||channel==='selection'){
      await button(nav,'帮你记').click();
      const editor=page.getByRole('textbox',{name:'笔记正文'});
      if(!await editor.getByText(action,{exact:true}).isVisible())await page.getByRole('button',{name:new RegExp(noteTitle)}).first().click();
      await editor.getByText(action,{exact:true}).waitFor();
      if(channel==='pin'){
        await button(page,'安排工作').click();
        const task=page.getByRole('dialog',{name:'安排工作',exact:true});
        await task.getByLabel('希望交付什么？').fill(goal);
        await task.getByLabel('执行方式',{exact:true}).selectOption('antigravity');
        await button(task,'发送任务').click();
        await task.waitFor({state:'hidden'});
        const runs=await page.evaluate(()=>window.noteDispatchCalls);
        assert.deepEqual(runs.map(run=>run.agentId),['antigravity']);
        assert(!runs[0].parallelGroupId);
        return;
      }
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
      await button(page,'发送选段到项目').click();
      const dialog=page.locator('dialog.qd-handoff-dialog');
      if(channel!=='selection')await dialog.getByLabel('给 AI 的消息').fill(goal);
      await button(dialog,'并行分工').waitFor();
      assert.equal(await dialog.getByLabel('交给谁').inputValue(),'@auto');
      assert.equal(await dialog.locator('.qd-parallel-edit').count(),0);
      await take(dialog,'auto-'+channel);
      await button(dialog,'发送任务').click();
      await dialog.waitFor({state:'hidden'});
    }else if(channel==='home'||channel==='edit'||channel==='master-only'){
      const board=page.getByRole('region',{name:'任务管理',exact:true});
      await button(board,'新建任务').click();
      const create=page.getByRole('dialog',{name:'新建任务'});
      await create.getByRole('combobox').selectOption({label:projectName});
      await button(create,'下一步').click();
      await create.getByLabel('任务名称').fill(goal);
      if(channel==='master-only'){
        await button(create,'并行分工').click();
        await create.locator('.qf-agent[data-agent=codex]').click();
        await button(create,'移除分工 1').click();
        assert.equal(await create.getByLabel('主 Agent',{exact:true}).inputValue(),'codex');
        const sole=create.locator('.qf-agent[data-state=selected]');
        assert.equal(await sole.count(),1);
        if(!await create.getByLabel('分工 1 的要求').isVisible())await sole.click();
        await create.getByLabel('分工 1 的要求').fill('只查场租和含税总额');
        await take(create,'master-only-plan');
      }
      if(channel==='edit'){
        await button(create,'并行分工').click();
        await create.locator('.qf-agent[data-state=available]').first().click();
        await create.locator('.qf-agent').first().click();
        await create.getByLabel('分工 1 的要求').fill('只查公共交通');
        await take(create,'auto-edit-first');
        await checkFlow(create,true);
      }
      await button(create,'创建并执行').click();
      await create.waitFor({state:'hidden'});
      await drawer.locator('.qd-parallel-progress').waitFor();
      if(channel==='home')await take(drawer,'auto-home');
      const route=await page.evaluate(async()=>{
        const [project]=await window.noteDispatchRuntime.listProjects();
        return Object.values(project.tasks).find(t=>t.routing?.master)?.routing?.mode;
      });
      assert.equal(route,['edit','master-only'].includes(channel)?'manual':'auto');
      if(channel==='master-only'){
        await page.waitForFunction(()=>window.noteDispatchCalls.length===1);
        await button(drawer,'查看主 Agent 的任务理解与评估').click();
        await drawer.getByText(/逐项比对原始来源/).first().waitFor();
        await drawer.getByText(/核实 45 人的实际容量/).first().waitFor();
        await take(drawer,'master-only-method');
        await drawer.locator('.qd-master > details > summary').click();
        await page.evaluate(()=>window.completePart(0,'场地基础价 3000 元，旧税价 7500 元。'));
        await page.waitForFunction(()=>window.noteDispatchCalls.length===2);
        await page.evaluate(()=>window.completePart(1,'凭印象含税约 5200 元。'));
        await page.waitForFunction(()=>window.noteDispatchCalls.length===3);
        await drawer.getByText('第 3 轮 · 整改中',{exact:true}).waitFor();
        await drawer.locator('.qf-agent').first().click();
        await drawer.getByText(/第 1 轮 · 部分可行/).first().waitFor();
        await drawer.getByText(/采用　场地基础价 3000 元/).first().waitFor();
        await drawer.getByText(/第 2 轮 · 完全不行/).first().waitFor();
        await take(drawer,'master-only-corrections');
        await page.evaluate(()=>window.completePart(2,'无法确认 4400 元报价。'));
        await page.waitForFunction(()=>window.noteDispatchCalls.length===4);
        const {records,calls,history}=await page.evaluate(()=>({
          records:window.nativeRuns,calls:window.noteDispatchCalls,history:window.agentDecisionRequests}));
        assert.equal(records.length,4);
        assert.equal(new Set(records.map(r=>r.sessionId)).size,4);
        assert.equal(records[0].agentId,'codex');
        assert(records.slice(1).every(r=>r.agentId!=='codex' && r.workItemId && r.stoppedConfirmed));
        assert.equal(new Set(records.slice(1).map(r=>r.workItemId)).size,3);
        assert.equal(history.length,4);
        assert(history.every(h=>h.sourceSessionId===records[0].sessionId));
        assert.equal(calls[3].sessionId,records[0].sessionId);
        assert.match(calls[3].prompt,/场地基础价 3000 元/);
        assert.match(calls[3].prompt,/补齐税价证据/);
        assert.doesNotMatch(calls[3].prompt,/7500|5200|4400/);
        assert.doesNotMatch(calls[2].prompt,/7500|5200|场地基础价 3000 元/);
        await page.evaluate(()=>window.interruptExecution(3));
        await drawer.getByText(/主会话执行中断/).first().waitFor();
        await take(drawer,'master-only-interrupted');
        await button(drawer,'在原会话继续').click();
        await page.waitForFunction(()=>window.noteDispatchCalls.length===5);
        const resumed=await page.evaluate(()=>window.noteDispatchCalls[4]);
        assert.equal(resumed.sessionId,records[0].sessionId);
        assert.equal(resumed.runId,records[0].runId);
        assert.match(resumed.prompt,/场地基础价 3000 元/);
        assert.doesNotMatch(resumed.prompt,/7500|5200|4400/);
        const answer='已核实基础价 3000 元，含税总价待确认。';
        await page.evaluate(text=>window.completePart(4,text),answer);
        await drawer.getByText(answer,{exact:false}).first().waitFor();
        await button(drawer,'确认回复').waitFor();
        assert.equal(await button(drawer,'确认并完成').count(),0);
        await drawer.getByText('分工仍有缺项，确认回复不会完成任务',{exact:true}).waitFor();
        await take(drawer,'master-only-result');
        const sources=drawer.getByRole('tablist',{name:'结果来源'});
        await sources.getByRole('tab',{name:/^分工 1 ·/}).click();
        const part=drawer.locator('.qps-source-answer');
        await part.getByText(/无法确认 4400/).waitFor();
        await button(part,'查看分工与评估 · 完全不行').click();
        await part.getByText('没有拿到新凭据',{exact:true}).waitFor();
        const round=part.getByLabel('分工轮次');
        assert.equal(await round.locator('option').count(),3);
        await round.selectOption('2');
        await part.getByText(/5200/).waitFor();
        await round.selectOption('1');
        await part.getByText(/7500/).waitFor();
        await button(part,'查看分工与评估 · 部分可行').click();
        await part.getByText(/采用.*场地基础价 3000/).waitFor();
        assert.doesNotMatch(await part.innerText(),/5200|4400|补齐税价证据/);
        assert.equal(await button(drawer,'确认回复').count(),0);
        await take(drawer,'master-only-first-round');
        await sources.getByRole('tab',{name:'汇总'}).click();
        assert.doesNotMatch(await drawer.innerText(),/7500|5200|4400/);
        await sources.getByRole('tab',{name:/^分工 1 ·/}).click();
        assert.equal(await round.inputValue(),'1');
        await part.getByText(/7500/).waitFor();
        await sources.getByRole('tab',{name:'汇总'}).click();
        await drawer.getByRole('tab',{name:'进展记录'}).click();
        await drawer.locator('.qd-master > details > summary').click();
        await drawer.locator('.qd-master').getByText(/主 Agent 接手/).first().waitFor();
        assert.equal(await page.evaluate(()=>window.nativeRuns.length),4);
        assert.deepEqual(errors,[]);
        return;
      }
    }else{
      await button(nav,'帮你管').click();
      await button(page,'打开项目：'+projectName).click();
      await button(page.getByRole('main',{name:'项目空间'}),'添加第一项任务').click();
      const create=page.getByRole('dialog',{name:'新建任务'});
      await create.getByLabel('任务名称').fill(goal);
      await take(create,'auto-create');
      if(channel==='save-pin'){
        const picker=create.getByLabel('执行方式',{exact:true});
        assert.equal(await picker.inputValue(),'@auto');
        await picker.selectOption('antigravity');
      }
      await button(create,channel.startsWith('save')?'仅创建':'创建并执行').click();
      await create.waitFor({state:'hidden'});
      await drawer.waitFor();
      if(channel==='save-pin'){
        const picker=drawer.getByLabel('选择执行 Agent',{exact:true});
        await picker.locator('option[value="antigravity"]').waitFor({state:'attached'});
        assert.equal(await picker.inputValue(),'antigravity');
        const task=await page.evaluate(async()=>Object.values((await window.noteDispatchStore.load()).tasks)[0]);
        assert.equal(task.plannedAgentId,'antigravity');
        assert.equal(await page.evaluate(()=>window.noteDispatchCalls.length),0);
        await button(drawer,'启动任务').click();
        await page.waitForFunction(()=>window.noteDispatchCalls.length===1);
        const sent=await page.evaluate(()=>window.noteDispatchCalls[0]);
        assert.equal(sent.agentId,'antigravity');
        assert.equal(await page.evaluate(()=>window.agentDecisionRequests.length),0);
        assert.deepEqual(errors,[]);
        return;
      }
      if(channel==='save'){
        assert.equal(await page.evaluate(()=>window.noteDispatchCalls.length),0);
        await take(drawer,'auto-ready');
        const picker=drawer.getByLabel('选择执行 Agent',{exact:true});
        assert.equal(await picker.inputValue(),'@auto');
        await picker.click();
        await page.screenshot({path:output+'/auto-menu.png'});
        await page.keyboard.press('Escape');
        await button(drawer,'调整分工').click();
        assert.equal(await drawer.locator('.qf-agent[data-state=selected]').count(),2);
        await drawer.locator('.qf-agent[data-agent=codex]').click();
        assert.doesNotMatch(await drawer.getByLabel('分工 1 的要求').inputValue(),/交通/);
        assert.equal(await page.evaluate(()=>window.agentDecisionRequests.length),0);
        await take(drawer,'auto-override');
        await checkFlow(drawer,true);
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
    const decisions=await page.evaluate(()=>window.agentDecisionRequests);
    assert.equal(decisions.length,1);
    if(decisions.length){
      assert(decisions[0].prompt.includes(goal));
      assert(!decisions[0].prompt.includes(secret));
    }
    if(channel==='note'||channel==='selection')for(const r of runs)assert(!r.prompt.includes(action) && !r.prompt.includes(secret));
    if(channel==='project'){
      await drawer.locator('.qd-parallel-progress').waitFor();
      const duties=drawer.locator('.qf-duty');
      assert.deepEqual(await duties.allTextContents(),['调研会场的交通条件','评估活动预算','核对场地容量']);
      await take(drawer,'auto-running');
      await checkFlow(drawer);
      await page.evaluate(async()=>{
        await window.reportStep(0,{label:'比对地铁出口',completed:1,total:3});
        await window.reportStep(1,{label:'mcp__private__quotation'});
        await window.reportStep(2,{label:'查看场地座位图'});
      });
      await drawer.getByText('比对地铁出口',{exact:true}).waitFor();
      await drawer.getByText('1/3 步',{exact:true}).waitFor();
      assert.doesNotMatch(await page.locator('body').innerText(),/mcp__private/);
      assert.ok(await drawer.locator('.qf-who strong').evaluateAll(labels=>labels.every(el=>el.scrollWidth<=el.clientWidth+1)));
      await take(drawer,'auto-steps');
      await take(page,'auto-full');
      for(const width of [320,390,520,768,1440]){
        await page.setViewportSize({width,height:width<400?680:930});
        await checkFlow(drawer);
        assert.ok(await drawer.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        if(width<=520)await take(drawer,'running-'+width);
      }
      await page.keyboard.press('Escape');
      await button(page.getByRole('navigation',{name:'项目空间页面'}),'任务').click();
      const open=button(page.getByRole('region',{name:'任务进展',exact:true}),'查看任务 '+goal);
      await open.getByText(/已回复 0 \/ 3/).waitFor();
      assert.equal(await open.locator('.qf-trace').count(),1);
      await take(page,'auto-table');
      await open.click();
      await drawer.locator('.qd-parallel-progress').waitFor();
      await page.evaluate(()=>window.exhaustQuota(1));
      await page.waitForFunction(()=>window.noteDispatchCalls.length===4);
      const takeover=await page.evaluate(()=>window.noteDispatchCalls[3]);
      assert.equal(takeover.agentId,'codex');
      assert.notEqual(takeover.workItemId,runs[1].workItemId);
      assert.notEqual(takeover.sessionId,runs[0].sessionId);
      assert.equal(await page.evaluate(()=>window.agentDecisionRequests.length),1);
      assert.match(takeover.prompt,/评估活动预算/);
      assert.doesNotMatch(takeover.prompt,/调研会场的交通条件|核对场地容量/);
      await drawer.getByText(/主 Agent Codex 已接手 Antigravity 的分工/).waitFor();
      await drawer.getByText(/第 2 轮 · 主 Agent 接手中/).first().waitFor();
      assert.equal(await drawer.locator('.qf-agent[data-agent=codex]').count(),2);
      assert.equal(await drawer.locator('.qd-team-milestones [data-kind=transfer]').count(),1);
      assert.equal(await duties.first().innerText(),'调研会场的交通条件');
      await checkFlow(drawer);
      await take(drawer,'auto-takeover');
    }
    const extra=channel==='project'||channel==='repair'?1:0;
    await page.evaluate(async route=>{
      await window.completePart(0,'地铁直达，步行五分钟。');
      await window.completePart(route==='project'?3:1,route==='repair'?'旧报价 5600 元。':'预算允许 4000 元。');
      await window.completePart(2,'东厅有 50 个座位。');
    },channel);
    if(channel==='repair'){
      await page.waitForFunction(()=>window.noteDispatchCalls.length===4);
      const next=await page.evaluate(()=>window.noteDispatchCalls[3]);
      assert.equal(next.agentId,runs[1].agentId);
      assert.notEqual(next.workItemId,runs[1].workItemId);
      assert.match(next.prompt,/核实含税总额/);
      await drawer.getByText(/已收到补做要求/).first().waitFor();
      await drawer.getByText(/第 2 轮 · 整改中/).first().waitFor();
      await take(drawer,'auto-repair');
      await page.evaluate(()=>window.completePart(3,'修订后 3800 元，低于 4000 元。'));
    }
    await page.waitForFunction(n=>window.noteDispatchCalls.length===n,4+extra);
    const final=await page.evaluate(()=>window.noteDispatchCalls.at(-1));
    for(const s of ['五分钟','4000','50 个座位'])assert(final.prompt.includes(s));
    assert(!final.workItemId);
    const master=await page.evaluate(()=>window.masterRuns[0]);
    assert.equal(final.runId,master.runId);
    assert.equal(final.sessionId,master.sessionId);
    assert.equal(master.agentId,'codex');
    assert.equal(await page.evaluate(()=>window.masterRuns.length),1);
    if(channel==='repair'){
      assert.doesNotMatch(final.prompt,/旧报价 5600/);
      assert.match(final.prompt,/修订后 3800/);
    }
    const text='推荐东厅，座位足够，交通便利，费用在预算内。';
    await page.evaluate(([n,t])=>window.completePart(n,t),[3+extra,text]);
    if(channel==='project'){
      await drawer.getByText(text,{exact:false}).first().waitFor();
      assert.equal(await button(drawer,'合并结果').count(),0);
      await take(drawer,'auto-final');
      const sources=drawer.getByRole('tablist',{name:'结果来源'});
      const summary=sources.getByRole('tab',{name:'汇总'});
      const panel=drawer.locator('.qps-source-content');
      assert.equal(await sources.getByRole('tab').count(),4);
      assert.equal(await summary.getAttribute('aria-selected'),'true');
      assert.equal(await drawer.locator('.qf-stage,.qd-parallel-history,.qps-editions').count(),0);
      await summary.press('ArrowRight');
      const first=sources.getByRole('tab',{name:/^分工 1 · 调研会场/});
      assert(await first.evaluate(e=>e===document.activeElement));
      await panel.getByText(/地铁直达/).waitFor();
      await take(drawer,'auto-node');
      assert.doesNotMatch(await panel.innerText(),/预算允许|东厅有|推荐东厅/);
      await first.press('ArrowRight');
      await panel.getByText(/预算允许/).waitFor();
      assert.doesNotMatch(await panel.innerText(),/地铁直达/);
      assert.equal(await drawer.getByRole('button',{name:/^(确认回复|确认并完成|提交成果|基于这版派新任务)$/}).count(),0);
      await button(drawer,'任务设置').click();
      assert.equal(await drawer.getByRole('button',{name:/^完成任务|废止任务/}).count(),0);
      await button(drawer,'任务设置').click();
      await sources.getByRole('tab',{name:/^分工 2 ·/}).press('End');
      await panel.getByText(/东厅有 50/).waitFor();
      await page.keyboard.press('Home');
      await panel.getByText(text,{exact:false}).waitFor();
      await button(drawer,'定位进展记录').click();
      const receipt=drawer.locator('.qd-parallel-progress');
      await receipt.getByText('已回复 3 / 3',{exact:true}).waitFor();
      assert.equal(await receipt.locator('.qd-team-milestones li').count(),3);
      await receipt.getByRole('button',{name:/全部 .* 条/}).click();
      assert.equal(await receipt.locator('.qd-team-milestones [data-kind=reply]').count(),3);
      assert.equal(await drawer.locator('[data-team-section=history]').count(),1);
      assert.equal(await drawer.getByText(text,{exact:false}).count(),0);
      await button(drawer,'查看汇总').waitFor();
      await receipt.locator('.qf-agent').first().press('Enter');
      await panel.getByText(/地铁直达/).waitFor();
      await summary.click();
      assert.equal(await drawer.getByText(text,{exact:false}).count(),1);
    }else if(channel==='repair'){
      const sources=drawer.getByRole('tablist',{name:'结果来源'});
      await sources.getByRole('tab',{name:/^分工 2 ·/}).click();
      const part=drawer.locator('.qps-source-answer');
      await part.getByText(/修订后 3800/).waitFor();
      assert.doesNotMatch(await part.innerText(),/旧报价/);
      await part.getByLabel('分工轮次').selectOption('1');
      await part.getByText(/旧报价 5600/).waitFor();
      await sources.getByRole('tab',{name:'汇总'}).click();
      assert.doesNotMatch(await drawer.innerText(),/旧报价/);
    }
    assert.equal(await page.evaluate(()=>window.noteDispatchCalls.length),4+extra);
    assert.deepEqual(errors,[]);
  }catch(e){
    console.error(channel,(await page.locator('body').innerText()).slice(-600));
    await take(page,'auto-'+channel+'-error');
    throw e;
  }
}

for (const channel of ['save-pin','master-only','home','edit','project','repair','note','selection','save','pin']){
  await run(channel);console.log('PASS automatic dispatch '+channel);
}
