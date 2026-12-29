import {priorityStartAction,startConfirmedTask,taskQuestionSession} from '../src/data/taskConfirmation';
import {executionQuestion} from '../src/data/derive';
import { asksToContinueTask, planTaskContinuation, resolveTaskContinuation } from '../ui/workbench/taskChatContinuation';
import { workbenchCoverage } from '../src/data/workbenchDeliveryChecks';
import assert from 'node:assert/strict';
import { LocalWorkdeckDataSource } from '../src/data/repository';
import { createRuntimeDataSource } from '../src/data/runtimeDataSource';
import { sendNoteDispatch } from '../src/data/sendNoteDispatch';
import { formatBriefLists } from '../ui/workbench/formatBriefLists';
import { criterionKey, submissionRequirements } from '../src/data/projections/taskRequirements';
import { criteriaEditReason } from '../src/data/projections/taskBriefData';
import { applyCollaboration, estimateTokens } from '../src/data/collaboration';
import { findWorkbenchFile,readWorkbenchTaskBrief } from '../src/data/workbenchTaskBrief';
import { blankPart,briefKey,briefSources,type BriefBook } from '../src/data/projections/taskBriefData';
import { analysisNoteId } from '../ui/workbench/projectAnalysisNotes';
import { analysisAdmission } from '../src/data/projections/analysisTaskExecution';
import { noteTaskKey } from '../src/data/noteTaskSource';
import { KNOWLEDGE_STORAGE_KEY } from '../src/data/knowledgeNotes';
import { projectMaterialPrompt, projectReceiptFiles } from '../src/data/taskMaterialContext';
import type { RuntimeDriver, RuntimeEvent, RuntimeRunInput } from '../src/data/runtimeContracts';
const values=new Map<string,string>();Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:(k:string)=>values.get(k)??null,setItem:(k:string,v:string)=>values.set(k,v),removeItem:(k:string)=>values.delete(k)}});
async function testWorkbenchTaskDispatch() {
  values.clear();
  const base=new LocalWorkdeckDataSource();
  const project=(await base.createProject({name:'街区阅读'})).projectId!;
  await base.registerAgent({id:'codex',name:'Codex',short:'Codex',color:'#222222'});
  assert.equal(formatBriefLists('请交付：① 第一份；② 第二份'), '请交付：\n\n① 第一份；\n\n② 第二份');
  assert.equal(formatBriefLists('1. 已排版\n2. 保留原样'), '1. 已排版\n2. 保留原样');
  assert.equal(formatBriefLists('版本 3.1 与 4.0'), '版本 3.1 与 4.0');
  const requirements='访谈对象、地点、记录格式均需在出发前确定。\n\n## 三、输出物\n1. 访谈记录.xlsx\n2. 走访说明.md';
  const task=(await base.createTaskWithAttachments(requirements,[],project,{
    title:'街区阅读 · 项目分析',key:noteTaskKey(analysisNoteId(project),0,requirements),noteSource:{noteId:analysisNoteId(project),lineIndex:0},
  })).taskId!;
  const source=(await base.createTaskWithAttachments('收集提纲',[],project)).taskId!;
  base.mutateRuntimeProject(project,s=>{
    const result=applyCollaboration(s,{projectId:project,idempotencyKey:'source-answer',taskId:source,
      expectedVersion:s.collaboration!.tasks[source].version,type:'submit',payload:{body:'按楼层登记书目与访谈时间',title:'走访手册'}},{kind:'human'});
    assert.ok(result.ok,result.message);
  });
  const snapshot=(await base.getProjectSnapshot(project))!;
  const ref=briefSources(snapshot).find(s=>s.ref.task===source);
  assert.ok(ref,'the handoff selected from the drawer has a versioned result');
  const file={id:'worksheet-file',name:'登记表.xlsx',size:512,type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',sha256:'a'.repeat(64)};
  const book:BriefBook={[briefKey(task)]:{background:{...blankPart,text:''},plan:{...blankPart,text:''}}};
  const parts=book[briefKey(task)];
  const note={id:analysisNoteId(project),title:'街区阅读',body:requirements,createdAt:'now',updatedAt:'now',revision:1,
    attachments:[],expansions:[],history:[],projectTaskBriefs:book,projectAnalysisChat:[{id:'message-1',materials:[{kind:'file',file}]}]};
  const links:Record<string,{kind:'builtin';id:string}>={};
  const lib={schema:1 as const,notes:[note],decisions:[],taskWorkflowLinks:links};
  const calls:RuntimeRunInput[]=[];
  const controls:{runId:string;action:string;prompt?:unknown}[]=[];
  let incoming=(_event:RuntimeEvent)=>{};
  let changeDuringPreparation=false;
  const runtime=createRuntimeDataSource(base,{
    subscribe(listener){incoming=listener;return ()=>{};},listRuns:()=>[],scan:async()=>({sessions:[]}),
    control:async(runId,action,payload)=>{controls.push({runId,action,prompt:payload?.prompt});return {};},

    readTaskBrief:(s,t,i,required)=>readWorkbenchTaskBrief(s,lib,t,i,required),
    prepareBriefFiles:async(_input,files)=>{
      assert.deepEqual(files,[file]);
      if(changeDuringPreparation)parts.background!.version++;
      return [{...file,path:'/verified/project/登记表.xlsx'}];
    },
    run:async input=>{
      calls.push(input);
      return {runId:'brief-run',sessionId:'brief-session',connectionId:input.connectionId,acceptedAt:new Date().toISOString()};
    },
  });
  try {
    await runtime.bindRuntimeConnection('codex',{tool:'codex',connectionId:'brief-agent',projectPath:'/verified/project'});
    assert.deepEqual(snapshot.tasks[task].sessionIds,[],'creation is manual and must never dispatch');
    const start=()=>runtime.dispatchProjectTask(project,task,'codex',undefined,true);
    const incomplete = readWorkbenchTaskBrief(snapshot,lib,task,undefined,true)!;
    assert(incomplete.missing.includes('background'));
    assert.match(incomplete.prompt,/部分任务字段尚未填写/);
    parts.background!.extra=[{storage:project,file}];
    const needsPlan = readWorkbenchTaskBrief(snapshot,lib,task,undefined,true)!;
    assert(needsPlan.missing.includes('plan'));
    assert.match(needsPlan.prompt,/验收方案由你拟定/);
    assert(!needsPlan.missing.includes('background'));
    parts.plan!.refs=[{...ref.ref,signature:'stale'}];
    assert.match((await start()).message!,/版本已变化/);
    parts.plan!.refs=[ref.ref];
    assert.deepEqual(findWorkbenchFile(snapshot,lib,{kind:'message',id:'message-1'},file.id),file);
    assert.equal(findWorkbenchFile(snapshot,lib,{kind:'message',id:'wrong-turn'},file.id),undefined);
    assert.deepEqual(findWorkbenchFile(snapshot,lib,{kind:'brief',taskId:task,section:'background'},file.id),file);
    assert.equal(findWorkbenchFile(snapshot,lib,{kind:'brief',taskId:source,section:'background'},file.id),undefined);
    assert.match(readWorkbenchTaskBrief(snapshot,lib,task)!.prompt,/"workflows":\[\]/);
    assert.match(readWorkbenchTaskBrief(snapshot,lib,task)!.prompt,/访谈记录\.xlsx.*走访说明\.md/);
    parts.deliverable={...blankPart,text:'交付用户确认的访谈地图 HTML'};
    links[JSON.stringify([project,task,null])]={kind:'builtin',id:'japan-travel'};
    changeDuringPreparation=true;
    assert.match((await start()).message!,/已更新/);
    assert.equal(calls.length,0);
    changeDuringPreparation=false;
    const beforeRevision=(await base.getProjectSnapshot(project))!.collaboration!;
    const owner=beforeRevision.tasks[task];
    const spec=beforeRevision.specs.find(spec=>spec.key===task && spec.revision===owner.specRevision)!;
    const updated=await base.collaborate({type:'revise_task',projectId:project,taskId:task,
      idempotencyKey:'criteria-edit',expectedVersion:owner.version,
      payload:{goal:spec.goal,criteria:['修订后只验收带数据源的地图'],reason:criteriaEditReason}});
    assert.ok(updated.ok,updated.message);
    const savedCheck={title:'资料来源',summary:'核对页码',detail:'每处标清出处和日期',tags:[],version:1};
    Object.assign(note,{projectCriteriaCards:{[criterionKey(task,'修订后只验收带数据源的地图')]:savedCheck}});
    const longBrief='用每条采访记录核对出处。'.repeat(1000)+'完整资料结束标记';
    parts.background!.text=longBrief;
    const result=await start();
    assert.ok(result.ok,result.message);
    assert.equal(calls.length,1);
    assert.ok(estimateTokens(calls[0].prompt)>16000, 'required workbench instructions exceed the old retrieval-derived limit');
    assert.ok(calls[0].prompt.includes(longBrief),'the full brief reaches the agent');
    assert.match(calls[0].prompt,/"验收标准":\["修订后只验收带数据源的地图"\]/);
    assert.match(calls[0].prompt,/按楼层登记书目与访谈时间/);
    assert.ok(calls[0].prompt.includes('/verified/project/登记表.xlsx'));
    assert.match(calls[0].prompt,/日本行前规划/);
    assert.match(calls[0].prompt,/交付用户确认的访谈地图 HTML/);
    assert.ok(calls[0].prompt.includes(requirements));
    assert.match(calls[0].prompt,/"steps":\[\{/);
    const session=(await base.getProjectSnapshot(project))!.sessions[result.sessionId!];
    assert.equal(session.runtime?.context.prompt,calls[0].prompt);
    assert.equal(session.runtime?.preparedInputs?.[0].sha256,file.sha256);
    parts.background!.text='之后编辑的资料';
    assert.ok(calls[0].prompt.includes(savedCheck.detail));
    savedCheck.detail='改版后在附录说明';
    savedCheck.version++;
    assert.doesNotMatch(session.runtime!.context.prompt,/之后编辑/);
    assert.match(calls[0].prompt,/criterionChecks/);
    const runId=session.runtime!.runId!,sessionId=session.source!.sessionId;
    let sequence=0;
    function event(value:Partial<RuntimeEvent>) {
      sequence++;
      incoming({id:'brief-event-'+sequence,runId,sessionId,sequence,at:new Date(Date.now()+sequence*5000).toISOString(),...value});
    }
    event({status:'running'});event({status:'paused',stoppedConfirmed:true});
    await runtime.flushRuntime();
    const paused=(await base.getProjectSnapshot(project))!;
    const choices=[{taskId:task,key:task,title:'街区阅读 · 项目分析'},{taskId:source,key:source,title:'收集提纲'}];
    assert(asksToContinueTask('继续街区阅读 · 项目分析',choices.map(choice=>choice.title)));
    assert(!asksToContinueTask('如何继续执行？'));
    assert.equal(resolveTaskContinuation(paused,choices,'继续执行，保留访问记录').target?.taskId,task);
    assert.equal(resolveTaskContinuation(paused,choices,'继续收集提纲',{taskId:task}).target?.taskId,source,'named task outranks stale composer scope');
    assert.equal(resolveTaskContinuation(paused,choices,'继续另一个任务').options?.length,1,'unrecognized explicit target is not guessed');
    assert.equal(resolveTaskContinuation(paused,[...choices,{taskId:source,key:'duplicate',title:choices[0].title}],'继续街区阅读 · 项目分析').options?.length,2);
    const route=planTaskContinuation(paused,{taskId:task});
    assert('session' in route && route.action==='resume' && route.session.id===session.id);
    const chat={prompt:'继续执行，保留访问记录',chatContinuation:true,chatTurnId:crypto.randomUUID()};
    const resumed=await runtime.controlSession(session.id,'resume',chat);
    assert(resumed.ok,resumed.message);
    assert.equal(controls.at(-1)?.runId,runId);
    assert.match(String(controls.at(-1)?.prompt),/继续执行，保留访问记录/);
    assert.match(String(controls.at(-1)?.prompt),/按楼层登记书目与访谈时间/);
    assert.match(String(controls.at(-1)?.prompt),/登记表.xlsx/);
    assert.match(String(controls.at(-1)?.prompt),/修订后只验收带数据源的地图/);
    assert.doesNotMatch(String(controls.at(-1)?.prompt),/之后编辑/);
    assert((await runtime.controlSession(session.id,'resume',chat)).ok);
    assert.equal(controls.filter(control=>control.action==='resume').length,1);
    event({status:'running'});
    const binding=session.runtime!.collaboration!;
    const submission={schemaVersion:'quandeck.runtime.v1',binding,kind:'result',idempotencyKey:'no-checks',payload:{title:'访谈地图',body:'地图正文',planCheck:'按照楼层登记手册复核了采访日期'}};
    event({submission});
    await runtime.flushRuntime();
    const omitted=(await base.getProjectSnapshot(project))!;
    assert.equal(omitted.sessions[session.id].runtime?.submissionIssue?.code,'WORKBENCH_CRITERIA_REQUIRED');
    assert(!omitted.collaboration!.artifacts.some(artifact=>artifact.title==='访谈地图'));
    const checks=[{index:0,outcome:'supported',evidence:'访谈地图第一节列出数据源'}];
    assert(workbenchCoverage(session.runtime!.workbenchContract,{body:'地图正文',planCheck:submission.payload.planCheck,criterionChecks:[{...checks[0],outcome:'missing'}]}).error);
    event({submission:{...submission,idempotencyKey:'with-checks',payload:{...submission.payload,criterionChecks:checks}}});
    await runtime.flushRuntime();
    const checked=(await base.getProjectSnapshot(project))!;
    const submitted=checked.collaboration!.submissions.find(row=>row.key===task);
    const frozen=submissionRequirements(checked,submitted);
    assert.equal(frozen?.criterionNotes?.[0]?.detail,'每处标清出处和日期');
    assert.equal(submissionRequirements(checked,{...submitted!,specRevision:submitted!.specRevision+1}),undefined);
    assert.equal(submissionRequirements(checked,{...submitted!,key:source}),undefined);
    assert.match(checked.collaboration!.artifacts.find(artifact=>artifact.title==='访谈地图')?.body??'',/验收方案执行记录[\s\S]*按照楼层登记手册[\s\S]*验收标准对照[\s\S]*访谈地图第一节列出数据源/);

  }finally{runtime.dispose();}
}
async function testFreshWorkbenchSubtasks(agent: 'codex'|'workbuddy') {
  values.clear();
  const base = new LocalWorkdeckDataSource();
  const other = (await base.createProject({name:'其他项目'})).projectId!;
  await base.createTaskWithAttachments('外部项目专用记录', [], other);
  const project = (await base.createProject({name:'本地子任务验收'})).projectId!;
  await base.registerAgent({id:agent,name:agent,short:'C',color:'#222222'});
  const root = (await base.createTaskWithAttachments('准备采访', [], project)).taskId!;
  const left = (await base.addManualSubtask(root,root,'整理提纲')).itemId!;
  const right = (await base.addManualSubtask(root,root,'整理名册')).itemId!;
  let listener = (_event: RuntimeEvent) => {};
  const calls: RuntimeRunInput[] = [];
  const book: BriefBook = {};
  for (const item of [left,right]) book[briefKey(root,item)] = {
    background:{...blankPart,text:'编辑背景'+item},plan:{...blankPart,text:'编辑方案'+item},
  };
  const lib = {schema:1 as const,notes:[{id:analysisNoteId(project),title:'项目分析',body:'',createdAt:'now',
    updatedAt:'now',revision:1,attachments:[],history:[],expansions:[],projectTaskBriefs:book}],decisions:[]};
  const runtime = createRuntimeDataSource(base,{
    subscribe(fn){listener=fn;return ()=>{};},listRuns:()=>[],scan:async()=>({sessions:[]}),control:async()=>({}),
    readTaskBrief:(s,t,i,required)=>readWorkbenchTaskBrief(s,lib,t,i,required),
    run:async input=>{
      calls.push(input);
      return {runId:'attempt-'+calls.length,sessionId:input.sourceSessionId ?? 'source-'+calls.length,connectionId:input.connectionId,acceptedAt:new Date().toISOString()};
    },
  });
  try {
    await runtime.bindRuntimeConnection(agent,{tool:agent,connectionId:'subtask-agent',projectPath:'/verified/subtasks'});
    const first = await runtime.dispatchProjectTask(project,root,agent,left,true);
    assert.ok(first.ok,first.message);
    assert.match(calls[0].prompt,/协作黑板/);
    assert.ok(calls[0].prompt.includes('编辑背景'+left));
    assert.equal(calls[0].sourceSessionId,undefined);
    const newTask = (await base.createTaskWithAttachments('后来登记的回访',[],project)).taskId!;
    const second = await runtime.dispatchProjectTask(project,root,agent,right,true);
    assert.ok(second.ok,second.message);
    const boardFor = (call:RuntimeRunInput) => call.prompt.split('协作黑板（当前待办，按标识查阅台账）\n').at(-1)!;
    assert.ok(boardFor(calls[1]).includes(newTask));
    assert.ok(calls[1].prompt.includes('编辑方案'+right));
    assert.equal(calls[1].sourceSessionId,undefined);
    listener({id:'failure',at:new Date(Date.now()+500).toISOString(),sequence:1,runId:'attempt-1',sessionId:'source-1',status:'failed',stoppedConfirmed:true});
    await runtime.flushRuntime();
    const failed=(await base.getProjectSnapshot(project))!;
    assert.equal(analysisAdmission(failed,failed.tasks[root],undefined,left).retrySession?.id,first.sessionId);
    book[briefKey(root,left)].plan!.text='修订后的采访方案';
    const retried = await runtime.retryDispatch(first.sessionId!,true,'继续整理提纲，补充来源');
    assert.ok(retried.ok,retried.message);
    assert.equal(calls.length,3);
    assert.equal(calls[2].resumeFromRunId,agent==='workbuddy'?'attempt-1':undefined);
    assert.equal(calls[2].sourceSessionId,agent==='workbuddy'?'source-1':undefined);
    assert.ok(boardFor(calls[2]).includes(newTask));
    assert.match(calls[2].prompt,/后来登记的回访/);
    assert.match(calls[2].prompt,/修订后的采访方案/);
    assert.match(calls[2].prompt,/继续整理提纲，补充来源/);
    for (const call of calls) assert.doesNotMatch(call.prompt,/外部项目专用记录/);
    const snapshot=(await base.getProjectSnapshot(project))!;
    assert.equal(snapshot.sessions[first.sessionId!].source?.sessionId,'source-1');
    assert.equal(snapshot.sessions[second.sessionId!].source?.sessionId,'source-2');
    const successor=snapshot.sessions[first.sessionId!].runtime?.handedOffTo;
    if (agent==='workbuddy') {
      assert.equal(snapshot.sessions[first.sessionId!].runtime?.runId,'attempt-3');
      assert.equal(snapshot.sessions[first.sessionId!].previousTurns?.at(-1)?.runtime.runId,'attempt-1');
      assert.equal(successor,undefined);
    } else assert.ok(successor && snapshot.sessions[successor].source?.sessionId==='source-3');
  } finally {runtime.dispose();}
}
async function testMaterialRecallOnStart() {
  values.clear();
  const base = new LocalWorkdeckDataSource();
  const projectId = (await base.createProject({name:'公开样例项目 Orbit',description:'编写轮班手册',
    setup:{requestId:crypto.randomUUID(),tasks:[],background:'受众是首次值班的同事',understanding:{
      summary:'每个角色都需要独立交接单',sourceId:'fixture:approved',attachments:[],
      recommendations:[{id:'fixture:blue-tag',title:'旧班表',kind:'笔记',quote:'蓝签交给早班',
        reason:'适合现有交接流程',use:'给早班交接单标蓝'}],
    }}})).projectId!;
  await base.registerAgent({id:'codex',name:'Codex',short:'Codex',color:'#111111'});
  const calls:RuntimeRunInput[] = [];
  const runtime = createRuntimeDataSource(base, {
    subscribe:()=>()=>{}, listRuns:()=>[], scan:async()=>({sessions:[]}), control:async()=>({}),
    prepareReceiptFiles:async input=>{
      assert.deepEqual(input.ids,['receipt-file']);
      return [{id:'receipt-file',name:'复核表.txt',path:'/verified/project/复核表.txt'}];
    },
    run:async input => {
      calls.push(input);
      return {runId:'recall-run-'+calls.length,sessionId:'recall-source-'+calls.length,
        connectionId:input.connectionId,acceptedAt:new Date().toISOString()};
    },
  });
  try {
    await runtime.bindRuntimeConnection('codex',{tool:'codex',connectionId:'recall-test',projectPath:'/verified/project'});
    const at = '2026-01-01T09:00:00.000Z';
    function receipt(id:string,project?:string) {
      const body = '向同事收集 Orbit 轮班记录';
      return {id,title:'资料来源',body,createdAt:at,updatedAt:at,revision:1,attachments:[],expansions:[],history:[],
        todos:[{id:'todo-'+id,lineIndex:0,text:body,dueAt:at,createdAt:at,completedAt:at,
          outcome:{at,text:'Orbit '+id+' 已收到',url:'https://example.com/'+id,projectId:project}}]};
    }
    values.set(KNOWLEDGE_STORAGE_KEY,JSON.stringify({schema:1,decisions:[],notes:[
      receipt('public-example',projectId),receipt('foreign-example','different-project'),
      ...[1,2,3,4].map(i=>receipt('private-'+i)),
    ]}));
    const ordinary = (await base.createTaskWithAttachments('编写 Orbit 轮班文案',[],projectId)).taskId!;
    const first = await runtime.dispatchProjectTask(projectId,ordinary,'codex');
    assert(first.ok,first.message);
    const text = '复核 Orbit 轮班数据';
    const second = await sendNoteDispatch(runtime,{projectId,text,origin:{
      title:'草稿',key:noteTaskKey('draft',0,text),noteSource:{noteId:'draft',lineIndex:0},dispatch:{agentId:'codex',logic:[]},
    }});
    assert(second.ok,second.message);
    assert.equal(calls.length,2);
    for (const call of calls) {
      for (const source of ['编写轮班手册','受众是首次值班的同事','每个角色都需要独立交接单','蓝签交给早班','给早班交接单标蓝']) {
        assert(call.prompt.includes(source),source);
      }
      assert.match(call.prompt,/向同事收集 Orbit 轮班记录/);
      assert.match(call.prompt,/https:\/\/example.com\/public-example/);
      assert.doesNotMatch(call.prompt,/foreign-example|private-\d/);
    }
    const snapshot = await base.getProjectSnapshot(projectId);
    assert(snapshot);
    assert.equal(snapshot.sessions[first.sessionId!]!.runtime!.context.prompt,calls[0].prompt);
    const unrelated = (await base.createTaskWithAttachments('清点会议室座位',[],projectId)).taskId!;
    assert.equal(projectMaterialPrompt((await base.getProjectSnapshot(projectId))!,unrelated),'');
    const raw=JSON.parse(values.get(KNOWLEDGE_STORAGE_KEY)!);
    const firstReceipt=raw.notes[0].todos[0].outcome;
    firstReceipt.files=[{id:'receipt-file',name:'复核表.txt',type:'text/plain',size:4}];
    // Only an explicit reference to the task grants it the local file.
    values.set(KNOWLEDGE_STORAGE_KEY,JSON.stringify(raw));
    assert.deepEqual(projectReceiptFiles(snapshot,ordinary),[]);
    const bound = (await base.createTaskWithAttachments('校核本周的调研结论',[],projectId)).taskId!;
    firstReceipt.usedBy=[{projectId,taskId:bound}];
    values.set(KNOWLEDGE_STORAGE_KEY,JSON.stringify(raw));
    const dispatch = await runtime.dispatchProjectTask(projectId,bound,'codex');
    assert(dispatch.ok,dispatch.message);
    assert.match(calls.at(-1)!.prompt,/verified\/project\/复核表.txt/);
    assert.deepEqual(projectReceiptFiles(snapshot,ordinary),[]);
    values.set(KNOWLEDGE_STORAGE_KEY,'invalid');
    const fallback = await runtime.dispatchProjectTask(projectId,unrelated,'codex');
    assert(fallback.ok,fallback.message);
    assert.doesNotMatch(calls.at(-1)!.prompt,/example.com/);
    for (const text of ['添加夜间模式','翻译这段日语']) {
      const fromNote = {title:'旧笔记',key:noteTaskKey('legacy',0,text),noteSource:{noteId:'legacy',lineIndex:0},dispatch:{agentId:'codex',logic:[]}};
      const {taskId} = await base.createTaskWithAttachments(text,[],projectId,fromNote);
      base.mutateRuntimeProject(projectId,d=>{delete d.projectPlanning!.tasks[taskId!];});
      const result = await runtime.dispatchProjectTask(projectId,taskId!,'codex');
      assert.ok(result.ok,result.message);
      assert.match(calls.at(-1)!.prompt,/按用户要求执行，在最终回复中给出结果/);
      assert.match(calls.at(-1)!.prompt,/默认只给最终正文/);
      assert.doesNotMatch(calls.at(-1)!.prompt,/<quandeck-submission>/);
    }

    const longOutcome = '已签收当日事项。'.repeat(100)+'蒸汽锅炉的阀门在例检前必须手动回位。';
    const body = '录入保养交接';
    function maintenance(id:string, project:string|undefined, text:string) {
      return {id,title:'维修记录',body,createdAt:at,updatedAt:at,revision:1,attachments:[],expansions:[],history:[],
        todos:[{id:'todo-'+id,lineIndex:0,text:body,dueAt:at,createdAt:at,completedAt:at,outcome:{at,text,projectId:project}}]};
    }
    values.set(KNOWLEDGE_STORAGE_KEY,JSON.stringify({schema:1,decisions:[],notes:[
      maintenance('shared',projectId,longOutcome),
      maintenance('other','different-project','锅炉阀门的跨项目样例不可随任务发送。'),
      maintenance('personal',undefined,'锅炉阀门的个人样例不可随任务发送。'),
      maintenance('off-topic',projectId,'交回成果和核对结果。'),
    ]}));
    const selected = '核对蒸汽锅炉的阀门';
    const dispatched = await sendNoteDispatch(runtime,{projectId,text:selected,origin:{
      title:'例检',key:noteTaskKey('inspection',0,selected),noteSource:{noteId:'inspection',lineIndex:0},dispatch:{agentId:'codex',logic:[]},
    }});
    assert.ok(dispatched.ok,dispatched.message);
    const captured = calls.at(-1)!.prompt;
    assert.match(captured,/蒸汽锅炉的阀门在例检前必须手动回位/,'the verified quote survives truncation of the long receipt in the actual agent input');
    assert.match(captured,/matchedExcerpt/);
    assert.doesNotMatch(captured,/个人样例|跨项目样例|todo-off-topic/);

  } finally {
    values.delete(KNOWLEDGE_STORAGE_KEY);
    runtime.dispose();
  }
}
async function testSourceDirectoryClaims() {
  values.clear();
  let failFirstBinding = true;
  const base = new LocalWorkdeckDataSource({
    managedWorkspace: async () => '/project/default',
    prepareProjectWorkspace: async (path, existing = {}, _id, agent) => {
      if (path === '/source/one' && failFirstBinding) {
        failFirstBinding = false;
        throw new Error('重新选择目录');
      }
      const binding = {connectionId:'conn-' + path,projectPath:path,tool:'codex' as const,capabilities:{dispatch:true}};
      return {workspacePath:path,bindings:agent ? {...existing,[agent]:binding} : existing,issues:[]};
    },
  });
  const projectId = (await base.createProject({name:'双源码目录'})).projectId!;
  await base.registerAgent({id:'codex',name:'Codex',short:'Codex',color:'#111111'});
  const runs: string[] = [];
  const runtime = createRuntimeDataSource(base, {
    subscribe:()=>()=>{},listRuns:()=>[],scan:async()=>({sessions:[]}),control:async()=>({}),
    run:async input=>{
      runs.push(input.connectionId);
      return {runId:'dir-run-'+runs.length,sessionId:'dir-session-'+runs.length,connectionId:input.connectionId,acceptedAt:new Date().toISOString()};
    },
  });
  const send = (noteId:string,sourceDirectory?:string,text = '修改 badge.js 的颜色') => sendNoteDispatch(runtime,{projectId,text,sourceDirectory,origin:{
    title:noteId,key:noteTaskKey(noteId,0,text),noteSource:{noteId,lineIndex:0},dispatch:{agentId:'codex',logic:[]},
  }});
  try {
    const first = await send('same','/source/one');
    assert.equal(first.ok,false);
    assert.equal('retryable' in first && first.retryable,true);
    assert.deepEqual(runs,[],'a failed directory binding must never launch in the project default');
    const second = await send('same','/source/two');
    assert.ok(second.ok,second.message);
    assert.notEqual(first.taskId,second.taskId);
    assert.deepEqual(runs,['conn-/source/two']);
    const retried = await send('same','/source/one');
    assert.ok(retried.ok,retried.message);
    assert.equal(retried.taskId,first.taskId);
    assert.deepEqual(runs,['conn-/source/two','conn-/source/one']);
    for (const [directory,expected] of [['/source/one',first.taskId],['/source/two',second.taskId]] as const) {
      const repeated = await send('same',directory);
      assert.ok(repeated.ok,repeated.message);
      assert.equal(repeated.taskId,expected);
      const joined = await send('same-text-in-another-note',directory);
      assert.equal(joined.dispatchMode,'joined');
      assert.equal(joined.taskId,expected);
    }
    assert.equal(runs.length,2);
    const ordinary = await send('same');
    assert.ok(ordinary.ok,ordinary.message);
    assert.equal((await send('same')).taskId,ordinary.taskId);
    assert.equal(runs.length,3,'default directory retains its own original claim');
    const explicitDefault = await send('default-path-selected-explicitly','/project/default');
    assert.equal(explicitDefault.taskId,ordinary.taskId);
    assert.equal(explicitDefault.dispatchMode,'joined');
    const conflicting = await send('same-file','/project/default','修改 badge.js 的阴影');
    assert.equal(conflicting.dispatchMode,'conflict');
    assert.equal(runs.length,3,'the effective default and the same explicit directory share one owner and protect the same files');
  } finally { runtime.dispose(); }
}
async function testConfirmAndStart() {
  values.clear();
  const base=new LocalWorkdeckDataSource();
  const project=(await base.createProject({name:'日程确认测试'})).projectId!;
  await base.registerAgent({id:'codex',name:'Codex',short:'Codex',color:'#222222'});
  const task=(await base.createTaskWithAttachments('行程首日安排',[],project)).taskId!;
  const question='行程第一天是哪一天？', answer='2027年2月4日', inputId='confirmed-schedule-date';
  const runs:RuntimeRunInput[]=[], replies:{id:string;prompt:unknown}[]=[];
  let onEvent=(_event:RuntimeEvent)=>{};
  const source=createRuntimeDataSource(base,{
    subscribe:f=>{onEvent=f;return()=>{};},listRuns:()=>[],scan:async()=>({sessions:[]}),
    readTaskBrief:(s,t,i,r)=>readWorkbenchTaskBrief(s,{schema:1,decisions:[],notes:[]},t,i,r),
    run:async input=>{runs.push(input);return {runId:'agenda-run',sessionId:'agenda-session',connectionId:input.connectionId,acceptedAt:new Date().toISOString()};},
    control:async(id,_action,payload)=>{replies.push({id,prompt:payload?.prompt});return {};},
  });
  try {
    await source.bindRuntimeConnection('codex',{tool:'codex',connectionId:'agenda-agent',projectPath:'/verified/project'});
    base.mutateRuntimeProject(project,d=>{
      d.tasks[task].owner='agent';
      d.tasks[task].noteWork={request:'first-day',agentId:'codex',logicKey:'',units:['行程首日安排'],shared:[],waitsFor:[]};
      d.tasks[task].schedulePlanId='due-schedule';
      d.tasks[task].scheduleDispatch={agentId:'codex'};
      d.plans.push({id:'due-schedule',title:'行程首日安排',kind:'flexible',date:'2020-01-01',start:'08:00',minutes:30,actual:[],taskId:task});
      d.projectPlanning={revision:0,tasks:{},priorityAssessments:{[task]:{status:'question',taskId:task,question}}};
    });
    await source.syncRuntime();
    assert.equal(runs.length,0,'overdue schedule still waits for a pending confirmation');
    base.mutateRuntimeProject(project,d=>{
      d.projectPlanning!.priorityAssessments![task]={status:'queued',taskId:task,executionInputId:inputId};
      d.tasks[task].inputs=[{id:inputId,at:new Date().toISOString(),text:question+'\n'+answer}];
    });
    const initial=(await base.getProjectSnapshot(project))!;
    assert.equal(priorityStartAction(initial,task)?.id,'codex');
    for (const status of ['paused','in_review','done','blocked','cancelled'] as const) {
      const protectedTask=structuredClone(initial);
      protectedTask.collaboration!.tasks[task].status=status;
      assert.equal(priorityStartAction(protectedTask,task),undefined);
    }
    await assert.rejects(()=>startConfirmedTask(source,project,task,undefined,'obsolete'),/任务已经更新/);
    const start=()=>startConfirmedTask(source,project,task,undefined,inputId);
    const results=await Promise.all([start(),start(),source.syncRuntime()]);
    assert.ok(results.every(result=>result.ok),JSON.stringify(results));
    assert.match(runs[0].prompt,/行程第一天是哪一天？\n2027年2月4日/);
    assert.ok((await start()).ok);
    assert.equal(runs.length,1,'two cards and a later retry delivered one run');
    onEvent({id:'museum-question',sequence:1,sessionId:'agenda-session',runId:'agenda-run',at:new Date().toISOString(),
      reply:{id:'museum-turn',text:'下午想去博物馆，还是逛街？'},status:'waiting_reply'});
    await source.flushRuntime();
    let snapshot=(await base.getProjectSnapshot(project))!;
    const session=Object.values(snapshot.sessions).find(s=>s.runtime?.runId==='agenda-run')!;
    const asked=executionQuestion(session,snapshot);
    assert.equal(asked,'下午想去博物馆，还是逛街？');
    assert.equal(taskQuestionSession(snapshot,task)?.id,session.id);
    const expected={runId:'agenda-run',roundId:session.rounds.at(-1)?.id,question:asked};
    assert.equal((await source.controlSession(session.id,'reply',{prompt:'逛街',expectedTaskQuestion:{...expected,roundId:'old'}})).ok,false);
    const payload={prompt:'逛街',expectedTaskQuestion:expected};
    assert.ok((await source.controlSession(session.id,'reply',payload)).ok);
    assert.ok((await source.controlSession(session.id,'reply',payload)).ok);
    assert.equal(taskQuestionSession((await base.getProjectSnapshot(project))!,task),undefined,'both cards reflect the accepted answer before the next progress event');
    const blocked=structuredClone(snapshot), original=blocked.sessions[session.id], meta=original.runtime!;
    meta.submissionIssue={messageId:'blocked-turn',at:new Date().toISOString(),code:'AGENT_BLOCKED',message:'请确认到达日期？'};
    meta.submissionReceipts=[{messageId:'blocked-turn',kind:'blocker',ok:true,at:new Date().toISOString(),converter:'adapter-structured-v1'}];
    assert.equal(taskQuestionSession(blocked,task)?.id,session.id,'a validated blocker asking for a decision can be answered');
    const failure=structuredClone(blocked);
    failure.sessions[session.id].runtime!.submissionIssue!.message='网络连接超时';
    assert.equal(taskQuestionSession(failure,task),undefined,'a technical failure is not a question');
    assert.equal(replies.length,1);
    assert.equal(replies[0].id,'agenda-run');
    assert.match(String(replies[0].prompt),/逛街/);
    assert.equal(runs.length,1);
    for(const status of ['waiting_permission','failed'] as const) {
      snapshot=structuredClone(snapshot);
      snapshot.sessions[session.id].status=status;
      assert.equal(taskQuestionSession(snapshot,task),undefined);
    }
  } finally {source.dispose();}
}
async function main(){
 const base=new LocalWorkdeckDataSource(), projectId=(await base.createProject({name:'附件续谈'})).projectId!;
 await base.registerAgent({id:'codex',name:'Codex',short:'Codex',color:'#111111'});
 const taskId=(await base.createTaskWithAttachments('做旅行攻略',[],projectId)).taskId!;
 let listen=(_e:RuntimeEvent)=>{};const prepared:unknown[]=[],sent:unknown[]=[];let exportsFail=false,providerFail=false;let duringPrepare:(()=>void)|undefined;
 const driver:RuntimeDriver={subscribe:f=>{listen=f;return()=>{};},listRuns:()=>[],scan:async()=>({sessions:[]}),run:async input=>({runId:'run-input',sessionId:'source-input',connectionId:input.connectionId,acceptedAt:new Date().toISOString()}),prepareAttachments:async input=>{prepared.push(input);if(exportsFail)throw new Error('copy failed');duringPrepare?.();return input.ids.map(id=>({id,name:id+'.png',path:'/verified/project/'+id+'.png'}));},control:async(_id,_action,payload)=>{sent.push(payload);if(providerFail)throw new Error('unknown provider acceptance');}};
 const runtime=createRuntimeDataSource(base,driver);await runtime.bindRuntimeConnection('codex',{tool:'codex',connectionId:'input-test',projectPath:'/verified/project'});
 const receipt=await runtime.dispatch(taskId,'codex');assert(receipt.ok);const sessionId=Object.values((await base.load()).sessions).find(s=>s.runtime?.runId==='run-input')!.id;
 listen({id:'waiting',sequence:1,sessionId:'source-input',runId:'run-input',at:new Date().toISOString(),status:'waiting_reply'});await runtime.flushRuntime();
 const file={id:'image-1',name:'地图.png',type:'image/png',size:123};
 assert((await base.addTaskInput(projectId,taskId,'','input-files',[file])).ok,'files-only input is valid');
 assert((await base.addTaskInput(projectId,taskId,'','input-files',[file])).ok);
 assert.equal((await base.load()).tasks[taskId].inputs!.length,1);
 assert.equal((await base.addTaskInput(projectId,taskId,'changed','input-files',[file])).ok,false);
 const payload={prompt:'请查看我补充的附件。',inputId:'input-files',attachmentIds:[file.id]};
 exportsFail=true;assert.equal((await runtime.controlSession(sessionId,'reply',payload)).ok,false);assert.equal(sent.length,0,'copy failure never sends a text-only substitute');
 exportsFail=false;assert((await runtime.controlSession(sessionId,'reply',payload)).ok);assert.match(JSON.stringify(sent[0]),/verified\/project\/image-1.png/);
 assert((await runtime.controlSession(sessionId,'reply',payload)).ok);assert.equal(sent.length,1,'accepted input is not resent');
 assert.equal((await runtime.controlSession(sessionId,'reply',{...payload,prompt:'different'})).ok,false,'saved input is immutable');
 base.mutateRuntimeProject(projectId,d=>{delete d.sessions[sessionId].runtime!.controlPending;});
 assert((await base.addTaskInput(projectId,taskId,'新的文字','input-new',[])).ok);
 assert.equal((await runtime.controlSession(sessionId,'reply',{prompt:'新的文字',inputId:'input-new',attachmentIds:['unknown']})).ok,false,'foreign or unsaved files rejected');
 providerFail=true;const next={prompt:'新的文字',inputId:'input-new',attachmentIds:[]};assert.equal((await runtime.controlSession(sessionId,'reply',next)).ok,false);
 assert.equal((await runtime.controlSession(sessionId,'reply',next)).ok,false);assert.equal(sent.length,2,'unknown acceptance not blindly retried');
 const restored=await new LocalWorkdeckDataSource().load();assert.equal(restored.sessions[sessionId].runtime!.controlDeliveries!['input:input-new'].status,'unknown');
 assert.equal(restored.tasks[taskId].attachments![0].id,file.id);
 providerFail=false;await base.addTaskInput(projectId,taskId,'核对图片','input-race',[file]);
 duringPrepare=()=>base.mutateRuntimeProject(projectId,d=>{d.collaboration!.tasks[taskId].claimEpoch++;});
 assert.equal((await runtime.controlSession(sessionId,'reply',{prompt:'核对图片',inputId:'input-race',attachmentIds:[file.id]})).ok,false,'claim changes during asynchronous export fence the old reply');
 assert.equal(sent.length,2);
 runtime.dispose();await testConfirmAndStart();await testWorkbenchTaskDispatch();await testFreshWorkbenchSubtasks('codex');await testFreshWorkbenchSubtasks('workbuddy');await testMaterialRecallOnStart();await testSourceDirectoryClaims();console.log('task input attachment delivery and project material recall tests passed');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
