import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {installNoteBridge} from './note-dispatch-fixture.mjs';
import {pickWorkLink} from './fixtures/pick-work-link.mjs';
import {studioWritingMemory} from '../desktop/app/note-project-research.mjs';

const url=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
const output=process.env.QUANDECK_UI_OUTPUT;
if(output)await mkdir(output,{recursive:true});
const button=(root,name)=>root.getByRole('button',{name,exact:true});
const title='准备科学节一分钟介绍',projectName='科学节筹备';
const detail='使用六块屏幕，主题为 Token Factory。\n请先安排展示配置，在 2 月 12 日装车前完成。';
const revision='发车改在 2 月 20 日，仍然使用六块屏幕。';
await withIsolatedPage({viewport:{width:1440,height:880},timezoneId:'Asia/Shanghai',locale:'zh-CN',reducedMotion:'reduce'},async page=>{
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('response',r=>{if(r.status()>=400)console.warn(r.status(),r.url().slice(0,120));});
  page.setDefaultTimeout(30000);
  await page.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort());
  await installNoteBridge(page,{projectName,relayTasks:true,parallel:true,agentCount:2,multiTurn:true,withBrief:true});
  const clock=minute=>page.clock.setFixedTime(new Date('2031-04-16T15:0'+minute+':00+08:00'));
  await clock(0);
  const drawer=page.locator('dialog.qps-task-drawer:visible').last();
  const tab=name=>drawer.getByRole('tab',{name,exact:true});
  const shot=async name=>{if(output)await page.screenshot({path:output+'/memory-'+name+'.png',scale:'css',animations:'disabled'});};
  const criterion=drawer.locator('.qps-criterion').first();
  const confirmMaterials=async expected=>{
    const count=await page.evaluate(async name=>{
      const project=(await window.noteDispatchStore.listProjects()).find(p=>p.project.name===name);
      const task=Object.values(project.tasks)[0];
      const before=window.noteDispatchCalls.length;
      window.dispatchEvent(new CustomEvent('quandeck:request-task-dispatch',{detail:{projectId:project.project.id,taskId:task.id}}));
      return before;
    },projectName);
    const modal=page.locator('dialog.qd-product-dispatch-dialog:visible');
    const preview=modal.locator('.qd-product-dispatch-material');
    await preview.locator('summary').click();
    const text=await preview.innerText();
    for(const value of ['保留展项与运期','布展重点',...expected.split('\n')])assert.ok(text.includes(value),value);
    if(expected===revision)assert.doesNotMatch(text,/2 月 12 日/);
    await shot('dispatch-preview-'+count);
    await button(modal,'取消').click();
    await modal.waitFor({state:'hidden'});
    assert.equal(await page.evaluate(()=>window.noteDispatchCalls.length),count,'preview must not run a task');
  };
  const edit=async (text,first)=>{
    const row=criterion.locator('.qps-criterion-row');
    if(await row.getAttribute('aria-expanded')==='false')await row.press('Enter');
    await button(criterion,'编辑验收卡片').click();
    await criterion.getByLabel('简短描述').fill('保留展项与运期');
    await criterion.getByLabel('细节说明').fill(text);
    if(first){
      await button(criterion,'添加标签').click();
      await criterion.getByLabel('标签 1',{exact:true}).fill('布展重点');
    }
    await button(criterion,'保存').click();
    await criterion.getByText(text.split('\n')[0],{exact:false}).first().waitFor();
  };
  try {
    await page.goto(url,{timeout:120000});
    await button(page,'添加日程').waitFor({timeout:120000});
    await button(page,'添加日程').click();
    const setup=page.getByRole('dialog',{name:'新建待办'});
    await setup.getByLabel('待办内容').fill(title);
    await pickWorkLink(setup,'待办所属项目',projectName);
    await button(setup,'创建待办').click();
    await setup.waitFor({state:'hidden'});
    await button(page,'查看日程 '+title).waitFor();
    const card=page.getByRole('button',{name:new RegExp('查看任务 .*'+title)}).first();
    if(!await card.isVisible())await page.getByRole('region',{name:'任务管理',exact:true}).getByRole('button',{name:/^待处理/}).click();
    await card.click();
    await tab('目标与验收').click();
    if(!await criterion.count()){
      await button(drawer,'编辑验收标准').click();
      await drawer.locator('.qbc-criteria-editor textarea').fill(title);
      await button(drawer.locator('.qbc-criteria-editor'),'保存').click();
    }
    await edit(detail,true);
    await button(drawer,'关闭任务面板').click();
    await confirmMaterials(detail);
    await page.evaluate(async name=>{
      const api=window.noteDispatchStore;
      const {project:{id}}=(await api.listProjects()).find(p=>p.project.name===name);
      const {taskId}=await api.createTaskWithAttachments('上一轮现场勘察',[],id,undefined,'manual');
      api.mutateRuntimeProject(id,s=>{
        s.tasks[taskId].personalRecords=[
          {id:'private',at:new Date().toISOString(),text:'个人草稿不共享'},
          {id:'published',at:new Date().toISOString(),text:'现场已确认两条参观路线',progressOrigin:{kind:'project'}},
        ];
      });
    },projectName);
    await card.click();
    await tab('目标与验收').click();
    await criterion.locator('.qps-criterion-row').filter({hasText:'保留展项与运期'}).waitFor();
    await clock(1);
    // This case follows a single named session through review and handoff.
    await drawer.getByLabel('选择执行 Agent',{exact:true}).selectOption('codex');
    await button(drawer,'启动任务').click();
    const picker=page.getByRole('dialog',{name:'选择任务素材'});
    if(await picker.isVisible())await button(picker,'不加素材，直接开始').click();
    await page.waitForFunction(()=>window.noteDispatchCalls.length===1);
    const first=await page.evaluate(()=>window.noteDispatchCalls[0].prompt);
    for(const expected of ['criterionNotes','保留展项与运期','六块屏幕','Token Factory','2 月 12 日','布展重点'])assert.ok(first.includes(expected),expected);
    assert.match(first,/现场已确认两条参观路线/);
    assert.doesNotMatch(first,/个人草稿不共享/);
    await clock(2);
    await page.evaluate(async()=>{
      await window.completePart(0,'旧稿的四块屏幕安排需要修改。');
      await window.interruptReview(0);
    });
    await button(drawer,'确认回复').waitFor();
    assert.equal(await drawer.locator('.qf-takeover').count(),0);
    assert.equal(await button(drawer,'恢复任务').count(),0);
    await tab('目标与验收').click();
    await edit(revision,false);
    const {discussion,reads}=await page.evaluate(async()=>{
      const {projectId,taskId}=window.noteDispatchCalls[0];
      const snap=await window.noteDispatchStore.getProjectSnapshot(projectId);
      const library=JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1'));
      const {notes}=library;
      const {savedProjectDiscussion,previewProjectMemory}=await import('/src/data/projectBriefAgentInput.ts');
      const {managementOverview}=await import('/src/data/projections/projectManagement.ts');
      const {buildKnowledgeIndex}=await import('/src/data/knowledgeIndex.ts');
      const {projectSources}=await import('/src/data/projections/chatSources.ts');
      const {renderTaskMemoryDetail}=await import('/src/data/projectMemory.ts');
      const {readTaskRequirements}=await import('/src/data/workbenchTaskBrief.ts');
      const {discussionSources}=await import('/ui/workbench/projectDiscussion.ts');
      const {buildProjectBranches}=await import('/src/data/projections/projectBranches.ts');
      const sources=discussionSources({snapshot:snap,notes,resources:[],branches:buildProjectBranches(snap)},{scope:{taskId}});
      const reads={
        discussion:sources.find(s=>s.kind==='criteria')?.text,
        management:managementOverview(snap,library).rows.find(row=>row.taskId===taskId)?.evidence.criteria.join(' '),
        search:buildKnowledgeIndex(library,[snap]).find(r=>r.kind==='task'&&r.taskId===taskId)?.text,
        chat:projectSources({projects:[snap],library,zone:'Asia/Shanghai',today:'2031-04-16'}).find(r=>r.kind==='task'&&r.target?.taskId===taskId)?.body,
        memory:renderTaskMemoryDetail(previewProjectMemory(snap,[snap],notes),taskId),
        compare:readTaskRequirements(snap,library,taskId)?.criterionNotes?.[0]?.detail,
      };
      return {reads,discussion:savedProjectDiscussion(snap,notes,undefined,{noteId:'report',query:'按科学节一分钟介绍的验收说明整理本次展示，列出配置和期限'})};
    });
    assert.equal(Object.keys(reads).length,6);
    for(const [name,text] of Object.entries(reads)){
      assert.ok(text?.includes(revision),name+' lacks the revision');
      assert.doesNotMatch(text,/2 月 12 日/,name+' reused an outdated card');
    }
    const writing=studioWritingMemory(discussion,{project:discussion.id},'report');
    assert.ok(writing.acceptance?.includes(revision));
    assert.match(writing.text,/当前任务要求.*2 月 20 日.*六块屏幕.*任务材料.*四块屏幕/);
    assert.doesNotMatch(writing.text,/2 月 12 日/);
    const receipt=drawer.locator('.qps-memory-receipt');
    await receipt.locator('summary').press('Enter');
    await receipt.getByText(/2 月 12 日/).waitFor();
    assert.match(await receipt.innerText(),/历史任务 1[\s\S]*项目历史任务[\s\S]*上一轮现场勘察[\s\S]*现场已确认两条参观路线/);
    assert.doesNotMatch(await receipt.innerText(),/个人草稿不共享/);
    await shot('dispatch-history');
    assert.doesNotMatch(await receipt.innerText(),/2 月 20 日/);
    await clock(3);
    await drawer.getByLabel('选择执行 Agent',{exact:true}).selectOption('antigravity');
    await button(drawer,'使用新 Agent 执行').click();
    await page.waitForFunction(()=>window.noteDispatchCalls.length===2);
    const second=await page.evaluate(()=>window.noteDispatchCalls[1].prompt);
    assert.match(second,/旧稿的四块屏幕/);
    assert.match(second,/2 月 20 日/);
    assert.doesNotMatch(second,/2 月 12 日/);
    await clock(4);
    await page.evaluate(async()=>{
      await window.completePart(1,'新版保留了六块屏幕，并标出新的发车时间。');
      await window.interruptReview(1);
    });
    await button(drawer,'确认回复').waitFor();
    await tab('进展记录').click();
    await receipt.locator('summary').filter({hasText:'接手时的项目记忆'}).click();
    await receipt.getByText(/2 月 20 日/).waitFor();
    assert.match(await receipt.innerText(),/布展重点/);
    assert.match(await receipt.innerText(),/接手前的公开回复[\s\S]*旧稿的四块屏幕/);
    assert.doesNotMatch(await receipt.innerText(),/2 月 12 日|criterionNotes|项目台账（/);
    assert.doesNotMatch(await drawer.innerText(),/已中断|额度已用完/);
    await drawer.locator('.qps-task-status').filter({hasText:'待确认'}).first().waitFor();
    assert.equal(await drawer.locator('.qf-takeover').count(),0);
    assert.doesNotMatch(await drawer.innerText(),/Antigravity 已暂停/);
    await shot('pending');
    await button(drawer,'确认回复').click();
    await drawer.locator('.qps-task-status').filter({hasText:'受阻'}).first().waitFor();
    await drawer.getByText('回复已确认，可用于提交成果。',{exact:true}).waitFor();
    await button(drawer,'关闭任务面板').click();
    await card.click();
    await drawer.locator('.qps-task-status').filter({hasText:'受阻'}).first().waitFor();
    await drawer.getByText('回复已确认，可用于提交成果。',{exact:true}).waitFor();
    assert.equal(await drawer.locator('.qf-takeover').count(),0);
    assert.doesNotMatch(await drawer.innerText(),/已中断|额度已用完/);
    await page.setViewportSize({width:790,height:780});
    await tab('进展记录').click();
    await receipt.locator('summary').press('Enter');
    await receipt.getByText(/2 月 20 日/).waitFor();
    assert(await receipt.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await shot('confirmed');
    await button(drawer,'关闭任务面板').click();
    await confirmMaterials(revision);
    assert.equal(await page.evaluate(()=>window.noteDispatchCalls.length),2);
    assert.deepEqual(errors,[]);
    console.log('PASS saved home criterion → reopen → dispatch → edit → immutable receipt → transfer → pending/confirmed paused reviews.');
  }catch(e){
    console.error(errors,(await drawer.innerText({timeout:1000}).catch(()=>'' )).slice(0,900));
    await shot('error');throw e;
  }
});
