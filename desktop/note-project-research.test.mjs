import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createRuntimeDriver } from '../scripts/runtime/driver.mjs';
import { createAssistantRequests } from './app/assistant-protocol.mjs';
import { projectResearchPrompt, projectEvidenceReceipt, relayProjectChat, studioMemoryPacket, travelMemoryPacket } from './app/note-project-research.mjs';

test('note relay sends the complete recorded memory once and never inserts source excerpts', () => {
  const ledger = {project:{name:'Demo'}, tasks: Array.from({length:27}, (_,i) => ({key: 't'+i, title: 'requirement-'+i}))};
  const blackboard = {tasks:[{taskKey:'t26',next:'review'}]};
  const discussion = {name:'Demo', ledger, blackboard, code:{snippets:[{text:'AUTO_SOURCE_FORBIDDEN'}]}};
  const prompt = projectResearchPrompt(discussion);
  assert.deepEqual(JSON.parse(prompt.slice(prompt.indexOf('\n') + 1)), {ledger, blackboard});
  assert.doesNotMatch(prompt, /AUTO_SOURCE_FORBIDDEN/);
  const files = [{path:'doc.md',startLine:2,endLine:3,sha256:'abcd'}];
  const receipt = projectEvidenceReceipt({input:{selection:{quote:'word'}},request:{prompt},discussion,memories:[],attachments:[],
    result:{sentPromptSha256:'transport-digest',projectFileAccess:{available:true,files,listCalls:1},output:{answer:'also-looked-at-fictional.txt'}}});
  assert.equal(receipt.project.ledgerCount,27);
  assert.equal(receipt.project.blackboardCount,1);
  assert.match(receipt.project.memorySha256,/^[a-f0-9]{64}$/);
  assert.deepEqual(receipt.projectFileAccess.files,files);
  assert.equal(receipt.promptSha256,'transport-digest');
  assert.throws(() => projectResearchPrompt({name:'Missing'}),/项目记忆/);
});

import { changedTodoProgress, changedRecordProjects, changedAnalysisNotes, githubRepository, projectMemoryLocations, readSelectedGitOrigin, syncNotebookMemory } from './app/project-memory-sync.mjs';
test('managed repository addresses exclude transport credentials and share links only to the repository', async () => {
  assert.equal(githubRepository('https://alice:example@github.com/org/repo.git?token=example#readme'),'https://github.com/org/repo');
  assert.equal(githubRepository('git@github.com:org/repo.git'),'https://github.com/org/repo');
  assert.equal(githubRepository('ssh://git@github.com/org/repo'),'https://github.com/org/repo');
  assert.equal(githubRepository('https://github.com.another-domain.test/org/repo'),undefined);
  assert.equal(githubRepository('file:///private/work/repo'),undefined);
  assert.equal(await readSelectedGitOrigin(undefined),undefined);
});
test('removing the last linked discussion removes it from future task memory', () => {
  const snapshot = {project:{id:'p'}};
  const records={quotes:[],discussions:[{id:'answer',agentAnswer:'a proposal'}]};
  let writes=0;
  const mutate=(id,apply)=>{assert.equal(id,'p');writes++;apply(snapshot);};
  const projectRecords=(id,notes)=>notes.length ? records : {quotes:[],discussions:[]};
  syncNotebookMemory(snapshot,[{}],projectRecords,mutate);
  syncNotebookMemory(snapshot,[{}],projectRecords,mutate);
  assert.equal(writes,1);
  syncNotebookMemory(snapshot,[],projectRecords,mutate);
  assert.equal(writes,2);
  assert.equal(snapshot.project.notebookMemory,undefined);
});

test('explicit user repository declarations have traceable provenance and do not require a local directory', () => {
  const url='https://github.com/org/repo', review={id:'r',reviewer:'用户回复成果',note:'更新本地的端，同步上传github：'+url+'/'};
  const s={project:{id:'p'},collaboration:{reviews:[review]}};
  assert.deepEqual(projectMemoryLocations(s),{repositoryUrl:url,repositorySource:{kind:'human-review',recordId:'r'}});
  assert.equal(projectMemoryLocations(s,'/new','https://github.com/org/stale').repositoryUrl,url);
  s.collaboration.reviews=[];
  s.project.description='本项目 GitHub 仓库地址：'+url;
  assert.equal(projectMemoryLocations(s).repositorySource.kind,'project-description');
  delete s.project.description;
  s.tasks={t:{id:'t',originalTitle:'请推送到 '+url,inputs:[]}};
  assert.equal(projectMemoryLocations(s).repositorySource.kind,'task');
  s.tasks.t.originalTitle='更新';
  s.tasks.t.inputs.push({id:'input',text:'push to '+url});
  assert.deepEqual(projectMemoryLocations(s).repositorySource,{kind:'task-input',recordId:'input'});
});

test('references, second-hand responses, negative instructions and ambiguous destinations do not claim a repository', () => {
  const url='https://github.com/org/repo', other='https://github.com/org/other';
  const s={project:{id:'p'},collaboration:{artifacts:[{id:'artifact',body:'推送到 '+url}],reviews:[{id:'r',reviewer:'Codex',note:'推送到 '+url}]}};
  for (const description of [url,'参考项目仓库地址：'+url,'不要推送到 '+url,'推送到 '+url+' 吗？','项目地址：'+url+'/tree/main','推送到 '+url+' 或 '+other,'项目地址：'+url+'。项目地址：'+other]) {
    s.project.description=description; assert.equal(projectMemoryLocations(s),undefined,description);
  }
  s.project.description='项目地址：'+url;
  s.tasks={t:{id:'t',title:'推送到 '+other}};
  assert.equal(projectMemoryLocations(s),undefined);
});

test('only same-directory Git metadata is retained on a refresh; switching or clearing the binding drops it', () => {
  const url='https://github.com/org/repo';
  const s={project:{id:'p',memoryLocations:{sourceDirectory:'/old',repositoryUrl:url}}};
  assert.deepEqual(projectMemoryLocations(s,'/old'),{sourceDirectory:'/old',repositoryUrl:url,repositorySource:{kind:'git-origin',recordId:'p'}});
  assert.deepEqual(projectMemoryLocations(s,'/new'),{sourceDirectory:'/new'});
  assert.equal(projectMemoryLocations(s),undefined);
});

test('project chat loads memory once per native session and continues after cancellation and desktop restart', async () => {
  const binary = fileURLToPath(new URL('../scripts/runtime/fixtures/system-peer.mjs',import.meta.url));
  const configured = id => ({connectionId:id,tool:'codex',binary,nodePath:process.execPath,projectPath:'/unused'});
  let bindings = [], suffix = '初始尾项', size = 135;
  const open = () => createRuntimeDriver({getConnection:configured,initialNoteThreads:bindings,
    saveNoteThreads:rows=>{bindings=structuredClone(rows);}});
  let runtime = open();
  const calls = createAssistantRequests(), received = [], initialReads = [];
  const ask = (projectId, question, {profile='agent-a', requestId=randomUUID(), onProgress=()=>{}} = {}) =>
    calls.run('window', requestId, signal => relayProjectChat({projectId,requestId},{
      signal, connection:configured(profile), progress:onProgress,
      readNote:async (id,noteId) => {
        assert.equal(id, projectId);
        assert.equal(noteId, 'project-analysis-'+createHash('sha256').update(id).digest('hex'));
        return {id:noteId,body:'该项目的分析',projectAnalysisChat:[{id:'active',question,attempt:requestId,status:'working'}]};
      },
      readInitialMemory:async id=>{
        initialReads.push([id, profile]);
        const tasks = Array.from({length:size}, (_,i)=>({title:i===size-1 ? suffix : '历史资料'.repeat(180)}));
        return {id,ledger:{project:{id},tasks},blackboard:{tasks:[{next:suffix}]},sourceNoteIds:['filed-'+id]};
      },
      assist:(request,loadProjectMemory)=>{
        assert.equal(request.prompt, '用户本轮提问\n'+question);
        return runtime.assist(request,event=>{received.push(event);onProgress(event);},{signal,loadProjectMemory});
      },
    }));
  try {
    const first = await ask('A','检查项目会话');
    assert.deepEqual(JSON.parse(first.answer),['A',135,'初始尾项','初始尾项']);
    const foreign = await ask('B','检查项目会话');
    const foreignAgent = await ask('A','检查项目会话',{profile:'agent-b'});
    assert.notEqual(first.sourceSessionId,foreign.sourceSessionId);
    assert.notEqual(first.sourceSessionId,foreignAgent.sourceSessionId);
    const requestId=randomUUID(); let ack;
    const accepted=new Promise(resolve=>{ack=resolve;});
    const pending=ask('A','TIMEOUT',{requestId,onProgress:event=>{if(event.stage==='accepted')ack();}});
    const cancelled=assert.rejects(pending,{code:'SYSTEM_USER_CANCELLED'});
    await accepted;
    await assert.rejects(ask('A','另一个窗口'),{code:'PROJECT_CHAT_BUSY'});
    assert.deepEqual(await calls.stop('window',requestId),{requestId,stopped:true});
    await cancelled;
    assert.equal((await ask('A','检查项目会话')).sourceSessionId,first.sourceSessionId);
    await runtime.close();
    assert.doesNotMatch(JSON.stringify(bindings),/初始尾项|历史资料|检查项目会话/);
    runtime=open(); suffix='重启后任务的新状态'; size=137;
    const resumed=await ask('A','检查项目会话');
    assert.equal(resumed.sourceSessionId,first.sourceSessionId);
    assert.deepEqual(JSON.parse(resumed.answer),['continued']);
    assert.equal((await ask('B','检查项目会话')).sourceSessionId,foreign.sourceSessionId);
    assert.ok(received.some(event=>event.stage==='responding' && event.text));
    assert.doesNotMatch(JSON.stringify(received),/PRIVATE_THOUGHT/);
    assert.deepEqual(initialReads, [['A','agent-a'], ['B','agent-a'], ['A','agent-b']]);
    assert.ok(bindings.filter(([,v])=>v.projectId==='A').every(([,v])=>v.sourceNoteIds.includes('filed-A')));
    runtime.forgetProject('A');
    assert.ok(bindings.every(([,value])=>value.projectId==='B'));
    const fresh=await ask('A','检查项目会话');
    assert.deepEqual(JSON.parse(fresh.answer),['A',137,suffix,suffix]);
    assert.notEqual(fresh.sourceSessionId,first.sourceSessionId);
  } finally {await runtime.close();}
});

test('project relay rejects a missing persisted turn or a mis-scoped project before invoking an Agent',async()=>{
  const projectId='only', requestId=randomUUID(), signal=new AbortController().signal;
  for (const which of ['project','turn']) await assert.rejects(relayProjectChat({projectId,requestId},{
    signal,connection:{tool:'codex',connectionId:'user'},progress:()=>{},
    readNote:(_,noteId)=>({id:noteId,projectAnalysisChat:[{attempt:which==='turn'?'other':requestId,status:'working',question:'hello'}]}),
    readInitialMemory:()=>({id:projectId,ledger:{project:{id:'foreign'},tasks:[]},blackboard:{tasks:[]}}),
    assist:async (_,load)=>{await load({includesLegacy:true});assert.fail('Agent should never receive foreign material');},
  }),/已移除|已变化/);
});

test('project analysis changes propagate the owner on save, retry, archiving and deletion', () => {
  const id='project-analysis-a', other='project-analysis-b';
  const previous=[{id,body:'a',revision:1},{id:other,body:'b',revision:2},{id:'personal',body:'private'}];
  const turn={id:'q',status:'working',question:'q'};
  const working=[{...previous[0],projectAnalysisChat:[turn]},...previous.slice(1)];
  const complete=[{...working[0],projectAnalysisChat:[{...turn,status:'answered',reply:{text:'saved'}}]},...working.slice(1)];
  assert.deepEqual([...changedAnalysisNotes(previous,working)],[id]);
  assert.deepEqual([...changedAnalysisNotes(working,complete)],[id]);
  assert.deepEqual([...changedAnalysisNotes(complete,structuredClone(complete))],[]);
  assert.deepEqual([...changedAnalysisNotes(complete,complete.map(row=>row.id===id?{...row,archivedAt:'today'}:row))],[id]);
  assert.deepEqual([...changedAnalysisNotes(complete,complete.slice(1))],[id]);
  assert.deepEqual([...changedAnalysisNotes(previous,previous.map(row=>({...row,projectChatDraftMaterials:[{url:'draft'}]})))],[]);
});

test('project initialization replays only the completed replies owned by this provider',async()=>{
  const projectId='only', requestId=randomUUID(), signal=new AbortController().signal;
  const chat=[{id:'old',status:'answered',answer:'legacy'}, {id:'own',status:'answered',connectionId:'my-agent',answer:'my reply'},
    {id:'foreign',status:'answered',connectionId:'other',answer:'foreign'}, {id:'active',status:'working',question:'in flight'},
    {id:'stopped',status:'stopped',partial:'unfinished'}];
  for(const includesLegacy of [true,false]) await assert.rejects(relayProjectChat({projectId,requestId},{
    signal,connection:{tool:'codex',connectionId:'my-agent'},progress:()=>{},
    readNote:(_,id)=>({id,body:'body',projectAnalysisChat:[{id:'active',attempt:requestId,status:'working',question:'question'}]}),
    readInitialMemory:()=>({id:projectId,ledger:{project:{id:projectId},tasks:[],notebook:{chat}},blackboard:{tasks:[]}}),
    assist:async (_request,load)=>{
      const init=await load({includesLegacy});
      const replay=JSON.parse(init.prompt.split('\n')[1]).ledger.notebook.chat;
      assert.deepEqual(replay.map(row=>row.id), includesLegacy ? ['old','own'] : ['own']);
      throw Error('fixture checked');
    },
  }),/fixture checked/);
  assert.equal(chat.length,5);
});

test('an existing project chat receives only changed task analyses across retries, switches and desktop restart',async()=>{
  const binary=fileURLToPath(new URL('../scripts/runtime/fixtures/system-peer.mjs',import.meta.url));
  const configured=connectionId=>({tool:'codex',connectionId,binary,nodePath:process.execPath,projectPath:'/unused'});
  const initial={taskId:'a',status:'ready',attempt:'original',at:'one',report:{background:'FIRST_BACKGROUND'}};
  const updates={A:[initial], B:[]};
  const memoryReads=[],received=[];
  const goals={A:'INITIAL_REFERENCE_A',B:'INITIAL_REFERENCE_B'};
  const current=id=>({id,ledger:{project:{id,goal:goals[id]},tasks:[{title:'end'}],
    notebook:{taskIntakes:updates[id],chat:[{id:randomUUID(),status:'working',question:'CURRENT_UNSENT'}]}},
    blackboard:{tasks:[{next:'idle'}]},sourceNoteIds:[]});
  let bindings=[];
  const open=()=>createRuntimeDriver({getConnection:configured,initialNoteThreads:bindings,
    saveNoteThreads:rows=>{bindings=structuredClone(rows);}});
  let runtime=open();
  async function ask(projectId) {
    const requestId=randomUUID(),question='检查项目会话';
    const result=await relayProjectChat({projectId,requestId},{
      connection:configured('test-connection'),signal:new AbortController().signal,progress:()=>{},
      readNote:(_,id)=>({id,projectAnalysisChat:[{id:'ask',attempt:requestId,question,status:'working'}]}),
      readCurrentMemory:current,
      readInitialMemory:id=>{
        memoryReads.push(id);
        return current(id);
      },
      assist:async (request,loadProjectMemory,loadProjectUpdates)=>{
        const receipt=await runtime.assist(request,undefined,{loadProjectMemory,loadProjectUpdates:async (seen,revision)=>{
          const changes=await loadProjectUpdates(seen,revision);
          received.push({projectId,prompt:changes.prompt});
          return changes;
        }});
        const delta=received.at(-1);
        if(receipt.projectConversation==='resumed'){
          const expected=[delta.prompt,request.prompt].filter(Boolean).join('\n\n');
          assert.equal(receipt.sentPromptSha256,createHash('sha256').update(expected).digest('hex'));
        }
        return receipt;
      },
    });
    return result.sourceSessionId;
  }
  try {
    const first=await ask('A');
    updates.A.push({taskId:'b',status:'failed',attempt:'try1',at:'two',error:'读取失败'});
    assert.equal(await ask('A'),first);
    assert.match(received.at(-1).prompt,/读取失败/);
    assert.doesNotMatch(received.at(-1).prompt,/FIRST_BACKGROUND/);
    await ask('B');
    updates.A[1]={taskId:'b',status:'ready',attempt:'try2',at:'three',
      report:{background:'重试后生成的背景',steps:[{title:'核实',output:'步骤产出'}]},generatedBoardId:'board-b'};
    await runtime.close();
    runtime=open();
    assert.equal(await ask('A'),first);
    assert.match(received.at(-1).prompt,/重试后生成的背景/);
    assert.doesNotMatch(received.at(-1).prompt,/读取失败|FIRST_BACKGROUND/);
    await ask('A');
    assert.equal(received.at(-1).prompt,'');
    await ask('B');
    assert.equal(received.at(-1).prompt,'');
    updates.A.shift();
    await ask('A');
    assert.match(received.at(-1).prompt,/"removed":\["a"\]/);
    goals.A='REVISED_PROJECT_GOAL';
    assert.equal(await ask('A'),first);
    assert.match(received.at(-1).prompt,/REVISED_PROJECT_GOAL/);
    assert.doesNotMatch(received.at(-1).prompt,/INITIAL_REFERENCE|CURRENT_UNSENT|重试后生成的背景/);
    await runtime.close(); runtime=open();
    assert.equal(await ask('A'),first);
    assert.equal(received.at(-1).prompt,'','a restart keeps the digest, not a duplicate prompt');
    await ask('B');
    assert.equal(received.at(-1).prompt,'');
    assert.doesNotMatch(JSON.stringify(bindings),/REVISED_PROJECT_GOAL|INITIAL_REFERENCE/);
    assert.deepEqual(memoryReads,['A','B']);
    assert.doesNotMatch(JSON.stringify(bindings),/FIRST_BACKGROUND|读取失败|步骤产出|board-b/);
  } finally {await runtime.close();}
});

test('only the saved travel turn supplies the current project itinerary to the chat agent', async () => {
  const projectId='travel-fixture';
  for (const tripMode of [true,false,true]) {
    const requestId=randomUUID();
    let reads=0;
    const title='回程步骤 '+requestId;
    await assert.rejects(relayProjectChat({projectId,requestId,edit:tripMode,tripMode:!tripMode,outline:'foreign itinerary'}, {
      signal:new AbortController().signal, connection:{tool:'codex',connectionId:'synthetic'}, progress:()=>{},
      readNote:(_id,id)=>({id,body:'analysis body',projectTripPlan:{title},projectAnalysisChat:[{
        id:'turn',attempt:requestId,status:'working',tripMode,channel:'research',question:'这天下午怎么安排？',
      }]}),
      readTravelContext:note=>{reads++;return {instruction:'travel rules',outline:note.projectTripPlan.title};},
      assist:async request=>{
        assert.equal(reads,tripMode?1:0);
        assert.equal(request.prompt.includes(title),tripMode);
        assert.equal(request.prompt.includes('travel rules'),tripMode);
        assert.equal(request.prompt.includes('研究范围'),!tripMode);
        assert.doesNotMatch(request.prompt,/foreign itinerary|完整项目分析 Markdown 修改稿/);
        throw Error('fixture checked');
      },
    }), /fixture checked/);
  }
});

test('appointment-only memory refreshes on binding and schedule edits before any progress',()=>{
  const todo={id:'t',text:'预约核对',dueAt:'2031-04-09T01:00:00Z',association:{projectId:'p'}};
  const note={id:'calendar',todos:[todo]};
  assert.equal(changedTodoProgress([],[note]),true);
  assert.equal(changedTodoProgress([note],[{...note,body:'私人段落'}]),false);
  assert.equal(changedTodoProgress([note],[{...note,archivedAt:'today'}]),true);
  for(const change of [{association:undefined},{association:{projectId:'b'}},{associationRevision:2},{text:'重新核对'},
    {reservedMinutes:45},{dueAt:'2031-04-09T11:00:00Z'},{dayEnd:true},{completedAt:'2031-04-09T11:20:00Z'}]){
    assert.equal(changedTodoProgress([note],[{...note,todos:[{...todo,...change}]}]),true);
  }
  const snapshot={project:{id:'p'}},row={noteId:note.id,todoId:todo.id,title:todo.text};
  let changes=0;
  const sync=notes=>syncNotebookMemory(snapshot,notes,(_id,rows)=>({
    quotes:[],discussions:[],...rows.length&&{appointments:[row]},
  }),(id,mutate)=>{assert.equal(id,'p');changes++;mutate(snapshot)});
  sync([note]);sync([note]);
  assert.equal(changes,1);
  assert.deepEqual(snapshot.project.notebookMemory.appointments,[row]);
  sync([]);
  assert.equal(snapshot.project.notebookMemory,undefined);
});

test('progress memory sync ignores unrelated edits and clears archived or unbound checkbox sources',()=>{
  const todo={id:'t',progress:[{id:'p',text:'一次核对'}]};
  const before=[{id:'note',todos:[todo]}];
  assert.equal(changedTodoProgress(before,[{...before[0],title:'无关修改',body:'无关修改'}]),false);
  assert.equal(changedTodoProgress(before,[{...before[0],archivedAt:'today'}]),true);
  assert.equal(changedTodoProgress(before,[]),true);
  assert.equal(changedTodoProgress(before,[{id:'note',todos:[{...todo,id:'other'}]}]),true);
  assert.equal(changedTodoProgress(before,[{id:'note',todos:[{...todo,progress:[{id:'p',text:'更正'}]}]}]),true);
  for(const change of [{association:{projectId:'p'}},{dueAt:'2031-04-01T09:00:00Z'},{dayEnd:true},
    {scheduleTitle:'新日程标题'},{completedAt:'2031-04-01T08:55:00Z'}]){
    assert.equal(changedTodoProgress(before,[{id:'note',todos:[{...todo,...change}]}]),true);
  }
  const p={id:'p',goalSource:'selection',description:'https://github.com/org/example'};
  assert.equal(projectMemoryLocations({project:p})?.repositoryUrl,undefined);
});

test('ordinary edits skip linked projects unless the quote, discussion or cited source changes',()=>{
  const quote={id:'q',projectId:'quoted',text:'摘录'};
  const source={id:'ref',title:'来源',body:'会议时间',revision:2,attachments:[{id:'file',size:5}],
    history:[{revision:1,body:'会议'}]};
  const discussion={id:'d',discussionProjectId:'reviewed',answer:'时间待定',
    memoryRefs:[{kind:'passage',noteId:'ref',revision:1,start:0,end:2}]};
  const attachment={id:'a',discussionProjectId:'files',attachmentRefs:[{noteId:'ref',revision:2,fileId:'file'}]};
  const n={id:'note',body:'原文',title:'草稿',projectQuotes:[quote],expansions:[discussion,attachment]};
  const another={id:'other',body:'无关'};
  const before=[n,source,another];
  const affected=(note=n,ref=source,other=another)=>[...changedRecordProjects(before,structuredClone([note,ref,other]))].sort();
  assert.deepEqual(affected(n,source,{...another,body:'改动'}),[]);
  assert.deepEqual(affected({...n,body:'改正文',libraryStarred:true}),[]);
  assert.deepEqual(affected({...n,title:'新标题'}),['quoted']);
  assert.deepEqual(affected({...n,projectQuotes:[{...quote,projectId:'new'}]}),['new','quoted']);
  assert.deepEqual(affected({...n,expansions:[{...discussion,answer:'更新'},attachment]}),['reviewed']);
  assert.deepEqual(affected({...n,expansions:[attachment]}),['reviewed']);
  assert.deepEqual(affected({...n,archivedAt:'today'}),['files','quoted','reviewed']);
  for(const ref of [{...source,history:[]},{...source,archivedAt:'today'},{...source,attachments:[]},{...source,revision:3}]){
    assert.deepEqual(affected(n,ref),['files','reviewed']);
  }
  assert.deepEqual([...changedRecordProjects(before,[n,another])].sort(),['files','reviewed']);
  assert.deepEqual([...changedRecordProjects([n,another],before)].sort(),['files','reviewed']);
});

test('a moved or withdrawn collection refreshes both affected ledgers, not unrelated typing',()=>{
  const note={id:'n',records:[{id:'c',project:{id:'one'},body:'first'}]};
  assert.deepEqual([...changedRecordProjects([note],[{...note,body:'typing'}])],[]);
  assert.deepEqual([...changedRecordProjects([],[note])],['one']);
  assert.deepEqual([...changedRecordProjects([note],[{...note,archivedAt:'now'}])],['one']);
  assert.deepEqual([...changedRecordProjects([note],[])],['one']);
  assert.deepEqual([...changedRecordProjects([note],[{...note,records:[{...note.records[0],project:{id:'two'}}]}])],['one','two']);
  const id='project-analysis-test',base={id,revision:1};
  for(const key of ['collectionChoices','collectionReview','projectOutcome','projectGuideEdits','projectTripPlan','projectCriteriaCards','projectTaskBriefs'])
    assert.deepEqual([...changedAnalysisNotes([base],[{...base,[key]:{new:true}}])],[id]);
  const snapshot={project:{id:'one'}};
  let writes=0;
  const refresh=notes=>syncNotebookMemory(snapshot,notes,(_,items)=>({quotes:[],discussions:[],
    ...(items.length&&{projectPlan:{total:items.length}})}),(_,change)=>{writes++;change(snapshot);});
  refresh([note]); refresh([note]); assert.equal(writes,1);
  assert.equal(snapshot.project.notebookMemory.projectPlan.total,1);
  refresh([]); assert.equal(writes,2);
  assert.equal(snapshot.project.notebookMemory,undefined);
});

test('card-only changes synchronize and clearing the last requirement removes the projection',()=>{
  const snapshot={project:{id:'p'}},before={id:'project-analysis-p',revision:3};
  const one={...before,projectCriteriaCards:{k:{version:1,detail:'六块屏幕'}}};
  const two={...before,projectCriteriaCards:{k:{version:2,detail:'九块屏幕'}}};
  assert.deepEqual([...changedAnalysisNotes([one],[two])],[before.id]);
  assert.deepEqual([...changedAnalysisNotes([two],[before])],[before.id]);
  let count=0;
  const sync=note=>syncNotebookMemory(snapshot,[note],(_,[source])=>({quotes:[],discussions:[],
    taskRequirements:source.projectCriteriaCards&&{t:{criterionNotes:[source.projectCriteriaCards.k]}}}),
    (id,apply)=>{assert.equal(id,'p');count++;apply(snapshot);});
  sync(one);sync(two);sync(two);
  assert.equal(count,2);
  assert.equal(snapshot.project.notebookMemory.taskRequirements.t.criterionNotes[0].detail,'九块屏幕');
  sync(before);
  assert.equal(snapshot.project.notebookMemory,undefined);
});

test('writing preserves complete linked criteria ahead of old replies, sibling records and noisy tasks',()=>{
  const sub='north',owner={project:'p',sub},scope={id:sub},noteId='n';
  const detail='六块屏幕。'+'核对原材料。'.repeat(70)+'布展配置须于 2 月 12 日前完成。';
  const tasks=Array.from({length:28},(_,i)=>({key:'other'+i,title:'另一个安排',subproject:scope}));
  const writingTasks=Object.fromEntries(tasks.map(t=>[t.key,{matched:true,requirements:{cards:[{detail:'长说明'.repeat(600)}]}}]));
  tasks.push({key:'chosen',subproject:scope,title:'开场讲稿'},{key:'west',subproject:{id:'west'},title:'别组标题'},
    {key:'cancelled',subproject:scope,title:'已取消',state:'cancelled'});
  writingTasks.chosen={linked:true,confirmed:true,answer:'旧稿采用四块屏。',requirements:{
    cards:[{original:'讲稿',title:'展项',summary:'一分钟开场',tags:['主题'],detail}],
    plan:'照读一段',delivery:'讲稿一份',background:'活动重点',standards:['不虚构展项']}};
  for(const key of ['west','cancelled'])writingTasks[key]={linked:true,requirements:{cards:[{detail:'不可引用的说明'}]}};
  const discussion={id:'p',ledger:{project:{id:'p',name:'测试项目'},subprojects:[scope,{id:'west'}],tasks},
    writingTasks,blackboard:{tasks:[]}};
  const packet=studioMemoryPacket(discussion,owner,noteId);
  const facts=JSON.parse(packet.slice(packet.indexOf('\n')+1));
  const [main]=facts.当前任务要求;
  assert.equal(main.任务,'chosen');
  assert.equal(main.验收说明[0].细节,detail);
  assert.equal(main.验收说明[0].简述,'一分钟开场');
  assert.deepEqual(main.验收说明[0].标签,['主题']);
  assert.equal(main.验收方案,'照读一段');
  assert.equal(facts.任务材料[0].已确认回复非验收,'旧稿采用四块屏。');
  assert(facts.未列出的要求数>0);
  assert(packet.indexOf('六块屏幕')<packet.indexOf('四块屏'));
  assert.match(packet,/不能覆盖用户要求/);
  assert.doesNotMatch(packet,/别组标题|不可引用的说明/);
  assert.doesNotMatch(travelMemoryPacket(discussion,owner,noteId),/六块屏幕|四块屏|验收说明/);
});

test('a project follow-up combines scoped conversation and calendar facts without promoting guesses',()=>{
  const sub='hall',owner={project:'p',sub},at='2031-04-09T00:30:00.000Z',scheduledAt='2031-04-09T02:00:00.000Z';
  const tasks=Array.from({length:26},(_,i)=>({key:'job-'+i,title:'任务 '+i,subproject:{id:sub}}));
  const text='负责人现在有空了，可以演示了';
  const discussion={id:'p',ledger:{project:{id:'p',name:'布展'},subprojects:[{id:sub,name:'主厅'},{id:'other',name:'别组'}],
    tasks:[...tasks,{key:'outside',title:'别组任务',subproject:{id:'other'}}],
    notebook:{conversations:[{noteId:'n',turnId:'r',sub,at,request:text,suggestion:'可以试试录屏',review:true}]}},
    blackboard:{tasks:[],confirmedDecisions:[{taskKey:'job-25',text:'保留原预约'}]},
    recentProgress:[
      {sub,at,title:'展柜灯光',text,scheduledAt,scheduled:'2031-04-09 10:00',source:{todo:'one'},done:false,
        sameRequest:{noteId:'n',turnId:'r'},prior:{at,text:'请等负责人确认时间'},raw:'隐藏的调试内容'},
      {sub,at,task:'job-25',title:'任务 25',text:'补充到场记录',done:true,nextStep:'已撤销的后续安排',review:true},
      {sub,at,task:'outside',text:'误传的其他任务'},{sub:'other',at,text:'其他厅进展'},
      {sub,at,task:'gone',text:'已经移除的任务'},
    ]};
  const raw=JSON.stringify(discussion);
  const packet=studioMemoryPacket(discussion,owner,'new');
  const facts=JSON.parse(packet.slice(packet.indexOf('\n')+1));
  assert.equal(facts.近期进展.length,2);
  assert.equal(facts.近期进展[0].预约时刻,scheduledAt);
  assert.equal(facts.近期进展[0].记录时间,at);
  assert.equal(facts.近期进展[1].待核对,true);
  assert.equal(facts.关联会话[0].用户原话见进展,1);
  assert.equal(packet.split(text).length,2);
  assert.match(packet,/请等负责人确认时间/);
  assert.match(packet,/未确认建议.*可以试试录屏/);
  assert.match(packet,/保留原预约/);
  assert.doesNotMatch(packet,/隐藏的调试|误传的|其他厅|已经移除|已撤销的|别组/);
  assert.doesNotMatch(travelMemoryPacket(discussion,owner,'trip'),/近期进展|负责人现在|录屏|补充到场/);
  assert.equal(JSON.stringify(discussion),raw);
});

test('ordinary chat changes, requirement updates and receipt deletion refresh notebook memory',()=>{
  const owned={id:'n',studio:{kind:'note',turns:[],work:{owner:{project:'p'}}}};
  const answered=structuredClone(owned);
  answered.studio.turns.push({id:'1',question:'核实口径',result:{shape:{answer:'待确认'}}});
  const approved=structuredClone(answered);
  approved.studio.work.production={version:1,scope:'project',brief:{format:'html',goal:'商定展期'}};
  const archived=structuredClone(approved);
  archived.studio.work.production.editions=[{revision:3,at:'2031-01-03',scope:'project',format:'html'}];
  for(const [a,b] of [[owned,answered],[answered,approved],[approved,archived],[archived,{...archived,archivedAt:'2031-01-04'}]])
    assert.deepEqual([...changedRecordProjects([a],[b])],['p']);
  const moved=structuredClone(archived);
  moved.studio.work.owner.project='q';
  assert.deepEqual([...changedRecordProjects([archived],[moved])].sort(),['p','q']);
  const snapshot={project:{id:'p'}};
  let count=0;
  const sync=(rows)=>syncNotebookMemory(snapshot,[],()=>({quotes:[],discussions:[],...rows}),(id,edit)=>{
    assert.equal(id,'p');count++;edit(snapshot);
  });
  const conversations=[{request:'一次用户要求'}],deliverables=[{goal:'商定展期'}];
  sync({conversations});sync({conversations});
  assert.equal(count,1);
  sync({deliverables});
  assert.deepEqual(snapshot.project.notebookMemory.deliverables,deliverables);
  sync({});
  assert.equal(snapshot.project.notebookMemory,undefined);
  assert.equal(count,3);
});

test('project handoff binds the stored recipient to the live connection and passes a scoped excerpt alongside fresh memory',async()=>{
  const {selectedChatConnection}=await import('./app/assistant-protocol.mjs');
  const a={connectionId:'a',tool:'codex'},b={connectionId:'b',tool:'claude',agentId:'writer'};
  const pick=(id,rows=[a,b])=>selectedChatConnection([a,b],rows,id);
  assert.equal(pick('b'),b);
  for(const rows of [[a],[a,{...b,agentId:'unknown'}],[{...b,health:{connectionId:'b',expiresAt:'2099-01-01',canStart:false}}]])
    assert.throws(()=>pick('b',rows),/重新选择/);
  const projectId='test',requestId=randomUUID(),turn={id:'new',attempt:requestId,question:'请继续',status:'working',agentConnectionId:'b'};
  const deps={connection:b,signal:new AbortController().signal,progress:()=>{},agentRelay:true,
    readNote:(_,id)=>({id,projectAnalysisChat:[{id:'first'},turn]}),
    projectChatHandoff:(rows,current)=>{assert.equal(rows.at(-1),current);return '上轮公开方案'},
    readInitialMemory:()=>({id:projectId,ledger:{project:{id:projectId,goal:'最新目标'},tasks:[],notebook:{chat:[]}},blackboard:{tasks:[]}}),
    assist:async(req,load)=>{
      assert.equal(req.connectionId,deps.connection.connectionId);
      assert.match(req.prompt,/上轮公开方案/);
      assert.match(req.prompt,/请继续/);
      assert.match((await load({includesLegacy:false})).prompt,/最新目标/);
      throw Error('handoff checked');
    }};
  await assert.rejects(relayProjectChat({projectId,requestId,agentConnectionId:'b'},deps),/handoff checked/);
  for(const id of ['a',undefined])await assert.rejects(relayProjectChat({projectId,requestId,agentConnectionId:id},deps),/接手 Agent/);
  delete turn.agentConnectionId;
  turn.agentAutomatic=true;
  deps.connection=a;
  await assert.rejects(relayProjectChat({projectId,requestId},deps),/handoff checked/);
  await assert.rejects(relayProjectChat({projectId,requestId,agentConnectionId:'b'},deps),/接手 Agent/);
});
