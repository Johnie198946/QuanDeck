// An empty project with synthetic, isolated Agent connections. The renderer,
// command bridge, router, controllers and project repository are the real ones.
import assert from 'node:assert/strict';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {mkdir} from 'node:fs/promises';
import {installNoteBridge} from './note-dispatch-fixture.mjs';

const base=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const out=process.env.QUANDECK_UI_OUTPUT || 'output/task-follow-up';
await mkdir(out,{recursive:true});
const project='城市开放日',title='整理开放日的数据总结';
const parts=['核实到场率','分析问卷反馈','制作图文并茂的 HTML 汇报页'];
const follow=parts.join('，')+'。';
const answer='# 开放日回顾\n\n本次共预订 120 席，实际到场 96 人，到场率 80%。\n\n| 环节 | 参与人数 | 反馈 |\n| --- | ---: | --- |\n| 主题分享 | 96 | 议题清楚 |\n| 工作坊 | 54 | 需要更多实操 |\n| 圆桌交流 | 38 | 建议延长提问时间 |\n\n## 建议\n\n下次将圆桌问答延长 15 分钟。';
const second='按时段统计，上午 54 人，下午 42 人。',privateNote='记得下周归还借来的折叠椅。';
const decisionPlan={coordinator:'A1',criteria:['汇报页包含到场率'],backups:['A2','A3'],
  assignments:parts.map((instruction,i)=>({agent:'A'+(i+1),instruction,quote:instruction}))};
const button=(root,name)=>root.getByRole('button',{name,exact:true});
const hit=(root,name)=>button(root,name).click();
const tab=(root,name)=>root.getByRole('tab',{name}).click();

async function scenario(mode){
  return withIsolatedPage({viewport:{width:1512,height:860},locale:'zh-CN',reducedMotion:'reduce'},page=>exercise(page,mode));
}
async function exercise(page,mode){
  const errors=[];
  const empty=mode==='from-home';
  try{
    page.setDefaultTimeout(35000);
    page.on('pageerror',err=>errors.push(err.message));
    await page.route('**/*',route=>new URL(route.request().url()).origin===base?route.continue():route.abort());
    const noteKey='quandeck.personal-knowledge.v1';
    const noteTitle='外站增量摘录';
    await page.addInitScript(({noteKey,noteTitle})=>{
      if (localStorage.getItem(noteKey))return;
      const at=new Date().toISOString();
      localStorage.setItem(noteKey,JSON.stringify({schema:1,decisions:[],notes:[{
        id:'outside-day',title:noteTitle,body:'独立收藏区。',revision:1,createdAt:at,updatedAt:at,attachments:[],expansions:[],history:[]
      }]}));
    },{noteKey,noteTitle});
    const count=mode==='only'?1:3;
    await installNoteBridge(page,{withProject:!empty,projectName:project,relayTasks:true,agentCount:count,multiTurn:true,
      parallel:true,withBrief:true,decisionPlan:mode==='fallback'?undefined:decisionPlan});
    const drawer=page.locator('dialog.qps-task-drawer:visible');
    const setup=page.getByRole('dialog',{name:'派新任务'});
    const article=drawer.locator('.qps-answer .qps-report-body');
    const field=drawer.getByLabel('记录进展或补充任务要求');
    const summary=page.getByRole('main',{name:'项目空间'});
    const state=()=>page.evaluate(()=>window.noteDispatchStore.load());
    const calls=()=>page.evaluate(()=>window.noteDispatchCalls);
    const planCalls=()=>page.evaluate(()=>window.agentDecisionRequests.length);
    const complete=(index,text)=>page.evaluate(([n,body])=>window.completePart(n,body),[index,text]);
    const shot=async(target,name)=>{
      await page.evaluate(()=>document.fonts.ready);
      await target.screenshot({path:out+'/'+mode+'-'+name+'.png',animations:'disabled',scale:'css'});
    };
    const received=[];
    const body=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes.find(n=>n.id==='outside-day').body,noteKey);
    const collect=async(slot,active)=>{
      const input='额外收藏 · '+slot+' · '+mode+'，不应注入任何后续派工。';
      const previous=await body();
      const dispatches=(await calls()).length,plans=await planCalls();
      const modal=page.getByRole('dialog',{name:'收藏到笔记',exact:true});
      await page.waitForFunction(()=>!!window.injectExcerpt);
      await page.evaluate(text=>window.injectExcerpt({text}),input);
      await modal.getByText(input,{exact:true}).waitFor();
      if(['manual','older','history','attachment'].includes(mode))await shot(page,'collect-'+slot);
      await hit(modal,noteTitle);
      await modal.waitFor({state:'hidden'});
      await active.waitFor();
      assert.equal(await body(),previous+'\n\n'+input);
      received.push(input);
      assert.equal((await calls()).length,dispatches);
      assert.equal(await planCalls(),plans);
      console.log('COLLECT',mode,slot,dispatches,plans);
    };
    const fit=async target=>{
      const issues=await target.evaluate(dialog=>{
        const check=[dialog,...dialog.querySelectorAll('.qps-task-drawer-head,.qps-task-tabs,.qps-task-composer,.qps-task-drawer-body,.qh-task-fields,footer')];
        return check.filter(node=>node.scrollWidth>node.clientWidth+2).map(e=>[e.className,e.clientWidth,e.scrollWidth]);
      });
      assert.deepEqual(issues,[]);
    };
    const reload=async goal=>{
      await page.reload({timeout:60000});
      await button(page,'打开项目：'+project).first().click({timeout:50000});
      await hit(summary,'打开任务：'+goal);
      await drawer.waitFor();
      assert.equal((await calls()).length,0,'reading a task cannot dispatch it again');
    };
    await page.goto(base,{timeout:60000});
    await hit(page.getByRole('navigation',{name:'主导航'}),'帮你管');
    if(empty){
      assert.deepEqual(await page.evaluate(()=>window.noteDispatchStore.listProjects()),[]);
      await hit(page,'新建项目');
      const start=page.getByRole('main',{name:'新建项目'});
      await start.getByLabel('项目名称').fill(project);
      await hit(start,'创建项目');
      await start.waitFor({state:'hidden'});
      await page.evaluate(async()=>{
        const api=window.noteDispatchRuntime;
        for(const [id,name] of [['codex','Codex'],['antigravity','Antigravity'],['claude','Claude Code']]){
          await api.registerAgent({id,name,short:name,color:'#385973'});
          const result=await api.bindRuntimeConnection(id,{tool:id,connectionId:'isolated-'+id,projectPath:'/isolated/notes-ui',capabilities:{dispatch:true}});
          if(!result.ok)throw Error(result.message);
        }
      });
      await page.reload({timeout:60000});
    }
    await hit(page,'打开项目：'+project);
    // Simulate the local experience store, without any personal knowledge.
    await page.evaluate(()=>{
      const parts=new Map();
      Object.assign(window.quandeckDesktop,{
        readExperiencePart:async key=>parts.get(key)??{version:0,raw:null},
        compareExperiencePart:async(key,version,raw)=>{
          if((parts.get(key)?.version??0)!==version)return false;
          parts.set(key,{version:version+1,raw});return true;
        },
        experienceVersions:async()=>Object.fromEntries(Array.from(parts,([k,v])=>[k,v.version])),
      });
    });
    assert.equal(Object.keys((await state()).tasks).length,0);
    await hit(summary,'添加第一项任务');
    const create=page.getByRole('dialog',{name:'新建任务'});
    await create.getByLabel('任务名称').fill(title);
    if(count>1)await create.getByLabel('执行方式').selectOption('codex');
    if(mode==='formal'){
      await hit(create,'补充要求');
      await create.getByLabel('交付标准',{exact:true}).fill('逐项提交已核对的签到汇报供验收。');
    }
    await hit(create,'创建并执行');
    await hit(page.getByRole('dialog',{name:'选择任务素材'}),'不加素材，直接开始');
    await drawer.waitFor();
    await page.waitForFunction(()=>window.noteDispatchCalls.length===1);
    const original=(await calls())[0];
    if(mode==='history'){
      await tab(drawer,'任务成果');
      await drawer.getByText('正在执行，等待首份结果').waitFor();
      await hit(drawer,'正在执行，等待首份结果 查看进度');
    }
    await complete(0,answer);
    await drawer.locator('li[data-kind=reply]').getByText('议题清楚',{exact:true}).first().waitFor();
    if(mode==='formal'||mode==='local'){
      await collect('initial-reply',drawer);
      await button(drawer,mode==='formal'?'确认回复':'确认并完成').waitFor();
    }
    if(empty){
      await hit(drawer,'关闭任务面板');
      await hit(page.getByRole('navigation',{name:'主导航'}),'首页');
      const board=page.getByRole('region',{name:'任务管理',exact:true});
      await board.getByRole('button',{name:/^待处理/}).click();
      await hit(board,'查看任务 '+title);
      await tab(drawer,'进展记录');
      await drawer.locator('li[data-kind=reply]').getByText('议题清楚',{exact:true}).first().waitFor();
      await shot(page,'initial');
    }
    if(mode==='formal'){
      await hit(drawer,'确认回复');
      await drawer.locator('.qps-task-status').filter({hasText:'进行中'}).waitFor();
      const decision=await page.evaluate(async id=>{
        const api=window.noteDispatchRuntime;
        const s=await window.noteDispatchStore.load();
        const saved=await api.saveTaskOutput({taskId:id,projectId:s.project.id,title:'签到汇报正式稿',body:'正式稿校正后记录为 96 人。',status:'published',requireIdle:true});
        return {ok:saved.ok,message:saved.message};
      },original.taskId);
      assert(decision.ok,decision.message);
      await hit(drawer,'关闭任务面板');
      await reload(title);
      await tab(drawer,'任务成果');
      await button(drawer,'正式交付 1').waitFor();
      const results=drawer.getByRole('tab',{name:'任务成果',exact:true});
      assert.equal((await results.textContent()).trim(),'任务成果','the native drawer and links use the stable tab title');
      assert.equal(await results.getAttribute('aria-description'),'1 条回复，1 份正式交付');
      assert.equal(await results.locator('.qps-total').evaluate(el=>getComputedStyle(el,'::before').content),'"2"');
      await drawer.getByText('正式稿校正后记录为 96 人。',{exact:true}).first().waitFor();
      await shot(drawer,'delivery');
      await hit(drawer,'任务回复 1');
      await article.getByText('议题清楚').waitFor();
      await drawer.locator('.qps-answer').getByText('已确认回复',{exact:true}).waitFor();
      await shot(drawer,'reply');
      await hit(drawer,'正式交付 1');
      await drawer.getByText('正式稿校正后记录为 96 人。',{exact:true}).first().waitFor();
      assert.equal((await state()).collaboration.submissions.length,1);
      assert.equal((await calls()).length,0);
      return;
    }
    if(mode==='confirm-current'){
      await field.fill(follow);
      await hit(drawer,'提交给 AI · 追问 Codex');
      await button(drawer,'查看第 1 轮回复').waitFor();
      await complete(0,second);
      await tab(drawer,'任务成果');
      await article.getByText(second,{exact:true}).waitFor();
      await hit(drawer,'上一轮回复');
      await article.getByText('议题清楚').waitFor();
      assert.equal(await drawer.getByRole('button',{name:/^(确认回复|确认并完成|记进展并完成)$/}).count(),0);
      await hit(drawer,'下一轮回复');
      await article.getByText(second,{exact:true}).waitFor();
      await hit(drawer,'确认并完成');
      await drawer.locator('.qps-task-status').filter({hasText:'已完成'}).waitFor();
      const s=await state(),task=s.tasks[original.taskId];
      assert.equal(s.collaboration.tasks[task.id].status,'done');
      assert.deepEqual(task.personalRecords.filter(row=>row.progressOrigin?.kind==='reply').map(row=>row.text),[second]);
      assert.equal(s.collaboration.reviews.length,0);
      await hit(drawer,'上一轮回复');
      await article.getByText('议题清楚').waitFor();
      await shot(drawer,'preserved');
      return;
    }
    if(mode==='local'){
      await field.fill('仅本机，当前项目有哪些任务？');
      await button(drawer,'本机提问').waitFor();
      assert.equal(await button(drawer,'派新任务').count(),0);
      await field.press('Enter');
      await drawer.locator('li[data-kind=reply]').filter({hasText:'本机'}).last().waitFor();
      assert.equal(await field.inputValue(),'');
      assert.equal((await calls()).length,1);
      assert.equal(await planCalls(),0);
      assert.equal((await state()).tasks[original.taskId].inputs?.length??0,0);
      return;
    }
    if(mode==='attachment'){
      await page.evaluate(()=>{
        window.quandeckDesktop.saveAttachment=(pid,file)=>window.storeNotePicture(pid,{...file,contentAddressed:true});
      });
      await drawer.locator('.qps-task-composer input[type=file]').setInputFiles({name:'workshop.csv',mimeType:'text/csv',buffer:Buffer.from('count\\n54\\n')});
      await button(drawer,'移除 workshop.csv').waitFor();
    }
    await field.fill(follow);
    await collect('typed-follow-up',drawer);
    assert.equal(await field.inputValue(),follow);
    if(mode==='history') {
      const selection=()=>field.evaluate(el=>[document.activeElement===el,el.selectionStart,el.selectionEnd,el.selectionDirection]);
      assert.deepEqual((await selection()).slice(0,3),[true,follow.length,follow.length]);
      await shot(drawer,'start');
      await field.press('Shift+Enter');
      assert.equal(await field.inputValue(),follow+'\n');
      const before=await body();
      await field.evaluate(el=>el.setSelectionRange(2,8,'backward'));
      await page.evaluate(()=>{
        window.injectExcerpt({text:'未保存的第一条'});
        window.injectExcerpt({text:'未保存的第二条'});
      });
      const picker=page.getByRole('dialog',{name:'收藏到笔记',exact:true});
      await picker.getByText('未保存的第一条').waitFor();
      await hit(picker,'取消');
      await picker.getByText('未保存的第二条').waitFor();
      await page.keyboard.press('Escape');
      await picker.waitFor({state:'hidden'});
      assert.deepEqual(await selection(),[true,2,8,'backward']);
      assert.equal(await field.inputValue(),follow+'\n');
      assert.equal(await body(),before);
      await page.keyboard.insertText('替换');
      assert.equal(await field.inputValue(),follow.slice(0,2)+'替换'+follow.slice(8)+'\n');
      await field.fill(follow);
      await field.dispatchEvent('keydown',{key:'Enter',code:'Enter',isComposing:true,keyCode:229});
      assert.equal(await field.inputValue(),follow);
      await field.press('Enter');
      assert.equal(await setup.count(),0,'Enter follows the current thread');
      await drawer.locator('.qps-stream').waitFor();
      await button(drawer,'查看第 1 轮回复').waitFor();
      assert((await drawer.innerText()).includes(follow));
      assert(!((await drawer.locator('.qps-stream').innerText()).includes('议题清楚')));
      assert.equal((await calls()).length,1);
      assert.equal(await planCalls(),0);
      assert(await drawer.locator('.qps-route-stops button').evaluate(e=>e.getBoundingClientRect().width>=24));
      await shot(drawer,'running');
      for(const width of [520,360,320]){
        await page.setViewportSize({width,height:670});await fit(drawer);await shot(drawer,'running-'+width);
      }
      await page.setViewportSize({width:1512,height:860});
      await tab(drawer,'任务成果');
      await article.getByText('议题清楚').waitFor();
      assert.match(await drawer.innerText(),/新一轮正在执行/);
      assert.equal(await drawer.getByRole('button',{name:/^(确认回复|确认并完成|记进展并完成)$/}).count(),0);
      await collect('first-version',drawer);
      await article.getByText('议题清楚').waitFor();
      await shot(drawer,'history');
      await complete(0,second);
      await drawer.getByLabel('选择回复轮次').waitFor();
      assert((await article.innerText()).includes('议题清楚'),'a new receipt must not replace the edition being read');
      assert.equal(await drawer.getByRole('button',{name:/^(确认回复|确认并完成|记进展并完成)$/}).count(),0);
      await shot(drawer,'pinned');
      await hit(drawer,'下一轮回复');
      await article.getByText(second,{exact:true}).waitFor();
      await button(drawer,'确认并完成').waitFor();
      assert.equal(await drawer.locator('.qps-answer blockquote').innerText(),follow);
      await hit(drawer,'上一轮回复');
      await hit(drawer,'定位进展记录');
      await drawer.locator('li[data-kind=reply]:focus').waitFor();
      assert.match(await drawer.locator('li[data-kind=reply]:focus').innerText(),/议题清楚/);
      await hit(drawer,'关闭任务面板');
      await reload(title);
      await tab(drawer,'任务成果');
      await article.getByText(second,{exact:true}).waitFor();
      await hit(drawer,'上一轮回复');
      await article.getByText('议题清楚').waitFor();
      assert.equal(Object.keys((await state()).tasks).length,1);
      return;
    }
    if(mode==='running-reload'){
      await hit(drawer,'提交给 AI · 追问 Codex');
      await button(drawer,'查看第 1 轮回复').waitFor();
      await reload(title);
      await tab(drawer,'任务成果');
      await article.getByText('议题清楚').waitFor();
      assert.deepEqual((await state()).tasks[original.taskId].inputs.map(i=>i.text),[follow]);
      return;
    }
    if(mode==='manual'){
      await field.fill(privateNote);
      await field.press('Control+Enter');
      await drawer.getByText('个人记录已保存。').waitFor();
      await field.fill(follow);
      await hit(drawer,'派新任务');
      await button(setup,'并行分工').click();
    }else if(mode==='auto'){
      await button(drawer,'派新任务').press('Enter');
    }else if(mode==='older'){
      await hit(drawer,'提交给 AI · 追问 Codex');
      await button(drawer,'查看第 1 轮回复').waitFor();
      await complete(0,second);
      await button(drawer,'查看第 1 轮回复').waitFor();
      await hit(drawer,'查看第 1 轮回复');
      await hit(drawer,'基于这版派新任务');
      await setup.getByLabel('任务名称').fill(follow);
    }else{
      assert.equal(await button(drawer,'并行分工').count(),0);
      await hit(drawer,'派新任务');
    }
    await setup.waitFor();
    assert.equal(await setup.getByLabel('任务名称').inputValue(),follow);
    const check=setup.getByRole('checkbox',{name:/附上第 1 轮回复正文/});
    assert(await check.isChecked());
    assert.equal((await calls()).length,1);
    assert.equal(await planCalls(),0);
    await fit(setup);
    if(mode==='cancel'){
      await setup.getByLabel('任务名称').fill('临时调整');
      await hit(setup,'关闭');
      await hit(page.getByRole('dialog',{name:'放弃新建任务？'}),'放弃修改');
      await setup.waitFor({state:'hidden'});
      assert.equal(await field.inputValue(),follow);
      assert.equal((await calls()).length,1);
      assert.equal(Object.keys((await state()).tasks).length,1);
      return;
    }
    if(mode==='manual'){
      await setup.locator('.qf-agent:focus').waitFor();
      await shot(setup,'plan');
      for(const width of [520,360,320]){
        await page.setViewportSize({width,height:670});await fit(setup);await shot(setup,'plan-'+width);
      }
      await setup.locator('.qf-agent[data-agent=codex]').click();
      const editor=setup.locator('.qf-editor');
      await editor.waitFor();
      await page.waitForFunction(()=>{
        const rect=document.querySelector('.qf-editor')?.getBoundingClientRect();
        const view=document.querySelector('.qh-task-fields')?.getBoundingClientRect();
        return !!rect && !!view && rect.top>=view.top-1 && rect.bottom<=view.bottom+1;
      });
      await shot(setup,'editing-320');
      await hit(setup,'收起分工');
      await page.setViewportSize({width:1512,height:860});
      for(const [index,agent] of ['codex','antigravity'].entries()){
        await setup.locator('.qf-agent[data-agent='+agent+']').click();
        await setup.getByLabel('分工 '+(index+1)+' 的要求').fill(parts[index]);
      }
      await setup.getByLabel('执行方式').selectOption('claude');
      assert.equal(await setup.locator('.qd-parallel-edit').count(),0);
      await button(setup,'并行分工').click();
      await setup.locator('.qf-agent[data-agent=codex]').click();
      assert.equal(await setup.getByLabel('分工 1 的要求').inputValue(),parts[0]);
      await hit(setup,'收起分工');
    }else if(mode==='single' || mode==='older' || mode==='retry' || mode==='attachment'){
      await setup.getByLabel('执行方式').selectOption('antigravity');
      if(mode==='single')await check.uncheck();
      if(mode==='retry')await page.evaluate(()=>{window.rejectNextDispatch='模拟临时断线'});
    }else if(mode==='only'){
      assert.match(await setup.innerText(),/连接第二个 Agent/);
      assert.equal(await button(setup,'并行分工').count(),0);
    }
    if(mode==='attachment'){
      await setup.locator('.qtm-pinned summary').click();
      await setup.getByText(/workshop\.csv/).waitFor();
    }
    const previousTitle=await setup.getByLabel('任务名称').inputValue();
    const previousQuote=await check.isChecked();
    await collect('new-task-review',setup);
    assert.equal(await setup.getByLabel('任务名称').inputValue(),previousTitle);
    assert.equal(await check.isChecked(),previousQuote);
    if(mode==='attachment')await setup.getByText(/workshop\.csv/).waitFor();
    await shot(setup,'setup');
    const save=mode==='save';
    await hit(setup,save?'仅创建':'创建并执行');
    await setup.waitFor({state:'hidden',timeout:40000});
    await drawer.waitFor();
    const prev=drawer.getByRole('button',{name:/打开前置任务/});
    await prev.waitFor();
    const snapshot=await state(), tasks=Object.values(snapshot.tasks);
    assert.equal(tasks.length,2);
    const next=tasks.find(t=>t.id!==original.taskId);
    assert.equal(next.followUp.taskId,original.taskId);
    assert.equal(snapshot.plans.some(p=>p.taskId===next.id),false,'executing a follow-up does not create a calendar item');
    assert.equal(!!next.followUp.reply,mode!=='single');
    assert.equal(snapshot.tasks[original.taskId].sessionIds.length,1);
    const automatic=mode==='auto'||empty;
    const expected=save?[]:automatic?['codex','antigravity','claude']:mode==='manual'?['codex','antigravity']:
      mode==='only'||mode==='fallback'?['codex']:['antigravity'];
    if(!save)await page.waitForFunction(n=>window.noteDispatchCalls.length>=1+n,expected.length);
    const runs=(await calls()).slice(1);
    const planned=automatic || mode==='manual' || mode==='fallback';
    assert.deepEqual(runs.map(r=>r.agentId).sort(),expected.sort());
    assert.equal(await planCalls(),planned?1:0);
    if(planned){
      const [master]=await page.evaluate(()=>window.masterRuns);
      assert.equal(master.taskId,next.id);
      assert.equal(master.agentId,'codex');
      assert(master.prompt.includes('议题清楚'));
      assert.doesNotMatch(master.prompt,/额外收藏|独立收藏区|折叠椅/);
      if(mode==='fallback')assert.equal(runs[0].sessionId,master.sessionId);
    }
    for(const run of runs){
      assert.equal(run.taskId,next.id);
      assert.equal(!!run.parallelGroupId,planned);
      assert(!run.prompt.includes(privateNote));
      assert(!run.prompt.includes('额外收藏'));
      assert(!run.prompt.includes('独立收藏区'));
      assert.equal(run.prompt.includes('议题清楚'),!planned && mode!=='single');
      if(mode==='older')assert(!run.prompt.includes(second));
    }
    if(mode==='manual')assert(runs.every((r,i)=>r.prompt.includes(parts[i])));
    if(mode==='single')assert(!next.brief?.preparation);
    if(automatic)await drawer.getByText('自动分工',{exact:true}).first().waitFor();
    if(mode==='attachment'){
      assert.deepEqual(next.attachments.map(file=>file.name),['workshop.csv']);
      assert.equal(snapshot.tasks[original.taskId].attachments?.length??0,0);
      assert.match(runs[0].prompt,/workshop\.csv/);
    }
    if(mode==='retry'){
      assert.match(await drawer.innerText(),/断线|重试|失败/);
      await hit(drawer,'重试任务');
      await page.waitForFunction(()=>window.noteDispatchCalls.length===3);
      assert.equal((await calls())[2].taskId,next.id);
      assert.equal(Object.keys((await state()).tasks).length,2);
    }
    await fit(drawer);await shot(drawer,'result');
    if(mode==='auto' || mode==='manual'){
      for(const width of [520,360,320]){
        await page.setViewportSize({width,height:670});await fit(drawer);
        for(const label of ['问这项任务','任务设置']){
          const control=button(drawer,label);
          if(await control.count()){
            const box=await control.boundingBox();
            assert(box&&box.x>=0&&box.x+box.width<=width&&box.height>=28,label+' must remain reachable at '+width);
          }
        }
        await shot(drawer,'result-'+width);
      }
      await page.setViewportSize({width:1512,height:860});
    }
    if(mode==='auto'){
      const outputs=['到场率核对完成，96 / 120 = 80%。','问卷建议增加交流时间。','汇报页包含参与漏斗和图例。'];
      for(const [i,text] of outputs.entries())await complete(i+1,text);
      await page.waitForFunction(()=>window.noteDispatchCalls.length===5);
      const merge=(await calls())[4];
      assert(!merge.prompt.includes('额外收藏'));
      assert(!merge.workItemId && merge.taskId===next.id);
      const master=await page.evaluate(()=>window.masterRuns[0]);
      assert.equal(merge.sessionId,master.sessionId);
      assert.equal(merge.runId,master.runId);
      for(const text of outputs)assert(merge.prompt.includes(text));
      await complete(4,'汇总完成，见[开放日图文汇报](briefing.html)。');
      await tab(drawer,'任务成果');
      const runId=await page.evaluate(async id=>{
        const s=await window.noteDispatchStore.load();
        const task=s.tasks[id];
        const run=s.sessions[task.parallel.merge.sessionId].runtime.runId;
        window.quandeckDesktop.previewRunAttachment=async (actual,path)=>{
          if(actual!==run||path!=='briefing.html')throw Error('Wrong report');
          const html='<html><body><h1>城市开放日</h1><svg width="240" height="24"><rect width="192" height="24" fill="seagreen"/></svg><p id="attendance">到场率 80%</p></body></html>';
          return {kind:'html',name:path,path,html,size:html.length};
        };
        return run;
      },next.id);
      assert(runId);
      assert.equal(await drawer.getByLabel('选择回复轮次').count(),0,'member outputs are not root replies');
      assert.equal(await article.getByText(outputs[0]).count(),0);
      await article.getByRole('button',{name:/预览附件/}).click();
      const viewer=page.locator('dialog.qd-inline-attachment-dialog');
      assert.equal(await viewer.frameLocator('iframe.qd-html-document').locator('#attendance').textContent(),'到场率 80%');
      await page.keyboard.press('Escape');
      await viewer.waitFor({state:'hidden'});
      const team=drawer.getByRole('tablist',{name:'结果来源'});
      assert.equal(await team.getByRole('tab').count(),4);
      assert.equal(await button(drawer,'查看并行分工').count(),0);
      assert(await team.evaluate(e=>e.scrollWidth<=e.clientWidth+2),'source labels must fit on one line');
      await shot(drawer,'merged');
      await team.getByRole('tab',{name:/^分工 2 ·/}).click();
      await article.getByText(outputs[1]).waitFor();
      assert.equal(await article.getByRole('button',{name:/预览附件/}).count(),0);
      await shot(drawer,'node');
    }
    await prev.click();
    if(mode!=='single'){
      await article.getByText('议题清楚').waitFor();
      if(mode==='older')assert.equal(await drawer.getByRole('button',{name:/^(确认回复|确认并完成|记进展并完成)$/}).count(),0);
    }else await tab(drawer,'进展记录');
    await shot(drawer,'source');
    await hit(drawer,'返回上一项任务');
    await prev.waitFor();
    if(mode==='auto'){
      await article.getByText('问卷建议增加交流时间。').waitFor();
      await drawer.getByRole('tab',{name:'汇总',exact:true}).click();
      await article.getByRole('button',{name:/预览附件/}).waitFor();
    }
    await hit(drawer,'返回上一项任务');
    if(mode==='older')await article.getByText('议题清楚').waitFor();
    await tab(drawer,'进展记录');
    if(mode!=='older')assert.equal(await field.inputValue(),'');
    const link=drawer.getByRole('button',{name:/打开后续任务/});
    await link.click();
    await prev.waitFor();
    await hit(drawer,'关闭任务面板');
    if(empty)await hit(page.getByRole('navigation',{name:'主导航'}),'帮你管');
    await reload(follow);
    for (const text of received)assert.equal((await body()).split(text).length,2);
    if(!save && !await prev.isVisible())await tab(drawer,'进展记录');
    await prev.click();
    if(mode!=='single')await article.getByText('议题清楚').waitFor();
  }catch(error){
    if(page && !page.isClosed()){
      console.error((await page.locator('body').innerText()).slice(-750));
      await page.screenshot({path:out+'/'+mode+'-error.png'});
    }
    throw error;
  }finally{
    assert.deepEqual(errors,[]);
  }
}

const modes=process.env.QUANDECK_FOLLOW_SCENARIOS||'from-home history confirm-current auto manual single only running-reload older cancel save retry fallback attachment local formal';
const failures=[];
for(const mode of modes.split(' ')){
  try{await scenario(mode);console.log('PASS '+mode)}
  catch(err){failures.push(mode);console.error('FAIL '+mode,err)}
}
assert.deepEqual(failures,[]);
