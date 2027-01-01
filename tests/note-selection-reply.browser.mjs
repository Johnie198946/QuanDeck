import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {openProjectReading} from './fixtures/open-project-reading.mjs';

export async function verifySelectionReply(page, origin) {
  page.setDefaultTimeout(12000);
  const storageKey = 'quandeck.personal-knowledge.v1';
  const noteTitle = '选词回答状态验收';
  const quote = '哪条路适合步行？';
  const question = '从南出口出发要怎么走？参见 https://example.org/route';
  const streamed = '先走到南出口。';
  const answer = '先走到**南出口**，沿人行道向东，在第二个路口转弯。';
  const editor = page.getByRole('textbox', {name:'笔记正文'});

  async function reopen() {
    await page.reload();
    await page.getByRole('button', {name:'帮你记', exact:true}).click();
    await openProjectReading(page,noteTitle);
    await editor.waitFor();
  }

  await page.goto(origin);
  await page.getByRole('button', {name:'帮你记', exact:true}).waitFor();
  await page.evaluate(async ({storageKey,noteTitle,quote}) => {
    const {localDataSource}=await import('/src/data/repository.ts');
    const {projectId}=await localDataSource.createProject({name:'选段问答测试'});
    const at = new Date().toISOString();
    const note = {specProjectId:projectId,id:'selection-reply',title:noteTitle,body:'京都车站\n\n**'+quote+'**\n\n行前核对。',
      createdAt:at,updatedAt:at,revision:1,attachments:[],history:[],expansions:[]};
    localStorage.setItem(storageKey,JSON.stringify({schema:1,decisions:[],notes:[note]}));
  },{storageKey,noteTitle,quote});
  await reopen();
  const details = page.getByRole('dialog',{name:'笔记日历'});
  const columns = () => page.locator('.qr-reading-layout').evaluate(layout =>
    [...layout.querySelectorAll('.qr-reading-main,.qr-note-context')].map(node => {
      const {x,width} = node.getBoundingClientRect();
      return {x,width};
    }));
  for (const width of [1440, 720]) {
    await page.setViewportSize({width,height:900});
    await details.waitFor({state:'hidden'});
    await page.waitForFunction(()=>{
      const workspace=document.querySelector('.qr-editor-workspace');
      const columns=workspace?.querySelector('.qr-editor-columns');
      if(!workspace || !columns) return false;
      const available=workspace.clientWidth-(parseFloat(getComputedStyle(columns).columnGap)||0);
      const min=Math.min(235,Math.round(available*.43));
      const max=Math.max(min,Math.min(Math.round(available*.72),available-260));
      return workspace.style.getPropertyValue('--qr-context-width')===Math.round(Math.max(min,Math.min(max,available*.5)))+'px';
    });
    const before = await columns();
    await page.getByRole('button',{name:'查看日历',exact:true}).click();
    await details.waitFor();
    assert.deepEqual(await columns(),before,'details must overlay without changing the workspace columns');
    await page.keyboard.press('Escape');
    await details.waitFor({state:'hidden'});
    assert.deepEqual(await columns(),before);
  }
  await page.setViewportSize({width:1440,height:900});
  await page.evaluate(storageKey => {
    const fixture = window.selectionReply = {requests:[],writeAttempts:0};
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{
      writeText:async text => {fixture.copiedText=text;}
    }});
    window.quandeckDesktop = {
      platform:'darwin',
      readKnowledge:async () => localStorage.getItem(storageKey),
      compareKnowledge:async (before,after) => {
        if (JSON.parse(after).notes.find(item=>item.id==='selection-reply').expansions.length && ++fixture.writeAttempts===1) {
          fixture.initialDuration=JSON.parse(after).notes.find(item=>item.id==='selection-reply').expansions[0].generationDurationMs;
          await new Promise(resolve => {fixture.releaseFailedSave=resolve;});
          throw Error('写盘暂不可用');
        }
        if (before!==localStorage.getItem(storageKey)) return false;
        localStorage.setItem(storageKey,after);
        return true;
      },
      onNoteAnswerProgress:listener => {
        fixture.emitProgress = (stage,text) => {
          const {requestId,noteId} = fixture.requests.at(-1);
          listener({requestId,noteId,stage,text});
        };
        return () => {delete fixture.emitProgress;};
      },
      expandKnowledge:input => {
        fixture.requests.push(input);
        return new Promise(resolve => {fixture.answer=text => resolve({answer:text,sourceIds:[input.noteId],discussionProjectId:input.discussionProjectId,
          discussionProjectName:'选段问答测试',agentConnectionId:'reply-test'});});
      }
    };
  },storageKey);

  await editor.evaluate(node => {
    node.focus();
    const range = new Range();
    range.selectNodeContents(node.querySelector('strong'));
    const selection = getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  });
  await page.getByRole('button', {name:'就这段提问',exact:true}).click();
  const composer = page.getByRole('region',{name:'就这段提问'});
  await composer.getByRole('textbox',{name:'补充问题'}).fill(question);
  await composer.getByRole('button',{name:'发送问题'}).click();
  const chat = page.getByRole('tabpanel',{name:'工作',exact:true});
  await chat.getByRole('status').filter({hasText:'等待回答'}).waitFor();
  const request = await page.evaluate(() => window.selectionReply.requests[0]);
  assert.equal(request.selection.quote,quote);
  assert.equal(request.question,question);
  assert.equal(request.noteContext.title,noteTitle);
  assert.match(request.noteContext.before,/京都车站/);
  assert.match(request.noteContext.after,/行前核对/);
  assert.ok(request.noteContext.before.length<=1800 && request.noteContext.after.length<=900);
  assert.ok(!request.noteContext.before.includes(quote) && !request.noteContext.after.includes(quote));
  const emit = (stage,text) => page.evaluate(({stage,text}) => window.selectionReply.emitProgress(stage,text),{stage,text});
  await emit('responding');
  await chat.getByRole('status').filter({hasText:'思考中'}).waitFor();
  const inputs=chat.locator('details').filter({has:page.getByText('查看本轮输入',{exact:true})});
  await inputs.locator('summary').press('Enter');
  assert.ok(await inputs.evaluate(node=>node.open));
  assert.match(await inputs.innerText(),/example\.org/);
  await emit('responding',streamed);
  await chat.getByRole('status').filter({hasText:'正在回答'}).waitFor();
  await chat.getByText(streamed,{exact:true}).waitFor();
  await emit('reconnecting');
  await chat.getByRole('status').filter({hasText:'正在重新连接'}).waitFor();
  assert.ok(await chat.getByText(streamed,{exact:true}).isVisible(),'reconnect retains the last snapshot');
  await emit('responding');
  await chat.getByRole('status').filter({hasText:'正在回答'}).waitFor();
  assert.ok(await chat.getByText(streamed,{exact:true}).isVisible(),'activity without text retains the last snapshot');
  const nextSnapshot=streamed+' 再向东走。';
  await emit('responding',nextSnapshot);
  await chat.getByText(nextSnapshot,{exact:true}).waitFor();
  assert.equal(await chat.getByText(streamed,{exact:true}).count(),0);
  assert.equal(await chat.getByRole('button',{name:'复制回答',exact:true}).count(),0);
  await page.evaluate(answer => window.selectionReply.answer(answer),answer);
  await chat.getByRole('status').filter({hasText:'正在保存回答…'}).waitFor();
  assert.equal(await chat.getByRole('button',{name:'复制回答',exact:true}).count(),0,'copy waits for durable storage');
  await page.waitForFunction(() => !!window.selectionReply.releaseFailedSave);
  await page.evaluate(() => window.selectionReply.releaseFailedSave());

  const retrySave=chat.getByRole('button',{name:'重试保存'});
  await retrySave.waitFor();
  assert.equal(await chat.getByRole('button',{name:'复制回答',exact:true}).count(),0,'failed saves do not expose copy');
  await retrySave.click();
  const thread = chat.getByRole('region',{name:'笔记回答'});
  await thread.getByRole('textbox',{name:'追问'}).waitFor();
  assert.equal(await page.getByRole('dialog',{name:'选段回答'}).count(),0);
  await thread.getByText('南出口',{exact:true}).waitFor();
  await thread.getByText('原文与反馈',{exact:true}).click();
  await thread.getByRole('status').filter({hasText:'回答完成'}).waitFor();
  await thread.getByText('原文与反馈',{exact:true}).click();
  await chat.getByRole('button',{name:'复制回答',exact:true}).click();
  await chat.getByRole('button',{name:'已复制',exact:true}).waitFor();
  const saved = await page.evaluate(key => ({
    copied:window.selectionReply.copiedText,initialDuration:window.selectionReply.initialDuration,
    requestCount:window.selectionReply.requests.length,writeAttempts:window.selectionReply.writeAttempts,
    note:JSON.parse(localStorage.getItem(key)).notes.find(item=>item.id==='selection-reply')
  }),storageKey);
  assert.equal(saved.requestCount,1,'storage retry must not resend to the Agent');
  assert.equal(saved.writeAttempts,2);
  assert.equal(saved.note.expansions.length,1);
  assert.equal(saved.note.expansions[0].answer,answer);
  assert.equal(saved.copied,'先走到南出口，沿人行道向东，在第二个路口转弯。');
  assert.ok(Number.isFinite(saved.initialDuration) && saved.initialDuration>=0);
  assert.equal(saved.note.expansions[0].generationDurationMs,saved.initialDuration,'retrying a save preserves generation time');
  assert.equal(saved.note.body.includes('南出口'),false);

  const follow = thread.locator('.qpc-composer').getByRole('textbox',{name:'追问'});
  await follow.click();
  assert.deepEqual(await follow.evaluate(field=>{
    const input = getComputedStyle(field);
    const form = getComputedStyle(field.form);
    return {focused:document.activeElement===field, outline:input.outlineStyle, inputShadow:input.boxShadow,
      formShadow:form.boxShadow, blackBorder:form.borderColor==='rgb(0, 0, 0)'};
  }),{focused:true,outline:'none',inputShadow:'none',formShadow:'none',blackBorder:false});
  await follow.fill('请补上第二个路口的地标。');
  await follow.press('Shift+Enter');
  await follow.press('End');
  await page.keyboard.insertText('顺便说明无障碍路线。');
  await follow.press('Enter');
  await page.waitForFunction(() => window.selectionReply.requests.length===2);
  const next = await page.evaluate(() => window.selectionReply.requests[1]);
  assert.equal(next.parentAnswerId,saved.note.expansions[0].id);
  assert.deepEqual(next.noteContext,request.noteContext);
  assert.match(next.question,/地标。\n顺便说明/);
  await thread.getByText('南出口',{exact:true}).waitFor();
  await thread.getByRole('status').filter({hasText:'等待回答'}).waitFor();
  await emit('responding','经过蓝色招牌。');
  await thread.getByText('经过蓝色招牌。',{exact:true}).waitFor();
  assert.equal(await thread.getByRole('status').filter({hasText:'思考中'}).count(),0);
  await page.evaluate(() => window.selectionReply.answer('经过带蓝色招牌的店铺。'));
  await thread.locator('.qn-work-text').getByText('经过带蓝色招牌的店铺。',{exact:true}).waitFor();
  const versions=thread.getByLabel('选择历史回复');
  assert.equal(await versions.locator('option').count(),2);
  await versions.selectOption({index:1});
  await thread.getByText('南出口',{exact:true}).waitFor();
  await thread.getByRole('button',{name:'回到最新'}).click();
  await follow.waitFor();
  assert.equal(await thread.locator('.qn-work-wait').count(),0,'saved answers replace temporary streaming turns');
  assert.equal(await page.getByRole('dialog',{name:'选段回答'}).count(),0);
  await reopen();
  const persisted = await page.evaluate(key => JSON.parse(localStorage.getItem(key)).notes.find(item=>item.id==='selection-reply').expansions,storageKey);
  assert.equal(persisted.length,2);
  assert.equal(persisted[1].parentAnswerId,persisted[0].id);
  const cdp=await page.context().newCDPSession(page);
  try {
    await cdp.send('Network.overrideNetworkState',{offline:true,latency:0,downloadThroughput:-1,uploadThroughput:-1});
    const offline=page.getByRole('status').filter({hasText:'当前离线，仍可在本机编辑和保存笔记、灵感及任务。'});
    await offline.waitFor();
    await page.getByRole('button',{name:/查看回答/}).first().waitFor();
    for (const name of ['首页','帮你管','帮你记']) {
      await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name,exact:true}).click();
      assert.equal(await page.getByText('笔记暂时无法显示。',{exact:true}).count(),0);
      await offline.waitFor();
    }
  } finally {
    await cdp.send('Network.overrideNetworkState',{offline:false,latency:0,downloadThroughput:-1,uploadThroughput:-1});
    await cdp.detach();
  }
  return {overlay:true,selectionSend:true,inputDisclosure:true,streamVisible:true,reconnect:true,copyAnswer:true,saveRetry:true,followUp:true,reopened:true};
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  await withIsolatedPage({},async page=>{
    console.log('PASS overlay and note chat',await verifySelectionReply(page,process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173'));
  });
}
