// Isolated synthetic notes and a controllable desktop transport. No user data or external requests.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {composeStudio} from '../desktop/app/travel-studio.mjs';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({locale:'zh-CN',viewport:{width:1440,height:875},reducedMotion:'reduce'});
page.setDefaultTimeout(12000);
page.setDefaultNavigationTimeout(45000);
const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const out=process.env.QUANDECK_UI_OUTPUT||'output/impact/ui';
await mkdir(out,{recursive:true});
const errors=[];
page.on('console',m=>{if(m.type()==='error')console.warn(m.text().slice(0,750))});
page.on('pageerror',error=>{errors.push(error.message);console.error(error.message)});
await page.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort());
const key='quandeck.personal-knowledge.v1';
const title='春季展览方案';
const body='## 预算\n\n宣传预算 8 万元\n\n## 执行摘要\n\n物料按 8 万元排期。';
const answer='执行摘要仍按 8 万元排期。若与宣传预算同口径，建议改为 9 万元。';
// Exercise the real note relay and receipt parser. Only the provider is a fixture.
const referenceAnswer='请核对执行摘要和预算是否仍适用原摘录。';
const ownerAnswer='验收环节仍由王敏签字，请确认是否同样改由周强负责。';
const unknownAnswer='另有 8 万元的归属未注明，需确认其口径。';
const rateAnswer='退款率和转化率口径不同，退款率无需联动。';
const sent=[];
await page.exposeFunction('checkImpact',request=>composeStudio(request,{
  connection:{tool:'codex',connectionId:'fixture'},current:()=>true,signal:new AbortController().signal,
  impactCheck:true,assist:async task=>{
    sent.push(task.prompt);
    return {projectId:task.projectId,requestId:task.requestId,connectionId:'fixture',tool:'codex',
      contextPolicy:'new-agent-session',toolPolicy:'agent-defaults',sourceSessionId:'synthetic',
      output:{answer:JSON.stringify({answer:request.context.includes('原口径')?referenceAnswer:
        request.context.includes('王敏')?ownerAnswer:request.context.includes('退款率')?rateAnswer:
        request.context.includes('另有 8 万元')?unknownAnswer:answer,document:'不应生成这份改稿'})}};
  }
}));
const check=page.getByRole('button',{name:/^(检查影响|检查中…|上次检查)$/});
const input=page.locator('.qds-start.compact').getByLabel('写下想法',{exact:true});
const button=name=>page.getByRole('button',{name,exact:true});
const read=()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)).notes[0],key);
const calls=()=>page.evaluate(()=>window.requests);
const shot=name=>page.screenshot({path:out+'/'+name+'.png',animations:'disabled'});
const details=page.locator('.qd-impact-findings');
const editor=page.getByRole('textbox',{name:'笔记正文'});
const block=page.locator('.bodyContent .plain .editable').first();
async function expectEntry(state){
  if(state==='hidden'){
    await check.waitFor({state:'detached'});
    return;
  }
  await page.waitForFunction(expected=>{
    const el=document.querySelector('.qd-impact-trigger');
    if(!el||el.disabled||el.getAttribute('aria-busy')==='true')return false;
    const label=expected==='reviewed'?'上次检查':'检查影响';
    return el.textContent.trim()===label&&parseFloat(getComputedStyle(el).fontSize)>=12&&
      !el.querySelector('svg')&&el.scrollWidth<=el.clientWidth+1&&
      el.hasAttribute('data-quiet')===(expected!=='full')&&el.title.includes('查看上次检查结果')===(expected==='reviewed');
  },state);
  assert.equal(await check.isVisible(),true);
  assert.match(await check.getAttribute('aria-description'),state==='reviewed'?/上次检查/:/Agent/);
}
async function compactHeights(){
  const original=page.viewportSize();
  const heights=[];
  for(const width of [320,720,760]){
    await page.setViewportSize({width,height:730});
    const size=await page.locator('.qds-header').evaluate(async header=>{
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
      const button=header.querySelector('.qd-impact-trigger');
      return {h:header.offsetHeight,fits:header.scrollWidth<=header.clientWidth&&
        (!button||button.offsetWidth>0&&button.scrollWidth<=button.clientWidth+1)};
    });
    assert.ok(size.fits,'header overflow at '+width);
    heights.push(size.h);
  }
  await page.setViewportSize(original);
  return heights;
}
async function idleHidden(expectedCalls=0){
  // Cover both the saved-version check and a pause longer than the rich editor debounce.
  await page.waitForTimeout(500);
  assert.equal(await check.count(),0);
  assert.equal((await calls()).length,expectedCalls);
}
async function replaceText(from,to){
  await editor.evaluate((el,from)=>{
    el.focus();
    const w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
    while(w.nextNode()){
      const node=w.currentNode,at=node.nodeValue.indexOf(from);
      if(at<0)continue;
      const range=new Range();range.setStart(node,at);range.setEnd(node,at+from.length);
      getSelection().removeAllRanges();getSelection().addRange(range);return;
    }
    throw Error('Missing text '+from);
  },from);
  await page.keyboard.insertText(to);
}
async function open(){
  await page.reload();
  await input.waitFor({timeout:45000});
  await page.evaluate(key=>{
    window.requests=[];window.writes=0;
    window.quandeckDesktop={
      readKnowledge:async()=>localStorage.getItem(key),
      compareKnowledge:async(before,after)=>{
        window.writes++;
        if(window.failSave)throw Error('测试保存失败');
        if(localStorage.getItem(key)!==before)return false;
        localStorage.setItem(key,after);return true;
      },
      onNoteAnswerProgress:()=>()=>{},
      composeStudio:async request=>{
        window.requests.push(request);
        if(window.offline)throw Error('Agent 暂不可用');
        if(window.defer)await new Promise(resolve=>window.resolveCheck=resolve);
        const note=JSON.parse(localStorage.getItem(key)).notes[0];
        const turn=note.studio.turns.find(t=>t.id===request.requestId);
        if(turn?.impact?.revision!==request.revision||turn.question!==request.question)throw Error('检查范围错误');
        return window.checkImpact(request);
      }
    };
  },key);
  await button('帮你记').click();
  await button(title).first().click();
  await page.locator('.qds-header,.qdw-root .top').first().waitFor();
}
async function seed(kind,variant){
  await page.evaluate(async({title,body,key,kind,variant,shape})=>{
    const {updateNote}=await import('/src/data/knowledgeNotes.ts');
    const {blankNote}=await import('/src/components/knowledge/noteDraft.ts');
    const {newStudio}=await import('/src/data/studioStore.ts');
    let note={...blankNote(),title,body:variant==='format'?title:body};
    if(variant==='rate')note.body='转化率 20%\n\n退款率 20%';
    if(variant==='unknown')note.body='预算 8 万元\n\n另有 8 万元';
    if(variant==='owner')note.body='负责人：王敏\n\n## 验收\n\n由王敏签字后方可发布。';
    if(variant==='long')note.body+='\n\n'+Array.from({length:480},(_,i)=>'第'+(i+1)+'段 '+'可读的计划和具体安排。'.repeat(7)).join('\n\n');
    if(kind==='work')note.studio={...newStudio(note.body,false),work:{refs:[]}};
    if(kind==='work'&&!variant)note.taskPreparation={goal:'未发任务目标',idea:'',method:'',data:'独立的派工材料',excerpts:[]};
    if(variant==='format')note=updateNote(note,{title,body:'\n'+title+'  ',editVisit:'format'},new Date().toISOString());
    if(variant==='edited')note=updateNote(note,{title,body:body.replace('8','9'),editVisit:'change'},new Date().toISOString());
    if(variant==='reference'){
      const {localDataSource:api}=await import('/src/data/repository.ts');
      const {scopeKey}=await import('/src/data/workNote.ts');
      const name='展览经费说明';
      const {projectId:project}=await api.createProject({name,description:'新口径 9 万元，暂未选入笔记'});
      await api.createTaskWithAttachments('外部任务 8 万元',[],project);
      note.studio.work.refs=[{key:JSON.stringify([scopeKey({project}),'description']),project,
        title:name,label:'项目说明',text:'原口径 8 万元',stamp:'first'}];
    }
    if(variant==='preview'){
      const {newBlock}=await import('/src/data/workNote.ts');
      const id=crypto.randomUUID(),draft='已有的开场草稿';
      note.studio.work.pending=id;
      note.studio.turns.push({id,at:new Date().toISOString(),mode:'write',question:'请准备开场',
        work:{action:'draft',refs:[],offer:{id,data:newBlock('p',draft),to:{after:'',label:'文章开头'}}},
        result:{mode:'write',stats:[],requestId:id,noteId:note.id,at:new Date().toISOString(),
          revision:note.revision,sourceIds:[note.id+'@'+note.revision],shape,raw:draft}});
    }
    localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[note]}));
  },{title,body,key,kind,variant,shape:readTravelReceipt({answer:'已有的开场草稿'})});
  await open();
}
async function settled(expected=answer){
  await page.waitForFunction(key=>!!JSON.parse(localStorage.getItem(key)).notes[0].studio?.turns.at(-1)?.result,key);
  await page.locator('.answer .say,.qds-answer').filter({hasText:expected}).first().waitFor();
}
async function noDialog(){
  assert.equal(await page.getByRole('dialog').count(),0);
  assert.equal(await button('让 Agent 复核').count(),0);
}
try{
  await page.goto(url);await input.waitFor({timeout:45000});
  await seed('work','format');
  await idleHidden();
  await noDialog();assert.equal((await calls()).length,0);
  assert.equal((await read()).studio.turns.length,0);
  await shot('no-difference');
  console.log('PASS identical visible text has no dialog or Agent turn');

  await seed('work');
  const draft=page.locator('#work-prompt');
  await idleHidden();
  const tools=page.locator('.qdw-root .top').getByRole('button').filter({hasText:'整理成'});
  const before=await tools.boundingBox();
  await draft.fill('暂存的另一条问题');
  await page.evaluate(()=>{window.defer=true});
  await block.fill('宣传预算 9 万元');
  await expectEntry('full');
  assert.equal((await calls()).length,0);
  assert.equal((await tools.boundingBox()).x,before.x);
  await shot('work-full');
  await check.evaluate(node=>{node.click();node.click()});
  await page.waitForFunction(()=>window.requests.length===1);
  await noDialog();await details.waitFor();
  const req=(await calls())[0];
  assert.equal(req.mode,'note');assert.equal(req.work,undefined);assert.equal(req.interpret,undefined);
  assert.match(req.context,/预算 8 万元 → 宣传预算 9 万元/);
  assert.match(req.context,/执行摘要/);assert.doesNotMatch(req.context,/暂存/);
  assert.equal(await check.isDisabled(),true);assert.equal(await draft.inputValue(),'暂存的另一条问题');
  await shot('work-checking');
  await page.evaluate(()=>window.resolveCheck());await settled();
  assert.equal((await calls()).length,1);
  assert.equal(sent.length,1);
  assert.match(sent[0],/宣传预算 8 万元 → 宣传预算 9 万元/);
  assert.doesNotMatch(sent[0],/暂存|未发任务目标|独立的派工材料/);
  assert.equal((await read()).taskPreparation.data,'独立的派工材料');
  assert.equal((await read()).body,body.replace('8','9'));
  assert.equal((await read()).studio.work.pending,undefined);
  assert.equal(await page.locator('.answer .artifact').count(),0);
  assert.equal(await draft.inputValue(),'暂存的另一条问题');
  await expectEntry('reviewed');
  assert.equal((await tools.boundingBox()).x,before.x);
  await shot('work-answered');
  await check.focus();await check.press('Enter');
  await page.waitForFunction(()=>document.activeElement?.classList.contains('answer'));
  assert.equal((await calls()).length,1);
  if(!await details.evaluate(el=>el.open))await details.locator('summary').click();
  await details.getByRole('button',{name:/执行摘要/}).click();
  await shot('work-located');
  await open();await expectEntry('reviewed');await check.click();await settled();
  assert.equal((await calls()).length,0);
  assert.equal((await read()).studio.turns.length,1);
  console.log('PASS autosave, double click, one read-only reply, draft, keyboard, jump and reopen');

  await seed('work','preview');
  const pending=(await read()).studio.work.pending;
  await page.locator('#pending').waitFor();
  await block.fill('宣传预算 9 万元');
  await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)).notes[0].body.includes('9 万元'),key);
  await page.locator('.bodyContent .plain .editable').last().fill('物料按 8 万元排期，周一复核。');
  await check.click();await settled();
  const saved=await read();
  assert.equal(saved.studio.work.pending,pending);
  assert.equal(saved.studio.turns.length,2);
  assert.ok(new Set(saved.changes.map(i=>i.editVisit)).size>=2);
  assert.equal(saved.studio.turns.at(-1).result.shape.document,'');
  assert.match((await calls())[0].context,/宣传预算 8 万元 → 宣传预算 9 万元/);
  assert.match((await calls())[0].context,/物料按 8 万元排期。 → 物料按 8 万元排期，周一复核。/);
  assert.doesNotMatch((await calls())[0].context,/已有的开场草稿/);
  await page.locator('#pending').waitFor();await shot('preview-preserved');
  await open();await check.click();await settled();
  assert.equal((await calls()).length,0);assert.equal((await read()).studio.work.pending,pending);
  console.log('PASS consecutive paragraphs, previous writing preview and reopened result');

  await seed('work','reference');
  await expectEntry('full');
  await check.click();await settled(referenceAnswer);
  assert.equal((await calls()).length,1);
  assert.match((await calls())[0].context,/原口径 8 万元/);
  assert.doesNotMatch((await calls())[0].context,/暂未选入笔记|外部任务/);
  assert.equal((await read()).studio.work.refs[0].text,'原口径 8 万元');
  if(!await details.evaluate(el=>el.open))await details.locator('summary').click();
  await details.getByText(/新口径 9 万元/).waitFor();
  await shot('selected-source');
  await button('更新 1 条参考').click();
  await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)).notes[0].studio.work.refs[0].text.includes('新口径'),key);
  await page.locator('.qd-impact-stale').waitFor();
  assert.equal((await read()).body,body);
  await open();
  assert.match((await read()).studio.work.refs[0].text,/新口径 9 万元/);
  await idleHidden();
  console.log('PASS changed selection, explicit refresh, no other project tasks or unselected new text in prompt');

  await seed('personal');
  await editor.waitFor();
  await idleHidden();
  const writes=await page.evaluate(()=>window.writes);
  const hiddenHeights=await compactHeights();
  await replaceText('宣传','广告');await expectEntry('quiet');
  assert.deepEqual(await compactHeights(),hiddenHeights);
  assert.match(await check.getAttribute('title'),/检查影响/);
  await shot('personal-quiet');
  await replaceText('广告','宣传');await expectEntry('hidden');
  await replaceText('8','9');await expectEntry('full');
  assert.deepEqual(await compactHeights(),hiddenHeights);
  assert.equal((await read()).body,body);
  assert.equal(await page.evaluate(()=>window.writes),writes);
  assert.equal((await calls()).length,0);
  assert.equal(await editor.evaluate(el=>el.contains(document.activeElement)),true);
  await shot('personal-full');
  await check.click();await settled();
  await noDialog();assert.equal((await calls()).length,1);
  assert.equal((await read()).studio.work,undefined);
  assert.match((await read()).body,/宣传预算 9 万元/);
  assert.match((await calls())[0].context,/执行摘要/);
  await shot('personal-answered');
  if(!await details.evaluate(el=>el.open))await details.locator('summary').click();
  await details.getByRole('button',{name:/执行摘要/}).click();
  await page.waitForFunction(()=>document.activeElement?.matches('.qd-writer-content'));
  assert.match(await page.evaluate(()=>getSelection().anchorNode.textContent),/物料/);
  console.log('PASS old personal note, no prior version, live edit and line focus');

  await page.setViewportSize({width:680,height:730});
  await seed('personal','long');await editor.waitFor();await idleHidden();
  const initial=await read();
  assert.ok(initial.body.length>40000);
  // Keep the actual worker implementation. A held comparison makes the
  // cancellation check deterministic even on a fast computer.
  await page.evaluate(()=>{
    const Native=window.Worker;
    window.comparisons=[];
    window.Worker=class extends Native{
      postMessage(job,...rest){
        if(!job?.input?.text?.saved)return super.postMessage(job,...rest);
        const record=this.record={purpose:job.purpose};
        window.comparisons.push(record);
        this.addEventListener('message',({data})=>{
          record.entry=data.entry;
          record.extra=!!(data.findings?.rows||data.findings?.contextTasks||
            job.purpose==='preview'&&(data.findings||data.context));
        },true);
        if(window.hold===job.purpose){
          record.held=true;window.resumeJob=()=>super.postMessage(job,...rest);return;
        }
        super.postMessage(job,...rest);
      }
      terminate(){
        if(this.record)this.record.terminated=true;
        super.terminate();
      }
    };
  });
  const baseline=await page.evaluate(async key=>{
    const {noteDraftSession}=await import('/src/components/knowledge/noteDraft.ts');
    const session=noteDraftSession(JSON.parse(localStorage.getItem(key)).notes[0],true);
    window.subscriptions=()=>session.listeners.size;
    return window.writes;
  },key);
  assert.ok(await page.evaluate(()=>window.subscriptions()>0));
  await page.evaluate(()=>{window.hold='preview'});
  await replaceText('8','9');
  await page.waitForFunction(()=>window.comparisons.some(c=>c.held));
  await page.evaluate(()=>{window.hold=undefined});
  await replaceText('9','8');
  await page.waitForFunction(()=>window.comparisons.some(c=>c.held&&c.terminated&&!c.entry));
  await idleHidden();
  await replaceText('8','9');await expectEntry('full');
  assert.ok(await page.locator('.qds-header').evaluate(el=>el.scrollWidth<=el.clientWidth));
  await replaceText('9','8');await expectEntry('hidden');
  await replaceText('宣传','广告');await expectEntry('quiet');
  assert.equal(await page.evaluate(()=>window.writes),baseline);
  assert.equal((await calls()).length,0);
  assert.equal((await read()).revision,initial.revision);
  assert.ok(await page.locator('.qds-header').evaluate(el=>el.scrollWidth<=el.clientWidth));
  await page.evaluate(()=>{window.hold='request'});
  await check.focus();await check.press('Enter');
  await page.waitForFunction(()=>window.comparisons.some(c=>c.held&&c.purpose==='request'));
  await replaceText('广告','展览');
  await page.evaluate(()=>{window.hold=undefined;window.resumeJob()});
  await page.getByText('正文又有修改，请重新检查。',{exact:true}).first().waitFor();
  await expectEntry('quiet');
  assert.equal((await calls()).length,0);
  await check.focus();await check.press('Enter');await settled();
  assert.equal((await calls()).length,1);
  assert.match((await calls())[0].context,/宣传预算 8 万元 → 展览预算 8 万元/);
  assert.ok((await calls())[0].context.length<=12000);
  await expectEntry('reviewed');
  const jobs=await page.evaluate(()=>window.comparisons);
  for(const purpose of ['preview','request','findings'])assert.ok(jobs.some(c=>c.purpose===purpose&&c.entry&&c.terminated),JSON.stringify(jobs));
  assert.ok(jobs.every(c=>!c.extra));
  await check.click();
  assert.equal((await calls()).length,1);
  await page.locator('.qds-header').getByRole('button',{name:'帮你记',exact:true}).click();
  await button(title).first().waitFor();
  await idleHidden(1);
  assert.equal(await page.evaluate(()=>window.subscriptions()),0);
  console.log('PASS long unsaved draft, rapid undo, keyboard activation, no early saves or requests, leaving the editor');

  await page.setViewportSize({width:720,height:730});
  await seed('work','edited');await page.evaluate(()=>{window.offline=true});
  await expectEntry('full');
  await check.click();await page.getByText('Agent 暂不可用',{exact:true}).first().waitFor();
  await details.getByText(/物料按 8 万元/).waitFor();
  await shot('offline-compact');
  await page.evaluate(()=>{window.offline=false});
  await button('重新生成').last().click();await settled();
  assert.equal((await calls()).length,2);
  assert.equal((await calls())[1].context,(await calls())[0].context);
  assert.equal(await page.locator('.answer .artifact').count(),0);
  await expectEntry('reviewed');
  await shot('compact-answered');
  console.log('PASS compact, offline local evidence and scoped retry');

  await page.setViewportSize({width:1360,height:820});
  await seed('work','edited');await expectEntry('full');
  await page.evaluate(()=>{window.failSave=true});
  await block.fill('宣传预算 10 万元');await check.click();
  await page.getByText(/测试保存失败/).first().waitFor();
  assert.equal((await calls()).length,0);
  assert.equal((await read()).body,body.replace('8','9'));
  await page.evaluate(()=>{window.failSave=false;window.defer=true});
  await check.click();await page.waitForFunction(()=>window.requests.length===1);
  await block.fill('宣传预算 12 万元');
  await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)).notes[0].body.includes('12 万元'),key);
  await page.evaluate(()=>window.resolveCheck());await settled();
  await page.locator('.qd-impact-stale').waitFor();
  assert.match((await read()).body,/12 万元/);
  assert.equal(await details.count(),0);
  await shot('stale-result');
  console.log('PASS save error stops submission, later edit keeps its text and marks the old result');
  await seed('personal','rate');await editor.waitFor();
  await replaceText('20%','30%');await expectEntry('quiet');
  assert.equal((await calls()).length,0);
  await check.focus();await check.press('Enter');await settled(rateAnswer);
  await noDialog();assert.equal((await calls()).length,1);
  assert.doesNotMatch((await calls())[0].context,/仍提及|仅数值相同/);
  assert.equal(await details.count(),0);
  assert.match((await read()).body,/退款率 20%/);
  console.log('PASS same percentage, conflicting metrics, quiet text entry, single keyboard request');

  await seed('personal','unknown');await editor.waitFor();
  await replaceText('8','9');await expectEntry('quiet');
  await check.click();await settled(unknownAnswer);
  await details.getByText(/口径待确认/).waitFor();
  assert.match((await calls())[0].context,/仅数值相同，口径未确认/);
  assert.match((await read()).body,/另有 8 万元/);
  console.log('PASS weak evidence stays quiet and is attributed only after a request');

  await seed('personal','owner');await editor.waitFor();
  await replaceText('王敏','周强');await expectEntry('full');
  assert.equal((await calls()).length,0);
  await shot('owner-change');
  await check.click();await settled(ownerAnswer);await noDialog();
  await expectEntry('reviewed');await check.click();
  assert.equal((await calls()).length,1);
  assert.match((await calls())[0].context,/负责人有变.*王敏.*周强/);
  assert.match((await calls())[0].context,/仍提及 王敏/);
  await details.getByText(/由王敏签字后方可发布/).waitFor();
  await shot('owner-result');
  await details.getByRole('button',{name:/验收/}).click();
  await page.waitForFunction(()=>document.activeElement?.matches('.qd-writer-content'));
  assert.match(await page.evaluate(()=>getSelection().anchorNode.textContent),/王敏签字/);
  await replaceText('周强','李娟');
  await page.locator('.qd-impact-stale').waitFor();
  assert.equal(await details.count(),0);
  assert.equal(await button('上次检查').count(),0);
  assert.equal((await calls()).length,1);
  console.log('PASS changed owner without quantities, one request, existing answer and source navigation');
  assert.deepEqual(errors,[]);
}catch(error){
  console.error((await page.locator('body').innerText()).slice(-980));
  await shot('failure');throw error;
}finally{await browser.close()}
