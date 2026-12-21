import assert from 'node:assert/strict';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';
import {pickWorkLink} from './fixtures/pick-work-link.mjs';

const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const browser=await chromium.launch({channel:'chrome',headless:true});
const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const page=await browser.newPage({viewport:{width:1440,height:925},locale:'zh-CN',timezoneId:'Asia/Shanghai',reducedMotion:'reduce'});
const errors=[],key='quandeck.personal-knowledge.v1';
page.setDefaultTimeout(11000);
page.on('pageerror',error=>{errors.push(error.message);console.error(error.message)});
await page.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort());
const shot=async name=>{
  const dir=process.env.QUANDECK_UI_OUTPUT;
  if(dir)await page.screenshot({path:dir+'/arrange-'+name+'.png',animations:'disabled'});
};
const button=(name,area=page)=>area.getByRole('button',{name,exact:typeof name==='string'});
const dialog=name=>page.getByRole('dialog',{name,exact:true});
const notes=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k))?.notes||[],key);
const sent=()=>page.evaluate(()=>window.sent);
const home=page.locator('.qds-start.compact'),input=home.getByLabel('写下想法',{exact:true});
const install=async()=>{
  await page.evaluate(({key,base})=>{
    if(window.quandeckDesktop)throw Error('Use an isolated test profile');
    window.sent=[];window.copies=[];window.projectFiles=[];
    window.quandeckDesktop={
      saveProjectDocument:async input=>{
        window.projectFiles.push(input);
        return '/fixture/'+input.title+'.'+input.format;
      },
      readKnowledge:async()=>localStorage.getItem(key),
      compareKnowledge:async(before,after)=>{
        if(localStorage.getItem(key)!==before)return false;
        localStorage.setItem(key,after);return true;
      },
      saveAttachment:async(project,{name,type,bytes})=>{
        const id=crypto.randomUUID();
        window.copies.push({id,project,name,type,text:new TextDecoder().decode(bytes)});
        return {name,type,size:bytes.byteLength,id};
      },
      previewKnowledgeAttachment:async(noteId,id)=>{
        const saved=JSON.parse(localStorage.getItem(key)).notes.find(n=>n.id===noteId);
        if(!saved.studio.work.production.editions.some(e=>e.file.id===id))throw Error('missing');
        const copy=window.copies.find(c=>c.id===id);
        return copy.name.endsWith('.md')?{kind:'text',text:copy.text}:{kind:'html',html:copy.text};
      },
      onNoteAnswerProgress:cb=>{window.tick=cb;return ()=>{window.tick=undefined}},
      composeStudio:async input=>{
        window.sent.push(input);
        const {requestId,noteId,revision,mode,work}=input;
        const shape=structuredClone(base);
        const review=work?.action==='review';
        window.tick?.({noteId,requestId,studio:{stage:'searching',sent:{id:requestId,text:'session-only-preview',images:0}}});
        window.tick?.({noteId,requestId,studio:{stage:'searching',text:'开场建议'}});
        const result={title:shape.title,answer:review?'已给出一项局部修订。':'建议先说明当前进展。',links:[],updates:[],used:[],
          blocks:review?[]:[{id:crypto.randomUUID(),type:'h',text:'开放准备'},{id:crypto.randomUUID(),type:'p',text:'版本正在测试，发布日期待定。'}],
          ...review&&{changes:[{index:1,text:'联调已经开始',explanation:'说明可验证的阶段。'}]}};
        return {noteId,revision,requestId,mode,at:new Date().toISOString(),shape,work:result,raw:'test',
          sourceIds:[noteId+'@'+revision],stats:[{provider:'test'}]};
      }
    };
  },{key,base:readTravelReceipt({title:'北岸开放计划',answer:'已整理'})});
};
const prompt='我明天要向领导汇报北岸计划，我负责整体进展，林青负责研发案例，周然负责最新设计。请帮我写一个汇报的 HTML。';
try{
  await page.goto(url);
  await input.waitFor();await install();
  await input.fill('请写一份冷链市场研究报告');
  await input.press('Enter');
  const organize=dialog('整理成');
  await organize.getByLabel('主要给谁看？').fill('运营团队');
  await organize.getByLabel('最终格式').selectOption('md');
  await organize.getByLabel('希望研究回答什么问题？').fill('哪些地区需要补充运力');
  await shot('study');
  await button('拆成任务并安排日程',organize).click();
  const split=dialog('安排工作');
  await split.waitFor();
  assert.equal(await split.locator('.qd-arrange-row').count(),3);
  await button('上一步 · 材料需求',split).click();
  const original=dialog('明确材料需求');
  assert.equal(await original.getByLabel('主要给谁看？').inputValue(),'运营团队');
  assert.equal(await original.getByLabel('最终格式').inputValue(),'md');
  assert.equal(await original.getByLabel('希望研究回答什么问题？').inputValue(),'哪些地区需要补充运力');
  await page.keyboard.press('Escape');
  await organize.waitFor();await page.keyboard.press('Escape');
  assert.deepEqual(await notes(),[]);assert.equal((await sent()).length,0);
  await input.fill(prompt);
  await button('安排工作',home).waitFor();
  const begin=Date.now();
  await input.press('Enter');
  const needs=dialog('明确材料需求');
  await needs.waitFor();console.log('Enter to requirement review (ms)',Date.now()-begin);
  assert.equal((await sent()).length,0);
  assert.equal(await needs.getByLabel('主要给谁看？').inputValue(),'领导');
  await needs.getByLabel('有哪些必须体现的事实或要求？').fill('用五分钟讲完，保留上线风险。');
  await shot('requirements');
  await button('下一步 · 核对分工').click();
  const review=dialog('安排工作');
  await review.waitFor();
  assert.equal(await review.locator('.qd-arrange-row').count(),3);
  if(!await review.getByLabel('新项目名称').count())await pickWorkLink(review,'所属项目','新建项目');
  await review.getByLabel('新项目名称').fill('北岸');
  await pickWorkLink(review,'子项目','新建子项目');
  await review.getByLabel('新子项目名称').fill('开放日');
  await shot('jobs');
  await page.setViewportSize({width:414,height:760});
  await shot('jobs-narrow');
  assert.equal(await review.evaluate(e=>e.scrollWidth>e.clientWidth+1),false);
  await page.setViewportSize({width:1440,height:925});
  await button('确认保存',review).click();
  await button('起草文案').waitFor();
  const updates=page.getByRole('region',{name:'本篇任务'});
  await updates.getByRole('button',{name:/全部任务.*3/}).waitFor();
  assert.equal(await updates.getByRole('article').count(),1);
  await updates.getByText('我跟进',{exact:true}).waitFor();
  assert.equal(await updates.getByText('我负责',{exact:true}).count(),0,'colleague contributions are followed up locally');
  assert.equal((await sent()).length,0);
  await button(/查看工作分工/).click();
  await dialog('分工与日程').getByText(/林青/).first().waitFor();
  await shot('status');
  await page.keyboard.press('Escape');
  await button('起草文案').click();
  await button('采用整篇初稿').waitFor();
  const requests=await sent();
  assert.equal(requests.length,1);
  const timing=(await notes())[0].studio.turns[0].timing;
  assert.ok(timing.acceptedMs>=0&&timing.firstTextMs>=timing.acceptedMs&&timing.receivedMs>=timing.firstTextMs);
  assert.ok(!JSON.stringify(await notes()).includes('session-only-preview'));
  await page.locator('.qds-process summary').first().click();
  await page.getByText(/本轮用时.*受理.*收到首段/).first().waitFor();
  await page.locator('.qds-process summary').first().click();
  assert.equal(requests[0].work.action,'briefing');assert.equal(requests[0].question,prompt);
  assert.match(requests[0].context,/五分钟/);assert.match(requests[0].context,/周然/);
  await shot('copy');
  await button('采用整篇初稿').click();
  await button('确认文案并预览').click();
  const proof=dialog('成品校对');
  const frame=proof.frameLocator('iframe.qd-html-document');
  const p=frame.getByText('版本正在测试，发布日期待定。',{exact:true});
  await p.waitFor();
  await shot('proof');
  await p.evaluate(el=>{
    const r=document.createRange();r.setStart(el.firstChild,0);r.setEnd(el.firstChild,6);
    const s=getSelection();s.removeAllRanges();s.addRange(r);
  });
  await button('标记选段',proof).click();
  await proof.getByLabel('选段注释').fill('请改成联调已经开始');
  await button('加入回复',proof).click();
  await button('1 条批注',proof).click();
  await proof.getByText('请改成联调已经开始',{exact:true}).waitFor();
  await shot('annotations');
  await page.keyboard.press('Escape');
  await button('请 Agent 核对 1 处批注',proof).click();
  await button('应用 1 处修改').waitFor();
  await shot('revision');
  assert.equal((await sent())[1].work.action,'review');
  assert.match((await notes())[0].body,/版本正在测试/);
  await button('应用 1 处修改').click();
  await button('确认文案并预览').click();
  await frame.getByText('联调已经开始，发布日期待定。',{exact:true}).waitFor();
  await button('确认成品并归档').click();
  await button('归档 1').waitFor();
  await shot('finished');
  const file=await page.evaluate(()=>window.copies[0]);
  assert.match(file.text,/联调已经开始/);
  assert.doesNotMatch(file.text,/请改成|五分钟|<script/i);
  assert.match(file.name,/\.html$/);
  const work=(await notes())[0].studio.work;
  assert.equal(work.production.editions[0].tasks.length,3);
  const exported=await page.evaluate(()=>window.projectFiles);
  assert.equal(exported.length,1);
  assert.equal(exported[0].projectId,work.owner.project);
  assert.equal(exported[0].text,file.text);
  assert.equal(exported[0].title+'.'+exported[0].format,file.name);
  assert.equal(work.production.feedback.length,1);
  await button('批注记录').click();
  await dialog('成品批注记录').getByText(/请改成联调已经开始/).waitFor();
  await page.keyboard.press('Escape');
  await button('查看成品').click();
  const archive=dialog('归档成品');
  await archive.frameLocator('iframe.qd-html-document').getByText('联调已经开始，发布日期待定。',{exact:true}).waitFor();
  await button('下载归档文件',archive).waitFor();
  assert.equal(await archive.getByText('标记选段').count(),0);
  await page.keyboard.press('Escape');
  assert.equal((await sent()).length,2);
  await button('继续修改').click();
  await button('需求').click();
  const details=dialog('材料需求');
  await details.getByLabel('最终格式').selectOption('md');
  await button('保存需求',details).click();
  await button('确认文案并预览').click();
  await proof.getByText('Markdown · 成品校对',{exact:true}).waitFor();
  await frame.getByText(/联调已经开始/).waitFor();
  await button('确认成品并归档').click();
  await button('归档 2').waitFor();
  await button('查看成品').click();
  await archive.frameLocator('iframe.qd-html-document').getByText(/联调已经开始/).waitFor();
  await page.keyboard.press('Escape');
  const versions=await page.evaluate(()=>window.copies);
  assert.equal(versions.length,2);
  assert.deepEqual(versions[0],file);
  assert.match(versions[1].name,/-v2\.md$/);
  assert.match(versions[1].text,/联调已经开始/);
  assert.doesNotMatch(versions[1].text,/请改成|五分钟|<html/i);
  assert.equal((await sent()).length,2);
  assert.deepEqual(errors,[]);
  console.log('Managed review, task capture, adopted copy, proof annotations, revision and archive passed');
} catch(error){
  await shot('error');console.error((await page.locator('body').innerText()).slice(-520));throw error;
} finally{await browser.close()}
