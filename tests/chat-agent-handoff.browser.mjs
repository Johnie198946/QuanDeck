import assert from 'node:assert/strict';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {photoWorkNote} from './fixtures/photo-work-note.mjs';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
const key='quandeck.personal-knowledge.v1';
const names={codex:'Codex',workbuddy:'WorkBuddy',hermes:'Hermes',dsh:'DeepSeek Harness',antigravity:'Antigravity',claude:'Claude'};
const profiles=Object.entries(names).map(([tool,displayName])=>({id:tool,agentId:tool,tool,scope:'application',connectionId:'test-'+tool,
  displayName,capabilities:{dispatch:true},projectPath:'/isolated/empty'}));
const note=photoWorkNote(),other=photoWorkNote();
for(const [i,record] of [note,other].entries()){
  const title=i?'另一份笔记':'开放日议程',answer=i?'另一篇内容':'第一节讨论场地。';
  const turn=record.studio.turns[0];
  delete turn.media;
  Object.assign(turn,{question:title,memoryScope:''});
  turn.result={...turn.result,raw:answer,shape:readTravelReceipt({answer}),stats:[{provider:'codex'}],photoPages:undefined};
  Object.assign(record,{title,body:answer,attachments:[]});
}
const out=process.env.QUANDECK_UI_OUTPUT;
await withIsolatedPage({viewport:{width:1440,height:890},locale:'zh-CN',reducedMotion:'reduce'},async page=>{
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(12000);
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await page.addInitScript(({key,profiles,notes})=>{
    if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify({schema:1,notes,decisions:[]}));
    localStorage.setItem('quandeck.configured-agents.v1',JSON.stringify(profiles));
  },{key,profiles,notes:[note,other]});
  const button=name=>page.getByRole('button',{name,exact:true});
  const open=async name=>{
    await button(name).first().click();
    await page.getByRole('tab',{name:'对话',exact:true}).click();
    await page.locator('#work-prompt').waitFor();
  };
  const start=async()=>{
    await button('打开帮你记').first().waitFor({timeout:60000});
    await page.evaluate(async({key,shape})=>{
      const {studioChatHandoff}=await import('/src/data/chat/handoff.ts');
      window.sent=[];
      window.quandeckDesktop={platform:'darwin',readKnowledge:async()=>localStorage.getItem(key),
        compareKnowledge:async(before,after)=>{
          if(localStorage.getItem(key)!==before)return false;
          localStorage.setItem(key,after);return true;
        },onNoteAnswerProgress:()=>()=>{},composeStudio:async input=>{
          const {noteId,revision,requestId,mode,agentConnectionId}=input;
          const studio=JSON.parse(localStorage.getItem(key)).notes.find(n=>n.id===noteId).studio;
          const turn=studio.turns.find(t=>t.id===requestId);
          window.sent.push({input,stored:turn?.agentConnectionId,reset:turn?.agentAutomatic,handoff:studioChatHandoff(studio,turn)});
          if(window.sent.length===1)await new Promise(resolve=>{window.releaseReply=resolve});
          return {noteId,revision,requestId,mode,sourceIds:[noteId+'@'+revision],
            at:new Date().toISOString(),raw:shape.answer,stats:[{provider:agentConnectionId?.split('-')[1]??'codex'}],shape};
        }};
    },{key,shape:readTravelReceipt({answer:'第二节讨论议程。'})});
    await button('打开帮你记').first().click();
  };
  const author=page.locator('.chatHistory .qd-chat-agent.is-author').first();
  const composer=page.locator('.qd-writing .qd-chat-agent:not(.is-author):visible').last();
  const field=page.locator('#work-prompt');
  const option=name=>page.getByRole('menuitemradio',{name});
  try{
    await page.goto(origin);await start();await open(note.title);
    await composer.waitFor();
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.evaluate(()=>{
      window.effects=[];
      document.addEventListener('animationend',e=>window.effects.push(e.animationName));
    });
    // The native picker lives in the browser's shadow tree. Sample visible
    // row geometry so a static menu cannot pass the motion check.
    await composer.evaluate(el=>{
      window.pickerFrames=[];
      el.addEventListener('pointerdown',()=>{
        const sample=()=>{
          if(!el.matches(':open'))return;
          const row=el.options[0].getBoundingClientRect();
          window.pickerFrames.push([row.width,row.height,row.top]);
          if(window.pickerFrames.length<40)requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      },{once:true});
    });
    await composer.click();
    await page.waitForFunction(()=>window.pickerFrames.length>=20);
    const frames=await page.evaluate(()=>window.pickerFrames);
    assert.ok(frames.some(([w,h])=>w<frames.at(-1)[0]-1&&h<frames.at(-1)[1]-1),JSON.stringify(frames));
    const picker=await composer.evaluate(el=>({
      open:el.matches(':open'),value:el.value,weight:getComputedStyle(el).fontWeight,
      icon:el.parentElement.querySelector('img')?.src,
      options:Array.from(el.options,o=>({id:o.value,text:o.textContent,weight:getComputedStyle(o).fontWeight,
        icon:getComputedStyle(o,'::before').backgroundImage,bottom:o.getBoundingClientRect().bottom})),
      top:el.getBoundingClientRect().top,first:el.options[0].getBoundingClientRect().top,
    }));
    assert.ok(picker.open&&picker.first>=0&&picker.options.at(-1).bottom<=picker.top);
    assert.equal(picker.value,'@auto');
    assert.equal(picker.weight,'400');
    assert.ok(picker.options.every(o=>o.weight==='400'&&o.icon!=='none'));
    assert.deepEqual(picker.options.map(o=>[o.id,o.text]),[['@auto','auto'],...Object.entries(names)]);
    assert.equal(picker.options[0].icon,picker.options[1].icon);
    assert.ok(picker.options[0].icon.includes(picker.icon));
    if(out)await page.screenshot({path:out+'/worknote-auto.png'});
    const chooseVisible=async value=>{
      const point=await composer.evaluate((select,id)=>{
        const box=Array.from(select.options).find(o=>o.value===id).getBoundingClientRect();
        return [box.left+box.width/2,box.top+box.height/2];
      },value);
      await page.mouse.click(...point);
      assert.equal(await composer.inputValue(),value);
    };
    await chooseVisible('dsh');
    await page.setViewportSize({width:970,height:780});
    const fits=await composer.evaluate(el=>{
      const bar=el.closest('.composeTools');
      const caption=el.parentElement.querySelector('.qd-agent-caption');
      const label=getComputedStyle(caption);
      return caption.textContent===el.selectedOptions[0].textContent&&caption.getAttribute('aria-hidden')==='true'&&
        bar.scrollWidth<=bar.clientWidth+1&&label.display!=='none'&&label.textOverflow==='ellipsis'&&
        label.fontWeight==='400'&&getComputedStyle(el,'::picker-icon').position==='absolute';
    });
    assert.ok(fits);
    assert.equal(await author.evaluate(el=>getComputedStyle(el).padding),'0px','reply avatar keeps its compact hit area');
    assert.equal(await page.locator('.qd-knowledge-page').evaluate(el=>getComputedStyle(el).padding),'0px','work notes fill the writing area');
    await composer.click();
    await page.waitForFunction(()=>window.pickerFrames.length>=20&&document.querySelector('select.qd-chat-agent:open'));
    await chooseVisible('@auto');
    await page.setViewportSize({width:1440,height:890});
    await field.fill('请接着补充议程');
    await author.press('ArrowDown');
    await option('auto').waitFor();
    assert.equal(await option('auto').getAttribute('aria-checked'),'true');
    assert.equal(await option('Codex').evaluate(node=>getComputedStyle(node).fontWeight),'400');
    await page.keyboard.press('Escape');
    assert(await author.evaluate(el=>document.activeElement===el));
    await author.click();
    if(out)await page.screenshot({path:out+'/choose.png',animations:'disabled'});
    await option('Claude').click();
    assert.match(await composer.getAttribute('aria-label'),/Claude/);
    assert.equal(await field.inputValue(),'请接着补充议程');
    assert.equal(await page.evaluate(()=>window.sent.length),0);
    await field.press('Enter');
    await page.waitForFunction(()=>!!window.releaseReply);
    const sent=await page.evaluate(()=>window.sent[0]);
    assert.equal(sent.input.agentConnectionId,'test-claude');
    assert.equal(sent.stored,'test-claude');
    assert.match(sent.handoff,/第一节讨论场地/);
    assert.doesNotMatch(sent.handoff,/另一篇内容/);
    await composer.click();
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    assert.equal(await composer.inputValue(),'codex');
    await page.waitForFunction(()=>window.effects.includes('qd-agent-selected'));
    await page.evaluate(()=>window.releaseReply());
    await page.getByText('第二节讨论议程。',{exact:false}).first().waitFor();
    assert.match(await composer.getAttribute('aria-label'),/Codex/);
    await field.fill('请再补充第三节');
    await field.press('Enter');
    await page.waitForFunction(()=>window.sent.length===2);
    const second=await page.evaluate(()=>window.sent[1]);
    assert.equal(second.input.agentConnectionId,'test-codex');
    assert.match(second.handoff,/第二节讨论议程/);
    await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)).notes.find(n=>n.title==='开放日议程').studio.turns.at(-1).result,key);
    if(out)await page.screenshot({path:out+'/back.png'});
    await page.reload();await start();await open(note.title);
    assert.match(await composer.getAttribute('aria-label'),/Codex/);
    assert.equal(await page.evaluate(()=>window.sent.length),0);
    assert.equal(await composer.inputValue(),'codex');
    await composer.selectOption('@auto');
    assert.equal(await page.evaluate(()=>window.sent.length),0);
    await field.fill('再核对一次议程');
    await field.press('Enter');
    await page.waitForFunction(()=>!!window.releaseReply);
    const reset=await page.evaluate(()=>window.sent[0]);
    assert.equal(reset.input.agentConnectionId,undefined);
    assert.equal(reset.stored,undefined);
    assert.equal(reset.reset,true);
    assert.match(reset.handoff,/请再补充第三节/);
    assert.doesNotMatch(reset.handoff,/另一篇内容/);
    await page.evaluate(()=>window.releaseReply());
    await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)).notes.find(n=>n.title==='开放日议程').studio.turns.at(-1).result,key);
    await page.reload();await start();await open(note.title);
    assert.equal(await composer.inputValue(),'@auto');
    assert.deepEqual(errors,[]);
    console.log('PASS animated composer, regular weight, auto → manual → auto, persisted reset');
    console.log('PASS reply avatar keyboard and click, draft, switch during generation, A → B → A, bounded handoff, reload');
  }catch(e){
    if(out)await page.screenshot({path:out+'/failed.png'}).catch(()=>{});
    console.log(errors,await page.locator('body').innerText().then(t=>t.slice(-650)),await page.evaluate(()=>window.sent?.map(s=>s.input.question)));
    throw e;
  }
});

// A project reply is persisted against the attempt before crossing the IPC
// boundary. Simulate the two external connections, keeping the real store.
await withIsolatedPage({viewport:{width:1380,height:900},locale:'zh-CN',reducedMotion:'reduce'},async page=>{
  const {openWorkspace}=await import('./fixtures/workspace-ready.mjs');
  page.setDefaultTimeout(15000);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  const button=(name,root=page)=>root.getByRole('button',{name,exact:true});
  const space=page.locator('main.qspace:visible');
  const chat=space.getByRole('region',{name:'项目对话消息'});
  const field=chat.getByRole('textbox',{name:'项目消息'});
  const composer=chat.locator('.qd-chat-agent:not(.is-author)').last();
  const enter=async()=>{
    await openWorkspace(page);
    await button('帮你管').click();await button('打开项目：合成议程').click();
    await space.waitFor();await button('项目对话',space).click();await field.waitFor();
  };
  try{
    await openWorkspace(page,origin);
    await page.evaluate(async profiles=>{
      const {localDataSource:api}=await import('/src/data/repository.ts');
      if(window.quandeckDesktop||(await api.listProjects()).length)throw Error('Requires an isolated test page');
      await api.createProject({name:'合成议程'});
      localStorage.setItem('quandeck.configured-agents.v1',JSON.stringify(profiles));
    },profiles);
    await enter();
    const bridge=()=>page.evaluate(async key=>{
      const {projectChatHandoff}=await import('/src/data/chat/handoff.ts');
      const {analysisNoteId}=await import('/src/data/projectAnalysisIdentity.ts');
      window.sent=[];
      window.quandeckDesktop={
        readKnowledge:async()=>localStorage.getItem(key),
        compareKnowledge:async(before,after)=>{
          if(localStorage.getItem(key)!==before)return false;
          localStorage.setItem(key,after);return true;
        },onProjectChatProgress:()=>()=>{},answerProjectChat:async input=>{
          const messages=JSON.parse(localStorage.getItem(key)).notes.find(n=>n.id===analysisNoteId(input.projectId)).projectAnalysisChat;
          const current=messages.find(t=>t.attempt===input.requestId);
          window.sent.push({input,stored:current?.agentConnectionId,reset:current?.agentAutomatic,handoff:projectChatHandoff(messages,current)});
          return {...input,sourceConnectionId:input.agentConnectionId??'test-codex',sourceSessionId:'synthetic',
            provider:input.agentConnectionId?'claude':'codex',answer:input.agentConnectionId?'新增环节设在下午。':'原方案安排在上午。'};
        }
      };
    },key);
    await bridge();
    assert.equal(await composer.inputValue(),'@auto');
    await field.fill('整理开场环节');await button('发送消息',chat).click();
    await chat.getByText('原方案安排在上午。').first().waitFor();
    await field.fill('继续');
    await chat.locator('.qpc-assistant .qd-chat-agent').first().click();
    await chat.getByRole('menuitemradio',{name:'Claude'}).click();
    assert.equal(await field.inputValue(),'继续');
    assert.match(await composer.getAttribute('aria-label'),/Claude/);
    await field.press('Enter');
    await chat.getByText('新增环节设在下午。').first().waitFor();
    const calls=await page.evaluate(()=>window.sent);
    assert.equal(calls.length,2);assert.equal(calls[0].input.agentConnectionId,undefined);
    assert.equal(calls[1].input.agentConnectionId,'test-claude');
    assert.equal(calls[1].stored,'test-claude');
    assert.match(calls[1].handoff,/整理开场环节.*原方案安排在上午/);
    if(out)await page.screenshot({path:out+'/project.png'});
    // Capture the first recipient, even on a fast machine where a later render
    // could hide a brief switch to the default connection.
    await page.addInitScript(()=>{
      const observer=new MutationObserver(()=>{
        const button=document.querySelector('[aria-label="项目对话消息"] .qd-chat-agent:not(.is-author)');
        if(!button)return;
        window.firstRecipient=button.getAttribute('aria-label');
        observer.disconnect();
      });
      observer.observe(document,{childList:true,subtree:true});
    });
    await enter();
    assert.match(await composer.getAttribute('aria-label'),/Claude/);
    assert.match(await page.evaluate(()=>window.firstRecipient),/Claude/);
    await bridge();
    await composer.selectOption('@auto');
    assert.equal(await page.evaluate(()=>window.sent.length),0);
    await field.fill('接着核对开场');
    await field.press('Enter');
    await chat.getByText('原方案安排在上午。').nth(1).waitFor();
    const reset=await page.evaluate(()=>window.sent[0]);
    assert.equal(reset.input.agentConnectionId,undefined);
    assert.equal(reset.stored,undefined);
    assert.equal(reset.reset,true);
    assert.match(reset.handoff,/新增环节设在下午/);
    await enter();
    assert.equal(await composer.inputValue(),'@auto');
    assert.deepEqual(errors,[]);
    console.log('PASS project conversation, saved override, generic continuation, original author and reopened recipient');
  }catch(e){
    if(out)await page.screenshot({path:out+'/project-error.png'}).catch(()=>{});
    console.log(errors,await page.locator('body').innerText().then(t=>t.slice(-540)));
    throw e;
  }
});
