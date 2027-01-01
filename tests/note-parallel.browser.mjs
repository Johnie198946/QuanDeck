// Exercise the real draft, progress, CAS and recovery logic without a live Agent.
import assert from 'node:assert/strict';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';

await withIsolatedPage({},async page=>{
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4394');
  // Let the browser repository finish mounting before injecting the narrow knowledge port.
  await page.getByRole('navigation',{name:'主导航'}).waitFor();
  const result=await page.evaluate(async()=>{
    const {blankNote,noteDraftSession,discardNoteDraft,askNoteQuestion,askLiveExcerpt,activeNoteQuestion,noteQuestionState,
      KNOWLEDGE_STORAGE_KEY:key,makeSelection,readKnowledge,liveAgendaQuestions,moveNoteAnswer}=await import('/tests/note-parallel.fixture.ts');
    const note={...blankNote('parallel'),body:'原文：这段文字',title:'并发测试'};
    const selection=makeSelection(note.body,3,note.body.length);
    const legacy={id:'old',selection,at:'2020-01-01T00:00:00Z',question:'旧问题',answer:'旧回答',sourceIds:[]};
    note.expansions=[legacy];
    note.removedFollowUps=[{index:1,answer:{...legacy,id:'old-child',parentAnswerId:legacy.id,question:'旧追问'}}];
    localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[note]}));
    const listeners=new Set(), requests=new Map(),stops=[];
    let conflict=true,writeError=false,holdWrite;
    window.quandeckDesktop={
      readKnowledge:async()=>localStorage.getItem(key),
      compareKnowledge:async(before,payload)=>{
        if(holdWrite)await holdWrite;
        if(writeError){writeError=false;throw Error('写入失败');}
        if(conflict) {
          conflict=false;
          const saved=JSON.parse(before);
          saved.notes[0].records=[{id:'saved',title:'并发收藏',body:'保留航班',createdAt:note.createdAt}];
          localStorage.setItem(key,JSON.stringify(saved));
          return false;
        }
        if(before!==localStorage.getItem(key))return false;
        localStorage.setItem(key,payload);return true;
      },
      onNoteAnswerProgress:fn=>{listeners.add(fn);return ()=>listeners.delete(fn);},
      stopAssistant:async id=>{stops.push(id);},
      expandKnowledge:input=>new Promise((resolve,reject)=>requests.set(input.requestId,{input,resolve,reject})),
    };
    const session=noteDraftSession(note,true);
    const current=async()=>(await readKnowledge()).notes[0];
    const check=(value,name)=>{if(!value)throw Error(name);};
    const emit=(row,text,noteId=note.id)=>listeners.forEach(fn=>fn({noteId,requestId:row.id,text,stage:'responding'}));
    const state=row=>noteQuestionState(session,row.answerId);
    const settle=async()=>{await new Promise(done=>setTimeout(done,0));};
    const options={discussionProjectId:'a',agentConnectionId:'codex'};
    const ask=text=>askNoteQuestion(session,selection,selection.quote,text,options);
    const finish=async(row,answer)=>{
      const request=requests.get(row.id);
      request.resolve({answer,sourceIds:[],agentConnectionId:request.input.agentConnectionId,
        discussionProjectId:request.input.discussionProjectId,discussionProjectName:'测试项目'});
      await settle();
    };
    const first=ask('先问'),second=ask('后问'),third=ask('取消'),failed=ask('重试');
    check(requests.size===4 && liveAgendaQuestions().length===4 && listeners.size===1,'dispatch all questions');
    emit(second,'第二条');
    emit(first,'第一条');
    emit(first,'串流','other');
    check(state(first).text==='第一条' && state(second).text==='第二条','isolate streams');
    third.stop();await finish(third,'已取消的迟到数据');
    check(stops[0]===third.id && !activeNoteQuestion(session,third.answerId),'cancel only third');
    let attempt=failed;
    for (const [reason,expected] of [
      ["Error invoking remote method 'expand': Error: 源端 account/read 超时，受理结果未知",'暂时无法确认 Codex 的登录状态，问题还没发出'],
      ['Agent 连接准备超时（account/read）','暂时无法确认 Codex 的登录状态，问题还没发出'],
      ['请先在设置中连接 Agent','回答助手未连接，问题还没发出'],
      ['Agent 连接准备超时（initialize）','助手暂时没有响应'],
      ['源端 turn/start 超时，受理结果未知','暂时无法确认助手是否收到问题'],
      ['图片选区已变化','图片选区已变化']
    ]) {
      requests.get(attempt.id).reject(Error(reason));await settle();
      check(state(attempt).status==='failed' && state(attempt).message.startsWith(expected),reason);
      state(attempt).retry();
      attempt=activeNoteQuestion(session,failed.answerId);
    }
    const retry=activeNoteQuestion(session,failed.answerId);
    emit(failed,'旧进度');
    check(retry.id!==failed.id && !state(retry).text && state(first).text==='第一条','retry identity');
    await finish(second,'后答');
    const secondAnswer=(await current()).expansions.find(row=>row.id===second.answerId);
    check(secondAnswer && activeNoteQuestion(session,first.answerId),'second finished first');
    await moveNoteAnswer(note.id,second.answerId);
    writeError=true;
    await finish(first,'先答');
    check(state(first).status==='failed' && state(first).answer.answer==='先答','save retry');
    const beforeSaveRetry=requests.size;
    state(first).retry();await settle();
    check(requests.size===beforeSaveRetry,'failed write did not ask twice');
    let releaseWrite;
    holdWrite=new Promise(resolve=>{releaseWrite=resolve;});
    await finish(retry,'重试成功');
    retry.stop();
    check(state(retry).status==='saving' && !stops.includes(retry.id),'completed answer is already saving');
    releaseWrite();holdWrite=undefined;await settle();
    check(liveAgendaQuestions().length===0 && listeners.size===0,'release listeners and agenda');
    await moveNoteAnswer(note.id,second.answerId,true);
    const answers=(await current()).expansions;
    check(answers.map(a=>a.question).join(',')==='旧问题,先问,后问,重试','ordered answers after out-of-order save');
    const follow=askNoteQuestion(session,selection,selection.quote,'不要项目',{noteProjectChoice:'',agentConnectionId:'other'},secondAnswer);
    const payload=requests.get(follow.id).input;
    check(payload.agentConnectionId==='other' && payload.noteProjectChoice==='' && !payload.discussionProjectId &&
      !payload.noteContext && payload.parentAnswerId===secondAnswer.id && payload.selection.quote==='不要项目','scope and source');
    await finish(follow,'无项目');
    const again=askNoteQuestion(session,selection,selection.quote,'继续',{},(await current()).expansions.at(-1));
    const againInput=requests.get(again.id).input;
    check(!againInput.noteContext && againInput.selection.quote==='继续','do not re-send old anchor');
    again.stop();
    await moveNoteAnswer(note.id,legacy.id);
    await moveNoteAnswer(note.id,secondAnswer.id);
    check((await current()).expansions.at(-1).id===follow.answerId,'child kept');
    await moveNoteAnswer(note.id,legacy.id,true);
    await moveNoteAnswer(note.id,'old-child',true);
    await moveNoteAnswer(note.id,secondAnswer.id,true);
    const pending=ask('丢弃一'),other=ask('丢弃二');
    const live=askLiveExcerpt(session,pending,'已生成的片段','片段追问',{noteProjectChoice:'b'});
    const liveInput=requests.get(live.id).input;
    check(!liveInput.noteContext && !liveInput.parentAnswerId && liveInput.selection.quote==='已生成的片段' &&
      liveInput.discussionProjectId==='b' && liveInput.agentConnectionId==='codex','live excerpt switching project');
    await finish(live,'片段回答');
    check((await current()).expansions.at(-1).parentAnswerId===pending.answerId,'local live link');
    discardNoteDraft(note.id);
    check(stops.includes(pending.id) && stops.includes(other.id) && !liveAgendaQuestions().length && !listeners.size,'discard all');
    const saved=await current();
    check(saved.body===note.body && saved.records[0].body==='保留航班' && !saved.removedFollowUps.length,'preserve source and concurrent clip');
    return saved.expansions.map(a=>a.question);
  });
  assert.deepEqual(result,['旧问题','旧追问','先问','后问','重试','不要项目','片段追问']);
  await page.reload();
  await page.evaluate(async()=>{await (await import('/tests/note-parallel.fixture.ts')).mountAnswerControls();});
  const controls=page.locator('#answer-controls');
  const root=controls.getByRole('button',{name:'删除这条回答'}).first();
  const child=controls.getByRole('button',{name:'删除这条追问'}).first();
  await controls.locator('article p').first().hover();
  await page.waitForTimeout(200);
  assert.equal(await root.getAttribute('data-visible'),'false');
  await controls.locator('button[data-visible=true]').waitFor({timeout:2000});
  assert.equal(await root.getAttribute('data-visible'),'true');
  assert.equal(await child.getAttribute('data-visible'),'false');
  await root.click();
  const dialog=page.getByRole('dialog',{name:'删除这条回答？'});
  await dialog.getByRole('button',{name:'取消'}).click();
  await root.focus();
  await page.keyboard.press('Enter');
  await dialog.getByRole('button',{name:'删除回答'}).click();
  await controls.locator('summary').click();
  await controls.getByRole('button',{name:'恢复回答'}).click();
  await controls.locator('summary').waitFor({state:'detached',timeout:4000});
  await controls.locator('article').getByText('旧问题',{exact:true}).waitFor();
  assert.equal(await controls.locator('summary').count(),0);
  assert.deepEqual(errors,[]);
  console.log('parallel note questions, retries, independent stop, project switch, trash, confirm, restore and CAS passed');

});
