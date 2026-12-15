import assert from 'node:assert/strict';

const {chromium} = await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({channel:'chrome',headless:true});
try {
  const page = await browser.newPage({viewport:{width:1500,height:940}});
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173');
  const notes = page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'帮你记',exact:true});
  await notes.waitFor();

  const ids = await page.evaluate(async () => {
    const {localDataSource:api} = await import('/src/data/repository.ts');
    const {blankNote} = await import('/src/components/knowledge/noteDraft.ts');
    const {makeSelection} = await import('/src/data/knowledgeNotes.ts');
    const {mutateKnowledge} = await import('/src/data/knowledgeStore.ts');
    const {noteSelectionTaskKey} = await import('/src/data/noteTaskSource.ts');
    if (window.quandeckDesktop || (await api.listProjects()).length) throw Error('Requires an isolated browser profile');
    const project = await api.createProject({name:'材料研究'});
    if (!project.ok) throw Error(project.message);
    const {projectId} = project;
    const note = blankNote('linked-results-test');
    const first = '比较两种材料。', second = '整理展厅位置。';
    const html = name => '<!doctype html><html><body><h2>'+name+'</h2><p>入口在北楼</p><p>入口在<strong>北楼</strong></p></body></html>';
    note.title = '研究记录';
    note.body = first+'\n\n'+second;
    const selected = quote => makeSelection(note.body,note.body.indexOf(quote),note.body.indexOf(quote)+quote.length);
    note.expansions = [{id:'materials-answer',at:note.createdAt,selection:selected(first),question:'材料有何不同？',
      answer:html('材料报告'),sourceIds:[],discussionProjectId:projectId,discussionProjectName:'材料研究'}];
    await mutateKnowledge(library => library.notes.push(note));
    const noteSource = {noteId:note.id,lineIndex:2,selection:selected(second)};
    const task = await api.createTaskWithAttachments(second,[],projectId,{
      key:noteSelectionTaskKey(noteSource,second),title:'查展厅',noteSource,dispatch:{agentId:'codex',logic:[]},
    });
    if (!task.ok) throw Error(task.message);
    const {taskId} = task;
    const key = 'quandeck.projects.v1', data = JSON.parse(localStorage.getItem(key));
    const snapshot = data.projects[projectId], sessionId = 'reply-session', at = new Date().toISOString();
    snapshot.tasks[taskId].sessionIds = [sessionId];
    snapshot.sessions[sessionId] = {id:sessionId,taskId,agentId:'codex',origin:'dispatch',title:'查展厅',
      tokens:null,step:null,subAgents:[],status:'paused',startedAt:at,lastActivity:at,dispatchPhase:'acknowledged',
      rounds:[{id:'exhibit-reply',at,reply:html('展厅报告')}],runtime:{runId:'exhibit-run',relay:true,
        purpose:'execution',projectId,taskId,context:{capturedAt:at},reviewWaitInterrupted:true,stoppedConfirmed:true,
        finalReplyId:'exhibit-reply',taskInputIds:[snapshot.tasks[taskId].inputs[0].id]}};
    localStorage.setItem(key,JSON.stringify(data));
    return {projectId,taskId,sessionId};
  });

  await page.reload();
  await notes.click();
  await page.getByRole('button',{name:'研究记录',exact:true}).click();
  const editor = page.getByRole('textbox',{name:'笔记正文'});
  const sidebar = page.getByRole('complementary',{name:'笔记地图与批注',exact:true});
  const comments = sidebar.getByRole('tab',{name:'批注',exact:true});
  const followUp = '周末的入口也在北楼吗？';
  async function readTask() {
    return page.evaluate(({projectId,taskId,sessionId}) => {
      const snapshot = JSON.parse(localStorage.getItem('quandeck.projects.v1')).projects[projectId];
      return {
        inputs:snapshot.tasks[taskId].inputs.map(row=>row.text),
        confirmed:snapshot.sessions[sessionId].runtime.confirmedReplyId ?? null,
        accepted:snapshot.collaboration?.tasks[taskId]?.acceptedArtifactId ?? null,
      };
    },ids);
  }
  const before = await readTask();
  const accents = new Set();
  for (const [kind,body] of [['answer','材料报告'],['task','展厅报告']]) {
    const card = editor.locator('.qnr-record[data-result-kind="'+kind+'"]');
    const head = card.locator('.qnr-record-head');
    await head.waitFor();
    if (await head.getAttribute('aria-expanded')!=='true') await head.click();
    const sourceFrame = card.frameLocator('.qd-html-document');
    await sourceFrame.getByRole('heading',{name:body}).waitFor();
    assert.deepEqual((await card.locator('.qd-html-document').getAttribute('sandbox')).split(' ').sort(),
      ['allow-popups','allow-popups-to-escape-sandbox','allow-same-origin']);
    assert.match(await sourceFrame.locator('meta[http-equiv="Content-Security-Policy"]').getAttribute('content'),/script-src 'none'/);
    // Select the second occurrence across a formatting boundary.
    await sourceFrame.locator('p').nth(1).evaluate(p => {
      const range = document.createRange();
      range.setStart(p.firstChild,0); range.setEnd(p.lastChild.firstChild,2);
      const selection = window.getSelection();
      selection.removeAllRanges(); selection.addRange(range);
    });
    await card.getByRole('button',{name:'标记选段'}).click();
    await card.getByRole('textbox',{name:'选段注释'}).fill('核实入口');
    await card.getByRole('button',{name:'加入回复'}).click();
    if(kind==='answer')await card.getByRole('button',{name:'在批注中继续',exact:true}).click();
    else {
      assert.equal(await card.getByRole('button',{name:/^(复制回答|编辑回执|在批注中继续)$/}).count(),0);
      assert.equal(await editor.locator('.qnr-inline-receipt > header').count(),0);
    }
    const active = sidebar.locator('.qn-comment-card[data-result-kind="'+kind+'"][data-active="true"]');
    if(kind==='task') {
      await active.locator('.qn-comment-meta').getByRole('button',{name:'确认这次回复'}).waitFor();
      assert.equal(await active.getByRole('button',{name:'确认这次回复'}).count(),1);
      assert.equal(await active.locator('.qn-comment-chat').getByRole('button',{name:'确认这次回复'}).count(),0);
    }
    const reader = active.frameLocator('.qd-html-document').first();
    await reader.getByRole('heading',{name:body}).waitFor();
    const chips = active.getByRole('list',{name:'随回复发送的 HTML 批注'});
    await active.getByRole('button',{name:'1 条批注',exact:true}).hover();
    await chips.getByText('核实入口',{exact:true}).waitFor();
    assert.equal(await chips.getByRole('listitem').count(),1,'annotations stay scoped to the result');
    assert.equal(await chips.locator('q').innerText(),'入口在北楼');
    await reader.locator('p').last().evaluate(p => new Promise((resolve,reject)=>{
      let tries=0;
      function check(){
        const mark=CSS.highlights.get('qd-html-annotation');
        if(mark?.size && [...mark][0].startContainer===p.firstChild)return resolve(true);
        if(++tries>80)return reject(Error('second occurrence was not highlighted'));
        setTimeout(check,20);
      }
      check();
    }));
    assert.equal(await comments.getAttribute('aria-selected'),'true');
    const inlineColor = await card.locator('.qnr-kind').evaluate(el=>getComputedStyle(el).color);
    const panelColor = await active.locator('.qn-comment-author').evaluate(el=>getComputedStyle(el).color);
    assert.ok(inlineColor);
    accents.add(panelColor);
    const field = active.getByRole('textbox',{name:'追问',exact:true});
    await field.waitFor();
    const send = active.getByRole('button',{name:'发送追问',exact:true});
    if (kind==='answer') {
      await reader.locator('p').first().evaluate(p => {
        const range=document.createRange();range.selectNodeContents(p);
        const selection=window.getSelection();selection.removeAllRanges();selection.addRange(range);
      });
      await active.getByRole('button',{name:'标记选段'}).click();
      await active.getByRole('button',{name:'加入回复'}).click();
      await active.getByRole('button',{name:'2 条批注',exact:true}).hover();
      assert.equal(await chips.getByRole('listitem').count(),2);
      await chips.getByRole('button',{name:'移除批注 2'}).click();
      await page.evaluate(()=>{
        const key='quandeck.personal-knowledge.v1';
        window.quandeckDesktop={platform:'darwin',readKnowledge:async()=>localStorage.getItem(key),
          compareKnowledge:async(before,after)=>{if(before!==localStorage.getItem(key))return false;localStorage.setItem(key,after);return true;},
          expandKnowledge:async input=>{window.__htmlFollowUp=input; return {answer:'入口已复核。',sourceIds:[],
            discussionProjectId:input.discussionProjectId,discussionProjectName:'材料研究'};}};
      });
      await field.fill('请复核这段'); await send.click();
      await page.waitForFunction(()=>window.__htmlFollowUp?.htmlAnnotationContext);
      const question=await page.evaluate(()=>window.__htmlFollowUp);
      assert.equal(question.parentAnswerId,'materials-answer');
      assert.equal(question.question,'请复核这段');
      const marks=JSON.parse(question.htmlAnnotationContext.split('\n').slice(1).join('\n'));
      assert.equal(marks.length,1);
      assert.equal(marks[0].section,'材料报告');
      assert.equal(marks[0].comment,'核实入口');
      assert.deepEqual(marks[0].start,{path:[2,0],offset:0});
      assert.deepEqual(marks[0].end,{path:[2,1,0],offset:2});
      // Sending the first follow-up groups the original question and its replies.
      const thread=sidebar.locator('.qn-question-collection').filter({has:page.locator('[data-comment-id="answer:materials-answer"]')});
      await thread.locator('.qn-question-turn').last().getByText('入口已复核。',{exact:true}).waitFor();
      await page.evaluate(()=>delete window.quandeckDesktop);
    }
    assert.deepEqual(await readTask(),before,'reading a result must not confirm, accept, or add input to the task');
    if (kind==='task') {
      await field.fill(followUp);
      await send.click();
      await active.getByText(/输入已保存在任务中/).waitFor();
      const after = await readTask();
      assert.deepEqual(after.inputs.slice(0,-1),before.inputs);
      const message = after.inputs.at(-1);
      assert.ok(message.includes(followUp));
      const [mark] = JSON.parse(message.slice(message.indexOf('[{"document"')));
      assert.equal(mark.comment,'核实入口'); assert.equal(mark.quote,'入口在北楼');
      assert.equal(mark.section,'展厅报告');
      assert.equal(mark.startOffset,'展厅报告入口在北楼'.length);
      assert.equal(mark.endOffset,mark.startOffset+mark.quote.length);
      assert.deepEqual(mark.start,{path:[2,0],offset:0});
      assert.deepEqual(mark.end,{path:[2,1,0],offset:2});
      assert.match(mark.document.version,/^[0-9a-f]{64}$/);
      await active.getByRole('button',{name:'1 条批注',exact:true}).hover();
      assert.equal(await chips.getByRole('listitem').count(),1,'the offline reply retains the annotation for retry');
      assert.equal(await chips.locator('q').innerText(),mark.quote);
      assert.equal(after.confirmed,null);
      assert.equal(after.accepted,null);
    }
  }
  assert.equal(accents.size,2,'question and task comments have distinct accents');
  assert.deepEqual(errors,[]);
  console.log('PASS: both HTML result origins mark the selected occurrence across inline formatting, share chips with their own comment thread, and send versioned text positions with the reply.');
} finally {
  await browser.close();
}
