import {conversation} from './fixtures/existing-conversation.mjs';
/** Exercise the renderer against an isolated, deliberately unreliable assistant. No personal profiles or network calls. */
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
  const page=await browser.newPage({timezoneId:'Asia/Shanghai',locale:'zh-CN'});
  await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(url).origin?route.continue():route.abort());
  await page.goto(url);
  // Finish mounting with the browser host before swapping in the deliberately partial desktop bridge.
  await page.locator('.qds-start.compact textarea').first().waitFor();
  const result=await page.evaluate(async()=>{
    const {answerWorkspace,writingSources}=await import('/src/state/workspaceChat.ts');
    const {emptyKnowledge,KNOWLEDGE_STORAGE_KEY}=await import('/src/data/knowledgeNotes.ts');
    const {createEmptySnapshot}=await import('/src/data/projectStorage.ts');
    const at='2027-01-19T16:30:00.000Z',now=new Date(at),snap=createEmptySnapshot({id:'show',name:'门牌设计'});
    const library=emptyKnowledge();
    function note(id,title,body){
      return {id,title,body,revision:1,history:[],expansions:[],attachments:[],createdAt:at,updatedAt:at};
    }
    const n=note('sample','包装规格','门牌分黄绿色和天蓝色两种。密码是EXAMPLE_PRIVATE\n文件 /Users/demo/notes/march.md');
    n.annotations=[{id:'p1',text:'先确认规格',at},{id:'p2',text:'另一条个人批注',at}];
    library.notes=[n,note('other','设计历史','乙类参考'),
      {...note('hidden','旧合同','不可见内容'),archivedAt:at},
      {...note('trash','回收内容','已移除的文字')}];
    library.deletedNoteIds=['trash'];
    const persist=()=>localStorage.setItem(KNOWLEDGE_STORAGE_KEY,JSON.stringify(library));
    persist();
    const host={},ctx={host,snap,api:{listProjects:async()=>[structuredClone(snap)]}};
    const calls=[],checks=[];
    function check(ok,explanation){
      if(!ok)throw Error(explanation);
      checks.push(explanation);
    }
    const ask=(text,opts={})=>answerWorkspace(ctx,{text,now,signal:new AbortController().signal,prior:[],...opts});
    let response=()=>({answer:'有两个颜色 [1]',provider:'test'});
    host.askWorkspaceChat=async request=>{calls.push(request);return {requestId:request.requestId,...await response(request)}};
    // Recreate the provider just as a renderer restart would. Reload must never
    // send an ambiguous follow-up to a different Agent or widen its source set.
    const {workspaceConversation}=await import('/src/state/assistantThread.ts');
    const fresh=()=>workspaceConversation(()=>ctx,()=>{throw Error('Unexpected navigation')});
    const prepare=fresh(),origin={noteId:'sample'},area='note';
    const run=(request,id)=>request({id,signal:new AbortController().signal});
    const direct={area,origin,text:'仅本机，我的笔记'};
    const firstQuery=prepare(direct);
    await run(firstQuery,'first');
    const follow={area,origin,text:'请展开第1条来源',parent:'first'};
    const limited=prepare(follow);
    await run(limited,'second');
    const restored=fresh();
    await run(restored({...direct,retry:'first',retryScope:firstQuery.scope}),'new-first');
    const expired=restored({...follow,retry:'second',retryScope:limited.scope});
    const error=await run(expired,'new-second').then(()=>'',issue=>issue.message);
    check(limited.scope.localOnly&&limited.scope.parent==='first'&&/重新提问/.test(error)&&!calls.length,
      'reload keeps local-only and never widens a numbered follow-up');
    const {noteSources}=await import('/src/data/projections/chatSources.ts');
    const prompt='根据以前的工作记录给新项目做参考';
    const draft={...note('new',prompt,prompt),studio:{kind:'note',seed:prompt,turns:[{workspace:firstQuery.scope}],clips:[],favorites:[]}};
    const items=kind=>noteSources({library:{...library,notes:[draft]},zone:'Asia/Shanghai',projects:[]},{kind,text:prompt});
    check(!items('reference').length&&!items('summary').length&&items('notes').length===1,'a question alone is not work evidence');
    draft.body='已核对门牌印刷规格。';
    check(items('summary').some(row=>row.body.includes('门牌印刷规格')),'edited note remains visible as evidence');
    const personal=await ask('请帮我分析个人批注');
    check(calls.length===0&&personal.total===2,'annotations stay local until chosen');
    const chosen=personal.citations.find(c=>c.excerpt==='先确认规格');
    await ask('详细分析这条批注',{prior:[{reply:personal}],focus:[chosen]});
    check(calls.length===1&&calls[0].records.length===1&&!JSON.stringify(calls[0]).includes('另一条个人批注'),'explicit selection only');
    const old=await ask('根据以前的记录，给门牌制作提供参考');
    check(old.provider==='test'&&old.total>0,'reference with provider');
    const payload=JSON.stringify(calls);
    check(!/EXAMPLE_PRIVATE|march.md|不可见内容|已移除的文字|另一条个人批注/.test(payload),'no hidden or credential records');
    check(!writingSources(ctx.api,'把这段正文缩成一句话')&&!writingSources(ctx.api,'只用当前选段，写本周工作总结'),'plain edits do not trigger a workspace lookup');
    const manuscript=await writingSources(ctx.api,'根据以前的记录，给门牌制作提供参考')('other');
    const body=JSON.stringify(manuscript);
    check(body.includes('门牌分黄绿色')&&!/EXAMPLE_PRIVATE|march.md|不可见内容|乙类参考|已移除的文字|另一条个人批注/.test(body),'explicit writing references use sanitized records and exclude the target');
    const projectDraft=await writingSources(ctx.api,'梳理当前项目的风险和前置依赖','show')('other');
    check(projectDraft.projects.length===1&&projectDraft.projects[0].id==='show'&&projectDraft.notes.length===0,
      'management uses the chosen project without unrelated note content');
    check(!writingSources(ctx.api,'把刚才的研究报告改成项目管理方案','show')&&!writingSources(ctx.api,'写一份项目计划'),
      'a project template alone does not read workspace history');
    const custom=await ask('根据以前的记录，给门牌制作提供参考',{context:'引用文字 密码是EXAMPLE_PRIVATE',origin:{agentConnectionId:'chosen'}});
    check(custom.provider==='test'&&calls.at(-1).agentConnectionId==='chosen'&&!calls.at(-1).context.includes('EXAMPLE_PRIVATE'),'chosen connection and sanitized prompt context');
    const history=[{question:'参考门牌制作',reply:old}];
    await ask('详细说下第1条来源',{prior:history});
    check(!calls.at(-1).history.length&&calls.at(-1).records.length===1,'numbered selection excludes other history');
    check(await ask('展开第9条来源',{prior:history}).then(()=>false,()=>true),'out of range number rejected');
    const initialName=snap.project.name;
    const advanced=(request,rename=false)=>{
      if(!request.recheckSources||!request.projects.length)return {answer:'缺少复核'};
      snap.version++;
      if(rename)snap.project.name='另一版设计';
      return {answer:'核对完成 [1]',provider:'test',recheck:[{id:snap.project.id,version:snap.version}]};
    };
    response=request=>advanced(request);
    const verified=await ask('根据以前的项目给我一些工作参考');
    check(verified.provider==='test'&&verified.answer.includes('核对完成'),'unchanged sources survive a background revision');
    const linked={...origin,projectId:'show'},followText='结合之前的要求，这次还要留意哪几件事？';
    const beforeFollow=calls.length;
    for(const text of [followText,'参考上次的反馈，帮我重新安排演示。','结合之前的酒店要求，住哪里合适？']){
      check(!fresh()({area,origin:linked,text})&&!writingSources(ctx.api,text,'show'),
        'no global conversation or additional writing lookup for '+text);
    }
    const refused=await ask(followText,{origin:linked}).then(()=>false,e=>e.message.includes('资料范围'));
    check(refused&&calls.length===beforeFollow,'a stale renderer cannot send unrelated sources for a project follow-up');
    const broader=await ask('根据以前的项目给我一些工作参考',{origin:linked});
    check(broader.provider==='test'&&broader.answer.includes('核对完成')&&calls.at(-1).originProjectId==='show',
      'an explicit lookup keeps the originating project when rechecking the request');
    response=request=>advanced(request,true);
    const changed=await ask('根据以前的项目给我一些工作参考').then(()=>false,e=>e.message.includes('资料已更新'));
    check(changed,'changed project sources rejected on reread');
    snap.project.name=initialName;
    const before=calls.length;
    await ask('更改地图密钥为TEST_FAKE_VALUE');
    await ask('显示名称改为河流');
    await ask('总结今天的工作',{localOnly:true});
    check(calls.length===before,'local-only and settings never call provider');
    n.revision++;persist();
    check(await ask('详细分析这条',{prior:[{reply:personal}],focus:[chosen]}).then(()=>false,()=>true),'stale citation rejected before provider');
    response=()=>({requestId:'unrelated',answer:'mismatched'});
    const wrong=await ask('总结今天工作');
    check(wrong.issue&&!wrong.provider&&!wrong.answer.includes('mismatched'),'foreign receipt falls back to local evidence');
    response=()=>({answer:'失效 [999]'});
    const badRef=await ask('总结今天工作');
    check(badRef.issue&&badRef.citations.length>0&&!badRef.answer.includes('[999]'),'invalid reference fallback');
    let looked=0;
    response=req=>({answer:!looked++?'{"quandeck_lookup":"门牌"}':'第二轮 [1]',provider:'test'});
    const extra=await ask('根据过往记录参考门牌方案');
    check(extra.provider==='test'&&looked===2&&calls.at(-2).allowLookup&&!calls.at(-1).allowLookup,'one extra constrained lookup');
    response=()=>({answer:'{"quandeck_lookup":"正文没有这个关键词"}'});
    check((await ask('参考过往记录做新项目')).issue,'unrequested lookup rejected');
    const file=(id)=>({id,name:'清单.md',size:8,type:'text/markdown'});
    n.attachments.push(file('one'),file('two'));
    library.notes[1].attachments.push(file('three'));persist();
    const other=createEmptySnapshot({id:'other-job',name:'会场布置'});
    snap.project.attachments=[file('project-one')];
    other.project.attachments=[file('project-two')];
    ctx.api.listProjects=async()=>[structuredClone(snap),structuredClone(other)];
    const checked=[];
    host.readWorkspaceFile=async r=>{
      checked.push(r);
      if(r.fileId==='two')return {status:'unsupported'};
      const text=r.fileId==='one'?'不同材质的包装':r.fileId==='three'?'预算编号 S-103，联系人待定。':'项目预算编号 S-103。';
      return {status:'read',text:!r.matchOnly||text.includes(r.term)?text:undefined};
    };
    const documents=await ask('在附件里查找「S-103」',{localOnly:true});
    check(documents.total===3&&documents.citations.every(r=>r.excerpt.includes('S-103'))&&documents.warnings.some(w=>w.includes('1 份附件')),'body search with duplicate filenames, missing bodies and no transfer');
    checked.length=0;
    const restricted=await ask('在「门牌设计」项目的附件中搜索「S-103」',{localOnly:true});
    check(restricted.total===1&&checked.length===1&&checked[0].projectId==='show'&&checked[0].fileId==='project-one','only attachments belonging to the specified project');
    checked.length=0;
    const oneNote=await ask('在《包装规格》的附件中搜索「S-103」',{localOnly:true});
    check(oneNote.total===0&&checked.length===2&&checked.every(v=>v.noteId==='sample'),'only attachments of selected note');
    const {commitSettings,readSettings}=await import('/src/state/chatSettings.ts');
    const {proposals}=await import('/src/data/chat/settings.ts');
    const agents=[{id:'probe-agent',name:'示例助手',custom:true},{id:'review-agent',name:'复核助手',custom:true}];
    let current='probe-agent',writes=0;
    ctx.api.load=async()=>({...snap,defaultAgent:current,agents});
    ctx.api.setDefaultAgent=async id=>{writes++;current=id};
    const view=await readSettings(ctx,['agents']);
    const changes=proposals('默认助手改为复核助手',view);
    current='review-agent';
    check(changes.length===1&&await commitSettings(ctx,changes).then(()=>false,()=>true)&&writes===0,'default Agent changed in another window');
    current='probe-agent';
    await commitSettings(ctx,changes);
    check(writes===1&&current==='review-agent','new default Agent confirmed by readback');
    ctx.api.setDefaultAgent=async()=>{};
    check(await commitSettings(ctx,[{key:'defaultAgent',before:'review-agent',after:'probe-agent'}]).then(()=>false,()=>true),'unpersisted Agent change reported');
    let stop,release,stopped,watching=0;
    const started=new Promise(resolve=>{stop=resolve});
    host.onNoteAnswerProgress=()=>{watching++;return ()=>watching--};
    host.stopAssistant=async id=>{stopped=id;release({answer:'late output'});return {requestId:id,stopped:true}};
    response=()=>new Promise(resolve=>{release=resolve;stop()});
    const controller=new AbortController();
    const pending=ask('总结今天工作',{signal:controller.signal});
    await started;
    controller.abort();
    check(await pending.then(()=>false,e=>e.name==='AbortError')&&stopped===calls.at(-1).requestId&&!watching,'cancel routes exactly once and ignores late answer');
    library.notes=Array.from({length:125},(_,i)=>note('id-'+i,'清单 '+i,'样品 '+i));
    persist();
    const a=await ask('我的笔记',{localOnly:true});
    const b=await ask('继续查看来源',{page:{query:a.query,offset:48}});
    const c=await ask('继续查看来源',{page:{query:a.query,offset:96}});
    check(a.total===125&&c.citations.length===29&&new Set([a,b,c].flatMap(r=>r.citations.map(c=>c.id))).size===125,'pagination from fresh storage without omission');
    return checks;
  });
  assert.ok(result.length>=20);
  const {chat,field,open}=conversation(page);
  await page.reload();
  await open(true);
  // Keep the provider boundary synthetic but drive the original prompt, numbered follow-ups and cancellation.
  await page.evaluate(()=>{
    let finish;
    window.testChat={requests:[],stops:[],mode:'error'};
    const log=window.testChat,key='quandeck.personal-knowledge.v1';
    window.quandeckDesktop={
      readKnowledge:async()=>localStorage.getItem(key),
      compareKnowledge:async(before,after)=>{
        if(localStorage.getItem(key)!==before)return false;
        localStorage.setItem(key,after);
        return true;
      },
      onNoteAnswerProgress:()=>()=>{},
      askWorkspaceChat:async request=>{
        log.requests.push(request);
        if(log.mode==='error')throw Error('workspace routing discovery failed');
        if(log.mode==='pending')return new Promise(resolve=>{finish=resolve});
        return {requestId:request.requestId,answer:'已查到样品 [1]',provider:'test'};
      },
      stopAssistant:async requestId=>{
        log.stops.push(requestId);finish({requestId,answer:'不应显示的过期请求',provider:'test'});
      },
    };
  });
  page.setDefaultTimeout(15000);
  const send=async text=>{
    const i=await chat.locator('article.answer').count();
    await field.fill(text);await field.press('Enter');
    return chat.locator('article.answer').nth(i);
  };
  const notes=await send('我的笔记');
  await notes.locator('.workActions').waitFor();
  const retry=await send('帮我分析第 3 条来源');
  await retry.getByText(/账户工作区/).first().waitFor();
  const prefs=await send('查看我的设置');
  await prefs.locator('.workActions').waitFor();
  await page.evaluate(()=>{window.testChat.mode='ok'});
  await retry.getByRole('button',{name:'重新生成'}).click();
  await chat.getByText(/已查到样品/).first().waitFor();
  const [first,again]=await page.evaluate(()=>window.testChat.requests);
  assert.notEqual(first.requestId,again.requestId);
  assert.equal(first.records.length,1);
  assert.deepEqual(again.records,first.records);
  assert.deepEqual(again.history,first.history);
  result.push('retry preserved the exact selected source after unrelated settings');
  await page.evaluate(()=>{window.testChat.mode='pending'});
  const live=await send('根据历史笔记，给新工作找点参考');
  await page.waitForFunction(()=>window.testChat.requests.length===3);
  await chat.getByRole('button',{name:'停止生成'}).click();
  await live.getByText(/已停止/).waitFor();
  const abort=await page.evaluate(()=>window.testChat);
  assert.deepEqual(abort.stops,[abort.requests.at(-1).requestId]);
  assert.doesNotMatch(await chat.innerText(),/不应显示的过期请求/);
  result.push('stop button drops late output');
  const local=await send('仅本机，根据历史笔记，给新工作找点参考');
  await local.locator('.workActions').waitFor();
  assert.equal(await page.evaluate(()=>window.testChat.requests.length),3);
  assert.match(await local.innerText(),/参考来源|样品/);
  result.push('local-only request never invokes the provider');
  await page.evaluate(async()=>{
    const {KNOWLEDGE_STORAGE_KEY}=await import('/src/data/knowledgeNotes.ts');
    const library=JSON.parse(localStorage.getItem(KNOWLEDGE_STORAGE_KEY)),n=library.notes.find(n=>n.title!=='交流验证');
    n.expansions.push({id:'shore',question:'海湾小镇有哪些地方值得去？',selection:{quote:n.body,offset:0},
      answer:'从堤岸开始步行。',sourceIds:[],at:n.createdAt,
      travelCards:[{kind:'places',places:[{name:'石滩书屋',address:'海岸路27号'}]}]});
    localStorage.setItem(KNOWLEDGE_STORAGE_KEY,JSON.stringify(library));
  });
  await page.reload();
  await open();
  const past=await send('上次去海湾小镇有哪些景点');
  await past.getByText(/石滩书屋/).first().waitFor();
  await field.fill('打开第 1 条来源');await field.press('Enter');
  const original=page.getByRole('region',{name:'笔记回答'});
  await original.getByText(/从堤岸开始步行/).first().waitFor().catch(async e=>{
    console.error('Synthetic answer detail',await page.locator('body').innerText().then(s=>s.slice(-600)));
    throw e;
  });
  result.push('historical destination in a card only, direct navigation to original answer');
  console.log('PASS',result.join(', '));
}finally{await browser.close()}
