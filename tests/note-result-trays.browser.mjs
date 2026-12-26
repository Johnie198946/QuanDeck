import assert from 'node:assert/strict';
const { chromium } = await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const origin = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const browser = await chromium.launch({ channel:'chrome',headless:true });
try {
  const page = await browser.newPage({viewport:{width:1560,height:950}});
  page.setDefaultTimeout(8500);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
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

  const card=page.locator('.qn-comment-pin[data-comment-kind=task]');
  const drawer=page.getByRole('complementary',{name:'笔记工作与地图',exact:true});
  const work=drawer.getByRole('tabpanel',{name:'工作'});
  const surface=page.getByRole('textbox',{name:'笔记正文'});
  const workTab=drawer.getByRole('tab',{name:'工作',exact:true});
  const mapTab=drawer.getByRole('tab',{name:'地图',exact:true});
  const result=work.locator('.qn-work-result');
  const openAnswer=async index=>{
    await page.locator('.qn-comment-pin[data-comment-id="answer:answer-'+index+'"]').click();
    await result.locator('[data-work-turn="answer:answer-'+index+'"]').waitFor();
  };
  const reopen=async()=>{
    await page.reload();
    await page.getByRole('button',{name:'帮你记',exact:true}).click();
    await page.getByRole('button',{name:'原文成果定位',exact:true}).click();
    await card.waitFor();
    assert.equal(await workTab.getAttribute('aria-selected'),'true');
    assert.equal(await drawer.locator('.qn-work-row').count(),3);
    assert.equal(await page.locator('.qn-comment-pin').count(),3);
    assert.equal(await surface.locator('.qnr-inline-receipt,.qnr-inline-answers').count(),0);
  };
  await reopen();
  const savedBody=()=>page.evaluate(async () => (await (await import('/src/data/knowledgeStore.ts')).readKnowledge()).notes.find(n=>n.id==='tray-test').body);
  assert.ok(await surface.evaluate(async root=>{
    const {writerBody}=await import('/src/components/knowledge/NoteWriter.tsx');
    const body=writerBody(root);
    return root.querySelectorAll('li')[1].textContent.trim()==='第二项'&&!body.includes('10:00')&&!body.includes('任务交付')&&body.split('\n').filter(s=>s.startsWith('|')).length===4;
  }));
  await openAnswer(0);
  const layoutRoot=page.locator('.qr-reading-layout');
  const questionCard=result;
  const columns=()=>layoutRoot.evaluate(layout=>{
    const main=layout.querySelector('.qr-reading-main').getBoundingClientRect();
    const context=layout.querySelector('.qr-note-context').getBoundingClientRect();
    return {main:main.width,context:context.width,gap:context.left-main.right,
      border:getComputedStyle(layout.querySelector('.qr-note-context')).borderInlineStartWidth};
  });
  const initial=await columns();
  assert.ok(Math.abs(initial.context-initial.main)<2 && initial.gap>=12 && initial.gap<=20 && initial.border==='0px',JSON.stringify(initial));
  await surface.evaluate(el=>window.originalNoteEditor=el);
  await workTab.press('End');
  assert.equal(await mapTab.getAttribute('aria-selected'),'true');
  await drawer.getByRole('tabpanel',{name:'地图',exact:true}).waitFor();
  await mapTab.press('Home');
  await questionCard.waitFor();
  assert.equal(await result.locator('[data-work-turn="answer:answer-0"]').count(),1);
  assert.ok(await surface.evaluate(el=>el===window.originalNoteEditor));
  const resize=drawer.getByRole('slider',{name:'调整笔记工作栏宽度'});
  const width=()=>drawer.evaluate(node=>node.getBoundingClientRect().width);
  const before=await width(),handle=await resize.boundingBox();
  await page.mouse.move(handle.x+3,handle.y+handle.height/2);
  await page.mouse.down(); await page.mouse.move(handle.x-47,handle.y+handle.height/2,{steps:4}); await page.mouse.up();
  const after=await width();
  assert.ok(after-before>=48 && after-before<=52,JSON.stringify({before,after}));
  await resize.focus(); await resize.press('ArrowRight');
  assert.ok(Math.abs(after-await width()-24)<2);
  console.log('PASS equal note/context columns beside independent details, keyboard tab switching and resizing');

  await openAnswer(1);
  await result.getByRole('button',{name:'回答详情'}).click();
  const answerDialog=page.getByRole('dialog',{name:'选段回答'});
  await answerDialog.getByRole('button',{name:'继续追问'}).click();
  await result.getByRole('textbox',{name:'追问'}).and(page.locator(':focus')).waitFor();
  await card.click();
  assert.equal(await result.count(),1);
  assert.equal(await work.getByRole('textbox',{name:'追问'}).count()<=1,true);
  await result.getByRole('button',{name:'审阅成果'}).click();
  const review=page.getByRole('dialog',{name:'验收成果',exact:true});
  await review.waitFor();
  await review.getByRole('button',{name:/关闭/}).first().click();
  const actions=result.locator('.qn-work-secondary');
  const reveal=async()=>{
    await actions.locator('summary').first().click();
    assert.deepEqual(await actions.locator('.qnr-revision-actions button').allTextContents(),['用所选内容替换','全文替换原选段']);
  };
  await openAnswer(0);
  await reveal();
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
  assert.match(await savedBody(),/第一行\n\*\*建议\*\*\n下一行正文/);
  await page.getByRole('button',{name:'撤销替换'}).click();
  await page.getByRole('button',{name:'重做替换'}).waitFor();
  assert.match(await savedBody(),/第一行\n选区一\n下一行正文/);
  await card.click();
  const taskCard=result;
  await reveal();
  await taskCard.getByRole('button',{name:'复制回答',exact:true}).waitFor();
  await taskCard.getByRole('button',{name:'全文替换原选段',exact:true}).click();
  await page.getByRole('button',{name:'撤销替换'}).waitFor();
  assert.match(await savedBody(),/宇治/);
  assert.doesNotMatch(await savedBody(),/第二项/);
  await surface.focus(); await page.keyboard.press('Control+z');
  await page.getByRole('button',{name:'重做替换'}).waitFor();
  assert.match(await savedBody(),/第二项/);
  await reopen();
  await card.click();
  await reveal();
  await actions.getByRole('button',{name:'查看回执'}).click();
  await page.locator('.qr-message-list .qnr-record[data-expanded=true]').filter({hasText:'任务交付'}).waitFor();
  await page.keyboard.press('Escape');
  await reopen();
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

  await workTab.click();
  await openAnswer(1);
  await result.getByRole('button',{name:'回答详情'}).click();
  await answerDialog.getByRole('button',{name:'加入正文',exact:true}).click();
  await answerDialog.waitFor({state:'detached'});
  await editor.getByRole('cell',{name:'10:00',exact:true}).waitFor();
  assert.equal(await editor.getByRole('cell',{name:'金泽',exact:true}).count(),1);
  await openAnswer(0);
  await result.getByRole('button',{name:'加入正文',exact:true}).click();
  await result.getByRole('button',{name:'已加入正文',exact:true}).waitFor();
  await reopen();
  assert.equal(await editor.getByRole('cell',{name:'10:00',exact:true}).count(),2);
  assert.equal(await editor.getByRole('cell',{name:'10:00',exact:true}).first().evaluate(cell=>cell.isContentEditable),true);
  await card.click();
  await reveal();
  await actions.getByRole('button',{name:'全文替换原选段',exact:true}).click();
  await taskCard.getByText('已采纳',{exact:true}).waitFor();
  await reopen();
  await card.click();
  await taskCard.getByText('已采纳',{exact:true}).waitFor();
  await mapTab.click();
  await workTab.click();
  await taskCard.getByText('已采纳',{exact:true}).waitFor();
  await page.getByRole('button',{name:'项目管理',exact:true}).first().click();
  await drawer.waitFor({state:'hidden'});
  assert.deepEqual(errors,[]);
  console.log('PASS margin routing, one inline result, column resizing, explicit review, rich selection, adoption, undo and editable insertions.');
} finally { await browser.close(); }
