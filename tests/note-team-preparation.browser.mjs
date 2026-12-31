import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {homedir} from 'node:os';
import {openWorkspace} from './fixtures/workspace-ready.mjs';
import {installNoteBridge} from './note-dispatch-fixture.mjs';
import {pickWorkLink} from './fixtures/pick-work-link.mjs';

const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({executablePath:homedir()+'/.codex/browser-tests/chromium'});
const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const out=process.env.QUANDECK_UI_OUTPUT||'output/note-team-preparation';
await mkdir(out,{recursive:true});
const projectName='开放日筹备',title='场地手记',goal='准备开放日说明';
const chosen='我负责会前确认座位，周三要留出十个座位。',other='私人提醒，晚上取快递。';
const errors=[];
async function prepare(mode){
  const context=await browser.newContext({viewport:{width:1440,height:920},locale:'zh-CN',reducedMotion:'reduce'});
  assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
  const page=await context.newPage();
  await page.route('**/*',r=>new URL(r.request().url()).origin===url?r.continue():r.abort());
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(12000);
  const button=(name,root=page)=>root.getByRole('button',{name,exact:typeof name==='string'});
  const shot=async name=>page.screenshot({path:join(out,name+'.png'),animations:'disabled'});
  const dialog=name=>page.getByRole('dialog',{name,exact:true});
  const nav=page.getByRole('navigation',{name:'主导航'});
  const calls=()=>page.evaluate(()=>window.noteDispatchCalls);
  const fit=async root=>{
    for(const width of [390,1440]){
      await page.setViewportSize({width,height:width===390?760:920});
      await shot(mode+'-'+width);
      assert.ok(await root.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().right<=innerWidth+1));
    }
  };
  try{
    await page.addInitScript(({title,other,chosen})=>{
      const at=new Date().toISOString();
      const key='quandeck.personal-knowledge.v1';
      if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[
        {id:'day-record',title,body:other+'\n\n'+chosen,createdAt:at,updatedAt:at,revision:1,attachments:[],expansions:[],history:[],
          studio:{kind:'note',manual:true,fromExisting:true,seed:other,turns:[],clips:[],favorites:[]}},
      ]}));
    },{title,other,chosen});
    const decisionPlan=mode==='auto'?{coordinator:'A1',criteria:['核实座位数量'],backups:['A2'],
      assignments:['调研会场的交通条件','评估活动预算','核对场地容量'].map((instruction,i)=>({agent:'A'+(i+1),instruction,quote:instruction}))}:undefined;
    await installNoteBridge(page,{projectName,relayTasks:true,parallel:true,agentCount:4,decisionPlan});
    await openWorkspace(page,url);
    await button('帮你记',nav).click({timeout:45000});
    if(!await button('安排工作').isVisible())await button(title).first().click();
    await button('安排工作').click();
    const edit=dialog('安排工作');
    const objective=mode==='auto'?'调研会场的交通条件，评估活动预算，核对场地容量，汇总成一份建议':goal;
    await edit.getByLabel('希望交付什么？').fill(objective);
    assert.equal(await button('并行分工',edit).count(),0);
    assert.equal(await edit.locator('option[value="@adjust"]').count(),1);
    await button('取材与要求',edit).click();
    await edit.locator('.qprep-options button').filter({hasText:chosen}).click();
    if(mode==='auto'){
      await edit.getByText(projectName,{exact:true}).waitFor();
      await fit(edit);
      assert.equal((await calls()).length,0);
      await button('发送任务',edit).click();
      await edit.waitFor({state:'detached'});
      assert.equal(await page.locator('dialog.qd-handoff-dialog').count(),0);
      await page.waitForFunction(()=>window.noteDispatchCalls.length===3);
      const runs=await calls();
      const planning=await page.evaluate(()=>window.agentDecisionRequests);
      assert.equal(planning.length,1);
      assert(!planning[0].prompt.includes(other));
      assert.equal(new Set(runs.map(c=>c.taskId)).size,1);
      assert.equal(new Set(runs.map(c=>c.agentId)).size,3);
      assert.ok(planning[0].prompt.includes(chosen));
      assert.ok(runs.every(c=>c.parallelGroupId&&!c.prompt.includes(chosen)&&!c.prompt.includes(other)));
      assert.deepEqual(errors,[]);
      console.log('PASS one-click prepared task');
      return;
    }
    if(mode==='single'||mode==='reuse'){
      const snapshot=()=>page.evaluate(async()=>Object.values((await window.noteDispatchStore.load()).tasks));
      const before=(await snapshot()).length;
      const chooseJobs=async()=>{
        await button('分项安排',edit).click();
        const jobs=dialog('安排工作');
        await jobs.waitFor();
        await pickWorkLink(jobs,'所属项目',projectName);
        return jobs;
      };
      if(mode==='single'){
        await edit.getByLabel('执行方式').selectOption('antigravity');
        await button('发送任务',edit).click();
      }else{
        const jobs=await chooseJobs();
        await jobs.getByLabel('任务 1 执行者').selectOption('antigravity');
        await button('确认并派发 1 项',jobs).click();
      }
      await page.waitForFunction(()=>window.noteDispatchCalls.length===1);
      const [run]=await calls();
      assert.equal(run.agentId,'antigravity');
      assert.equal((await snapshot()).length,before+1);
      if(mode==='single'){
        await button('安排工作').waitFor();
        assert.equal(await button('安排工作').locator('small').count(),0,'a sent task should no longer be labelled as an unsent draft');
      }
      await button('安排工作').click();
      const original=button(/打开原任务/,edit);
      await original.waitFor();
      assert.equal(await button('发送任务',edit).count(),0);
      assert.match(await original.innerText(),/Antigravity/);
      await fit(edit);
      if(mode==='single'){
        const jobs=await chooseJobs();
        const link=button(/关联原任务/,jobs);
        await link.waitFor();
        assert.equal(await jobs.getByLabel('任务 1 执行者').count(),0);
        await shot('link-original');
        await link.click();
        assert.equal(await jobs.locator('.qd-arrange-row').count(),0);
        await button('确认保存',jobs).click();
        await jobs.waitFor({state:'detached'});
        const info=await page.evaluate(()=>JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes.find(n=>n.id==='day-record').studio.work.intake);
        assert.deepEqual(info.linked,[run.taskId]);
      }else{
        await edit.locator('.qprep-project').click();
        const review=edit;
        assert.equal(await page.locator('dialog[open]').count(),1);
        await button(/打开原任务/,review).waitFor();
        await shot('settings-reuse');
        await button('新建子项目',review).click();
        await review.getByLabel('新子项目名称').fill('第二会场');
        assert.equal(await button(/打开原任务/,review).count(),0);
        await button('不添加',review).click();
        await original.press('Enter');
        const drawer=page.locator('dialog.qps-task-drawer');
        await drawer.waitFor();
        await page.keyboard.press('Escape');await drawer.waitFor({state:'hidden'});
        const scope=await page.evaluate(async()=>{
          const api=window.noteDispatchStore;
          const s=await api.load();
          const result=await api.updateProjectPlanning(s.project.id,{kind:'subproject',action:'add',name:'第二会场',expectedRevision:s.projectPlanning?.revision??0});
          if(!result.ok)throw Error(result.message);
          return (await api.load()).projectPlanning.subprojects.find(g=>g.name==='第二会场').id;
        });
        await button('首页',nav).click();
        const board=page.getByRole('region',{name:'任务管理',exact:true});
        await button('新建任务',board).click();
        const create=dialog('新建任务');
        await create.getByRole('combobox').selectOption({label:projectName});
        await button('下一步',create).click();
        await create.getByLabel('任务名称').fill(goal);
        await button(/打开原任务/,create).waitFor();
        await button('更换项目 · '+projectName,create).click();
        await button('下一步',create).click();
        assert.equal(await create.getByLabel('任务名称').inputValue(),goal);
        await shot('home-existing');
        await page.setViewportSize({width:390,height:760});
        await shot('home-existing-390');
        assert.ok(await create.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        await page.setViewportSize({width:1440,height:920});
        const group=create.getByLabel('所属子项目');
        await group.selectOption(scope);
        assert.equal(await button(/打开原任务/,create).count(),0);
        await group.selectOption('');
        await button(/打开原任务/,create).click();
        await drawer.waitFor();
        assert.equal((await snapshot()).length,before+1);
        await page.keyboard.press('Escape');
        await drawer.waitFor({state:'hidden'});
        await button('新建任务',board).click();
        await create.getByRole('combobox').selectOption({label:projectName});
        await button('下一步',create).click();
        await create.getByLabel('任务名称').fill(goal);
        await group.selectOption(scope);
        await button('仅创建',create).click();
        await create.waitFor({state:'hidden'});
        assert.equal((await snapshot()).filter(t=>t.title===goal&&t.subprojectId===scope).length,1);
      }
      assert.equal((await calls()).length,1);
      assert.equal((await snapshot()).length,before+(mode==='reuse'?2:1));
      assert.deepEqual(errors,[]);
      console.log('PASS reuse original task',mode);
      return;
    }
    if(mode==='separate'){
      await button('分项安排',edit).click();
      const jobs=dialog('安排工作');
      await jobs.waitFor();
      await pickWorkLink(jobs,'所属项目',projectName);
      assert.equal(await jobs.locator('.qd-arrange-row').count(),1);
      assert.equal(await jobs.getByLabel('任务 1',{exact:true}).inputValue(),goal);
      await jobs.getByText(/查看共同材料/).click();
      const preview=await jobs.locator('.qd-shared-material').innerText();
      assert.ok(preview.includes(chosen)&&!preview.includes(other));
      await button('添加任务',jobs).click();
      assert(await jobs.getByLabel('任务 2',{exact:true}).evaluate(el=>el===document.activeElement));
      await jobs.getByLabel('任务 1',{exact:true}).fill('核对座位');
      await jobs.getByLabel('任务 2',{exact:true}).fill('起草入场指引');
      await jobs.getByLabel('任务 1 执行者').selectOption('codex');
      await jobs.getByLabel('任务 2 执行者').selectOption('hermes');
      const names=await jobs.getByRole('status',{name:'分工汇总'}).innerText();
      assert.match(names,/Codex\s*1 项/);
      assert.match(names,/Hermes\s*1 项/);
      await fit(jobs);
      assert.equal((await calls()).length,0);
      assert.equal(await jobs.getByLabel('任务 1',{exact:true}).inputValue(),'核对座位');
      assert.equal(await jobs.getByLabel('任务 2',{exact:true}).inputValue(),'起草入场指引');
      await button('确认并派发 2 项',jobs).click();
    }else{
      await edit.getByLabel('执行方式').selectOption('@adjust');
      const handoff=edit;
      assert.equal(await page.locator('dialog.qd-handoff-dialog').count(),0);
      assert.equal(await button('分项安排',edit).getAttribute('aria-pressed'),'false');
      await handoff.locator('.qf-agent[data-agent="codex"]').click();
      await handoff.getByLabel('分工 1 的要求').fill('比较空间布局');
      await handoff.locator('.qf-agent[data-agent="antigravity"]').click();
      await handoff.getByLabel('分工 2 的要求').fill('核实会场容量');
      await button('收起分工',handoff).click();
      await button('预览任务',handoff).click();
      const preview=await handoff.locator('.qprep-preview').innerText();
      assert.ok(preview.includes(chosen)&&!preview.includes(other));
      await fit(handoff);
      assert.equal((await calls()).length,0);
      await button('并行派发 2 份',handoff).click();
    }
    await page.waitForFunction(()=>window.noteDispatchCalls.length===2);
    const sent=await calls();
    assert.equal(sent[0].taskId===sent[1].taskId,mode==='parallel');
    if(mode==='parallel'){
      const [master]=await page.evaluate(()=>window.masterRuns);
      assert(master.prompt.includes(goal)&&master.prompt.includes(chosen)&&!master.prompt.includes(other));
      assert(sent.every(c=>!c.prompt.includes(chosen)&&!c.prompt.includes(other)));
    }else assert.ok(sent.every(c=>c.prompt.includes(goal)&&c.prompt.includes(chosen)&&!c.prompt.includes(other)));
    if(mode==='separate'){
      const stored=await page.evaluate(async()=>Object.values((await window.noteDispatchStore.load()).tasks));
      assert.deepEqual(sent.map(c=>c.agentId).sort(),['codex','hermes']);
      for(const [id,title] of [['codex','核对座位'],['hermes','起草入场指引']]){
        const row=stored.find(task=>task.id===sent.find(c=>c.agentId===id).taskId);
        assert.equal(row.title,title);
      }
      assert.ok(sent.find(c=>c.agentId==='codex').prompt.includes('核对座位'));
      assert.ok(sent.find(c=>c.agentId==='hermes').prompt.includes('起草入场指引'));
    }else{
      await page.evaluate(()=>window.requestPermission(1));
      await button('首页',nav).click();
      const pending=button(/^等我回应\s*1$/);
      await pending.click();
      const task=button(new RegExp('^查看任务 .*'+goal));
      await task.waitFor();
      assert.match(await task.innerText(),/待确认/);
      assert.match(await task.innerText(),/Antigravity 需要你的授权/);
      await shot('request');
      await task.click();
      const drawer=page.locator('dialog.qps-task-drawer');
      if(!await drawer.locator('.qd-parallel-progress').isVisible())await button('查看并行分工',drawer).click();
      await button('前往权限设置',drawer).click();
      const settings=dialog('我的设置');
      const permission=settings.getByRole('region',{name:'操作授权'});
      await permission.getByText('读取座位清单').waitFor();
      await permission.getByRole('button',{name:/允许本次/}).click();
      await page.waitForFunction(()=>window.answeredPermission?.payload.requestToken==='token-1');
      await button('关闭我的设置',settings).click();
      await page.keyboard.press('Escape');
      await pending.waitFor({state:'hidden'});
      await page.evaluate(()=>window.completePart(0,'东厅有两排，建议先排满第一排。'));
      await page.evaluate(()=>window.completePart(1,'座位清单共 50 人。'));
      await page.waitForFunction(()=>window.noteDispatchCalls.length===3);
      const merged=(await calls())[2];
      assert.equal(merged.taskId,sent[0].taskId);
      assert.ok(merged.prompt.includes('先排满第一排')&&merged.prompt.includes('50 人')&&!merged.prompt.includes(other));
      await page.evaluate(()=>window.completePart(2,'可用 50 席，首排留出十席。'));
    }
    assert.deepEqual(errors,[]);
    console.log('PASS',mode);
  }catch(e){
    console.error((await page.locator('body').innerText()).slice(-850));
    await shot('error-'+mode);throw e;
  }finally{await context.close()}
}
try{
  await prepare('auto');
  await prepare('separate');
  await prepare('parallel');
  await prepare('single');
  await prepare('reuse');
}finally{await browser.close()}
