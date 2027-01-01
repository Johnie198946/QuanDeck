// Real note editor and task receipts. Only the Agent transport is synthetic.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';

const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
const key='quandeck.personal-knowledge.v1',title='春季开放日 · 现场手册';
const out=process.env.QUANDECK_UI_OUTPUT||'output/note-task-stream';
const jobs=[
  ['核对展厅动线','南厅的进出口分开，适合分组入场。北侧留出一条通道，供中途离场的观众通行。'],
  ['整理讲解提纲','开场先带大家看两件成品，再到工作台演示制作。每组体验约 20 分钟，最后留 5 分钟提问。'],
  ['制作来宾指引','把签到处和寄存处标在同一张图上。\n\n[会场平面图](./map.svg)'],
  ['确认志愿者排班','入口和展厅各安排两人，下午两点换班。'],
  ['核对展厅动线','西区的无障碍入口在一楼，沿廊道可直接到达休息区。'],
  ['整理现场反馈表','记录参观时长、最喜欢的展品和需要改进的环节。'],
];
await mkdir(out,{recursive:true});
await withIsolatedPage({viewport:{width:1440,height:920},locale:'zh-CN',reducedMotion:'no-preference',serviceWorkers:'block'},async page=>{
  await page.route('**/*',r=>new URL(r.request().url()).origin===url?r.continue():r.abort());
  page.setDefaultTimeout(14000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  const button=(name,root=page)=>root.getByRole('button',{name,exact:typeof name==='string'});
  const trigger=button('本篇任务 · '+jobs.length);
  const menu=page.getByRole('dialog',{name:'任务与结果'});
  const choices=menu.locator('.qd-task-chip');
  const preview=menu.getByRole('article');
  const field=page.getByRole('textbox',{name:'向 Agent 提问'});
  const chat=page.getByRole('tabpanel',{name:'对话'});
  const reader=page.getByRole('dialog',{name:'阅读任务回复'});
  const read=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0],key);
  const rect=()=>chat.evaluate(el=>[el.offsetTop,el.clientHeight,el.scrollTop,el.scrollHeight]);
  const shot=name=>page.screenshot({path:join(out,name+'.png'),animations:'disabled'});
  const frames=()=>page.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok()))));
  try{
    await page.goto(url);
    await button('帮你记').first().waitFor({timeout:60000});
    await page.evaluate(async({title,key,jobs})=>{
      const {localDataSource:api}=await import('/src/data/repository.ts');
      const {noteSelectionTaskKey}=await import('/src/data/noteTaskSource.ts');
      const {makeSelection}=await import('/src/data/knowledgeNotes.ts');
      const at=m=>new Date(Date.now()-60000*m).toISOString();
      const noteId='workshop';
      const body='## 现场安排\n\n上午十点开馆。每批 20 人，由志愿者带队前往南厅。\n\n## 开馆前核对\n\n'+
        jobs.map(([task],i)=>(i+1)+'. '+task+(i===4?'（西区）':'')).join('\n\n')+
        '\n\n## 分组登记\n\n'+Array.from({length:20},(_,i)=>'第 '+(i+1)+' 组，确认带队人与物料。').join('\n\n');
      const {projectId}=await api.createProject({name:'开放日筹备'});
      const west=await api.createProject({name:'西区展厅'});
      const note={id:noteId,title,body,revision:1,createdAt:at(120),updatedAt:at(5),attachments:[],history:[],expansions:[],
        studio:{kind:'note',manual:true,fromExisting:true,seed:title,work:{owner:{project:projectId},refs:[]},turns:[],clips:[],favorites:[]}};
      localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[note]}));
      window.sessionStorage.setItem('fixtureProject',projectId);
      for(const [i,[task,reply]] of jobs.entries()){
        const project=i===4?west.projectId:projectId;
        const start=body.indexOf((i+1)+'. '+task)+3;
        const source={noteId,lineIndex:body.slice(0,start).split('\n').length-1,selection:makeSelection(body,start,start+task.length)};
        const {taskId}=await api.createTaskWithAttachments(task,[],project,{title:task,key:noteSelectionTaskKey(source,task),noteSource:source});
        api.mutateRuntimeProject(project,p=>{
          const current=p.tasks[taskId],sid='session-'+i,id='answer-'+i;
          current.createdAt=current.inputs[0].at=at(50+i);
          current.sessionIds=[sid];
          current.manualClosure={manual:'complete',at:at(3+i)};
          const rounds=[{id,reply,at:at(10+i)}];
          if(i===1)rounds.unshift({id:'early',reply:'初稿安排在入口集合，讲解五分钟。',at:at(30)});
          p.sessions[sid]={id:sid,taskId,agentId:'codex',origin:'dispatch',title:task,tokens:null,step:null,subAgents:[],
            status:'cancelled',startedAt:at(40+i),lastActivity:at(10+i),dispatchPhase:'acknowledged',
            rounds,runtime:{runId:'run-'+i,relay:true,purpose:'execution',projectId:project,taskId,
              publicReplyIds:rounds.map(r=>r.id),stoppedConfirmed:true,taskInputIds:[current.inputs[0].id]}};
        });
      }
    },{key,title,jobs});
    await page.reload();
    await button('帮你记').first().click();
    await button(title).first().click();
    await page.getByRole('tab',{name:'对话',exact:true}).click();
    await trigger.waitFor();
    await field.waitFor();
    await page.evaluate(({key,shape})=>{
      if(window.quandeckDesktop)throw Error('Expected an isolated test profile');
      window.calls=0;
      window.quandeckDesktop={
        readKnowledge:async()=>localStorage.getItem(key),
        compareKnowledge:async(before,after)=>{
          if(localStorage.getItem(key)!==before)return false;
          localStorage.setItem(key,after);return true;
        },
        prepareAssistant:async()=>{},
        onNoteAnswerProgress:cb=>{window.tick=cb;return ()=>{window.tick=undefined}},
        composeStudio:async({requestId,noteId,mode,revision})=>{
          ++window.calls;
          window.report=text=>window.tick({noteId,requestId,studio:{stage:'searching',source:'output',text}});
          const answer=await new Promise(resolve=>{window.finish=resolve});
          return {noteId,revision,requestId,mode,at:new Date().toISOString(),sourceIds:[noteId+'@'+revision],stats:[],
            shape:{...shape,answer},raw:answer,work:{answer,blocks:[],used:[],updates:[],links:[]}};
        },
      };
    },{key,shape:readTravelReceipt({answer:'现场安排'})});
    await field.fill('帮我检查参观流程，哪些环节还要提前确认？');
    await field.press('Enter');
    await page.waitForFunction(()=>!!window.report);
    const intro='建议先确认三件事。\n\n第一，核对每批入场人数。入口留一位志愿者负责签到，另一位带队。\n\n第二，给换场留出五分钟。下一组在前厅等候，等上一组从侧门离开。\n\n第三，西区展厅的无障碍路线需要提前走一遍，确认转角和门槛处可以通行。';
    const stream=async text=>{
      await page.evaluate(text=>window.report(text),text);
      await chat.locator('.qd-live-message').filter({hasText:text.slice(-9)}).waitFor();
      await frames();
    };
    await stream(intro);
    const draft='把这三个环节加到明早的检查清单。';
    await field.fill(draft);
    assert.equal(await page.locator('.qd-chat-task,.qnr-results,.noteReading,.readingButton,.readingDetails,.workDuringReply').count(),0);
    assert.equal(await page.locator('.qd-task-trigger').count(),1);
    await shot('01-chat');
    await page.evaluate(()=>{
      window.taskMotion=[];
      document.addEventListener('animationstart',e=>{
        if(e.animationName.startsWith('qd-task'))window.taskMotion.push(e.animationName);
      });
    });
    const before=await rect();
    const unread=(await read()).readReceiptIds??[];
    await trigger.click();
    await menu.waitFor();
    assert.equal(await choices.count(),jobs.length);
    assert.equal(await menu.locator('.qd-task-chip small:not(.qd-task-scope)').innerText(),'1');
    assert.deepEqual(await choices.locator('.qd-task-scope').allTextContents(),['开放日筹备','西区展厅']);
    await choices.filter({hasText:'整理讲解提纲'}).hover();
    await preview.getByText(jobs[1][1]).waitFor();
    await shot('02-preview');
    const animation=await page.evaluate(()=>window.taskMotion);
    assert.ok(animation.includes('qd-tasks-in')&&animation.includes('qd-task-in'),JSON.stringify(animation));
    await choices.filter({hasText:jobs[4][0]}).last().hover();
    await preview.getByText(jobs[4][1]).waitFor();
    await preview.getByText('西区展厅').waitFor();
    assert.deepEqual((await read()).readReceiptIds??[],unread);
    assert.deepEqual(await rect(),before);
    const more=Array.from({length:48},(_,i)=>'第 '+(i+1)+' 组从南厅出发，确认讲解员与物料就绪。').join('\n\n');
    const text=intro+'\n\n'+more+'\n\n第一轮核对已经结束。';
    await stream(text);
    const following=await rect();
    assert.ok(following[2]>180&&following[3]-following[1]-following[2]<3,JSON.stringify(following));
    await preview.getByText(jobs[4][1]).waitFor();
    assert.equal(await field.inputValue(),draft);
    await field.click();
    await menu.waitFor({state:'hidden'});
    await chat.evaluate(el=>el.scrollTop=42);
    const latest=button('回到最新');
    await latest.waitFor();
    const paused=await rect();
    await trigger.click();
    await choices.first().focus();
    await page.keyboard.press('End');
    await preview.getByText(jobs.at(-1)[1]).waitFor();
    const final=text+'\n\n开馆前请再核对一次当班人员。';
    await stream(final);
    assert.equal((await rect())[2],paused[2]);
    await page.keyboard.press('Escape');
    assert.ok(await trigger.evaluate(el=>el===document.activeElement));
    const paper=page.locator('.paperArea .pageScroll');
    const top=await paper.evaluate(el=>el.scrollTop=240);
    assert.equal(await paper.evaluate(el=>el.scrollTop),top);
    const chosen=choices.filter({hasText:'整理讲解提纲'});
    await trigger.click();
    await chosen.click();
    await reader.getByText(jobs[1][1],{exact:true}).waitFor();
    await stream(final+'\n\n已确认无障碍通道可以使用。');
    await page.keyboard.press('Escape');
    await reader.waitFor({state:'detached'});
    await frames();
    assert.equal((await rect())[2],paused[2]);
    assert.equal(await field.inputValue(),draft);
    assert.equal(await paper.evaluate(el=>el.scrollTop),top);
    await latest.click();
    await latest.waitFor({state:'hidden'});
    await page.evaluate(t=>window.finish(t),intro);
    await chat.locator('.workLive').waitFor({state:'detached'});
    await chat.getByText(/第三，西区展厅/).waitFor();
    assert.equal(await field.inputValue(),draft);
    await shot('03-finished');
    await trigger.click();
    await chosen.click();
    await reader.getByText(jobs[1][1],{exact:true}).waitFor();
    await shot('04-reader');
    await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes[0].readReceiptIds?.length,key);
    assert.equal((await read()).readReceiptIds.length,unread.length+1);
    const versions=reader.getByRole('combobox',{name:'选择历史回复'});
    await versions.selectOption({index:1});
    await reader.getByText('初稿安排在入口集合，讲解五分钟。',{exact:true}).waitFor();
    await versions.selectOption({index:0});
    await reader.getByText(jobs[1][1],{exact:true}).waitFor();
    await page.keyboard.press('Escape');
    await reader.waitFor({state:'detached'});
    await page.waitForFunction(()=>document.activeElement?.classList.contains('qd-task-trigger'));
    assert.equal(await field.inputValue(),draft);
    assert.equal(await paper.evaluate(el=>el.scrollTop),top);
    await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes[0].readReceiptIds?.length===2,key);
    assert.equal((await read()).readReceiptIds.length,unread.length+2);
    await page.emulateMedia({reducedMotion:'reduce'});
    for(const width of [1180,860,800,690,390,320]){
      await page.setViewportSize({width,height:740});
      await frames();
      await trigger.click();
      await menu.waitFor();
      await frames();
      const bounds=await menu.boundingBox();
      assert.ok(bounds.x>=0&&bounds.x+bounds.width<=width&&bounds.y+bounds.height<=740,width+'px '+JSON.stringify(bounds));
      assert.ok(await menu.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      assert.ok(await menu.evaluate(el=>!el.getAnimations({subtree:true}).some(a=>a.animationName?.startsWith('qd-task'))));
      assert.equal(await chosen.locator('[aria-label="有新回复"]').count(),0);
      assert.equal(await choices.locator('[aria-label="有新回复"]').count(),jobs.length-unread.length-1);
      if(width===390)await shot('05-mobile');
      await page.keyboard.press('Escape');
    }
    // A new result can arrive while an older version is open. Keep the reader
    // on the requested version, and leave the update unread until explicitly chosen.
    await page.setViewportSize({width:1440,height:920});
    await trigger.click();
    await chosen.click();
    await reader.getByText(jobs[1][1],{exact:true}).waitFor();
    await page.evaluate(async()=>{
      const {localDataSource:api}=await import('/src/data/repository.ts');
      api.mutateRuntimeProject(sessionStorage.getItem('fixtureProject'),p=>{
        const session=p.sessions['session-1'];
        session.rounds.push({id:'late',reply:'加一段疏散说明。',at:new Date().toISOString()});
        session.runtime.publicReplyIds.push('late');
      });
    });
    await reader.getByRole('button',{name:'回到最新'}).waitFor();
    assert.ok(await reader.getByText(jobs[1][1],{exact:true}).isVisible());
    assert.equal((await read()).readReceiptIds.length,unread.length+2);
    await reader.getByRole('button',{name:'回到最新'}).click();
    await reader.getByText('加一段疏散说明。',{exact:true}).waitFor();
    await page.keyboard.press('Escape');
    await reader.waitFor({state:'detached'});
    await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes[0].readReceiptIds?.length===3,key);
    assert.equal(await page.evaluate(()=>window.calls),1);
    assert.deepEqual(errors,[]);
    console.log('PASS one task menu, duplicate titles, hover, attachment, stream follow, paused chat and paper, draft, keyboard, per-receipt read, late arrival and 320–1440px layouts.');
  }catch(error){
    await shot('failure');
    console.error(errors,(await page.locator('body').innerText()).slice(-720));
    throw error;
  }
});
