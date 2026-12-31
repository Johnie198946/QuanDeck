import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {installNoteBridge} from './note-dispatch-fixture.mjs';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const base=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const output=process.env.QUANDECK_UI_OUTPUT || 'output/parallel-task';
await mkdir(output,{recursive:true});
const button=(parent,name)=>parent.getByRole('button',{name,exact:true});

async function check(agentCount) {
  await withIsolatedPage({viewport:{width:1360,height:870},locale:'zh-CN',reducedMotion:'reduce'},async page=>{
  const name='汇总参会人名单', projectName='筹备会议';
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(11000);
  try {
    await installNoteBridge(page,{projectName,relayTasks:true,parallel:true,agentCount});
    await page.goto(base);
    const nav=page.getByRole('navigation',{name:'主导航'});
    await nav.waitFor();
    await page.evaluate(async title=>{
      const runtime=window.noteDispatchRuntime;
      const [project]=await runtime.listProjects();
      const r=await runtime.createTaskWithAttachments(title,[],project.project.id);
      if (!r.ok) throw Error(r.message);
    },name);
    await button(nav,'帮你管').click();
    await button(page,'打开项目：'+projectName).click();
    await button(page.getByRole('navigation',{name:'项目空间页面'}),'任务').click();
    const progress=page.getByRole('region',{name:'任务进展',exact:true});
    await button(progress,'查看任务 '+name).click();
    const drawer=page.locator('dialog.qps-task-drawer');
    await drawer.waitFor();
    const picker=drawer.getByLabel('选择执行 Agent',{exact:true});
    await picker.locator('option[value="@auto"]').waitFor({state:'attached'});
    assert.equal(await picker.inputValue(),'@auto');
    assert.equal(await button(drawer,'调整分工').count(),agentCount===1?0:1);
    if (agentCount===1) {
      assert.equal(await picker.locator('option').count(),2);
      await drawer.screenshot({path:output+'/single.png'});
    } else {
      assert.equal(await picker.locator('option').count(),3);
      await button(drawer,'调整分工').click();
      assert.equal(await drawer.locator('.qf-agent').count(),2);
      assert.deepEqual(await drawer.locator('.qf-stage').evaluate(el=>el.getAnimations({subtree:true}).map(a=>a.playState)),[]);
      await drawer.screenshot({path:output+'/two.png'});
      await button(drawer,'取消分工').click();
    }
    await button(drawer,'启动任务').click();
    await page.waitForFunction(()=>window.noteDispatchCalls.length===1);
    await page.evaluate(async()=>{
      await window.completePart(0,'已核对 12 位参会人，还需确认两人。');
      await window.exhaustQuota(0);
    });
    await page.waitForFunction(async()=>{
      const [d]=await window.noteDispatchRuntime.listProjects();
      return Object.values(d.sessions).some(s=>s.status==='failed');
    });
    if(agentCount===1)await drawer.getByText(/额度/).first().waitFor();
    const transfer=button(drawer,'让 Antigravity 接手');
    if(agentCount===1) {
      assert.equal(await transfer.count(),0);
      assert.equal(await drawer.locator('.qf-handoff').count(),0);
    } else {
      const owner=await page.evaluate(()=>window.masterRuns[0]);
      assert.equal(owner.agentId,'codex');
      assert.equal(await page.evaluate(()=>window.nativeRuns.length),1);
      assert.equal(await transfer.count(),0);
      assert.equal(await drawer.locator('.qf-handoff').count(),0);
      await drawer.screenshot({path:output+'/same-master.png'});
    }
    assert.deepEqual(errors,[]);
  } catch(error) {
    console.error((await page.locator('body').innerText()).slice(-750));
    await page.screenshot({path:output+'/handoff-error.png'});
    throw error;
  }
  });
}
await check(1);await check(2);
console.log('PASS direct start, reduced motion and no implicit master replacement.');
