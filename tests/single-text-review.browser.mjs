import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { seedNoteAgentSession } from './fixtures/note-agent-session.mjs';

import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const url = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const opening = '从京都出发，在大阪换乘后可直达和歌山。';
const conclusion = '两次换乘的路线票价更低，适合时间宽裕的旅客。';
const body = [opening, conclusion].join('\n\n');
const output=process.env.QUANDECK_UI_OUTPUT || 'output/task-review';
await mkdir(output,{recursive:true});
const ganttSummary='甘特图预览已显示任务创建时间、首次执行时间和截止时间。';
const ganttDetail='已验证首次运行后写入开始时间，后续继续执行沿用首次记录。';
const openIssue='尚未把补丁合入与本机现有客户端一致的源码并安装，重启当前客户端不会看到本次修改。';
const scenarios = [
  {criteria:['比较京都到和歌山的路线。'], preview:true},
  {criteria:['在甘特图显示首次执行时间'], preview:true, unresolved:openIssue},
  {criteria:['给出换乘站','比较票价']},
  {criteria:['修改导航并提交实际运行截图'], missing:'缺少实际运行截图'},
  {criteria:['更新本机 QuanDeck 客户端'], missing:'缺少本机客户端与本次构建一致的安装回执'},
];

for (const {criteria,preview,missing,unresolved} of scenarios) {
  await withIsolatedPage({},async page=>{
    page.setDefaultTimeout(7500);
    await page.route('**/*',route=>new URL(route.request().url()).origin===url ? route.continue() : route.abort());
    const summary=unresolved ? ganttSummary : opening;
    const ending=unresolved ? ganttDetail : conclusion;
    const resultBody=unresolved ? [summary,ending].join('\n\n') : body;
    await seedNoteAgentSession(page,{received:true,resultBody,taskTitle:unresolved ? criteria[0] : undefined});
    await page.goto(url,{timeout:60000});
    await page.waitForFunction(()=>window.inboxTest?.runs.length===1,undefined,{timeout:30000});
    await page.evaluate(async ({criteria,body,unresolved})=>{
      const {api,base,projectId,taskId}=window.inboxTest;
      const started=await api.syncRuntime();
      if (!started.ok) throw Error(started.message);
      const {hashText}=await import('/src/data/contentHash.ts');
      base.mutateRuntimeProject(projectId,s=>{
        const c=s.collaboration;
        const submission=c.submissions.find(row=>row.id===c.tasks[taskId].latestSubmissionId);
        const artifact=c.artifacts.find(row=>row.id===submission.artifactId);
        const spec=c.specs.find(row=>row.key===taskId && row.revision===submission.specRevision);
        if (unresolved) {
          submission.unresolved=[unresolved];
          artifact.title=criteria[0];
          s.project.name='QuanDeck优化';
        }
        spec.goal=criteria.join('。');spec.criteria=criteria;
        const run=c.runs[artifact.runId];
        const context=run && c.contextPackages.find(row=>row.id===run.contextPackageId);
        if (context) {context.goal=spec.goal;context.criteria=criteria;}
        artifact.body=body;artifact.hash=hashText(body);
      });
    },{criteria,body:resultBody,unresolved});
    const board=page.getByRole('region',{name:'任务管理',exact:true});
    await board.getByRole('button',{name:/^查看任务 /}).click();
    const drawer=page.locator('dialog.qps-task-drawer[open]');
    await drawer.waitFor();
    const confirm=drawer.getByRole('button',{name:'验收',exact:true});
    const decisions=()=>page.evaluate(async()=>{
      const {base,projectId,taskId}=window.inboxTest;
      const ledger=(await base.getProjectSnapshot(projectId)).collaboration;
      return ledger.reviews.filter(row=>row.key===taskId&&row.verdict==='accepted').length;
    });
    assert.equal(await decisions(),0,'Opening any candidate cannot approve it');
    if (unresolved || missing) {
      await page.waitForFunction(()=>window.inboxTest.runs.length===2);
      const runs=await page.evaluate(()=>window.inboxTest.runs.map(({sessionId,resumeFromRunId,runId,prompt})=>({sessionId,resumeFromRunId,runId,prompt})));
      assert.equal(runs[1].sessionId,runs[0].sessionId);
      assert.equal(runs[1].resumeFromRunId,runs[0].runId);
      assert(runs[1].prompt.includes(unresolved || missing));
      assert.equal(await drawer.getByRole('button',{name:/让 Agent 补齐|让 Agent 补证|验收通过/}).count(),0);
      await drawer.locator('.qps-task-accept:enabled').waitFor({state:'hidden'});
      assert.equal(await decisions(),0);
      return;
    }
    await drawer.getByRole('tab',{name:'任务成果',selected:true}).waitFor();
    const article=drawer.getByRole('article',{name:/^任务成果报告/});
    const answer=await article.innerText();
    assert(answer.includes(summary)&&answer.includes(ending));
    assert.equal(await article.getByRole('checkbox').count(),0);
    assert.equal(await article.getByText(/阅读完整答复/).count(),0);
    assert(await confirm.isEnabled());
    if(preview){
      for (const width of [1200,375,320]) {
        await page.setViewportSize({width,height:700});
        await drawer.locator('.qps-task-drawer-body').evaluate(el=>{el.scrollTop=el.scrollHeight;});
        const box=await confirm.boundingBox();
        assert(box&&box.y>=0&&box.y+box.height<700&&box.x>=0&&box.x+box.width<=width+1);
        assert(await drawer.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        await drawer.screenshot({path:path.join(output,`ready-${width}.png`)});
      }
    }
    await drawer.getByRole('tab',{name:'目标与验收'}).click();
    const list=drawer.getByRole('region',{name:'验收标准',exact:true});
    for(const line of criteria)await list.getByText(line,{exact:true}).first().waitFor();
    await drawer.getByRole('tab',{name:'任务成果'}).click();
    assert.equal(await decisions(),0);
    await confirm.click();
    await page.waitForFunction(async()=>{const {base,projectId,taskId}=window.inboxTest;return (await base.getProjectSnapshot(projectId)).collaboration.tasks[taskId].status==='done';});
    assert.equal(await decisions(),1);
  });
}
// v0.34.23 recorded its generated supplement as a human result reply.
await withIsolatedPage({},async legacy=>{
  await legacy.route('**/*',route=>new URL(route.request().url()).origin===url ? route.continue() : route.abort());
  await seedNoteAgentSession(legacy,{received:true,returnedNote:'请补齐本版交付后重新提交。'+openIssue});
  await legacy.goto(url);
  await legacy.waitForFunction(()=>window.inboxTest?.taskId);
  const opinions = await legacy.evaluate(async issue=>{
    const {base,projectId,taskId}=window.inboxTest;
    const {lastResultReply}=await import('/src/components/results/ResultReply.tsx');
    const {taskResultEntries}=await import('/src/data/resultPresentation.ts');
    base.mutateRuntimeProject(projectId,s=>{
      s.collaboration.submissions.find(row=>row.id===s.collaboration.tasks[taskId].latestSubmissionId).unresolved=[issue];
    });
    const snapshot=structuredClone(await base.getProjectSnapshot(projectId));
    const entry=taskResultEntries(snapshot,taskId,null).find(row=>row.artifactId);
    const generated=lastResultReply(snapshot,entry);
    snapshot.collaboration.reviews.at(-1).note+='并请保留旧版下载。';
    return [generated,lastResultReply(snapshot,entry)];
  },openIssue);
  assert.deepEqual(opinions,['','请补齐本版交付后重新提交。'+openIssue+'并请保留旧版下载。']);
  await legacy.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'帮你记',exact:true}).click();
  await legacy.getByRole('button',{name:'旅行准备',exact:true}).first().click();
  await legacy.getByRole('button',{name:/^本篇任务 · /}).click();
  await legacy.getByRole('button',{name:/^打开任务继续反馈/}).first().click();
  const returned=legacy.locator('dialog.qps-task-drawer[open]');
  await returned.getByRole('tab',{name:'任务处理',selected:true}).waitFor();
  await returned.getByRole('button',{name:'重试发送'}).waitFor();
  await returned.getByRole('tab',{name:'目标与验收'}).click();
  await returned.getByRole('region',{name:'待补充内容',exact:true}).getByText(openIssue,{exact:true}).waitFor();
  assert.equal(await returned.getByRole('region',{name:'修改意见',exact:true}).count(),0);
  assert.equal(await returned.getByText(/请补齐本版交付后重新提交/).count(),0);
  assert.equal(await returned.getByRole('button',{name:'修改成果',exact:true}).count(),0);
});
console.log('Passed single-answer preview, explicit human confirmation, multi-criterion isolation, missing-image gate and missing-install gate.');
