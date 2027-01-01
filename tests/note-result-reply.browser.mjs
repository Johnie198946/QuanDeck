import {openProjectReading} from './fixtures/open-project-reading.mjs';
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { seedNoteAgentSession } from './fixtures/note-agent-session.mjs';
import { withIsolatedPage } from './fixtures/isolated-chromium.mjs';

await withIsolatedPage({ viewport: { width: 1280, height: 850 } }, async page => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(10000);
  const feedback = '请补充京都站的出发时间。';
  await seedNoteAgentSession(page, {received:true, taskTitle:'源代码：/local/travel/worktrees/' + 'route-planning-'.repeat(8)});
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4321');
  await openProjectReading(page,'旅行准备');
  await page.getByRole('textbox',{name:'笔记正文'}).waitFor();
  const directory = '/fixture/旅行文档/换乘资料';
  await page.evaluate(path => { window.quandeckDesktop.chooseDirectory = async () => path; }, directory);
  const work=page.locator('.qn-work');
  const taskRow=work.locator('.qn-work-row[data-comment-kind=task]').first();
  const capsule=taskRow.getByRole('button',{name:'查看任务详情'});
  const reader = page.getByRole('dialog').filter({has:page.getByRole('tab',{name:'任务处理'})});
  async function openTask(checkTitle=false){
    if(!await work.isVisible())await page.getByRole('tab',{name:'批注与任务',exact:true}).click();
    if(await taskRow.locator('.qn-work-open').getAttribute('aria-expanded')!=='true')await taskRow.locator('.qn-work-open').click();
    await capsule.click();
    if(checkTitle){
      const card=reader.getByRole('tabpanel',{name:'进展记录'}).getByRole('button',{name:/^查看任务成果：/});
      await card.waitFor();
      assert.equal(await card.getAttribute('aria-label'),'查看任务成果：比较京都到和歌山的路线。');
      assert.equal(await card.locator('strong').innerText(),'比较京都到和歌山的路线。');
    }
    await reader.getByRole('tab',{name:'任务处理',exact:true}).click();
  }
  await openTask(true);
  const result = reader.getByRole('tabpanel',{name:'任务处理'}).getByRole('region',{name:'任务详情'});
  await result.getByText('第一版建议在大阪换乘。', { exact: true }).waitFor();
  const form = reader.getByRole('form', { name: '回复成果' });
  assert(await form.isHidden());
  await reader.getByText('提修改意见', { exact: true }).click();
  await form.getByRole('textbox').fill('仅本机，查看我的笔记');
  await form.getByRole('button', {name:'继续修改'}).click();
  await form.getByRole('status').filter({hasText:'旅行准备'}).waitFor();
  assert.equal(await page.evaluate(()=>window.inboxTest.runs.length),1);
  assert.equal(await form.getByRole('textbox').inputValue(),'');
  assert.equal(await reader.locator('.qchat-inline,.qchat-turn').count(),0);
  await form.getByRole('textbox').fill(feedback);
  await form.getByRole('button', { name: '继续修改' }).click();
  await page.waitForFunction(() => window.inboxTest.runs.length === 2);
  await page.evaluate(async feedback => {
    const { base, other, projectId, taskId, runs, finish } = window.inboxTest;
    if (runs[1].projectId !== projectId || runs[1].taskId !== taskId || runs[1].agentId !== 'codex' ||
        !runs[1].prompt.includes(feedback) || !runs[1].prompt.includes('第一版建议在大阪换乘。')) throw Error('修改意见没有进入原任务');
    if ((await base.load()).project.id !== other || Object.keys((await base.getProjectSnapshot(other)).tasks).length) throw Error('修改影响了另一个项目');
    await finish(runs[1], 'v2', '第二版：早上九点从京都站出发。');
  }, feedback);
  const returnedVersions=reader.getByRole('combobox',{name:'选择成果记录'});
  await returnedVersions.waitFor();
  assert.match(await returnedVersions.locator('option:checked').textContent(),/^v1/);
  await result.getByText('第一版建议在大阪换乘。', { exact: true }).waitFor();
  assert.match(await returnedVersions.locator('option').first().textContent(),/^v2 · 待验收/);
  assert(await reader.getByRole('button',{name:'验收',exact:true}).isDisabled(),'阅读 v1 时不能验收 v2');
  await returnedVersions.selectOption({index:0});
  assert(await reader.getByRole('button',{name:'验收',exact:true}).isEnabled());
  await result.getByText('第二版：早上九点从京都站出发。', { exact: true }).waitFor();
  await reader.getByRole('button', { name: '关闭任务面板' }).click();
  await capsule.waitFor();
  await taskRow.locator('[aria-label="有新回复"]').waitFor({state:'detached'});
  const evidence = await page.evaluate(async () => {
    const { projectId, taskId, base, other } = window.inboxTest;
    const source = await base.getProjectSnapshot(projectId);
    return {
      quote: source.tasks[taskId].inputs[0].noteSource.selection.quote,
      bodies: source.collaboration.artifacts.map(a => a.body),
      foreignTasks: Object.keys((await base.getProjectSnapshot(other)).tasks).length,
      taskStillPresent: !!source.tasks[taskId],
      note: JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes.find(note=>note.id==='route').body,
    };
  });
  assert.equal(evidence.quote, '比较京都到和歌山的路线。');
  assert.deepEqual(evidence.bodies, ['第一版建议在大阪换乘。', '第二版：早上九点从京都站出发。']);
  assert.equal(evidence.foreignTasks, 0);
  assert(evidence.taskStillPresent);
  assert.equal(evidence.note, '旅行准备：比较京都到和歌山的路线。');
  // A real blocker is a request for input even when an older result exists.
  await openTask();
  await reader.getByText('提修改意见', { exact: true }).click();
  await form.getByRole('textbox').fill('请结合这张路线图继续修改。');
  await form.getByRole('button', {name:'继续修改'}).click();
  await page.waitForFunction(() => window.inboxTest.runs.length === 3);
  const reason = '请补充路线截图，或选择你想继续修改的成果。';
  await page.evaluate(async reason => {
    // Attach a synthetic route sketch to the paragraph referenced by the note.
    const {mutateKnowledge} = await import('/src/data/knowledgeStore.ts');
    const canvas = document.createElement('canvas');
    canvas.width = 120; canvas.height = 72;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle='#e4f4ef'; ctx.fillRect(0,0,120,72);
    ctx.strokeStyle='#43847c'; ctx.lineWidth=4; ctx.beginPath();
    ctx.moveTo(10,52); ctx.lineTo(40,35); ctx.lineTo(70,42); ctx.lineTo(105,15); ctx.stroke();
    const png = await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    const file={id:'route-sketch',name:'换乘路线.png',type:'image/png',size:png.size};
    const bytes=new Uint8Array(await png.arrayBuffer());
    window.quandeckDesktop.readKnowledgeImage=async (noteId,fileId)=>{
      if (noteId!=='route' || fileId!==file.id) throw Error('Wrong origin picture');
      return Array.from(bytes);
    };
    window.inboxTest.prepareAttachments=async ({projectId,ids,imageIds})=>{
      if (projectId!==window.inboxTest.projectId || ids.join(',')!=='project-route-sketch' || imageIds?.join(',')!==ids.join(',')) throw Error('Wrong picture delivery');
      const digest=await crypto.subtle.digest('SHA-256',bytes);
      const sha256=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
      return [{id:ids[0],name:file.name,path:'/isolated/travel/route-sketch.png',sha256,imageUrl:canvas.toDataURL()}];
    };
    window.quandeckDesktop.saveAttachment=async (projectId,input)=>{
      if (projectId!==window.inboxTest.projectId || input.name!==file.name ||
          input.bytes.byteLength!==png.size || !new Uint8Array(input.bytes).every((byte,index)=>byte===bytes[index])) {
        throw Error('Screenshot bytes or destination changed');
      }
      return {...file,id:'project-route-sketch'};
    };
    await mutateKnowledge(library=>{
      const note=library.notes.find(item=>item.id==='route');
      note.body='![路线](attachment:'+file.id+')\n\n如图，'+note.body;
      note.attachments.push(file); note.revision++;
    });
    const { projectId, taskId, base, runs, finish } = window.inboxTest;
    const snapshot = await base.getProjectSnapshot(projectId);
    const sender = Object.values(snapshot.sessions).find(session=>session.runtime?.runId === runs[2].runId);
    if (!sender) throw Error('Missing bound session for the revision');
    const bound = sender.runtime.collaboration;
    const detail = reason + '\n\n已经核对了前两版路线。\n\n[材料核对](ops/change-manifests/materials.md)\n\n任务记录：\ntask_id: ' + taskId
      + '\nworktree: /local/travel/' + 'travel-route-v3-'.repeat(15) + '\nhealth_check: 未运行';
    await finish(runs[2], 'missing-route-image', '<quandeck-submission>' + JSON.stringify({
      schemaVersion: 'quandeck.runtime.v1', kind:'blocker', idempotencyKey:'missing-image', binding:bound, payload:{reason:detail},
    }) + '</quandeck-submission>');
    const updated = await base.getProjectSnapshot(projectId);
    const item = updated.sessions[sender.id];
    const {blockedTaskSession} = await import('/src/data/blockedTask.ts');
    const {selectProductAttention} = await import('/src/data/productAttention.ts');
    const open = selectProductAttention([updated]);
    const blocker = open.find(alert=>alert.blockedSessionId === sender.id);
    if (!blocker) throw Error('Structured blocker hidden by '+JSON.stringify(open.map(row=>[row.kind,row.label,row.title])));
    const {inboxRows} = await import('/src/data/projections/agentInboxData.ts');
    const visible = inboxRows([updated]).find(row=>row.task.id===taskId);
    const handled = inboxRows([updated],undefined,{[blocker.id]:{action:'handled',at:Date.now()}}).find(row=>row.task.id===taskId);
    if (visible?.group !== 'attention' || handled?.group !== 'returned' || handled.problem ||
        handled.handledBlocker?.id !== blocker.id || handled.results.length !== visible.results.length)
      throw Error('处理提醒后，项目管理仍显示阻塞或丢失了成果。');
    if (!blockedTaskSession(updated,item)) throw Error('Not a resumable blocker: '+JSON.stringify({
      issue:item.runtime.submissionIssue, purpose:item.runtime.purpose, source:item.source,
      origin:item.origin, phase:item.dispatchPhase, task:updated.collaboration.tasks[taskId]?.status,
    }));
  }, reason);
  const detail=reader.getByRole('tabpanel',{name:'任务处理'});
  const alert=detail;
  await alert.locator('.qi-problem').filter({hasText:reason}).first().waitFor();
  const row=reader.getByRole('heading',{name:/京都|路线/}).first();
  const filesForm=detail.getByRole('form',{name:'补充任务材料'});
  await detail.waitFor();
  assert.doesNotMatch(await row.innerText(), /源代码|worktrees/);
  assert.match(await row.innerText(), /京都|路线/);
  assert.equal(await filesForm.isVisible(),true);
  assert.match(await detail.locator('.qi-problem').innerText(), /已经核对了前两版路线/);
  assert.doesNotMatch(await detail.locator('.qi-problem').innerText(), /health_check/);
  await detail.getByRole('button',{name:'标记提醒已处理'}).click();
  await detail.getByRole('button',{name:'标记提醒已处理'}).waitFor({state:'hidden'});
  assert.equal(await detail.getByText(reason,{exact:true}).isVisible(),false);
  const history=detail.locator('summary').filter({hasText:'查看已处理的提醒'});
  const restore=detail.getByRole('button',{name:'恢复提醒'});
  await history.waitFor();
  assert.equal(await restore.isVisible(),false);
  assert.doesNotMatch(await detail.innerText(), /worktrees\//, 'Expanded result still promotes its source path');
  const versions=detail.getByRole('combobox',{name:'选择成果记录'});
  assert.doesNotMatch(await versions.locator('option:checked').textContent(), /worktrees\//);
  const output=process.env.QUANDECK_UI_OUTPUT || 'output/receipt';
  await mkdir(output, {recursive:true});
  await page.screenshot({path:path.join(output,'handled-returned.png')});
  const resume=detail.locator('summary').filter({hasText:'继续原任务'});
  await resume.focus();
  await page.keyboard.press('Enter');
  await filesForm.getByRole('textbox').waitFor();
  assert.equal(await page.evaluate(() => window.inboxTest.runs.length),3);
  await resume.press('Enter');
  await history.focus();
  await page.keyboard.press('Enter');
  await restore.click();
  await alert.getByRole('button',{name:'标记提醒已处理'}).waitFor();
  await reader.getByRole('button',{name:'关闭任务面板'}).click();
  await openTask();
  await alert.locator('.qi-problem').filter({hasText:reason}).first().waitFor();
  const technical = alert.locator('.qi-message p');
  assert.equal(await technical.isVisible(), false);
  await page.setViewportSize({width:1440,height:900});
  assert.match(await versions.innerText(),/v1/);
  assert.match(await versions.innerText(),/v2/);
  await page.screenshot({path:path.join(output,'blocked-desktop.png')});
  await page.setViewportSize({width:320,height:780});
  await filesForm.waitFor();
  const moreMaterials = alert.locator('summary').filter({hasText:'附加材料'});
  await moreMaterials.click();
  await alert.getByLabel('换乘路线.png').waitFor();
  await alert.getByLabel('换乘路线.png').check();
  await page.screenshot({path:path.join(output,'blocked-mobile.png')});
  assert(await reader.evaluate(el=>el.scrollWidth <= el.clientWidth + 1), 'mobile drawer overflows: ' + await reader.evaluate(el=>Array.from(el.querySelectorAll('*')).filter(node=>node.getBoundingClientRect().right > el.getBoundingClientRect().right + 1).map(node=>node.tagName+'.'+node.className).join(' ')));
  const logs = alert.locator('summary').filter({hasText:'完整说明'});
  await logs.focus();
  await page.keyboard.press('Space');
  await technical.waitFor();
  assert.match(await technical.innerText(), /health_check: 未运行/);
  assert(await reader.evaluate(el=>el.scrollWidth <= el.clientWidth + 1), 'long path overflows');
  await logs.press('Enter');
  const supplement = '请基于第二版和附图补充换乘步行时间。';
  await alert.getByRole('textbox').fill(supplement);
  if (!await filesForm.getByRole('combobox').isVisible()) await moreMaterials.click();
  await filesForm.getByRole('combobox').selectOption({index:1});
  const pickDirectory = alert.getByRole('button',{name:'引用资料文件夹'});
  await pickDirectory.click();
  await alert.getByText(directory,{exact:true}).waitFor();
  await alert.getByRole('button',{name:'移除文件夹'}).click();
  await pickDirectory.click();
  await alert.getByRole('button',{name:'发送并继续原任务'}).click();
  await page.waitForFunction(()=>window.inboxTest.runs.length===4 || !!document.querySelector('.qnr-recover [role=alert]'));
  if (await alert.getByRole('alert').isVisible()) throw Error(await alert.getByRole('alert').innerText());
  const sent = await page.evaluate(async()=>{
    const {base,runs,taskId,projectId} = window.inboxTest;
    const snapshot=await base.getProjectSnapshot(projectId);
    const input=snapshot.tasks[taskId].inputs.find(item=>item.blockedSessionId);
    return {original:runs[3].projectId===projectId && runs[3].taskId===taskId && runs[3].sessionId === runs[2].sessionId && runs[3].connectionId === runs[2].connectionId, input, prompt:runs[3].prompt};
  });
  assert(sent.original);
  assert.equal(sent.input.text,supplement);
  assert.equal(sent.input.referenceDirectory,directory);
  assert.ok(sent.prompt.includes(directory));
  assert.deepEqual(sent.input.attachments.map(file=>file.id),['project-route-sketch']);
  assert(sent.input.resultReference && sent.prompt.includes(sent.input.resultReference));
  await page.keyboard.press('Escape');
  await reader.waitFor({state:'hidden'});
  await page.setViewportSize({width:1280,height:850});
  await page.evaluate(async()=>{
    const {runs,emit,api}=window.inboxTest;
    emit(runs[3],{status:'waiting_permission', request:{id:'test-confirm',kind:'permission',prompt:'测试执行需要用户确认'}});
    await api.flushRuntime();
  });
  const progress=taskRow.getByRole('article',{name:'笔记任务进度'});
  const permission=progress.getByRole('button',{name:'前往权限设置'});
  await permission.click();
  const approval=page.getByRole('dialog',{name:'我的设置'});
  await approval.getByText('测试执行需要用户确认',{exact:true}).waitFor();
  await approval.getByRole('button',{name:'关闭我的设置'}).click();
  await permission.waitFor();
  await progress.getByRole('button',{name:'查看任务',exact:true}).click();
  await reader.waitFor();
  await reader.getByRole('tab',{name:'任务处理',exact:true}).click();
  await reader.getByRole('button',{name:'前往权限设置'}).waitFor();
  assert.deepEqual(errors, []);
  console.log('PASS: inline revision, prior versions, live blocker, keyboard disclosures, mobile layout, original screenshot, chosen result and document folder returned to the original session.');
});
