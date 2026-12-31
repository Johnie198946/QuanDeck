import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {openWorkspace} from './fixtures/workspace-ready.mjs';
import {installNoteBridge} from './note-dispatch-fixture.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const out=process.env.QUANDECK_UI_OUTPUT||'output/task-sheet';
await mkdir(out,{recursive:true});
const meeting='春季艺术展项目启动会';
const noteName='策展手记 · 场地与布展';
const projectName='城市美术馆';
const brief={
  background:'明确展区分工、布展时间和预算，敲定开幕前的关键节点。',
  deliverable:'一份可共享的会议纪要，附上各展区的行动清单。',
  criteria:['每项行动都标明负责人和截止日期','列出待确认的场地和预算问题'],
  plan:'对照场地清单逐项核查，请各展区负责人确认。'
};

async function prepare(page,fields,name=meeting,mode='default') {
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  const longNames=mode==='app';
  await installNoteBridge(page,{projectName:longNames?projectName.repeat(8):projectName,withBrief:true,
    relayTasks:true,parallel:true,agentCount:longNames?1:4});
  await page.addInitScript(({mode,longNames})=>{
    const install=()=>{
      const command=window.quandeckDesktop.command;
      window.quandeckDesktop.command=async(name,args)=>{
        const result=await command(name,args);
        if(mode==='system'||!['load','listProjects'].includes(name))return result;
        const queue=snapshot=>{
          const plan=snapshot.projectPlanning,taskId=Object.keys(snapshot.tasks)[0];
          if(!plan?.tasks[taskId])return snapshot;
          const agents=longNames?snapshot.agents.map(a=>({...a,name:'主展区公共艺术与观众服务协调组'})):snapshot.agents;
          return {...snapshot,agents,projectPlanning:{...plan,tasks:{...plan.tasks,[taskId]:{...plan.tasks[taskId],priority:undefined}},
            priorityAssessments:{[taskId]:{taskId,status:'queued',attempts:0}}}};
        };
        return name==='load'?queue(result):result.map(queue);
      };
      window.quandeckDesktop.markdownVault=async()=>({connected:true});
      window.quandeckDesktop.saveMarkdownTask=async(...args)=>{window.savedTask=args;return {saved:0,existing:0};};
    };
    if(window.quandeckDesktop)install();
    else window.addEventListener('DOMContentLoaded',install);
  },{mode,longNames});
  await openWorkspace(page,origin);
  await page.evaluate(async({name,noteName,fields})=>{
    const {noteTaskKey}=await import('/src/data/noteTaskSource.ts');
    const api=window.noteDispatchStore;
    const {project:{id}}=await api.load();
    const at=new Date().toISOString(),noteId='meeting-note',todoId='opening';
    const due=new Date();
    due.setHours(16,0,0,0);
    const date=[due.getFullYear(),String(due.getMonth()+1).padStart(2,'0'),String(due.getDate()).padStart(2,'0')].join('-');
    localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,decisions:[],notes:[{
      id:noteId,title:noteName,body:name,revision:1,createdAt:at,updatedAt:at,attachments:[],history:[],expansions:[],
      todos:[{id:todoId,lineIndex:0,text:name,dueAt:due.toISOString(),createdAt:at}]}]}));
    const result=await api.createTaskWithAttachments(name,[],id,{key:noteTaskKey(noteId,0,name),title:noteName,
      noteSource:{noteId,todoId,lineIndex:0},sourceDueAt:due.toISOString(),schedule:{date,start:'16:00'}},undefined,fields);
    if(!result.ok)throw Error(result.message);
    await api.setTaskOwner(result.taskId,'agent');
    const planned=await api.updateProjectPlanning(id,{kind:'task',taskId:result.taskId,fields:{start:date,end:date},
      expectedRevision:(await api.load()).projectPlanning?.revision??0});
    if(!planned.ok)throw Error(planned.message);
  },{name,noteName:longNames?noteName.repeat(5):noteName,fields});
  await openWorkspace(page);
}

const regions=[
  '.qps-task-drawer-head','.qps-task-location','.qps-task-title-line','.qps-task-utilities',
  '.qps-task-facts','.qd-header-controls','.qps-task-tabs','.qps-task-drawer-body','.qps-task-context',
  '.qps-task-options-panel','.qbc-card','.qtm-row','.qdc-header','.qps-criterion','.qi-detail','.qps-task-composer',
].join(',');
async function fit(drawer,width) {
  // The tab controller briefly slides the newly mounted panel into view.
  await drawer.locator('.qps-task-drawer-body').evaluate(async panel=>{
    await new Promise(resolve=>requestAnimationFrame(resolve));
    await Promise.allSettled(panel.getAnimations().map(a=>a.finished));
  });
  const spill=await drawer.evaluate((root,selector)=>[root,...root.querySelectorAll(selector)]
    .filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+1)
    .map(e=>[e.className,e.scrollWidth,e.clientWidth]),regions);
  assert.deepEqual(spill,[],'horizontal overflow at '+width);
  const segmented=drawer.getByRole('group',{name:'执行与排期'});
  const boxes=await segmented.locator(':scope > *').evaluateAll(elements=>elements.map(e=>e.getBoundingClientRect().y));
  assert.equal(await segmented.getByRole('button',{name:'并行分工',exact:true}).count(),0);
  const adjust=segmented.getByRole('button',{name:'调整分工',exact:true});
  assert.equal(boxes.length,2+await adjust.count());
  assert(boxes.every(y=>Math.abs(y-boxes[0])<2),'calendar and agent share a single row at '+width);
}
async function check(mode){
  const name=mode==='app'?meeting+'及主展区公共艺术与观众服务协调会（第一轮）':meeting;
  await withIsolatedPage({viewport:{width:1512,height:876},locale:'zh-CN',timezoneId:'Asia/Shanghai',
    reducedMotion:mode==='system'?'reduce':'no-preference'},async page=>{
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(10000);
    const drawer=page.locator('dialog.qps-task-drawer:modal');
    const button=(name,root=drawer)=>root.getByRole('button',{name,exact:true});
    const card=page.getByRole('region',{name:'任务管理',exact:true}).getByRole('button',{name:/^查看任务 春季艺术展项目启动会/});
    const shot=async label=>{
      await page.evaluate(()=>document.fonts.ready);
      await drawer.screenshot({path:join(out,mode+'-'+label+'.png'),animations:'disabled',scale:'css'});
    };
    const focused=async target=>assert(await target.evaluate(el=>document.activeElement===el));
    const more=drawer.locator('summary[aria-label="更多任务操作"]');
    const discard=drawer.getByRole('button',{name:/^废止任务 · 春季艺术展项目启动会/});
    const remove=drawer.getByRole('button',{name:/^删除任务 春季艺术展项目启动会/});
    const goal=drawer.getByRole('tab',{name:'目标与验收'});
    const manage=drawer.getByRole('tab',{name:'任务处理'});
    const criteria=drawer.locator('.qps-criterion-row');
    try{
      await prepare(page,mode==='system'?undefined:brief,name,mode);
      await page.evaluate(reduced=>{
        if(reduced){
          const key='quandeck.preferences.v1';
          localStorage.setItem(key,JSON.stringify({...JSON.parse(localStorage.getItem(key)||'{}'),reduceMotion:true}));
          window.dispatchEvent(new Event('quandeck:preferences'));
        }
        window.sheetMotion=[];
        document.addEventListener('animationstart',e=>{
          if(e.target.closest('.qps-task-drawer') && e.animationName.startsWith('qps-'))window.sheetMotion.push(e.animationName);
        },true);
      },mode==='app');
      if(mode==='app')await page.locator('html[data-motion=reduced]').waitFor();
      await card.click();
      await drawer.waitFor();
      if(mode!=='system')await drawer.getByText('正在评估优先级',{exact:true}).waitFor();
      await button('保存成果到知识库').waitFor();
      await drawer.locator('.qps-task-facts time').waitFor();
      assert.equal(await discard.count(),0);
      assert.equal(await remove.count(),0);
      assert(await drawer.getByRole('button',{name:/^完成任务 · 春季艺术展项目启动会/}).isVisible());
      assert(await button('启动任务').isEnabled());
      await fit(drawer,680);
      if(mode==='default'){
        await page.waitForFunction(()=>window.sheetMotion.includes('qps-path')&&window.sheetMotion.includes('qps-link'));
        assert(await drawer.locator('.qps-task-facts').evaluate(e=>e.offsetHeight<=40));
      }
      await shot('initial');
      if(mode==='system'){
        const prepareBrief=button('补充背景和要求');
        await prepareBrief.click();
        const form=drawer.getByRole('form',{name:'编辑任务背景'});
        assert.equal(await form.getByLabel('任务背景文字').inputValue(),name);
        await button('取消',form).click();
        await drawer.locator('.qps-prepare-brief:focus').waitFor();
      }
      await criteria.first().press('Enter');
      const detail=drawer.locator('.qps-criterion-expanded').first();
      await detail.waitFor();
      assert.equal(await criteria.first().getAttribute('aria-expanded'),'true');
      assert.equal(await detail.getAttribute('id'),await criteria.first().getAttribute('aria-controls'));
      const explanation='在会议纪要中记录负责人、日期和交付内容。';
      if(mode==='default'){
        assert.equal(await drawer.getByText(brief.criteria[0],{exact:true}).count(),1);
        const edit=button('编辑验收卡片',detail);
        await edit.click();
        await focused(detail.getByLabel('卡片标题'));
        await button('取消',detail).click();
        await detail.locator('.qps-criterion-edit:focus').waitFor();
        await edit.press('Enter');
        await detail.getByLabel('卡片标题').fill('确认每项行动的分工和交付日期');
        await detail.getByLabel('细节说明').fill(explanation);
        assert(await button('启动任务').isDisabled());
        await detail.getByLabel('细节说明').press('Escape');
        const guard=page.getByRole('dialog',{name:'放弃任务修改？'});
        await button('取消',guard).click();
        assert.equal(await detail.getByLabel('细节说明').inputValue(),explanation);
        await button('添加标签',detail).click();
        await detail.getByLabel('标签 1',{exact:true}).fill('分工');
        await button('保存',detail).click();
        await detail.locator('.qps-criterion-edit:focus').waitFor();
        assert.equal(await detail.locator('.qps-criterion-original').innerText(),'原始标准'+brief.criteria[0]);
        await detail.getByText('分工',{exact:true}).waitFor();
        await detail.getByText(explanation,{exact:true}).waitFor();
      }
      await shot('open');
      await criteria.first().click();
      await detail.waitFor({state:'hidden'});
      await goal.press('ArrowRight');
      await focused(manage);
      await fit(drawer,680);
      await shot('manage');
      await manage.press('Home');
      await focused(goal);
      assert.equal(await goal.getAttribute('aria-selected'),'true');
      if(mode==='default'){
        await more.press('ArrowDown');
        await drawer.locator('.qps-task-options-panel:popover-open button:focus').waitFor();
        await focused(discard);
        await shot('menu');
        await discard.press('ArrowDown');
        await focused(remove);
        await page.keyboard.press('Escape');
        await focused(more);
        for(const [action,title] of [[discard,'废止任务？'],[remove,'删除任务？']]){
          await more.click();
          await action.click();
          const modal=page.getByRole('dialog',{name:title,exact:true});
          await modal.waitFor();
          assert.equal(await drawer.locator('.qps-task-options[open]').count(),0);
          await button('取消',modal).click();
          await modal.waitFor({state:'hidden'});
          await focused(more);
        }
        await button('保存成果到知识库').click();
        assert(await page.evaluate(async()=>{
          const project=await window.noteDispatchStore.load(),[id,task]=window.savedTask;
          return id===project.project.id&&!!project.tasks[task];
        }));
        const agent=drawer.getByLabel('选择执行 Agent',{exact:true});
        await agent.click();
        await agent.and(page.locator(':open')).waitFor();
        await shot('agents');
        await page.keyboard.press('Escape');
        await focused(agent);
        const plan=button('编辑排期：'+name);
        await plan.press('Enter');
        await button('关闭排期',page).click();
        await focused(plan);
        const context=drawer.locator('.qh-task-record-actions > summary');
        const position=await context.boundingBox();
        await context.press('Enter');
        await drawer.locator('.qh-task-record-actions blockquote').waitFor();
        await context.evaluate(el=>Promise.allSettled(el.parentElement.getAnimations({subtree:true}).map(a=>a.finished)));
        await shot('context');
        assert.deepEqual(await context.boundingBox(),position);
        await fit(drawer,680);
        await context.click();
        for(const title of ['选择笔记','项目资料','文字或文件']){
          const add=button(title);
          await add.press('Enter');
          const picker=page.getByRole('dialog',{name:'选择任务素材',exact:true});
          await picker.waitFor();
          await page.keyboard.press('Escape');
          await picker.waitFor({state:'hidden'});
          await focused(add);
        }
        await button('编辑任务背景').click();
        const editor=drawer.getByRole('form',{name:'编辑任务背景'});
        const newText='请核对各展区的人员安排，确认开幕前的布展时间。';
        await editor.getByRole('textbox',{name:'任务背景文字'}).fill(newText);
        assert(await button('启动任务').isDisabled());
        await shot('edit');
        await button('保存',editor).click();
        await drawer.getByText(newText,{exact:true}).waitFor();
        await focused(button('编辑任务背景'));
        await button('关闭任务面板').click();
        await focused(card);
        await card.press('Enter');
        await drawer.getByText(newText,{exact:true}).waitFor();
        await criteria.first().click();
        await detail.getByText(explanation,{exact:true}).waitFor();
        await criteria.first().click();
        assert.deepEqual(await page.evaluate(()=>window.noteDispatchCalls),[]);
      }
      for(const width of [680,580,535,480,440,420,390,375,320]){
        await page.setViewportSize({width,height:width===480?580:850});
        await fit(drawer,width);
        if(mode==='default'&&[580,440,375,320].includes(width))await shot('width-'+width);
      }
      await drawer.locator('.qh-task-record-actions > summary').click();
      await drawer.locator('.qh-task-record-actions blockquote').waitFor();
      await fit(drawer,320);
      if(mode==='app')await shot('compact-long');
      await drawer.locator('.qh-task-record-actions > summary').click();
      await more.click();
      await discard.waitFor();
      await fit(drawer,320);
      await page.keyboard.press('Escape');
      await focused(more);
      const seen=await page.evaluate(()=>[...new Set(window.sheetMotion)]);
      if(mode==='default'){
        for(const key of ['qps-task-open','qps-path','qps-glide','qps-flag','qps-node','qps-link','qps-reveal'])assert(seen.includes(key),key);
      }else assert.deepEqual(seen,[]);
      await button('关闭任务面板').click();
      await drawer.waitFor({state:'detached'});
      assert.deepEqual(errors,[]);
      console.log('PASS',mode,'· 9 widths, keyboard, pointer, menu and animation checks',seen);
    }catch(error){
      console.error(mode,errors);
      await page.screenshot({path:join(out,mode+'-failed.png'),animations:'disabled'});
      throw error;
    }
  });
}
for(const mode of ['default','system','app'])await check(mode);
