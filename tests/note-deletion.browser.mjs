import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdir } from 'node:fs/promises';
import { withIsolatedPage } from './fixtures/isolated-chromium.mjs';
const output = process.env.QUANDECK_UI_OUTPUT || 'output/note-deletion';
await mkdir(output,{recursive:true});
const origin=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4319';
await withIsolatedPage({viewport:{width:1360,height:900}},async page=>{
  const context=page.context();
  const errors=[];
  context.on('weberror',e=>errors.push(e.error().message));
  const openNotes=async page=>{await page.goto(origin);await page.getByRole('button',{name:'帮你记',exact:true}).click();};
  await page.goto(origin);
  await page.getByRole('navigation',{name:'主导航'}).waitFor();
  await page.evaluate(async()=>{
    const {saveOutputFile}=await import('/src/data/outputFiles.ts');
    const files=await Promise.all(['orphan','shared'].map(name=>saveOutputFile('personal-knowledge',new File([name],name+'.txt',{type:'text/plain'}))));
    const at='2026-11-26T10:00:00Z';
    const make=(id,title)=>({id,title,body:'联系山庄',revision:1,createdAt:at,updatedAt:at,attachments:[],expansions:[],history:[]});
    const gone=make('delete-me','行程备忘'),keep=make('keep','行李清单');
    gone.attachments=files;
    keep.expansions=[{id:'own',selection:{quote:'联系',offset:0,before:'',after:''},at,question:'怎么办',answer:'您记下的答复',
      memoryRefs:[{kind:'passage',noteId:gone.id,revision:1,start:0,end:2},{kind:'idea',nodeId:'point',title:'私有快照',detail:'旧记录'},
        {kind:'idea',nodeId:'unrelated',title:'另一处',detail:'独立'}],
      sourceIds:['delete-me@1#0-2','idea:point','idea:unrelated','https://example.test/']}];
    gone.todos=[{id:'todo',lineIndex:0,text:'联系山庄',createdAt:at,dueAt:at}];
    const idea={title:'一处灵感',detail:'等待核实',origin:'extracted',source:{noteId:gone.id,revision:1,field:'body',start:0,end:2,digest:'a'.repeat(64)}};
    const board={nodes:[
      {noteId:gone.id,x:1,y:1},{noteId:keep.id,x:2,y:2},{noteId:'point',x:3,y:3,idea},
      {noteId:'unrelated',x:4,y:4,idea:{origin:'manual',title:'另一处',detail:'独立'}},
      {noteId:'ref',x:5,y:5,idea:{origin:'reference',title:'共享附件',detail:'参考',reference:{file:files[1]}}},
    ],links:[{id:'edge',from:'point',to:'unrelated',label:'先后',detail:'',reverseDetail:''}]};
    const edge={from:keep.id,to:keep.id,fromRevision:1,toRevision:1,label:'推断',provider:'codex',explanation:'待验证',evidenceKey:'reason:test',
      anchors:[{noteId:'keep',revision:1,source:'body',start:0,end:2,origin:'用户观点'},{noteId:'delete-me',revision:1,source:'body',start:0,end:2,origin:'用户观点'}]};
    localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,notes:[gone,keep],decisions:[{evidence:'reason:test',result:'dismissed',at}],
      inspirationCanvas:board,agentGraph:{provider:'codex',at,notes:[{id:gone.id,revision:1},{id:keep.id,revision:1}],edges:[edge],
        reasoning:{version:2,attachmentCoverage:[{noteId:gone.id,fileId:files[0].id,name:'私人附件',status:'read'}],atoms:[{noteId:gone.id,id:'a'},{noteId:keep.id,id:'b'}],findings:[{key:'reason:test',evidence:['a','b']}],
          chunks:[{key:'c1',entries:[{id:'a',offset:0}]},{key:'c2',entries:[{id:'b',offset:0}]}],history:[{finding:{key:'old'},anchors:[{noteId:gone.id}]}]}}}));
    localStorage.setItem('testFileIds',JSON.stringify(files.map(f=>f.id)));
  });
  await openNotes(page);
  const stale=await context.newPage();await openNotes(stale);
  await stale.evaluate(async()=>{
    const drafts=await import('/src/components/knowledge/noteDraft.ts');
    const {notes}=JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1'));
    window.retained=drafts.noteDraftSession(notes[0],true);
    drafts.editDraft(window.retained,{body:'另一个窗口有改动'});
    window.quandeckDesktop={
      readKnowledge:async()=>localStorage.getItem('quandeck.personal-knowledge.v1'),
      compareKnowledge:async(before,next)=>{
        if(localStorage.getItem('quandeck.personal-knowledge.v1')!==before)return false;
        localStorage.setItem('quandeck.personal-knowledge.v1',next);return true;
      },
      expandKnowledge:()=>new Promise(done=>window.deliverLate=done),
      onNoteAnswerProgress:()=>()=>{window.progressDetached=true;},
    };
    const {askNoteQuestion}=await import('/src/components/knowledge/noteQuestion.ts');
    askNoteQuestion(window.retained,{quote:'联系',offset:0,before:'',after:'山庄'},'联系','解释原文');
  });
  const enterLibrary=async()=>{
    await page.getByRole('button',{name:'展开导航',exact:true}).click();
    await page.getByRole('dialog',{name:'工作台导航'}).getByRole('button',{name:'笔记库',exact:true}).click();
  };
  await enterLibrary();
  const list=page.getByRole('region',{name:'笔记库'});
  const search=async title=>{
    await page.keyboard.press('Control+k');
    const field=page.getByLabel('搜索项目、笔记、任务或成果');
    await field.fill(title);
    await field.press('Enter');
    await page.locator('.qd-knowledge-hits').locator('ol,.qd-knowledge-empty').first().waitFor();
    return page.locator('.qd-knowledge-hit');
  };
  const original=await page.evaluate(()=>JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes[0]);
  const row=list.locator('.qr-library-row').filter({hasText:'行程备忘'});
  const trash=row.getByRole('button',{name:'删除笔记「行程备忘」',exact:true});
  await row.hover();
  await page.waitForFunction(()=>[...document.querySelectorAll('.qr-library-delete')].some(b=>getComputedStyle(b).opacity==='1'));
  await trash.click();
  const modal=page.getByRole('dialog',{name:'删除「行程备忘」？'});
  await modal.getByText(/待办提醒/).waitFor();
  assert.ok(await modal.getByRole('button',{name:'取消'}).evaluate(el=>el===document.activeElement));
  await modal.getByRole('button',{name:'取消'}).click();assert.equal(await row.count(),1);
  await trash.focus();await page.keyboard.press('Enter');
  await modal.waitFor();await page.screenshot({path:path.join(output,'delete-note.png'),animations:'disabled'});
  await modal.getByRole('button',{name:'删除笔记',exact:true}).click();
  await row.waitFor({state:'detached'});
  const after=await page.evaluate(async()=>{
    const k=JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1'));
    const {scheduleEntries}=await import('/src/data/agendaSchedule.ts');
    return {library:k,agenda:scheduleEntries(k.notes,[])};
  });
  assert.deepEqual(after.library.notes.map(n=>n.id),['keep']);assert.deepEqual(after.agenda,[]);
  assert.deepEqual(after.library.decisions,[]);assert.deepEqual(after.library.agentGraph.edges,[]);
  assert.deepEqual(after.library.agentGraph.reasoning.atoms.map(a=>a.id),['b']);
  assert.deepEqual(after.library.agentGraph.reasoning.chunks.map(c=>c.key),['c2']);
  assert.deepEqual(after.library.agentGraph.reasoning.history,[]);
  assert.deepEqual(after.library.agentGraph.reasoning.attachmentCoverage,[]);
  assert.deepEqual(after.library.notes[0].expansions[0].memoryRefs.map(r=>r.nodeId),['unrelated']);
  assert.deepEqual(after.library.notes[0].expansions[0].sourceIds,['idea:unrelated','https://example.test/']);
  assert.deepEqual(after.library.inspirationCanvas.nodes.map(n=>n.noteId),['keep','unrelated','ref']);
  assert.deepEqual(after.library.inspirationCanvas.links,[]);
  await page.waitForFunction(()=>!JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).orphanedNoteFiles?.length);
  assert.deepEqual(await page.evaluate(async()=>{
    const {readOutputBlob}=await import('/src/data/outputFiles.ts');
    return Promise.all(JSON.parse(localStorage.testFileIds).map(async id=>{
      try{await readOutputBlob('personal-knowledge',id);return true;}catch{return false;}
    }));
  }),[false,true]);
  await stale.evaluate(async()=>{
    const {flushDraft,editDraft}=await import('/src/components/knowledge/noteDraft.ts');
    editDraft(window.retained,{body:'尝试写回旧笔记'});await flushDraft(window.retained,true);
    window.deliverLate({answer:'删除后才返回的回答',sourceIds:[]});
  });
  await stale.waitForFunction(()=>window.progressDetached===true);
  assert.deepEqual(await stale.evaluate(async()=>{
    const questions=await import('/src/components/knowledge/noteQuestion.ts');
    return [questions.activeNoteQuestion(window.retained), questions.pendingNoteAnswer(window.retained), questions.noteQuestionState(window.retained)].map(Boolean);
  }),[false,false,false]);
  await page.reload();await enterLibrary();
  await list.getByLabel('搜索笔记').fill('行程备忘');
  await list.getByText('没有找到匹配的笔记').waitFor();
  assert.equal(await list.getByText('行程备忘',{exact:true}).count(),0);
  assert.equal(await (await search('行程备忘')).count(),0);
  await enterLibrary();
  await page.getByRole('button',{name:'新建笔记',exact:true}).click();
  await page.getByRole('textbox',{name:'笔记标题'}).fill('临时灵感');
  await enterLibrary();
  const draft=list.locator('.qr-library-row').filter({hasText:'临时灵感'});
  await draft.waitFor();await draft.hover();await draft.getByRole('button',{name:'删除笔记「临时灵感」',exact:true}).click();
  await page.getByRole('dialog',{name:'删除「临时灵感」？'}).getByRole('button',{name:'删除笔记',exact:true}).click();
  await draft.waitFor({state:'detached'});
  assert.ok(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('quandeck.note-draft.v1.')).every(key=>!localStorage[key].includes('临时灵感'))));
  await stale.close();
  // The old row, its attachments and a late draft must lose to the deletion ID.
  // A separate note with the same title must still be found and opened.
  const raw=await page.evaluate(original=>{
    const key='quandeck.personal-knowledge.v1';
    const library=JSON.parse(localStorage.getItem(key));
    library.notes.push(original,{...original,id:'different',body:'独立的备忘',todos:[],attachments:[]});
    localStorage.setItem('quandeck.note-draft.v1.'+original.id+'.old',JSON.stringify({
      title:original.title,body:'未保存的旧内容',incoming:[],editedAt:original.updatedAt,
    }));
    localStorage.setItem(key,JSON.stringify(library));
    return localStorage.getItem(key);
  },original);
  await page.reload();await enterLibrary();
  await list.getByLabel('搜索笔记').fill('行程备忘');
  await list.locator('[data-library-id="different"]').waitFor();
  await list.locator('[data-library-id="keep"]').waitFor({state:'detached'});
  assert.equal(await list.locator('[data-library-id]').count(),1);
  const hits=await search('行程备忘');
  assert.equal(await hits.count(),1);
  await hits.getByText('独立的备忘').waitFor();
  assert.equal(await page.evaluate(()=>localStorage.getItem('quandeck.personal-knowledge.v1')),raw);
  await hits.click();
  await page.getByLabel('笔记标题',{exact:true}).waitFor();
  assert.equal(await page.getByLabel('笔记标题',{exact:true}).inputValue(),'行程备忘');
  assert.deepEqual(errors,[]);
  console.log('PASS deletion, drafts, late autosave and Agent answer, references, reminders, shared files, graph history, library and global search after reload, stale rows and same-title notes');
});
