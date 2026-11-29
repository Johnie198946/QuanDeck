import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { seedNoteAgentSession } from './fixtures/note-agent-session.mjs';

const { chromium } = await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const url = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const browser = await chromium.launch({channel:'chrome',headless:true});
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

try {
  for (const {criteria,preview,missing,unresolved} of scenarios) {
    const page = await browser.newPage();
    page.setDefaultTimeout(7500);
    await page.route('**/*',route=>new URL(route.request().url()).origin===url ? route.continue() : route.abort());
    const summary=unresolved ? ganttSummary : opening;
    const ending=unresolved ? ganttDetail : conclusion;
    const resultBody=unresolved ? [summary,ending].join('\n\n') : body;
    await seedNoteAgentSession(page,{received:true,resultBody,taskTitle:unresolved ? criteria[0] : undefined});
    await page.goto(url);
    await page.waitForFunction(()=>window.inboxTest?.runs.length===1);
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
    const form=page.getByRole('dialog').locator('.qd-receipt-acceptance');
    const current=form.locator('.qr-current').first();
    const footer=page.getByRole('dialog').locator(':scope > footer');
    const confirm=footer.getByRole('button',{name:'验收通过'});
    await footer.getByRole('button',{name:'结束任务'}).waitFor();
    assert.equal(await form.getByRole('checkbox').count(),0);
    if (unresolved || missing) {
      await page.waitForFunction(()=>window.inboxTest.runs.length===2);
      const runs=await page.evaluate(()=>window.inboxTest.runs.map(({sessionId,resumeFromRunId,runId,prompt})=>({sessionId,resumeFromRunId,runId,prompt})));
      assert.equal(runs[1].sessionId,runs[0].sessionId);
      assert.equal(runs[1].resumeFromRunId,runs[0].runId);
      assert(runs[1].prompt.includes(unresolved || missing));
      assert.equal(await confirm.count(),0);
      assert.equal(await page.getByRole('dialog').getByRole('button',{name:/让 Agent 补齐|让 Agent 补证/}).count(),0);
      await page.close();
      continue;
    }
    assert(await confirm.isEnabled());
    await form.getByText('验收详情',{exact:true}).click();
    if (preview) {
      await current.getByRole('heading',{name:'交付结果'}).waitFor();
      await current.getByText(summary,{exact:true}).waitFor();
      const dialog=page.getByRole('dialog');
      const full=dialog.locator('.qi-full-delivery');
      assert.equal(await current.getByText(/阅读完整答复/).count(),0);
      await full.locator('summary').click();
      await full.getByText(ending,{exact:true}).waitFor();
      assert(await current.getByText(summary,{exact:true}).isHidden());
      await full.locator('summary').first().press('Enter');
      assert.equal(await form.getByRole('checkbox').count(),0);
    } else {
      assert.equal(await form.getByText(/阅读完整答复/).count(),0);
      assert.equal(await current.getByText(opening,{exact:true}).count(),0);
    }
    if (preview) {
      const dialog=page.getByRole('dialog');
      const end=footer.getByRole('button',{name:'结束任务'});
      for (const width of [1200,375,320]) {
        await page.setViewportSize({width,height:700});
        await dialog.locator('.qhb-detail-body').evaluate(el=>{el.scrollTop=el.scrollHeight;});
        const [first,last]=await Promise.all([end.boundingBox(),confirm.boundingBox()]);
        assert(Math.abs(first.y-last.y)<3 && Math.min(Math.abs(last.x-first.x-first.width), Math.abs(first.x-last.x-last.width))<=12,'Footer decisions must be adjacent at '+width);
        assert(last.y+last.height<700 && last.x+last.width<=width);
        assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
        await dialog.screenshot({path:path.join(output,`ready-${width}.png`)});
      }
      await confirm.click();
      await page.waitForFunction(async()=>{const {base,projectId,taskId}=window.inboxTest;return (await base.getProjectSnapshot(projectId)).collaboration.tasks[taskId].status==='done';});
    }
    await page.close();
  }
  // v0.34.23 recorded its generated supplement as a human result reply.
  const legacy = await browser.newPage();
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
  await legacy.locator('.qnr-layer .qnr-pill').click();
  const receipt=legacy.getByRole('dialog',{name:'笔记任务回执'});
  await receipt.locator('.qnr-badge-state').filter({hasText:/^已退回$/}).waitFor();
  assert.equal(await receipt.getByText('上次修改意见',{exact:true}).count(),0);
  await legacy.close();
  console.log('Passed single-answer preview, explicit human confirmation, multi-criterion isolation, missing-image gate and missing-install gate.');
} finally { await browser.close(); }
