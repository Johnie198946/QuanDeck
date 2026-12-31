import assert from 'node:assert/strict';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const origin=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
await withIsolatedPage({viewport:{width:1470,height:950}},async page=>{
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  page.setDefaultTimeout(30000);
  const scenes=[
    {ask:'推荐适合上午游玩的地点。',task:'上午景点',place:'海湾博物馆',detail:'从北门入馆，参观海事展览。'},
    {ask:'推荐适合下午游玩的地点。',task:'下午景点',place:'滨海花园',detail:'沿东岸步道观察湿地。'},
  ].map((row,i)=>({...row,heading:(i+1)+'. '+row.place+'｜推荐景点',
    image:'https://photos.example.test/place-'+i+'.jpg',href:'https://guide.example.test/place-'+i}));
  const noteName='海湾旅行手记', targetName='海湾周末攻略', sourceName='旅行资料查询';
  const image=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="200"><rect width="600" height="200" fill="teal"/></svg>');
  await page.route('https://photos.example.test/**',r=>r.fulfill({contentType:'image/svg+xml',body:image}));
  await page.goto(origin,{timeout:60000});
  const moduleButton=name=>page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name,exact:true});
  await moduleButton('帮你记').waitFor();
  const ids=await page.evaluate(async ({scenes,noteName,targetName,sourceName})=>{
    const {localDataSource:api}=await import('/src/data/repository.ts');
    const {noteSelectionTaskKey}=await import('/src/data/noteTaskSource.ts');
    const noteId='receipt-collection-test',body=scenes.map(row=>row.ask).join('\n\n'),at=new Date().toISOString();
    localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,decisions:[],notes:[{
      id:noteId,title:noteName,body,revision:1,createdAt:at,updatedAt:at,attachments:[],history:[],expansions:[],
    }]}));
    const {projectId:sourceId}=await api.createProject({name:sourceName});
    const {projectId:targetId}=await api.createProject({name:targetName});
    const tasks=[];
    for(const [index,scene] of scenes.entries()) {
      const offset=body.indexOf(scene.ask);
      const noteSource={noteId,lineIndex:index*2,selection:{quote:scene.ask,offset}};
      const {taskId}=await api.createTaskWithAttachments(scene.ask,[],sourceId,{key:noteSelectionTaskKey(noteSource,scene.ask),
        title:scene.task,noteSource,dispatch:{agentId:'codex',logic:[]}});
      tasks.push(taskId);
    }
    const key='quandeck.projects.v1',library=JSON.parse(localStorage.getItem(key)),project=library.projects[sourceId];
    for(const [i,taskId] of tasks.entries()){
      const scene=scenes[i],sid='session-'+i,rid='reply-'+i,task=project.tasks[taskId];
      task.sessionIds=[sid];task.title=scene.task;
      const reply=['先说明这份推荐。','### '+scene.heading,'!['+scene.place+'全景]('+scene.image+')',
        scene.detail,'[场馆官网]('+scene.href+')','### 其他去处','不应随上一个景点收藏。'].join('\n\n');
      project.sessions[sid]={id:sid,taskId,agentId:'codex',origin:'dispatch',title:scene.task,tokens:null,step:null,subAgents:[],
        status:'paused',startedAt:at,lastActivity:at,dispatchPhase:'acknowledged',rounds:[{id:rid,reply,at}],
        runtime:{runId:'synthetic-'+i,relay:true,purpose:'execution',projectId:sourceId,taskId,reviewWaitInterrupted:true,
          stoppedConfirmed:true,...(i===0 && {confirmedReplyId:rid}),finalReplyId:rid,taskInputIds:[task.inputs[0].id]}};
    }
    localStorage.setItem(key,JSON.stringify(library));
    return {noteId,sourceId,targetId,tasks};
  },{scenes,noteName,targetName,sourceName});

  async function dragText(locator,text) {
    await locator.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    await locator.click({trial:true});
    const [first,last]=await locator.evaluate((element,text)=>{
      const walker=document.createTreeWalker(element,NodeFilter.SHOW_TEXT);
      while(walker.nextNode()) {
        const node=walker.currentNode,index=node.data.indexOf(text);
        if(index<0)continue;
        return [index,index+text.length].map(offset=>{
          const range=document.createRange();
          range.setStart(node,offset);range.collapse(true);
          const rect=range.getBoundingClientRect();return {x:rect.x+.2,y:rect.y+rect.height/2};
        });
      }
      throw Error('找不到待选中文字 '+text);
    },text);
    await page.mouse.move(first.x,first.y);await page.mouse.down();
    await page.mouse.move(last.x,last.y,{steps:14});await page.mouse.up();
    assert.equal(await page.evaluate(()=>getSelection()?.toString().trim()),text);
  }

  await page.reload({timeout:60000});await moduleButton('帮你记').click();
  await page.getByRole('button',{name:noteName,exact:true}).click();
  const editor=page.getByRole('textbox',{name:'笔记正文'});
  await page.getByRole('tab',{name:'批注与任务',exact:true}).click();
  const cardFor=async scene=>{
    const row=page.locator('.qn-work-row').filter({hasText:scene.task}).first();
    const toggle=row.locator('.qn-work-open').first();
    if(await toggle.getAttribute('aria-expanded')!=='true')await toggle.click();
    return row;
  };
  const toolbar=page.getByRole('toolbar',{name:'回执选段操作'});
  const favorite=page.getByRole('dialog',{name:'收藏到项目'});
  async function favoriteHeading(scene) {
    const receipt=await cardFor(scene);
    const heading=receipt.getByRole('heading',{name:scene.heading,exact:true});
    await heading.waitFor();
    await dragText(heading,scene.heading);
    await toolbar.getByRole('button',{name:'收藏选段到项目'}).click();
    await favorite.waitFor();
    await favorite.getByRole('combobox',{name:'搜索项目名'}).fill(targetName);
    await favorite.getByRole('option',{name:targetName,exact:true}).click();
    await favorite.getByRole('button',{name:'收藏到 1 个项目'}).click();
    await favorite.waitFor({state:'detached'});
  }
  for(const scene of scenes)await favoriteHeading(scene);
  await favoriteHeading(scenes[0]);
  const saved=await page.evaluate(noteId=>JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes.find(n=>n.id===noteId),ids.noteId);
  assert.equal(saved.body,scenes.map(r=>r.ask).join('\n\n'));
  const clips=saved.records.filter(record=>record.receiptSource);
  assert.equal(clips.length,2,'saving the same receipt section twice is idempotent');
  for(const [index,scene] of scenes.entries()){
    const clip=clips.find(r=>r.receiptSource.taskId===ids.tasks[index]);
    assert.equal(clip.project.id,ids.targetId);
    assert.equal(clip.receiptSource.projectId,ids.sourceId);
    for(const expected of [scene.detail,scene.href,scene.image])assert.ok(clip.body.includes(expected),expected);
    assert.ok(!clip.body.includes('其他去处') && !clip.body.includes('先说明这份推荐'));
  }
  // Selecting a short excerpt from a normal paragraph must remain possible.
  const excerpt='北门入馆';
  const info=(await cardFor(scenes[0])).getByText(scenes[0].detail,{exact:true});
  await dragText(info,excerpt);
  await toolbar.getByRole('button',{name:'收藏选段到项目'}).click();
  assert.equal(await favorite.locator('blockquote').innerText(),excerpt);
  const search=favorite.getByRole('combobox',{name:'搜索项目名'});
  await search.fill('其他项目');
  await favorite.getByRole('button',{name:'创建新项目'}).click();
  const nested=page.getByRole('dialog',{name:'新建收藏项目'});
  await nested.getByLabel('项目名称').fill('临时收藏草稿');
  await page.keyboard.press('Escape');
  await favorite.waitFor();
  assert.equal(await favorite.locator('blockquote').innerText(),excerpt);
  assert.equal(await search.inputValue(),'其他项目');
  await favorite.getByRole('button',{name:'创建新项目'}).click();
  await nested.getByLabel('项目名称').waitFor();
  assert.equal(await nested.getByLabel('项目名称').inputValue(),'临时收藏草稿');
  await nested.getByRole('button',{name:'返回收藏项目选择'}).click();
  await favorite.getByRole('button',{name:'关闭收藏'}).click();

  await favorite.waitFor({state:'detached'});
  const receipt=await cardFor(scenes[0]);
  await receipt.getByRole('heading',{name:scenes[0].heading,exact:true}).scrollIntoViewIfNeeded();
  await receipt.evaluate((el,scene)=>{
    const heading=[...el.querySelectorAll('h3')].find(h=>h.textContent===scene.heading);
    // The location preview before the answer may contain the same URL.
    const link=[...el.querySelectorAll('a')].find(a=>a.href===scene.href &&
      (heading.compareDocumentPosition(a)&Node.DOCUMENT_POSITION_FOLLOWING));
    const range=document.createRange();
    range.setStart(heading.firstChild,scene.heading.indexOf('推荐'));
    range.setEndAfter(link);
    const selection=getSelection();selection.removeAllRanges();selection.addRange(range);
  },scenes[0]);
  await toolbar.getByRole('button',{name:'收藏选段到项目'}).click();
  await favorite.getByRole('combobox',{name:'搜索项目名'}).fill(sourceName);
  await favorite.getByRole('option',{name:sourceName,exact:true}).click();
  await favorite.getByRole('button',{name:'收藏到 1 个项目'}).click();
  await favorite.waitFor({state:'detached'});
  const subclip=await page.evaluate(({noteId,sourceId})=>{
    const lib=JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1'));
    return lib.notes.find(note=>note.id===noteId).records.find(record=>record.project?.id===sourceId).body;
  },ids);
  for(const expected of [scenes[0].image,scenes[0].href,scenes[0].detail])assert.ok(subclip.includes(expected),expected);
  assert.ok(!subclip.includes('其他去处') && !subclip.includes(scenes[0].heading));

  // Every receipt action goes through the same selection prompt as the writer.
  const scene=scenes[0], noteKey='quandeck.personal-knowledge.v1';
  const readNote=()=>page.evaluate(({noteKey,noteId})=>JSON.parse(localStorage.getItem(noteKey)).notes.find(n=>n.id===noteId),{noteKey,noteId:ids.noteId});
  const openReceipt=async()=>{
    const work=page.getByRole('tab',{name:'批注与任务',exact:true});
    if(await work.getAttribute('aria-selected')!=='true')await work.click();
    return cardFor(scene);
  };
  let card=await openReceipt();
  const selectExcerpt=async()=>{
    card=await openReceipt();
    await dragText(card.getByText(scene.detail,{exact:true}).first(),excerpt);
    await toolbar.waitFor();
  };
  await selectExcerpt();
  const tools=await toolbar.getByRole('button').evaluateAll(buttons=>buttons.map(b=>b.getAttribute('aria-label')));
  assert.deepEqual(tools,['加入笔记','就这段提问','收藏选段到项目','更多选段操作']);
  const extras=()=>toolbar.getByRole('button',{name:'更多选段操作'}).click();
  await extras();
  const secondary=toolbar.getByRole('group',{name:'其他选段操作'});
  assert.deepEqual(await secondary.getByRole('button').allTextContents(),['设为待办','记为经验','发送到项目','添加组件']);
  await toolbar.getByRole('button',{name:'发送选段到项目'}).click();
  const sendDialog=page.getByRole('dialog',{name:'发送到项目'});
  assert.equal(await sendDialog.locator('.qd-handoff-source strong').textContent(),excerpt);
  assert.equal(await sendDialog.getByLabel('目标项目').inputValue(),ids.sourceId);
  assert.ok(await sendDialog.getByLabel('交给谁',{exact:true}).isDisabled());
  await sendDialog.getByRole('button',{name:'仅保存任务',exact:true}).click();
  await page.waitForFunction(({sourceId,excerpt})=>Object.values(JSON.parse(localStorage.getItem('quandeck.projects.v1')).projects[sourceId].tasks)
    .some(task=>task.inputs?.some(input=>input.noteSource?.receiptSource?.quote===excerpt)),{sourceId:ids.sourceId,excerpt});
  if(await sendDialog.isVisible())await sendDialog.getByRole('button',{name:'关闭',exact:true}).click();

  await selectExcerpt();await extras();await toolbar.getByRole('button',{name:'记为经验'}).click();
  await page.getByText(/^(已记为经验|已在经验中)$/).waitFor();

  await selectExcerpt();await extras();await toolbar.getByRole('button',{name:/设为待办/}).click();
  await page.waitForFunction(({key,excerpt})=>JSON.parse(localStorage.getItem(key)).notes.some(n=>n.todos?.some(t=>t.text===excerpt)),{key:noteKey,excerpt});
  let latest=await readNote();
  assert.equal(latest.body.split('\n')[latest.todos.find(t=>t.text===excerpt).lineIndex],excerpt);
  await selectExcerpt();await extras();await toolbar.getByRole('button',{name:/取消待办/}).click();
  await page.waitForFunction(key=>!JSON.parse(localStorage.getItem(key)).notes[0].todos.length,noteKey);
  await selectExcerpt();await extras();await toolbar.getByRole('button',{name:/设为待办/}).click();
  await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)).notes[0].todos.length===1,noteKey);
  latest=await readNote();assert.equal(latest.body.split('\n').filter(line=>line===excerpt).length,1);

  await selectExcerpt();await extras();await toolbar.getByRole('button',{name:'选段添加组件'}).click();
  await page.locator(':popover-open').getByRole('button',{name:'想法',exact:true}).click();
  const idea=editor.getByRole('textbox',{name:'想法内容'});
  assert.equal(await idea.inputValue(),excerpt);
  await selectExcerpt();
  await page.evaluate(noteKey=>{
    window.quandeckDesktop={platform:'darwin',readKnowledge:async()=>localStorage.getItem(noteKey),
      compareKnowledge:async(before,after)=>{if(before!==localStorage.getItem(noteKey))return false;localStorage.setItem(noteKey,after);return true;},
      expandKnowledge:async input=>{window.__receiptQuestion=input;return {answer:'测试回答',sourceIds:[],discussionProjectId:input.discussionProjectId,discussionProjectName:'旅行资料查询'};}};
  },noteKey);
  await toolbar.getByRole('button',{name:'就这段提问'}).click();
  const composer=page.getByRole('dialog',{name:'就这段提问'});
  await composer.getByRole('textbox',{name:'补充问题'}).fill('从哪里出发？');
  await composer.getByRole('button',{name:'发送问题'}).click();
  await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)).notes[0].expansions.length>0,noteKey);
  assert.equal(await page.evaluate(()=>window.__receiptQuestion.selection.quote),excerpt);
  assert.equal((await readNote()).expansions.at(-1).receiptSource.quote,excerpt);
  await page.evaluate(()=>delete window.quandeckDesktop);
  await page.reload({timeout:60000});await moduleButton('帮你记').click();
  await page.getByRole('button',{name:noteName,exact:true}).click();
  card=await openReceipt();
  assert.equal(await card.getByRole('button',{name:'编辑回执'}).count(),1,'工作栏可直接修订回执副本');
  assert.equal(await card.getByText('原文与反馈',{exact:true}).count(),0);
  await card.getByRole('button',{name:'收起结果',exact:true}).click();
  await card.getByRole('button',{name:/更多操作/}).click();
  await card.getByRole('button',{name:'查看回执'}).click();
  const details=page.locator('.qr-message-list .qnr-record[data-clip-task="'+ids.tasks[0]+'"]');
  await details.getByRole('button',{name:'编辑回执'}).click();
  const draft=details.getByRole('textbox',{name:'编辑这篇笔记中的回执'});
  const original=await draft.inputValue(),editedText='已将北门加入第一天。';
  await draft.fill(original+'\n\n'+editedText+'\n\n再确认一次'+scene.detail);
  await details.getByRole('button',{name:'保存回执'}).click();
  await details.getByText(editedText,{exact:true}).waitFor();
  await page.keyboard.press('Escape');
  await details.waitFor({state:'hidden'});
  card=await openReceipt();
  await card.getByText(editedText,{exact:true}).waitFor();
  await page.reload({timeout:60000});await moduleButton('帮你记').click();
  await page.getByRole('button',{name:noteName,exact:true}).click();card=await openReceipt();
  await card.getByText(editedText,{exact:true}).waitFor();
  assert.equal(await card.locator('details.qnr-origin pre').textContent(),original);
  assert.equal(await idea.inputValue(),excerpt);
  const repeated=card.getByText('再确认一次'+scene.detail,{exact:true});
  await dragText(repeated,excerpt);
  await extras();
  await toolbar.getByRole('button',{name:/设为待办/}).waitFor();
  await extras();
  await toolbar.getByRole('button',{name:'收藏选段到项目'}).click();
  await favorite.getByRole('combobox',{name:'搜索项目名'}).fill(sourceName);
  await favorite.getByRole('option',{name:sourceName,exact:true}).click();
  await favorite.getByRole('button',{name:'收藏到 1 个项目'}).click();
  await favorite.waitFor({state:'detached'});
  const late=(await readNote()).records.find(row=>row.receiptSource.quote===excerpt);
  assert.ok(late.receiptSource.offset>(await readNote()).expansions.at(-1).receiptSource.offset);
  const other=page.locator('.qn-work-row').filter({hasText:scenes[1].task});
  await other.locator('.qn-work-open').click();
  assert.ok(!(await other.innerText()).includes(editedText));

  async function openProject(projectName) {
    await moduleButton('帮你管').click();
    await page.getByRole('button',{name:'打开项目：'+projectName,exact:true}).click();
    return page.getByRole('main',{name:'项目空间'});
  }
  const target=await openProject(targetName);
  await target.getByRole('button',{name:'资料收藏',exact:true}).click();
  const compose=page.getByRole('dialog',{name:'合成行程攻略'});
  await target.getByRole('button',{name:'合成行程攻略'}).click();
  for(const scene of [...scenes].reverse()){
    await compose.getByRole('checkbox',{name:new RegExp(scene.place)}).check();
  }
  await compose.getByRole('button',{name:'加入行程攻略'}).click();
  await compose.waitFor({state:'detached'});
  async function verifyGuide(){
    await target.getByRole('navigation',{name:'项目空间页面'}).getByRole('button',{name:'资料与成果'}).waitFor();
    const guide=target.getByRole('region',{name:'行程攻略'});
    await guide.getByRole('tab',{name:'想去',exact:true}).click();
    const rows=guide.getByRole('region',{name:'待安排'}).locator('.qtrip-row');
    await rows.first().waitFor();assert.equal(await rows.count(),2);
    const titles=await rows.locator('strong').allTextContents();
    for(const [i,scene] of [...scenes].reverse().entries()){
      assert.ok(titles[i].includes(scene.place),titles.join(' / '));
      const row=rows.nth(i);await row.click();
      const detail=guide.locator('.qtrip-detail');
      await detail.getByText(scene.detail,{exact:true}).waitFor();
      assert.ok(!(await detail.innerText()).includes('不应随上一个景点收藏'));
      assert.equal(await detail.getByRole('link',{name:'场馆官网'}).getAttribute('href'),scene.href);
      assert.ok(await detail.locator('img,a').evaluateAll((nodes,url)=>nodes.some(n=>(n.src??n.href)===url),scene.image));
    }
    const plan=await page.evaluate(async ids=>{
      const lib=JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1'));
      const {readTripPlan}=await import('/ui/workbench/tripPlanStore.ts');
      const target=readTripPlan(lib,ids.targetId,'验收目标项目'),source=readTripPlan(lib,ids.sourceId,'验收来源项目');
      return {items:target.ideas,source:source.ideas};
    },ids);
    assert.equal(plan.source.length,0);
    assert.deepEqual(plan.items.map(item=>item.images[0]?.url),[...scenes].reverse().map(scene=>scene.image));
  }
  await verifyGuide();
  await page.reload({timeout:60000});
  await openProject(targetName);
  await target.getByRole('button',{name:'行程攻略',exact:true}).click();
  await verifyGuide();
  console.log('PASS all seven receipt actions, mouse selection, saved local edits and Agent original, task and question provenance, collection isolation, persistent editable itinerary.');
});
