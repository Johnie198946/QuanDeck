import assert from 'node:assert/strict';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';
import {pickWorkLink} from './fixtures/pick-work-link.mjs';

import {withIsolatedContexts} from './fixtures/isolated-chromium.mjs';
await withIsolatedContexts(async newContext=>{
  const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
  const context=await newContext({viewport:{width:1440,height:925},locale:'zh-CN',timezoneId:'Asia/Shanghai',reducedMotion:'reduce'});
  const page=await context.newPage();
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
  // Count only the always-visible controls, never task rows, document content or open menus.
  async function checkControls(limit){
    const host=page.locator('.qd-writing.app');
    assert.equal(await host.locator('.projectName:visible').count(),1);
    const tabs=host.getByRole('tablist',{name:'文档视图'});
    assert.deepEqual((await tabs.getByRole('tab').allTextContents()).map(s=>s.trim()),['正文','来源','成品']);
    const header=host.locator(':scope>.work>.top');
    assert.doesNotMatch(await header.innerText(),/任务与日程|已存本机|成稿预览/);
    // Follow, assignment and the single combined task/result button each get a separate check.
    assert.ok(await header.locator('button.qf-badge:visible').count()<=1);
    assert.equal(await header.locator('button.qnc-arrange:visible').count(),1);
    assert.equal(await header.locator('button.qd-task-trigger:visible').count(),1);
    assert.equal(await header.locator('.qnr-results').count(),0);
    // The formatting menu belongs only to the body toolbar, never the task header.
    const body=await tabs.getByRole('tab',{name:'正文',exact:true,selected:true}).count();
    assert.equal(await host.locator('.paperArea>.bar').getByRole('button',{name:'整理格式',exact:true}).count(),body);
    const count=await host.locator(':scope>.work>.top button:visible:not(.qf-badge,.qnc-arrange,.qd-task-trigger), .paperArea>.bar button:visible:not([role=tab],[aria-label="整理格式"])').count();
    assert.ok(count<=limit,'unexpected extra action in the writing header: '+count);
    assert.equal(await button('整理成',host).count(),0);
  }
  async function checkNoteMenus(){
    const info=page.getByLabel('起草前的分工');
    await info.getByText('林青 · 研发案例',{exact:true}).waitFor();
    assert.equal(await info.locator('li').count(),3);
    const item=button(/林青 · 研发案例/,info);
    assert.match(await item.innerText(),/我跟进/);
    assert.equal(await item.evaluate(b=>getComputedStyle(b).display),'grid');
    await item.press('Enter');
    const drawer=page.locator('dialog.qps-task-drawer');
    await drawer.getByText(/林青 · 研发案例/).first().waitFor();
    await shot('open-original');
    await page.keyboard.press('Escape');
    await drawer.waitFor({state:'hidden'});
    await checkControls(12);
    const body=page.getByLabel('正文段落 1',{exact:true});
    await body.press('/');
    const insert=button('插入 · 添加组件');
    const menu=dialog('插入 · 添加组件');
    await button('一句话成卡',menu).waitFor();
    await page.keyboard.press('End');
    assert.ok(await button('画流程图',menu).evaluate(el=>el===document.activeElement));
    await page.keyboard.press('Escape');
    assert.ok(await insert.evaluate(el=>el===document.activeElement));
    await body.press('Alt+F10');
    const toolbar=page.getByRole('toolbar',{name:'正文排版与选段操作'});
    await toolbar.locator('button:focus').waitFor();
    await page.keyboard.press('Escape');
    await button('更多操作').click();
    const more=dialog('笔记操作');
    for(const name of ['整理成','版本记录'])await button(name,more).waitFor();
    assert.equal(await button('检查影响',more).count(),0);
    await button('版本记录',more).click();
    await dialog('版本记录').waitFor();
    await page.keyboard.press('Escape');
    await button('材料进度 · 准备材料').click();
    const stage=dialog('材料进度 · 准备材料');
    assert.match(await stage.innerText(),/用五分钟讲完/);
    await page.keyboard.press('Escape');
    assert.equal(await body.innerText(),'');
  }
  async function checkWritingWidths(){
    for(const width of [1180,1080,1040,1010,981,940,910,860,821,801,768,500,390,360,320]){
      await page.setViewportSize({width,height:730});
      const header=page.locator('.qd-writing.app>.work>.top');
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      const issues=await header.evaluate(el=>[el,document.querySelector('.paperArea>.bar')].flatMap(row=>{
        if(!row||!row.offsetWidth)return ['missing'];
        const b=row.getBoundingClientRect();
        return [...row.querySelectorAll('button')].filter(x=>x.offsetWidth).filter(x=>{
          const r=x.getBoundingClientRect();
          return r.x<0||r.right>innerWidth+1||r.top<b.top-1||r.bottom>b.bottom+1||
            !x.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
        }).map(x=>x.getAttribute('aria-label')||x.textContent);
      }));
      assert.deepEqual(issues,[],width+'px header');
      if(width<=390){
        const firstRow=await header.evaluate(el=>[...el.querySelectorAll('button')].filter(button=>
          button.offsetWidth&&!button.closest('.qd-production')).map(button=>button.getBoundingClientRect().top));
        assert.ok(Math.max(...firstRow)-Math.min(...firstRow)<8,width+'px tools must not create an extra row');
      }
      if(width===320||width===801){
        assert.doesNotMatch(await header.innerText(),/任务与日程|已存本机|成稿预览/);
        for(const name of ['材料进度 · 修改文案','插入 · 添加组件']){
          await button(name).click();
          const panel=dialog(name);
          await panel.waitFor();
          const box=await panel.boundingBox();
          assert.ok(box.x>=0&&box.x+box.width<=width+1&&box.y+box.height<=730);
          await page.keyboard.press('Escape');
          await panel.waitFor({state:'hidden'});
        }
      }
    }
    await page.setViewportSize({width:1440,height:925});
  }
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
          window.report=update=>window.tick?.({noteId,requestId,studio:{stage:'searching',...update}});
          if(work.action==='briefing')await new Promise(resolve=>{window.finishDraft=resolve});
          if(review)await new Promise(resolve=>{window.finishEdit=resolve});
          window.report({text:'开场建议'});
          const links=review?[]:[
            {title:'测试进度',url:'https://project.example.org/status',detail:'本周开始试运行。',checkedAt:new Date().toISOString()},
            {title:'设计日程',url:'https://design.example.org/calendar',detail:'日期尚待确认。'},
          ];
          const result={title:shape.title,answer:review?'已给出一项局部修订。':'建议先说明当前进展。',links,updates:[],used:[],
            blocks:review?[]:[{id:crypto.randomUUID(),type:'h',text:'开放准备'},{id:crypto.randomUUID(),type:'p',text:'版本正在测试，发布日期待定。'}],
            ...review&&{changes:[{index:1,text:'联调已经开始',explanation:'说明可验证的阶段。'}]}};
          return {noteId,revision,requestId,mode,at:new Date().toISOString(),shape,work:result,raw:'test',
            sourceIds:[noteId+'@'+revision],stats:[{provider:'test'}]};
        }
      };
    },{key,base:readTravelReceipt({title:'北岸开放计划',answer:'已整理'})});
  };
  const prompt='我明天要向领导汇报北岸计划，我负责整体进展，林青负责研发案例，周然负责最新设计。请帮我写一个汇报的 HTML。';
  try {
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
    await button('本篇任务 · 3').click();
    const updates=page.getByRole('region',{name:'本篇任务'});
    assert.equal(await updates.locator('.qd-task-chip').count(),3);
    assert.equal(await updates.getByRole('article').count(),1);
    await updates.getByText('我跟进',{exact:true}).waitFor();
    assert.equal(await updates.getByText('我负责',{exact:true}).count(),0,'colleague contributions are followed up locally');
    assert.equal((await sent()).length,0);
    await button('更多操作').click();
    await button('查看分工',dialog('笔记操作')).click();
    await dialog('分工与日程').getByText(/林青/).first().waitFor();
    await shot('status');
    await page.keyboard.press('Escape');
    await checkNoteMenus();
    const before=(await notes())[0];
    assert.equal(before.body,'');assert.equal((await sent()).length,0);
    await button('起草文案').click();
    await page.getByText('已受理，等待回复',{exact:true}).first().waitFor();
    assert.equal(await page.locator('.workLive .workDuringReply,.chatHistory .qd-chat-tasks').count(),0);
    await page.evaluate(()=>window.report({source:'reconnecting'}));
    await page.getByText(/正在重连/).first().waitFor();
    await page.evaluate(()=>window.report({source:'responding'}));
    await page.getByText(/等待首段/).first().waitFor();
    await page.evaluate(()=>window.report({source:'output',excerpt:{kind:'draft',text:'只在处理中预读'}}));
    await page.getByText('只在处理中预读',{exact:true}).waitFor();
    assert.equal((await notes())[0].studio.work.pending,undefined);
    assert.equal(await button('采用整篇初稿').count(),0);
    await shot('waiting');
    await button('更多操作').click();
    await button('查看分工',dialog('笔记操作')).click();
    const panel=dialog('分工与日程');
    assert.equal(await button('起草本节',panel).first().isDisabled(),true);
    await button('补充进展',panel).first().click();
    const progress=dialog('写进展');
    await progress.getByLabel('进展内容').fill('新增核对要求，现场动线待补。');
    await button('追加到任务',progress).click();
    await progress.waitFor({state:'hidden'});
    assert.equal((await notes())[0].body,before.body);
    assert.equal((await notes())[0].revision,before.revision);
    assert.equal(await page.locator('.workLive').getByText(/补进展|项待跟进/).count(),0);
    await button(/分工或材料有更新.*查看变化/).focus();
    await page.keyboard.press('Enter');
    await panel.getByText(/最新进展.*现场动线待补/).first().waitFor();
    assert.equal(await panel.getByText('发送后有更新',{exact:true}).count(),1);
    await panel.locator('.qd-tracking-task').filter({hasText:'整体进展'}).getByText('发送后有更新').waitFor();
    await page.keyboard.press('Escape');
    await button('首页',page.getByRole('navigation',{name:'主导航'})).click();
    const inbox=page.getByRole('navigation',{name:'继续处理笔记'});
    await button(/预读回复/,inbox).waitFor();
    await shot('away');
    await page.evaluate(()=>window.report({source:'retrying'}));
    await button(/正在重试/,inbox).waitFor();
    await page.evaluate(()=>window.report({source:'https'}));
    await button(/等待回复/,inbox).waitFor();
    await page.evaluate(()=>window.finishDraft());
    await button(/查看回复/,inbox).focus();
    await shot('ready');
    await page.keyboard.press('Enter');
    await button('采用整篇初稿').waitFor();
    await button(/分工或材料有更新.*查看变化/).waitFor();
    const requests=await sent();
    assert.equal(requests.length,1);
    const timing=(await notes())[0].studio.turns[0].timing;
    assert.ok(timing.acceptedMs>=0&&timing.firstTextMs>=timing.acceptedMs&&timing.receivedMs>=timing.firstTextMs);
    assert.equal(timing.retries,2);
    assert.ok(timing.firstRetryMs>=timing.acceptedMs&&timing.httpsMs>=timing.firstRetryMs);
    assert.ok(timing.acceptedMs<=timing.firstActivityMs&&timing.firstActivityMs<=timing.firstOutputMs&&timing.firstOutputMs<=timing.firstTextMs);
    assert.doesNotMatch(JSON.stringify(await notes()),/session-only-preview|只在处理中预读/);
    await page.locator('.qds-process summary').first().click();
    await page.getByText(/本轮用时.*受理.*收到首段/).first().waitFor();
    await page.locator('.qds-process summary').first().click();
    assert.equal(requests[0].work.action,'briefing');assert.equal(requests[0].question,prompt);
    assert.match(requests[0].context,/五分钟/);assert.match(requests[0].context,/周然/);
    assert.equal(await button('查看建议').count(),0,'the suggestion is already in view');
    await button('材料进度 · 核对建议').click();
    await button('定位建议').click();
    await button(/2 个来源/).click();
    const sources=dialog('资料出处');
    const sourcePage=sources.locator('.qd-source-page');
    await sourcePage.getByText('本周开始试运行。',{exact:true}).waitFor();
    await button('下一条来源',sources).click();
    await sourcePage.getByText('日期尚待确认。',{exact:true}).waitFor();
    await sourcePage.getByText('Agent 提供',{exact:true}).waitFor();
    await shot('sources');
    await page.keyboard.press('Escape');
    await shot('copy');
    await button('采用整篇初稿').click();
    await button('确认文案并预览').waitFor();
    assert.equal(await page.getByLabel('起草前的分工').count(),0);
    await checkControls(15);
    await checkWritingWidths();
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
    await page.mouse.move(10,10);
    await proof.getByText('请改成联调已经开始',{exact:true}).waitFor();
    await shot('annotations');
    await page.keyboard.press('Escape');
    await button('请 Agent 核对 1 处批注',proof).click();
    // The answer can arrive while a task-only progress dialog owns focus.
    await button('更多操作').click();
    await button('查看分工',dialog('笔记操作')).click();
    await button('补充进展',panel.locator('.qd-tracking-task').filter({hasText:'林青'})).click();
    await progress.getByLabel('进展内容').fill('演示设备的数量还在核对。');
    const waitingForEdit=(await notes())[0];
    await page.evaluate(()=>window.finishEdit());
    await page.waitForFunction(k=>!!JSON.parse(localStorage.getItem(k)).notes[0].studio.work.pending,key);
    assert.equal(await progress.getByLabel('进展内容').inputValue(),'演示设备的数量还在核对。');
    await button('追加到任务',progress).click();
    await progress.waitFor({state:'hidden'});
    const returned=(await notes())[0];
    assert.equal(returned.revision,waitingForEdit.revision);
    assert.equal(returned.body,waitingForEdit.body);
    await button('查看新回复').click();
    await button('应用 1 处修改').waitFor();
    const revision=page.getByRole('region',{name:'修改建议'});
    assert.equal(await revision.locator('del,ins,.qd-rewrite-copy').count(),0);
    const draft=revision.getByLabel('标记 1 的修订');
    assert.equal(await draft.inputValue(),'联调已经开始');
    await draft.fill('已经开始联调');
    assert.equal(await draft.inputValue(),'已经开始联调');
    await draft.fill('联调已经开始');
    await button('更多操作').click();
    await button('查看分工',dialog('笔记操作')).click();
    await panel.locator('.qd-tracking-task').filter({hasText:'林青'}).getByText(/演示设备的数量/).waitFor();
    await page.keyboard.press('Escape');
    await shot('revision');
    assert.equal((await sent())[1].work.action,'review');
    assert.match((await notes())[0].body,/版本正在测试/);
    await button('应用 1 处修改').click();
    await button('确认文案并预览').click();
    await frame.getByText('联调已经开始，发布日期待定。',{exact:true}).waitFor();
    await button('确认成品并归档').click();
    const finished=button('材料进度 · 已归档');
    await finished.waitFor();
    await checkControls(14);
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
    await finished.click();
    await button('归档 1').waitFor();
    await shot('history-menu');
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
    await finished.click();
    await button('继续修改').click();
    await button('材料进度 · 修改文案').click();
    await button('修改需求').click();
    const details=dialog('材料需求');
    await details.getByLabel('最终格式').selectOption('md');
    await button('保存需求',details).click();
    await button('确认文案并预览').click();
    await proof.getByText('Markdown · 成品校对',{exact:true}).waitFor();
    await frame.getByText(/联调已经开始/).waitFor();
    await button('确认成品并归档').click();
    await finished.click();
    await button('归档 2').waitFor();
    await page.keyboard.press('Escape');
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
    await button('首页',page.getByRole('navigation',{name:'主导航'})).click();
    await input.waitFor();
    assert.equal(await inbox.count(),0);
    assert.deepEqual(errors,[]);
    console.log('Managed review, task capture, adopted copy, proof annotations, revision and archive passed');
  } catch(error){
    await shot('error');console.error((await page.locator('body').innerText()).slice(-520));throw error;
  }
});
