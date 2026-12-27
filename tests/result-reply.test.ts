import { sendProjectSpaceTaskInput } from '../src/data/projectTaskInput';
import { taskInputDeliveryState } from '../src/data/projections/projectSpaceTaskActivity';
import { canRetryDispatch } from '../src/data/dispatchRecovery';
import { automaticReceiptRepair, currentReceiptRepair } from '../src/data/automaticReceiptRepair';
import { applyCollaboration } from '../src/data/collaboration';
import assert from 'node:assert/strict';
import { LocalWorkdeckDataSource } from '../src/data/repository';
import { createRuntimeDataSource } from '../src/data/runtimeDataSource';
import { findResultContinuation, continuationPrompt } from '../src/data/resultContinuation';
import { rejectedResultReply, resultReplyTarget } from '../src/data/resultReply';
import { inboxRows } from '../src/data/projections/agentInboxData';
import { selectProductAttention } from '../src/data/productAttention';
import { taskExecutionPresentation } from '../src/data/taskExecutionPresentation';
import { overviewProject } from '../src/data/overviewTree';
import { waitingQuestion } from '../src/data/derive';
import { boardCardStatus, homeBoardCards } from '../src/data/projections/homeBoardData';
import { taskCloseouts } from '../src/data/taskCloseout';
import { taskResultEntries } from '../src/data/resultPresentation';
import { deliveryReview, deliveryReviewCommand } from '../src/data/deliveryReview';
import type { RuntimeAction, RuntimeDriver, RuntimeEvent, RuntimeRunInput, RuntimeRunRecord } from '../src/data/runtimeContracts';

const memory = new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
  getItem:(key:string) => memory.get(key) ?? null, setItem:(key:string,value:string) => memory.set(key,value), removeItem:(key:string) => memory.delete(key),
}});

class Transport implements RuntimeDriver {
  records: RuntimeRunRecord[] = [];
  controls: {runId:string;action:RuntimeAction;payload?:Record<string,unknown>}[] = [];
  listener = (_event:RuntimeEvent) => {};
  stopConfirmed = true;
  rejectNext = false;
  ackLost = false;
  subscribe(listener: (event:RuntimeEvent) => void) { this.listener = listener; return () => {}; }
  async run(input:RuntimeRunInput) {
    const run:RuntimeRunRecord = {...input,runId:'run'+this.records.length,sessionId:input.sourceSessionId ?? 'source'+this.records.length,acceptedAt:new Date().toISOString(),events:[],acceptance:'acknowledged'};
    this.records.push(run);
    if (this.rejectNext) { this.rejectNext=false; Object.assign(run,{acceptance:'rejected',stoppedConfirmed:true}); throw Object.assign(Error('未连接'),{rejected:true}); }
    if (this.ackLost) { run.acceptance='unknown'; throw Error('回执中断'); }
    return run;
  }
  async control(runId:string,action:RuntimeAction,payload?:Record<string,unknown>) {
    this.controls.push({runId,action,payload});
    const run=this.records.find(r=>r.runId===runId)!;
    this.emit(run,{status:action==='reply'?'running':'paused',stoppedConfirmed:action==='stop' && this.stopConfirmed});
    return {stoppedConfirmed:action==='stop' && this.stopConfirmed};
  }
  emit(run:RuntimeRunRecord,data:Partial<RuntimeEvent>) {
    const seq=run.events!.length;
    const event:RuntimeEvent={...data,id:run.runId+'-event-'+seq,sequence:seq,runId:run.runId,sessionId:run.sessionId,at:new Date(Date.now()+1000+seq).toISOString()};
    run.events!.push(event); this.listener(event);
  }
  listRuns=() => this.records;
  scan=async () => [];
}
async function testSubmittedTaskInput() {
  const base=new LocalWorkdeckDataSource(),driver=new Transport(),api=createRuntimeDataSource(base,driver);
  try {
    const project=(await api.createProject({name:'已交付后的补充'})).projectId!;
    await api.registerAgent({id:'writer',name:'Codex',short:'Codex',color:'#123456'});
    await api.bindRuntimeConnection('writer',{tool:'codex',connectionId:'writer-test',projectPath:'/tmp/result-reply'});
    const task=(await api.createTaskWithAttachments('查路线',[],project)).taskId!;
    const first=await api.dispatchProjectTask(project,task,'writer');
    assert(first.ok,first.message);
    const original=driver.records[0];
    driver.emit(original,{reply:{id:'delivery',text:'这是第一版可核对的完整路线。'},status:'waiting_reply',turnCompleted:true});
    driver.emit(original,{status:'paused',stoppedConfirmed:true});
    await api.flushRuntime();
    const before=(await base.getProjectSnapshot(project))!;
    assert.equal(before.collaboration!.tasks[task].status,'in_review');
    assert.equal(canRetryDispatch(before.sessions[first.sessionId!]),false);
    const incidentSession=structuredClone(before.sessions[first.sessionId!]);
    incidentSession.runtime!.incident={id:'err',code:'model',kind:'failure',status:'open',title:'模型不可用',message:'模型不可用',action:'检查模型',detectedAt:new Date().toISOString()};
    assert.equal(canRetryDispatch(incidentSession),true);
    incidentSession.runtime!.stoppedConfirmed=false;
    assert.equal(canRetryDispatch(incidentSession),false);
    const inputId='qps-send-check';
    assert((await base.addTaskInput(project,task,'请使用指定浏览器补充核验。',inputId,[])).ok);
    await sendProjectSpaceTaskInput(api,project,task,undefined,inputId);
    await sendProjectSpaceTaskInput(api,project,task,undefined,inputId);
    assert.equal(driver.records.length,2);
    assert.equal(driver.records[1].sourceSessionId,original.sessionId);
    assert.match(driver.records[1].prompt,/请使用指定浏览器补充核验/);
    assert.equal(taskInputDeliveryState((await base.getProjectSnapshot(project))!,task,undefined,inputId),'accepted');
  } finally {api.dispose();memory.clear();}
}
async function exercise() {
  await testSubmittedTaskInput();
  const base = new LocalWorkdeckDataSource(), driver=new Transport(), api=createRuntimeDataSource(base,driver);
  try {
    const projectId=(await api.createProject({name:'原项目'})).projectId!;
    await api.registerAgent({id:'writer',name:'Codex',short:'Codex',color:'#123456'});
    await api.bindRuntimeConnection('writer',{tool:'codex',connectionId:'writer-test',projectPath:'/tmp/result-reply'});
    const block=await api.addBlock('task','京都的方案');
    const item=(await api.load()).journal.blocks.find(b=>b.id===block);
    assert(item?.kind==='task'); const taskId=item.taskId;
    const referenceTask = (await api.createTaskWithAttachments('原始参考',[],projectId)).taskId!;
    assert.ok((await base.saveTaskOutput({projectId,taskId:referenceTask,title:'第一份参考',body:'保存原版资料'})).ok);
    let scope=(await base.getProjectSnapshot(projectId))!;
    const refId=scope.collaboration!.artifacts.at(-1)!.id;
    const originalPin=findResultContinuation(scope,refId)!.pin;
    const selection={requirement:'从参考资料出发',sources:[{...originalPin,fileIds:[]}]};
    base.mutateRuntimeProject(projectId,snapshot=>{ snapshot.tasks[taskId].inputs=[{id:'source-pin',text:'从参考资料出发',at:new Date().toISOString(),continuation:selection}]; });
    const first=await api.dispatchProjectTask(projectId,taskId,'writer'); assert(first.ok,first.message);
    const original=driver.records[0];
    driver.emit(original,{reply:{id:'ask',text:'请说明需要包含哪些地点？'},status:'waiting_reply'});
    await api.flushRuntime();
    let state=(await base.getProjectSnapshot(projectId))!;
    const originalSession = state.sessions[first.sessionId!];
    assert.equal(waitingQuestion(originalSession),'请说明需要包含哪些地点？');
    assert.equal(selectProductAttention([state]).find(row=>row.taskId===taskId)?.detail,'请说明需要包含哪些地点？');
    const progress = structuredClone(state), checkpoint = progress.sessions[first.sessionId!];
    const submission = { schemaVersion:'quandeck.runtime.v1', idempotencyKey:'progress-only', binding:checkpoint.runtime!.collaboration,
      kind:'checkpoint',payload:{completed:['已记录'],remaining:['核对另一项的成果'],note:'正在等待成果。'} };
    checkpoint.rounds.at(-1)!.reply = '<quandeck-submission>'+JSON.stringify(submission)+'</quandeck-submission>';
    assert.equal(waitingQuestion(checkpoint),null);
    assert(!selectProductAttention([progress]).some(row=>row.taskId===taskId && row.kind==='question'));
    assert.notEqual(inboxRows([progress]).find(row=>row.task.id===taskId)?.status,'待回复');
    assert(!taskExecutionPresentation(progress,taskId).attention.some(row=>row.state==='waiting_reply'));
    assert.notEqual(homeBoardCards([progress],[],new Map(),Date.now()).find(row=>row.taskId===taskId)?.reason,'待回复');
    const raw=taskResultEntries(state,taskId,null)[0], draft=resultReplyTarget(state,taskId,raw);
    assert(draft.target,draft.reason);
    const clarification={target:draft.target,text:'包括清水寺。',messageId:'clarify'};
    assert((await api.replyToResult(clarification)).ok);
    assert((await api.replyToResult(clarification)).ok);
    assert.equal(driver.controls.filter(c=>c.action==='reply').length,1);
    assert.equal(driver.controls[0].runId,original.runId);
    const reply=(run:RuntimeRunRecord,id:string,text:string) => driver.emit(run,{status:'waiting_reply',reply:{id,text},turnCompleted:true});
    reply(original,'v1','第一版京都路线包含清水寺。');
    await api.flushRuntime(); state=(await base.getProjectSnapshot(projectId))!;
    const firstArtifact=state.collaboration!.artifacts.at(-1)!;
    const candidate=taskResultEntries(state,taskId,null).find(e=>e.artifactId===firstArtifact.id)!;
    const target=resultReplyTarget(state,taskId,candidate).target!;
    assert(target?.artifactId);
    assert(!resultReplyTarget(state,taskId,{...candidate,record:{...candidate.record,origin:'human'}}).target);
    assert(!(await api.replyToResult({target:{...target,agentId:'someone-else'},text:'误发',messageId:'wrong-agent'})).ok);
    const review=deliveryReview(state,firstArtifact.id)!;
    assert((await api.collaborate(deliveryReviewCommand(state,firstArtifact.id,'accepted',review.spec!.criteria.map(()=>true),''))).ok);
    const other=(await api.createProject({name:'切换后的项目'})).projectId!;
    const input={target,text:'加上京都站出发时间。',messageId:'revision-1'};
    // Preserve what 0.34.9 showed: a saved return opinion, no dispatch, and a changed reference board.
    assert((await api.endTask(projectId,referenceTask,'参考任务已结束')).ok);
    scope=(await base.getProjectSnapshot(projectId))!;
    assert.throws(()=>continuationPrompt(scope,selection),/更新/);
    base.mutateRuntimeProject(projectId,d=>{assert(applyCollaboration(d,{type:'review',projectId,taskId,expectedVersion:scope.collaboration!.tasks[taskId].version,
      idempotencyKey:'result-reply:'+input.messageId,payload:{submissionId:scope.collaboration!.tasks[taskId].latestSubmissionId,
        verdict:'needs_changes',checks:[],note:input.text,resultReply:true}},{kind:'human',name:'用户回复成果'}).ok);});
    // Production can have five prior runs before the user's saved revision was admitted.
    base.mutateRuntimeProject(projectId,d=>{
      const c=d.collaboration!,originalRun=Object.values(c.runs).find(run=>run.key===taskId)!;
      for(let i=1;i<5;i++) c.runs['older-'+i]={...originalRun,id:'older-'+i,status:'succeeded'};
    });
    assert.deepEqual(rejectedResultReply((await base.getProjectSnapshot(projectId))!,target),input);
    driver.stopConfirmed=false;
    assert(!(await api.replyToResult(input)).ok);
    assert.equal(driver.records.length,1);
    driver.stopConfirmed=true;
    driver.rejectNext=true;
    const failed=await api.replyToResult(input);
    assert(!failed.ok);
    assert.equal(driver.records.length,2,failed.message);
    assert(failed.sessionId);
    const saved=(await base.getProjectSnapshot(projectId))!;
    assert.deepEqual(rejectedResultReply(saved,target),input);
    assert.equal(rejectedResultReply(saved,{...target,hash:'other-version'}),undefined);
    const sent=await api.replyToResult(rejectedResultReply(saved,target)!);
    assert(sent.ok,sent.message);
    assert.equal(driver.records.length,3);
    const revised=driver.records[2];
    assert.equal(revised.sourceSessionId,original.sessionId);
    assert.equal(revised.sessionId,original.sessionId);
    assert.equal(revised.resumeFromRunId,original.runId);
    assert.equal(sent.sessionId,first.sessionId);
    assert.deepEqual((await base.getProjectSnapshot(projectId))!.tasks[taskId].sessionIds,[first.sessionId]);
    assert.equal(revised.taskId,taskId); assert.equal(revised.projectId,projectId); assert.equal(revised.agentId,'writer');
    assert.deepEqual(revised.allowedFallbackConnectionIds,[]);
    assert(revised.prompt?.includes(firstArtifact.body)); assert(revised.prompt?.includes(input.text));
    assert((await api.replyToResult(input)).ok);
    assert(!(await api.replyToResult({...input,text:'已改变的意见'})).ok);
    assert.equal(driver.records.length,3);
    assert.equal((await api.load()).project.id,other);
    const boardCard = (snapshot:typeof state) => homeBoardCards([snapshot],[],new Map(),Date.now()).find(card=>card.taskId===taskId)!;
    const boardState = (snapshot:typeof state) => boardCard(snapshot).state;
    state=(await base.getProjectSnapshot(projectId))!;
    assert.equal(boardState(state),'running');
    assert.equal(state.collaboration!.runs[state.collaboration!.tasks[taskId].activeRunId!].status,'queued');
    assert.equal(boardCardStatus(boardCard(state)),'排队中');
    assert.equal(taskCloseouts(state).get(taskId)?.root.label,'排队中');
    driver.emit(revised,{status:'running'});
    await api.flushRuntime();state=(await base.getProjectSnapshot(projectId))!;
    assert.equal(boardCardStatus(boardCard(state)),'进行中');
    assert.equal(taskCloseouts(state).get(taskId)?.root.label,'进行中');
    reply(revised,'v2','第二版京都路线：09:00 从京都站出发，前往清水寺。');
    await api.flushRuntime(); state=(await base.getProjectSnapshot(projectId))!;
    assert.equal(state.collaboration!.artifacts.at(-1)!.version,firstArtifact.version+1);
    assert.equal(boardState(state),'review');
    assert.match(overviewProject(state).children.find(row=>row.taskId===taskId)!.state,/待验收|需复核/);
    assert(!selectProductAttention([state]).some(row=>row.taskId===taskId && row.kind==='question'));
    assert.equal(state.collaboration!.artifacts.find(a=>a.id===firstArtifact.id)!.body,firstArtifact.body);
    assert.equal(state.collaboration!.reviews.filter(r=>r.note===input.text).length,1);
    assert(!(await api.replyToResult({...input,messageId:'obsolete'})).ok);
    const newest=taskResultEntries(state,taskId,null).find(e=>e.artifactId===state.collaboration!.artifacts.at(-1)!.id)!;
    const next={target:resultReplyTarget(state,taskId,newest).target!,text:'改到上午十点',messageId:'revision-2'};
    const beforeCustom=(await base.getProjectSnapshot(projectId))!.collaboration!.policy;
    assert((await api.collaborate({projectId,type:'set_policy',idempotencyKey:'cap-five',payload:{maxAttempts:5}})).ok);
    const count=driver.records.length;
    const blocked=await api.replyToResult(next);
    assert(!blocked.ok && blocked.message?.includes('负责人调整上限'),blocked.message);
    const protectedState=(await base.getProjectSnapshot(projectId))!;
    assert.equal(protectedState.collaboration!.tasks[taskId].status,'in_review','hard caps must leave the candidate reviewable');
    assert.equal(driver.records.length,count);
    base.mutateRuntimeProject(projectId,d=>{d.collaboration!.policy=beforeCustom;}); // Resume the default-policy fixture below.
    driver.ackLost=true;
    assert(!(await api.replyToResult(next)).ok);
    assert.equal(rejectedResultReply((await base.getProjectSnapshot(projectId))!,next.target),undefined);
    assert(!(await api.replyToResult(next)).ok);
    assert.equal(driver.records.length,4);
    driver.records[3].acceptance='acknowledged';
    assert((await api.replyToResult(next)).ok);
    assert.equal(driver.records.length,4);
    driver.ackLost = false;
    await api.switchProject(projectId);
    const closeBlock = await api.addBlock('task','运行停止后在本地结束');
    const row = (await api.load()).journal.blocks.find(item=>item.id===closeBlock);
    assert(row?.kind==='task');
    const started = await api.dispatchProjectTask(projectId,row.taskId,'writer');
    assert(started.ok,started.message);
    const running = driver.records.at(-1)!;
    assert(!(await api.endTask(projectId,row.taskId)).ok);
    driver.emit(running,{status:'paused',stoppedConfirmed:true});
    await api.flushRuntime();
    const runCount = driver.records.length, controlCount = driver.controls.length;
    const finished = await api.endTask(projectId,row.taskId,'无需后续修改');
    assert(finished.ok,finished.message);
    assert(!(await api.dispatchProjectTask(projectId,row.taskId,'writer')).ok);
    assert(!(await api.controlSession(started.sessionId!,'resume')).ok);
    assert(!(await api.handoffSession(started.sessionId!,'writer')).ok);
    driver.emit(running,{status:'running',tokens:17});
    await api.flushRuntime();
    const ended = (await base.getProjectSnapshot(projectId))!;
    assert.equal(ended.tasks[row.taskId].manualClosure?.note,'无需后续修改');
    assert.equal(ended.collaboration!.tasks[row.taskId].status,'cancelled');
    assert.equal(driver.records.length,runCount);
    assert.equal(driver.controls.length,controlCount);
  } finally { api.dispose(); }
}
async function automaticRework() {
  memory.clear();
  const base = new LocalWorkdeckDataSource(), driver = new Transport();
  let api = createRuntimeDataSource(base,driver);
  try {
    const projectId = (await api.createProject({name:'后台补交'})).projectId!;
    await api.registerAgent({id:'writer',name:'Codex',short:'Codex',color:'#123456'});
    await api.bindRuntimeConnection('writer',{tool:'codex',connectionId:'writer-test',projectPath:'/tmp/result-reply'});
    const taskId = (await api.createTaskWithAttachments('整理京都路线',[],projectId)).taskId!;
    const dispatched = await api.dispatchProjectTask(projectId,taskId,'writer');
    assert(dispatched.ok,dispatched.message);
    async function candidate(id:string, text:string, unresolved:string[]) {
      driver.emit(driver.records.at(-1)!,{status:'waiting_reply',reply:{id,text},turnCompleted:true});
      await api.flushRuntime();
      base.mutateRuntimeProject(projectId,draft => {draft.collaboration!.submissions.at(-1)!.unresolved = unresolved;});
      return (await base.getProjectSnapshot(projectId))!;
    }
    let state = await candidate('result1','京都路线第一版，按地区整理了行程。',['需要用户决定预算']);
    const first = state.collaboration!.submissions.at(-1)!;
    assert.equal(currentReceiptRepair(state,taskId),undefined);
    await api.syncReviewDependencies();
    assert.equal(driver.records.length,1,'a human decision is never automatically answered');
    base.mutateRuntimeProject(projectId,d => {d.collaboration!.submissions.at(-1)!.unresolved = ['缺少住宿地址','缺少住宿价格'];});
    state = (await base.getProjectSnapshot(projectId))!;
    assert.equal(currentReceiptRepair(state,taskId)?.state,'pending');
    const archived = structuredClone(state);
    archived.collaboration!.tasks[taskId].archived = true;
    assert.equal(currentReceiptRepair(archived, taskId),undefined);
    await Promise.all([api.syncReviewDependencies(),api.syncReviewDependencies()]);
    state = (await base.getProjectSnapshot(projectId))!;
    assert.equal(currentReceiptRepair(state,taskId)?.state,'sent',JSON.stringify(state.collaboration!.submissions.at(-1)?.automaticRepair));
    assert.equal(driver.records.length,2);
    assert.equal(driver.records[1].sourceSessionId,driver.records[0].sessionId);
    assert.match(driver.records[1].prompt,/缺少住宿价格/);
    assert.equal(state.collaboration!.reviews.at(-1)?.reviewer,'QuanDeck 自动补齐');
    assert.equal(state.collaboration!.reviews.at(-1)?.verdict,'needs_changes');
    // The native acknowledgement may survive a crash ahead of the local "sent" write.
    base.mutateRuntimeProject(projectId,d => {d.collaboration!.submissions.at(-1)!.automaticRepair!.state = 'pending';});
    api.dispose(); api = createRuntimeDataSource(base,driver);
    await api.syncRuntime();
    await api.syncReviewDependencies();
    state = (await base.getProjectSnapshot(projectId))!;
    assert.equal(currentReceiptRepair(state,taskId)?.state,'sent');
    assert.equal(driver.records.length,2);
    assert.equal(state.collaboration!.reviews.length,1);
    state = await candidate('result2','京都路线第二版，住宿在京都站附近的东本愿寺。',['缺少住宿价格']);
    assert.equal(automaticReceiptRepair(state,first.artifactId)?.state,'sent');
    assert.equal(currentReceiptRepair(state,taskId)?.state,'pending','a partially repaired version gets another turn');
    await api.syncReviewDependencies();
    assert.equal(driver.records.length,3);
    state = await candidate('result3','京都路线第三版补充了附近的交通情况。',['缺少住宿价格']);
    assert.equal(currentReceiptRepair(state,taskId)?.state,'needs_help');
    await api.syncReviewDependencies();
    assert.equal(driver.records.length,3,'identical missing evidence cannot create a loop');
    assert.equal(state.collaboration!.tasks[taskId].acceptedArtifactId,undefined);

    const planningTask = (await api.createTaskWithAttachments('按交付清单整理住宿',[],projectId)).taskId!;
    base.mutateRuntimeProject(projectId,d => {
      const ledger = d.collaboration!, planId = 'lodging', at = new Date().toISOString();
      (ledger.goalPlans ??= {})[planId] = [{id:planId,title:'住宿交付',scope:'task',taskId:planningTask,
        standalone:true,version:1,draftVersion:1,at,tasks:[{key:planningTask,taskId:planningTask,draftKey:'task',specRevision:ledger.tasks[planningTask].specRevision}],
        slots:['地址','价格'].map(id => ({id,title:id,taskKey:planningTask,taskId:planningTask,planId}))}];
    });
    const managed = await api.dispatchProjectTask(projectId,planningTask,'writer'); assert(managed.ok,managed.message);
    const binding = (await base.getProjectSnapshot(projectId))!.sessions[managed.sessionId!].runtime!.collaboration!;
    driver.emit(driver.records.at(-1)!,{status:'waiting_reply',turnCompleted:true,submission:{
      schemaVersion:'quandeck.runtime.v1',idempotencyKey:'part1',binding,kind:'result',
      payload:{title:'住宿地址',body:'京都站前的地址清单。',sourceIds:[],deliverySlotIds:['地址'],unresolved:[],nextSteps:[]},
    }});
    await api.flushRuntime();
    state = (await base.getProjectSnapshot(projectId))!;
    assert.equal(state.collaboration!.tasks[planningTask].status,'paused');
    assert.match(currentReceiptRepair(state,planningTask)?.reason || '',/价格/);
    const stoppedByOwner = structuredClone(state);
    stoppedByOwner.collaboration!.tasks[planningTask].blockReason = '用户暂停其他工作';
    assert.equal(currentReceiptRepair(stoppedByOwner,planningTask),undefined);
    const formatting = structuredClone(state);
    const native = formatting.sessions[managed.sessionId!].runtime!;
    native.submissionRepair = {messageId:native.submissionReceipts!.at(-1)!.messageId,state:'sent',at:new Date().toISOString(),
      planId:'lodging',authorizationVersion:1,planVersion:1,draftVersion:1};
    assert.equal(currentReceiptRepair(formatting,planningTask)?.state,'sent','an existing same-version format request owns this turn');
    await api.syncReviewDependencies();
    state = (await base.getProjectSnapshot(projectId))!;
    assert.equal(currentReceiptRepair(state,planningTask)?.state,'sent',JSON.stringify(state.collaboration!.submissions.at(-1)?.automaticRepair));
    assert.match(driver.records.at(-1)!.prompt,/尚未交付「价格」/);
    assert.equal(driver.records.at(-1)!.sourceSessionId,driver.records.at(-2)!.sessionId);
    const receiptFailed = structuredClone(state);
    receiptFailed.sessions[managed.sessionId!].status = 'failed';
    receiptFailed.sessions[managed.sessionId!].failure = '原会话超时';
    assert.equal(currentReceiptRepair(receiptFailed,planningTask)?.state,'needs_help');
    assert.equal(currentReceiptRepair(receiptFailed,planningTask)?.reason,'原会话超时');

  } finally { api.dispose(); }
}
exercise().then(automaticRework).then(()=>console.log('Result replies: source scope, original author, versioned rework, stop verification, retries and recovery passed')).catch(error=>{console.error(error);process.exitCode=1;});
