import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {installNoteBridge} from './note-dispatch-fixture.mjs';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const base=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const output=process.env.QUANDECK_UI_OUTPUT || 'output/parallel-task';
await mkdir(output,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const button=(parent,name)=>parent.getByRole('button',{name,exact:true});

async function check(agentCount) {
  const page=await browser.newPage({viewport:{width:1360,height:870},locale:'zh-CN',reducedMotion:'reduce'});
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
    const entry=page.locator('.qr-project-open').filter({hasText:projectName});
    if (await entry.isVisible()) await entry.click();
    await button(page,'任务计划').click();
    const progress=page.getByRole('region',{name:'任务进展',exact:true});
    await button(progress,'查看任务 '+name).click();
    const drawer=page.locator('dialog.qps-task-drawer');
    await drawer.waitFor();
    assert.equal(await button(drawer,'调整分工').count(),0);
    if (agentCount===1) {
      assert.equal(await button(drawer,'选择执行 Agent').count(),0);
      await drawer.screenshot({path:output+'/single.png'});
    } else {
      assert.match(await button(drawer,'选择执行 Agent').innerText(),/自动安排/);
      await button(drawer,'选择执行 Agent').click();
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
      // No click, plan confirmation, or manual handoff.
      await page.waitForFunction(()=>window.noteDispatchCalls.length===2);
      await drawer.locator('.qps-task-owner').filter({hasText:'Antigravity'}).first().waitFor();
      assert.equal(await transfer.count(),0);
      assert.equal(await drawer.getByLabel('选择接手 Agent').count(),0);
      await drawer.getByText(/Antigravity 已自动接手/).first().waitFor();
      await drawer.screenshot({path:output+'/handoff.png'});
      const [first,second]=await page.evaluate(()=>window.noteDispatchCalls);
      assert.equal(first.connectionId,'isolated');
      assert.equal(second.connectionId,'isolated-antigravity');
      assert.equal(second.taskId,first.taskId);
      assert(!second.sourceSessionId);
      assert.match(second.prompt,/已核对 12 位参会人/);
      await page.evaluate(()=>window.completePart(1,'最终确认 14 人。'));
      await drawer.getByText(/最终确认 14 人/).first().waitFor();
      assert.equal(await transfer.count(),0);
      await drawer.screenshot({path:output+'/handoff-done.png'});
    }
    assert.deepEqual(errors,[]);
  } catch(error) {
    console.error((await page.locator('body').innerText()).slice(-750));
    await page.screenshot({path:output+'/handoff-error.png'});
    throw error;
  } finally {await page.close();}
}
try {
  await check(1);await check(2);
  console.log('PASS one-agent direct start, reduced motion, automatic stopped Codex handoff, one visible replacement.');
} finally {await browser.close();}
