// The UI creates the original note, project and task. Only the Agent transport
// is synthetic. Each path starts with independent empty storage.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {join} from 'node:path';
import {installNoteBridge} from './note-dispatch-fixture.mjs';
import {controls,chosen,goal,project,title} from './project-task-materials.browser.mjs';

const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const out=process.env.QUANDECK_UI_OUTPUT||'output/confirm-reply-progress';
const opening='已整理好放映总结，核对了首场的八十个座位。';
const answer=opening+'\n\n[打开《展映总结》](<reports/summary.html>)\n\n- 第二场增加三排备用席。';

async function run(mode){
  const dir=join(out,mode);
  await mkdir(dir,{recursive:true});
  await withIsolatedPage({locale:'zh-CN',reducedMotion:'reduce',timezoneId:'Asia/Shanghai',viewport:{width:1440,height:874}},async page=>{
    const errors=[];
    page.setDefaultTimeout(12000);
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(url).origin?route.continue():route.abort());
    const {button,hit,shot,form,picker,main,summary,drawer}=controls(page,dir);
    const nav=page.getByRole('navigation',{name:'主导航'});
    const dialog=page.getByRole('dialog',{name:goal,exact:true});
    const timeline=dialog.getByRole('list',{name:'进展记录',exact:true});
    const reopen=button('重新打开 · '+goal,dialog);
    const read=()=>page.evaluate(async()=>{
      const snapshot=await window.noteDispatchStore.load();
      const [task]=Object.values(snapshot.tasks),ledger=snapshot.collaboration;
      const {taskCloseouts}=await import('/src/data/taskCloseout.ts');
      const {scheduleEntries}=await import('/src/data/agendaSchedule.ts');
      const {workReport}=await import('/src/data/workReport.ts');
      const {dateInZone}=await import('/src/data/timeline.ts');
      const zone='Asia/Shanghai',day=dateInZone(Date.now(),zone);
      const facts=workReport([snapshot],[],undefined,day,day,zone,true).filter(row=>row.task===task.id);
      const [entry]=scheduleEntries([],[snapshot]).filter(row=>row.taskId===task.id);
      return {id:task.id,done:taskCloseouts(snapshot).get(task.id)?.done,completion:task.completion,
        status:ledger.tasks[task.id].status,accepted:ledger.tasks[task.id].acceptedArtifactId,manual:task.manualClosure,
        confirmed:ledger.events.filter(e=>e.type==='relay_reply_confirmed').length,
        progress:(task.personalRecords??[]).filter(row=>row.progressOrigin?.kind==='reply'),
        agenda:entry?.done,agendaRecords:entry?.progress?.filter(row=>row.source==='reply').length??0,
        reviews:ledger.reviews.length,submissions:ledger.submissions.length,
        reported:facts.filter(row=>row.progressSource==='reply').map(row=>row.detail),finished:facts.filter(row=>row.kind==='done').length};
    });
    async function reloadAgenda(){
      await page.reload({timeout:60000});
      await button('帮你管',nav).waitFor({timeout:45000});
      if(!await button('查看日程 '+goal).isVisible())await hit('首页',nav);
      await hit('查看日程 '+goal);
      await dialog.waitFor();
    }
    try{
      await installNoteBridge(page,{withProject:false,profileKind:'application',relayTasks:true,withBrief:true,multiTurn:true,agentCount:1});
      await page.goto(url,{timeout:60000});
      await button('帮你管',nav).waitFor({timeout:45000});
      assert.deepEqual(await page.evaluate(async()=>[(await window.noteDispatchStore.listProjects()).length,
        JSON.parse(await window.quandeckDesktop.readKnowledge())?.notes?.length||0]),[0,0]);
      await hit('帮你记',nav);
      if(!await button('新建笔记').isVisible())await hit('笔记库');
      await hit('新建笔记');
      await page.getByRole('textbox',{name:'笔记标题'}).fill(title);
      const editor=page.getByRole('textbox',{name:'笔记正文'});
      await editor.fill(chosen);
      await editor.press('Tab');
      await page.waitForFunction(async({title,chosen})=>JSON.parse(await window.quandeckDesktop.readKnowledge())?.notes
        .some(n=>n.title===title&&n.body.includes(chosen)),{title,chosen});
      await hit('帮你管',nav);await hit('新建项目',main);
      await form.getByLabel('项目名称').fill(project);
      await form.getByLabel('第一项任务').fill(goal);
      await button('选择笔记',form).press('Enter');
      await hit('加入正文 · '+title,picker);
      await hit('确认素材',picker);await picker.waitFor({state:'hidden'});
      await hit('创建项目',form);
      await hit('打开任务：'+goal,summary);
      await hit('启动任务',drawer);
      await page.waitForFunction(()=>window.noteDispatchCalls.length===1);
      assert.equal(await page.evaluate(chosen=>window.noteDispatchCalls[0].prompt.includes(chosen),chosen),true);
      await page.evaluate(async text=>{
        const runId='isolated-run',at=new Date().toISOString();
        const emit=(sequence,event)=>window.noteDispatchEmit({id:runId+'-'+sequence,sequence,sessionId:'isolated-session',runId,at,...event});
        emit(1,{status:'running'});
        emit(2,{status:'done',turnCompleted:true,stoppedConfirmed:true,reply:{id:'summary',text}});
        await window.noteDispatchRuntime.flushRuntime();
      },answer);
      await button('确认并完成',drawer).waitFor();
      const before=await read();
      assert.equal(before.confirmed+before.progress.length,0);
      assert.equal(before.agenda,false);
      if(mode==='drawer'){
        await button('确认并完成',drawer).click();
        await drawer.locator('.qps-task-status').filter({hasText:'已完成'}).waitFor();
        await hit('关闭任务面板',drawer);
        await summary.getByText('任务已全部完成',{exact:true}).waitFor();
        assert.equal(await button('打开任务：'+goal,summary).count(),0);
        await shot('project-done');
        await hit('首页',nav);await hit('查看日程 '+goal);
      }else{
        await hit('关闭任务面板',drawer);
        await hit('首页',nav);
        if(mode==='legacy'){
          // Simulate the previous release: only a confirmation was persisted.
          const saved=await page.evaluate(async()=>{
            const api=window.noteDispatchStore,s=await api.load(),[session]=Object.values(s.sessions);
            const taskId=session.taskId;
            return api.collaborate({projectId:s.project.id,taskId,type:'confirm_relay_reply',expectedVersion:s.collaboration.tasks[taskId].version,
              idempotencyKey:'original-acknowledgement',payload:{sessionId:session.id,runId:session.runtime.runId,roundId:session.runtime.finalReplyId}});
          });
          assert(saved.ok,saved.message);
          await reloadAgenda();
          const old=await read();
          assert.equal(old.confirmed,1);assert.equal(old.agenda,false);assert.equal(old.progress.length,0);
        }else await hit('查看日程 '+goal);
        const confirm=button(mode==='legacy'?'记进展并完成':'确认并完成',dialog);
        await confirm.waitFor();
        assert.equal(await button(/^完成任务/,dialog).count(),0);
        await shot('before');
        if(mode==='retry'){
          await page.evaluate(()=>{
            const write=Storage.prototype.setItem;
            Storage.prototype.setItem=function(key,value){
              if(value.includes('task_completed_by_reply')){
                Storage.prototype.setItem=write;
                throw Error('测试写入中断');
              }
              return write.apply(this,arguments);
            };
          });
          await confirm.click();await dialog.getByRole('alert').first().waitFor();
          assert.deepEqual(await read(),before);
          await shot('save-failed');
          await reloadAgenda();
          assert.deepEqual(await read(),before);
        }
        if(mode==='keyboard')await confirm.press('Enter');
        else await confirm.evaluate(el=>{el.click();el.click();});
      }
      await reopen.waitFor();
      if(mode==='keyboard')await page.waitForFunction(()=>document.activeElement?.tagName==='H2');
      assert.equal(await button('写进展',dialog).count(),0);
      const replySummary=timeline.getByText(opening,{exact:true});
      await replySummary.waitFor();
      assert.equal(await replySummary.count(),1);
      assert.equal(await dialog.getByText('打开《展映总结》',{exact:true}).count(),1);
      await shot('completed');
      const completed=await read();
      assert.equal(completed.id,before.id);
      assert.equal(completed.status,'done');
      assert(completed.done&&completed.agenda);
      assert.equal(completed.confirmed,1);
      assert.equal(completed.progress.length,1);
      assert.equal(completed.progress[0].text,opening);
      assert.deepEqual(completed.completion,{reason:'reply',at:completed.progress[0].at,progressId:completed.progress[0].id});
      assert.equal(completed.reviews+completed.submissions,0);
      assert(!completed.accepted&&!completed.manual);
      assert.equal(completed.agendaRecords,1);
      assert.deepEqual(completed.reported,[opening]);
      assert.equal(completed.finished,1);
      await reloadAgenda();
      await reopen.waitFor();assert.deepEqual(await read(),completed);
      await replySummary.waitFor();
      assert.equal(await replySummary.count(),1);
      await shot('after-reload');
      if(mode==='keyboard'){
        await reopen.press('Enter');
        await hit('重新打开',page.getByRole('dialog',{name:'重新打开？'}));
        await button('写进展',dialog).waitFor();
        const opened=await read();
        assert(!opened.done&&!opened.agenda);
        assert.equal(opened.progress.length,1);
        assert.equal(await button(/确认并完成|记进展并完成/,dialog).count(),0);
        await shot('reopened');
      }
      assert.deepEqual(errors,[]);
      console.log('PASS',mode,'empty library → note → task → one reply progress → completed agenda and report → reload');
    }catch(error){
      await shot('failure').catch(()=>{});
      console.error(mode,errors,(await page.locator('body').innerText()).slice(-600));
      throw error;
    }
  });
}
for(const mode of ['keyboard','drawer','legacy','retry'])await run(mode);
