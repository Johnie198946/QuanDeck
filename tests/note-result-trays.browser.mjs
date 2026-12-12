import assert from 'node:assert/strict';
const { chromium } = await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const origin = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const browser = await chromium.launch({ channel:'chrome',headless:true });
try {
  const page = await browser.newPage({viewport:{width:1560,height:950}});
  await page.goto(origin);
  await page.getByRole('button',{name:'帮你记',exact:true}).waitFor();
  await page.evaluate(async () => {
    const { localDataSource:api } = await import('/src/data/repository.ts');
    const { makeSelection } = await import('/src/data/knowledgeNotes.ts');
    const { noteSelectionTaskKey } = await import('/src/data/noteTaskSource.ts');
    const body = '第一行\n选区一\n下一行正文\n\n- 第一项\n- 第二项\n- 第三项\n\n| 地点 | 建议 |\n| --- | --- |\n| 京都 | 选区二 |\n| 金泽 | 天气 |';
    const markdown = '**建议**\n\n| 地点 | 时间 |\n| --- | --- |\n| 宇治 | 10:00 |\n\n- [链接](https://example.org)\n\n```js\n1 + 2\n```';
    const select = quote => makeSelection(body,body.indexOf(quote),body.indexOf(quote)+quote.length);
    const at = new Date().toISOString(), noteId='tray-test';
    const expansions = ['选区一','选区二'].map((quote,i)=>({id:'answer-'+i,at,selection:select(quote),question:quote,answer:markdown,sourceIds:[]}));
    localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,decisions:[],notes:[
      {id:noteId,title:'原文成果定位',body,createdAt:at,updatedAt:at,revision:1,attachments:[],history:[],expansions}
    ]}));
    const {projectId} = await api.createProject({name:'成果定位项目',description:'检验来源'});
    const source = {noteId,lineIndex:5,selection:select('第二项')};
    const task = await api.createTaskWithAttachments('第二项',[],projectId,{
      key:noteSelectionTaskKey(source,'第二项'),title:'成果定位',noteSource:source,dispatch:{agentId:'codex',logic:[]}
    });
    if(!task.ok)throw Error(task.message);
    const result=await api.saveTaskOutput({taskId:task.taskId,projectId,title:'任务交付',body:markdown,status:'published'});
    if(!result.ok)throw Error(result.message);
  });

  const card=page.locator('.qn-comment-pin[aria-label="查看批注 任务交付"]');
  const drawer=page.getByRole('complementary',{name:'笔记地图与批注',exact:true});
  async function reopenAndCheck() {
    await page.reload();
    await page.getByRole('button',{name:'帮你记',exact:true}).click();
    await page.getByRole('button',{name:'原文成果定位',exact:true}).click();
    await card.waitFor();
    const placement = await page.evaluate(async () => {
      const {writerBody} = await import('/src/components/knowledge/NoteWriter.tsx');
      const root=document.querySelector('.qd-writer-content');
      const cards=[...root.querySelectorAll('.qnr-inline-receipt')];
      const item = root.querySelectorAll('li:not([data-note-result-tray] *)')[1].cloneNode(true);
      item.querySelectorAll('[data-note-result-tray]').forEach(tray=>tray.remove());
      const text=writerBody(root);
      return {
        count:cards.length, pins:document.querySelectorAll('.qn-comment-pin').length,
        list:item.textContent==='第二项',
        serializable:!text.includes('10:00') && !text.includes('任务交付') && text.split('\n').filter(s=>s.startsWith('|')).length===4
      };
    });
    assert.deepEqual(placement,{count:1,pins:3,list:true,serializable:true});
  }
  await reopenAndCheck();
  const surface = page.getByRole('textbox',{name:'笔记正文'});
  assert.equal(await drawer.getByRole('tab',{name:'批注',exact:true}).getAttribute('aria-selected'),'true');
  await page.locator('.qn-comment-pin[data-comment-id="answer:answer-0"]').click();
  const questionCard=drawer.locator('.qn-comment-card[data-comment-id="answer:answer-0"]');
  await questionCard.waitFor();
  const layoutRoot=page.locator('.qr-reading-layout');
  const mapTab=drawer.getByRole('tab',{name:'地图',exact:true}), commentsTab=drawer.getByRole('tab',{name:'批注',exact:true});
  const details=page.getByRole('complementary',{name:'笔记详情分栏'});
  assert.equal(await commentsTab.getAttribute('aria-selected'),'true');
  assert.equal(await details.isVisible(),false);
  const columns=()=>layoutRoot.evaluate(layout=>{
    const main=layout.querySelector('.qr-reading-main').getBoundingClientRect();
    const context=layout.querySelector('.qr-note-context').getBoundingClientRect();
    return {main:main.width,context:context.width,gap:context.left-main.right,
      border:getComputedStyle(layout.querySelector('.qr-note-context')).borderInlineStartWidth};
  });
  const initial=await columns();
  assert.ok(Math.abs(initial.context-initial.main)<2 && initial.gap>=12 && initial.gap<=20 && initial.border==='0px',JSON.stringify(initial));
  await surface.evaluate(el=>window.originalNoteEditor=el);
  await commentsTab.press('ArrowLeft');
  assert.equal(await mapTab.getAttribute('aria-selected'),'true');
  await drawer.getByRole('tabpanel',{name:'地图',exact:true}).waitFor();
  await mapTab.press('ArrowRight');
  await questionCard.waitFor();
  assert.equal(await questionCard.getAttribute('data-active'),'true');
  assert.ok(await surface.evaluate(el=>el===window.originalNoteEditor));
  const resize=drawer.getByRole('slider',{name:'调整地图与批注栏宽度'});
  const width=()=>drawer.evaluate(node=>node.getBoundingClientRect().width);
  const before=await width(),handle=await resize.boundingBox();
  await page.mouse.move(handle.x+3,handle.y+handle.height/2);
  await page.mouse.down(); await page.mouse.move(handle.x-47,handle.y+handle.height/2,{steps:4}); await page.mouse.up();
  const after=await width();
  assert.ok(after-before>=48 && after-before<=52,JSON.stringify({before,after}));
  await resize.focus(); await resize.press('ArrowRight');
  assert.ok(Math.abs(after-await width()-24)<2);
  console.log('PASS equal note/context columns beside independent details, keyboard tab switching and resizing');
  const otherAnswer=drawer.locator('.qn-comment-card[data-comment-id="answer:answer-1"]');
  const receiptCard=drawer.locator('.qn-comment-card[data-comment-id^="receipt:"]');
  for (const [comment,details] of [[otherAnswer,'回答详情'],[receiptCard,'查看任务详情']]) {
    assert.equal(await comment.getAttribute('data-active'),'false');
    assert.equal(await comment.locator('.qn-comment-author').innerText(),details==='回答详情'?'选段回答':'任务成果');
    const detailButton=comment.getByRole('button',{name:details,exact:true});
    const copyButton=comment.getByRole('button',{name:'复制回答',exact:true});
    assert.equal(await copyButton.locator('svg').count(),1);
    assert.equal(await detailButton.locator('svg').count(),1);
    assert.equal(await detailButton.innerText(),'');
    await detailButton.scrollIntoViewIfNeeded();
    const copy=await copyButton.boundingBox(),detail=await detailButton.boundingBox();
    assert.ok(copy.x+copy.width<=detail.x && detail.x-(copy.x+copy.width)<10 && Math.abs(copy.y-detail.y)<2);
    assert.equal(await comment.locator('.qn-comment-divider').count(),0);
    const atTopRight=await detailButton.evaluate(button=>{
      const bounds=button.getBoundingClientRect();
      const card=button.closest('article').getBoundingClientRect();
      return Math.abs(card.right-bounds.right)<24 && bounds.top-card.top<24;
    });
    assert.ok(atTopRight);
    await detailButton.click();
    if (details==='回答详情') {
      const answerDialog=page.getByRole('dialog',{name:'选段回答'});
      await answerDialog.getByRole('button',{name:'在批注中继续'}).waitFor();
      await answerDialog.getByRole('button',{name:'关闭回答面板'}).click();
      assert.equal(await questionCard.getAttribute('data-active'),'true');
    } else {
      const delivery=page.locator('.qnr-record[data-expanded=true]').filter({hasText:'任务交付'});
      await delivery.waitFor();
      assert.equal(await delivery.locator('.qmr-inline').count(),0);
      await delivery.locator('.qr-delivery-message .qd-result-prose').first().waitFor();
      await delivery.getByRole('button',{name:'审阅成果'}).click();
      const review=page.getByRole('dialog',{name:'验收成果',exact:true});
      await review.waitFor();
      await review.getByRole('button',{name:/关闭/}).first().click();
      await page.locator('.qn-comment-pin[data-comment-id="answer:answer-0"]').click();
    }
  }
  console.log('PASS both collapsed comment cards open the correct detail directly from the upper-right corner');
  const layout=await questionCard.evaluate(card=>{
    const quote=card.querySelector('blockquote').getBoundingClientRect();
    const divider=card.querySelector('hr');
    const line=divider.getBoundingClientRect(),body=card.querySelector('.qn-comment-body').getBoundingClientRect();
    const actions=[...card.querySelectorAll('.qnr-revision-actions button')],selected=actions[0].getBoundingClientRect(),full=actions[1].getBoundingClientRect();
    const bounds=card.getBoundingClientRect(),chat=card.querySelector('.qn-comment-chat').getBoundingClientRect();
    return {separated:getComputedStyle(divider).borderTopWidth==='1px' && line.top>=quote.bottom && line.bottom<=body.top,
      names:actions.map(button=>button.textContent),afterAnswer:selected.top>=body.bottom && full.bottom<=chat.top && selected.right<=full.left && bounds.right-full.right<24};
  });
  assert.deepEqual(layout,{separated:true,names:['用所选内容替换','全文替换原选段'],afterAnswer:true});
  const quote = questionCard.locator('.qd-answer-content strong').first();
  await surface.focus();
  await quote.scrollIntoViewIfNeeded();
  await quote.evaluate(element=>{
    const selection = getSelection(), range = document.createRange();
    range.selectNodeContents(element);
    selection.removeAllRanges(); selection.addRange(range);
  });
  const selected = questionCard.getByRole('button',{name:'用所选内容替换',exact:true});
  await page.waitForFunction(()=>getSelection()?.toString()==='建议' && !document.querySelector('.qd-writer-bar[data-floating=true]'));
  await selected.click();
  await page.getByRole('button',{name:'撤销替换'}).waitFor();
  const savedBody=()=>page.evaluate(async () => (await (await import('/src/data/knowledgeStore.ts')).readKnowledge()).notes.find(n=>n.id==='tray-test').body);
  assert.match(await savedBody(),/第一行\n\*\*建议\*\*\n下一行正文/);
  await page.getByRole('button',{name:'撤销替换'}).click();
  await page.getByRole('button',{name:'重做替换'}).waitFor();
  assert.match(await savedBody(),/第一行\n选区一\n下一行正文/);
  await card.click();
  const taskCard=drawer.locator('.qn-comment-card[data-active=true]');
  await taskCard.getByRole('button',{name:'复制回答',exact:true}).waitFor();
  await taskCard.getByRole('button',{name:'全文替换原选段',exact:true}).click();
  await page.getByRole('button',{name:'撤销替换'}).waitFor();
  assert.match(await savedBody(),/宇治/);
  assert.doesNotMatch(await savedBody(),/第二项/);
  await surface.focus(); await page.keyboard.press('Control+z');
  await page.getByRole('button',{name:'重做替换'}).waitFor();
  assert.match(await savedBody(),/第二项/);
  await reopenAndCheck();
  await card.click();
  await page.getByRole('button',{name:'查看任务详情',exact:true}).click();
  await page.locator('.qnr-record[data-expanded=true]').filter({hasText:'任务交付'}).waitFor();
  await reopenAndCheck();
  const editor = page.getByRole('textbox',{name:'笔记正文'});
  await editor.evaluate(element=>{
    const first=element.querySelector('p');
    const range=document.createRange();
    range.setStart(first.firstChild,1); range.collapse(true);
    element.focus();
    getSelection().removeAllRanges(); getSelection().addRange(range);
  });
  await mapTab.click();
  await editor.focus();
  await editor.press('x');
  await editor.press('y');
  assert.equal(await mapTab.getAttribute('aria-selected'),'true');
  await page.waitForTimeout(500);
  assert.deepEqual(await editor.evaluate(element=>({
    embedded:element.querySelectorAll('.qnr-inline-receipt').length,
    caret:element.contains(getSelection().anchorNode),
  })),{embedded:1,caret:true});

  await editor.getByRole('cell',{name:'选区二',exact:true}).evaluate(cell=>{
    cell.closest('[contenteditable=true]').focus();
    const range = document.createRange();
    range.selectNodeContents(cell);
    const selection = getSelection();selection.removeAllRanges();selection.addRange(range);
  });
  await page.locator('.qd-writer-bar[data-floating=true]').waitFor();
  await page.getByRole('button',{name:'就这段提问',exact:true}).click();
  await page.getByRole('list',{name:'这段原文的问答'}).getByRole('button',{name:'选区二'}).click();
  const panel = page.getByRole('dialog',{name:'选段回答'});
  await panel.getByRole('button',{name:'加入正文',exact:true}).click();
  await panel.waitFor({state:'detached'});
  await editor.getByRole('cell',{name:'10:00',exact:true}).waitFor();
  assert.equal(await editor.getByRole('cell',{name:'金泽',exact:true}).count(),1);
  assert.equal(await page.locator('.qr-answer-card').count(),0);
  await card.click();
  await page.getByRole('button',{name:'查看任务详情',exact:true}).click();
  await page.getByRole('tab',{name:'消息',exact:true}).click();
  await details.locator('.qnr-record').getByRole('button',{name:/选段回答.*选区一/}).click();
  const message = details.locator('.qnr-record[data-expanded=true]').filter({hasText:'选区一'});
  await message.getByRole('button',{name:'加入正文',exact:true}).click();
  await message.getByRole('button',{name:'已加入正文',exact:true}).waitFor();
  await page.reload();
  await page.getByRole('button',{name:'帮你记',exact:true}).click();
  await page.getByRole('button',{name:'原文成果定位',exact:true}).click();
  await editor.getByRole('cell',{name:'10:00',exact:true}).first().waitFor();
  assert.equal(await editor.getByRole('cell',{name:'10:00',exact:true}).count(),2);
  assert.equal(await editor.locator('.qnr-inline-receipt').count(),1);
  assert.equal(await page.locator('.qn-comment-pin').count(),3);
  assert.equal(await editor.getByRole('cell',{name:'10:00',exact:true}).first().evaluate(cell=>cell.isContentEditable),true);
  await card.click();
  await taskCard.getByRole('button',{name:'全文替换原选段',exact:true}).click();
  await taskCard.getByText('已采纳',{exact:true}).waitFor();
  await page.reload();
  await page.getByRole('button',{name:'帮你记',exact:true}).click();
  await page.getByRole('button',{name:'原文成果定位',exact:true}).click();
  await card.click();
  await taskCard.getByText('已采纳',{exact:true}).waitFor();
  await taskCard.getByRole('button',{name:'查看任务详情',exact:true}).click();
  await details.getByRole('button',{name:'在批注中继续',exact:true}).click();
  await taskCard.getByText('已采纳',{exact:true}).waitFor();
  await mapTab.click();
  assert.equal(await details.isVisible(),false);
  await page.getByRole('button',{name:'展开右侧分栏',exact:true}).click();
  await details.getByRole('button',{name:'在批注中继续',exact:true}).waitFor();
  console.log('PASS persisted adopted passage and returning from comments to the original message');
  console.log('PASS anchored suggestions on both task and question returns, rich partial adoption, full adoption and undo');
  console.log('PASS inserting formatted editable answers from the question panel and messages survives reload');
  const noteDrawer=page.getByRole('complementary',{name:'笔记详情分栏'});
  const noteHandle=noteDrawer.getByRole('slider',{name:'调整笔记抽屉宽度'});
  const start=Number(await noteHandle.getAttribute('aria-valuenow'));
  await noteHandle.focus();await noteHandle.press('ArrowLeft');
  assert.equal(Number(await noteHandle.getAttribute('aria-valuenow')),start+24);
  await details.getByRole('button',{name:'在批注中继续',exact:true}).click();
  await page.getByRole('button',{name:'帮你管',exact:true}).first().click();
  await page.locator('.qn-comment-connector').waitFor({state:'hidden'});
  console.log('PASS message drawer sizing and navigation away from an active comment');
  console.log('PASS source markers and split column, rich messages, reload and Markdown serialization');
} finally { await browser.close(); }
