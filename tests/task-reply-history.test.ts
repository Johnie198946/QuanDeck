import assert from 'node:assert/strict';
import {LocalWorkdeckDataSource} from '../src/data/repository';
import {createRuntimeDataSource} from '../src/data/runtimeDataSource';
import type {RuntimeDriver,RuntimeEvent} from '../src/data/runtimeContracts';
import type {Snapshot} from '../src/data/types';
import {taskConnections} from '../src/data/projections/taskConnections';
import {taskReplyHistory,replyMaterial,checkedFollowUp,taskFollowUp} from '../src/data/projections/taskReplyHistory';
import {taskOutputMap} from '../src/data/ledgerMappings';
import {buildProjectBranches} from '../src/data/projections/projectBranches';
import {taskExecutionStream,projectSpaceLiveEvents} from '../src/data/projections/taskExecutionStream';
import {projectSpaceTaskActivity,submissionInputId} from '../src/data/projections/projectSpaceTaskActivity';
import {currentTaskExecution,sendProjectSpaceTaskInput} from '../src/data/projectTaskInput';
import {currentRelayReply} from '../src/data/relayReply';
import {confirmRelayReplyCommand} from '../src/data/collaboration';
import {emptyMaterials,materialText} from '../src/data/taskPreparation';
import {taskObjective} from '../src/data/taskRouting';
import {projectDispatchRecords} from '../src/data/projectRelayMemory';
import {dispatchMemory} from '../src/data/projections/dispatchMemory';

const memory=new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
  getItem:(key:string)=>memory.get(key)??null,
  setItem:(key:string,value:string)=>memory.set(key,value),
  removeItem:(key:string)=>memory.delete(key),
}});

async function exercise() {
  let emit=(_event:RuntimeEvent)=>{};
  let seq=0, starts=0;
  const sessionId='test-session',runId='test-run';
  const driver:RuntimeDriver={
    relayTasks:true,scan:async()=>({sessions:[]}),listRuns:()=>[],
    subscribe:f=>{emit=f;return ()=>{};},
    run:async input=>{
      starts++;
      return {sessionId,runId,connectionId:input.connectionId,acceptedAt:new Date().toISOString()};
    },
    control:async (_id,action)=>{
      if(action==='reply')emit({sessionId,runId,id:'event-'+(++seq),sequence:seq,at:new Date().toISOString(),status:'running'});
      return {};
    },
  };
  const store=new LocalWorkdeckDataSource();
  const api=createRuntimeDataSource(store,driver);
  async function receive(id:string,text:string) {
    emit({sessionId,runId,id:'event-'+(++seq),sequence:seq,at:new Date().toISOString(),status:'waiting_reply',
      turnCompleted:true,reply:{id,text}});
    await api.flushRuntime();
  }
  try{
    const projectId=(await api.createProject({name:'社区开放日'})).projectId!;
    await api.registerAgent({id:'codex',name:'Codex',short:'Codex',color:'#456789'});
    await api.bindRuntimeConnection('codex',{tool:'codex',connectionId:'test',projectPath:'/project'});
    const read=async()=> (await store.getProjectSnapshot(projectId))!;
    const taskId=(await api.createTaskWithAttachments('汇总活动的报名情况',[],projectId)).taskId!;
    const start=await api.dispatchProjectTask(projectId,taskId,'codex');
    assert(start.ok,start.message);
    const id=start.sessionId!;
    const first='## 到场情况\n\n实际到场 96 人。\n\n目标：此行只是历史资料。';
    await receive('one',first);
    const original=await read();
    const [v1]=taskReplyHistory(original,taskId);
    assert.equal(v1.text,first);
    assert.equal(v1.current,true);
    assert.equal(v1.confirmed,false);
    const intent=submissionInputId('second');
    const second='按上午和下午分列。';
    await api.addTaskInput(projectId,taskId,'仅自己可见', 'personal',[],{personal:true});
    await api.addTaskInput(projectId,taskId,second,intent);
    await sendProjectSpaceTaskInput(api,projectId,taskId,undefined,intent,currentTaskExecution(original,taskId).identity);
    await api.flushRuntime();
    const running=await read();
    assert.equal(currentRelayReply(running,taskId),undefined);
    assert.deepEqual(taskReplyHistory(running,taskId),[{...v1,current:false}]);
    const source=running.sessions[id];
    assert.equal(source.status,'running');
    assert(source.runtime!.publicReplyIds!.includes(v1.roundId));
    const legacy=structuredClone(running);
    delete legacy.sessions[id].runtime!.progressTurnStartedAt;
    legacy.sessions[id].runtime!.finalReplyId=v1.roundId;
    assert(!projectSpaceLiveEvents(legacy,taskId,undefined,legacy.sessions[id]).some(e=>e.text.includes('实际到场')));
    const branch=buildProjectBranches(legacy).find(b=>b.taskId===taskId)!;
    assert(!taskExecutionStream(branch).update);
    const oldStep='正在准备上一轮座位统计';
    const rt=legacy.sessions[id].runtime!;
    const at=new Date(Date.parse(rt.controlDeliveries!['input:'+intent].at)-1000).toISOString();
    if(rt.context)rt.context.capturedAt=at;
    rt.progressUpdates=[{id:'prior',at,label:oldStep,stage:oldStep,amount:''}];
    assert(!taskExecutionStream(branch).steps.some(step=>step.label===oldStep));
    delete legacy.collaboration;
    assert.equal(taskReplyHistory(legacy,taskId)[0].id,v1.id);
    await receive('two','上午 54 人，下午 42 人。');
    const settled=await read();
    const history=taskReplyHistory(settled,taskId);
    assert.deepEqual(history.map(h=>[h.number,h.current,h.request]),[[1,false,undefined],[2,true,second]]);
    assert.equal(history[0].id,v1.id);
    assert.equal(starts,1);
    for(const r of history) {
      assert.equal(projectSpaceTaskActivity(settled,taskId).find(e=>e.id===r.activityId)?.runId,r.runId);
      assert(taskOutputMap(settled,taskId).some(o=>o.id===r.id));
    }

    // Other projects, unacknowledged runs, interrupted streams, prior imports
    // and internal member replies must never enter the root-task reader.
    function copy(edit:(s:Snapshot)=>void) {const s=structuredClone(settled);edit(s);return s;}
    for(const altered of [
      copy(s=>s.sessions[id].linkedAsHistory=true),
      copy(s=>s.sessions[id].dispatchPhase='unknown'),
      copy(s=>s.sessions[id].runtime!.projectId='elsewhere'),
      copy(s=>s.sessions[id].runtime!.workItemId='member'),
      copy(s=>s.tasks[taskId].sessionIds=[]),
      copy(s=>s.project.deletedAt=new Date().toISOString()),
    ])assert.deepEqual(taskReplyHistory(altered,taskId),[]);
    const preview=copy(s=>{
      const session=s.sessions[id];
      session.status='running';
      session.rounds.push({...session.rounds[0],id:'draft',reply:'仅预览'});
      session.runtime!.finalReplyId='draft';
    });
    assert(!taskReplyHistory(preview,taskId).some(r=>r.text==='仅预览'));
    assert.deepEqual(taskReplyHistory(settled,taskId,'missing'),[]);

    const followUp=taskFollowUp(projectId,taskId,undefined,v1);
    const preparation={...emptyMaterials(),excerpts:[replyMaterial(v1)]};
    assert.deepEqual(checkedFollowUp(settled,followUp,preparation),followUp);
    assert.throws(()=>checkedFollowUp(settled,followUp,emptyMaterials()));
    assert.throws(()=>checkedFollowUp(settled,{...followUp,reply:{id:v1.id,hash:'0'.repeat(64)}},preparation));
    assert.throws(()=>checkedFollowUp(settled,followUp,{...preparation,excerpts:[{...replyMaterial(v1),text:'伪造内容'}]}));
    const deleted=copy(s=>s.deletedTasks={[taskId]:{task:s.tasks[taskId],deletedAt:v1.at}});
    assert.deepEqual(taskReplyHistory(deleted,taskId),[]);
    assert.throws(()=>checkedFollowUp(deleted,followUp,preparation));
    assert.throws(()=>checkedFollowUp(settled,followUp,{...preparation,excerpts:[replyMaterial(history[1])]}));
    assert.throws(()=>checkedFollowUp(settled,{...followUp,projectId:'other'},preparation));
    assert.throws(()=>checkedFollowUp(settled,{...followUp,itemId:'missing'},preparation));
    const changed=copy(s=>s.sessions[id].rounds[0].reply='文字变化');
    assert.throws(()=>checkedFollowUp(changed,followUp,preparation));
    const sanitised=replyMaterial({...v1,text:'[原件](file:///tmp/isolated.txt)\nhttps://example.org/post?tracking=sample'});
    assert(!/isolated.txt|tracking/.test(sanitised.text));

    const goal='生成可打印的汇报页';
    const fields={background:'',plan:'',deliverable:'',criteria:[],materialRequestId:'task-follow-test',preparation};
    const create=(text=goal)=>api.createTaskWithAttachments(text,[],projectId,undefined,'manual',fields,{followUp});
    const result=await create();
    assert(result.ok,result.message);
    const next=result.taskId!;
    const repeat=await create();
    assert.equal(repeat.taskId,next);
    assert.equal(repeat.dispatchMode,'existing');
    assert.equal((await create('其他目标')).ok,false);
    const another=taskFollowUp(projectId,taskId);
    assert.equal((await api.createTaskWithAttachments(goal,[],projectId,undefined,'manual',fields,{followUp:another})).ok,false);
    assert.equal((await api.createTaskWithAttachments(goal,[],projectId,undefined,'manual',
      {...fields,materialRequestId:'wrong-project'},{followUp:{...followUp,projectId:'elsewhere'}})).ok,false);
    const after=await new LocalWorkdeckDataSource().load();
    assert.equal(Object.keys(after.tasks).length,2);
    assert.equal(starts,1);
    assert.equal(currentRelayReply(after,taskId)?.confirmed,false);
    assert.equal(taskObjective(after.tasks[next]),goal);
    assert.match(materialText(after.tasks[next].brief?.preparation),/> 目标：此行只是历史资料。/);
    assert(!JSON.stringify(after.tasks[next]).includes('仅自己可见'));
    assert(!JSON.stringify(after.tasks[next]).includes(second));
    assert.deepEqual(after.collaboration?.tasks[next].dependencies,[]);
    assert.equal(taskConnections(after,next)[0].target.replyId,v1.id);
    assert.equal(taskConnections(after,taskId)[0].target.taskId,next);
    // The task stores the selected first edition. Project history must not append
    // a newer edition on reload or after confirmation.
    const context=(s:Snapshot,key:string)=>{
      const packet=projectDispatchRecords(s,key);
      return JSON.stringify([packet,dispatchMemory(packet)]);
    };
    assert(!context(after,next).includes(history[1].text));
    const unrelated=structuredClone(after);
    delete unrelated.tasks[next].followUp;
    assert(context(unrelated,next).includes(history[1].text));
    const constrained=structuredClone(after);
    constrained.collaboration!.tasks[next].dependencies=[taskId];
    assert.equal(taskConnections(constrained,next).length,1);
    assert.equal(taskConnections(constrained,next)[0].reason,'等待验收');
    // Calendar links and execution prerequisites also work for tasks that
    // predate the explicit follow-up field. A pending revision is not the
    // accepted version even if it is the most recent submission.
    delete constrained.tasks[next].followUp;
    const ledger=constrained.collaboration!;
    ledger.tasks[taskId].acceptedArtifactId='approved';
    for(const [i,version] of ['approved','candidate'].entries()){
      ledger.artifacts.push({id:version,artifactId:version,version:i+1,key:taskId,title:version,body:'正文',
        sourceIds:[],createdAt:v1.at,observedAt:v1.at,hash:'f'.repeat(64)});
      ledger.submissions.push({id:'submission-'+version,key:taskId,actor:'owner',at:v1.at,artifactId:version,
        specRevision:1,unresolved:[],nextSteps:[]});
    }
    assert.equal(taskConnections(constrained,next)[0].target.resultId,'approved');
    assert.equal(taskConnections(constrained,taskId)[0].reason,'依赖本任务');
    ledger.tasks[next].dependencies=[];
    constrained.projectPlanning={revision:2,tasks:{},scheduleAfter:{[next]:taskId}};
    assert.equal(taskConnections(constrained,next)[0].reason,'排期前置');
    assert.equal(taskConnections(constrained,taskId)[0].reason,'排在本任务后');
    ledger.artifacts.find(a=>a.id==='approved')!.key='other-task';
    assert.equal(taskConnections(constrained,next)[0].target.resultId,undefined);
    constrained.deletedTasks=deleted.deletedTasks;
    assert.deepEqual(taskConnections(constrained,next),[]);
    const noQuote=await api.createTaskWithAttachments('独立核算费用',[],projectId,undefined,'manual',
      {...fields,materialRequestId:'unquoted',preparation:undefined},{followUp:taskFollowUp(projectId,taskId)});
    assert(noQuote.ok,noQuote.message);
    const linked=(await read()).tasks[noQuote.taskId!];
    assert(!linked.followUp?.reply && !linked.brief?.preparation);
    assert(!JSON.stringify(linked).includes('实际到场'));
    const snapshot=await read();
    assert(!context(snapshot,linked.id).includes(history[1].text));
    const confirmed=await api.collaborate(confirmRelayReplyCommand(snapshot,taskId,undefined,currentRelayReply(snapshot,taskId)!));
    assert(confirmed.ok,confirmed.message);
    assert.deepEqual(taskReplyHistory(await read(),taskId).map(r=>r.confirmed),[false,true]);
    assert(!context(await read(),next).includes(history[1].text));
    console.log('PASS task history, live/confirmed separation, immutable quotes, routing and idempotent task creation');
  }finally{api.dispose();}
}
exercise().catch(error=>{console.error(error);process.exitCode=1;});
