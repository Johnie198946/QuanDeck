import assert from 'node:assert/strict';
import { createRuntimeDataSource } from '../src/data/runtimeDataSource';
import { LocalWorkdeckDataSource } from '../src/data/repository';
import { noteTaskKey } from '../src/data/noteTaskSource';
import { currentReferenceFailure, referenceCorrectionRunning } from '../src/data/resultReferenceRepair';
import { sessionSubmissionIssue } from '../src/data/sessionDelivery';
import { selectProductAttention } from '../src/data/productAttention';
import type { RuntimeDriver, RuntimeEvent, RuntimeRunRecord } from '../src/data/runtimeContracts';

async function check() {
  const memory = new Map<string,string>();
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:(k:string)=>memory.get(k)??null,
    setItem:(k:string,v:string)=>memory.set(k,v),removeItem:(k:string)=>memory.delete(k)}});
  const base = new LocalWorkdeckDataSource({
    managedWorkspace:async()=>'/fixture',
    prepareProjectWorkspace:async(path,bindings={},_id,agentId)=>({workspacePath:path,issues:[],
      bindings:agentId?{...bindings,[agentId]:{connectionId:'local',projectPath:path,tool:'codex'}}:bindings}),
  });
  const runs:RuntimeRunRecord[]=[], controls:string[]=[];
  let event:(value:RuntimeEvent)=>void=()=>{}, sequence=0;
  const driver:RuntimeDriver={scan:async()=>[],subscribe:fn=>{event=fn;return ()=>{};},listRuns:async()=>runs,
    run:async input=>{const receipt:RuntimeRunRecord={...input,runId:'source-run',sessionId:'source-session',
      acceptedAt:new Date().toISOString(),acceptance:'acknowledged',status:'waiting_reply',events:[]};runs.push(receipt);return receipt;},
    control:async(id,action,payload)=>{assert.equal(id,'source-run');assert.equal(action,'reply'); assert.equal(payload?.sourceSessionId,'source-session');controls.push(String(payload?.prompt));return {};}};
  let runtime=createRuntimeDataSource(base,driver);
  try {
    const projectId=(await base.createProject({name:'提交修复'})).projectId!;
    await base.registerAgent({id:'codex',name:'Codex',short:'C',color:'#333333'});
    const text='整理清单', saved=await base.createTaskWithAttachments(text,[],projectId,{
      title:text,key:noteTaskKey('note',0,text),noteSource:{noteId:'note',lineIndex:0},dispatch:{agentId:'codex',logic:[]}});
    const taskId=saved.taskId!, sid=(await runtime.dispatchProjectTask(projectId,taskId,'codex')).sessionId!;
    const binding=(await base.load()).sessions[sid].runtime!.collaboration;
    async function submit(sourceIds:string[]) {
      const id='reply-'+ ++sequence, reply={id,text:'<quandeck-submission>'+JSON.stringify({
        schemaVersion:'quandeck.runtime.v1',idempotencyKey:id,binding,kind:'result',payload:{title:'清单',body:'核验三项任务。',sourceIds}})+'</quandeck-submission>'};
      event({id,runId:'source-run',sessionId:'source-session',sequence,at:new Date().toISOString(),reply,status:'waiting_reply',turnCompleted:true});
      await runtime.flushRuntime();
    }
    await submit(['my-delivery.patch']);
    let snap=await base.load(), session=snap.sessions[sid];
    assert.equal(session.runtime?.submissionIssue?.code,'REFERENCE_INVALID');
    assert.ok(currentReferenceFailure(snap,session));
    base.mutateRuntimeProject(projectId,d=>{d.sessions[sid].waitingQuestion='请确认';});
    await runtime.syncReviewDependencies(); assert.equal(controls.length,0);
    base.mutateRuntimeProject(projectId,d=>{delete d.sessions[sid].waitingQuestion;});
    await Promise.all([runtime.syncReviewDependencies(),runtime.correctResultReferences(sid)]);
    assert.equal(controls.length,1);assert.match(controls[0],/固定输入资料 ID：\[\]/);assert.match(controls[0],/REFERENCE_INVALID/);
    snap=await base.load();session=snap.sessions[sid];
    assert.ok(referenceCorrectionRunning(session)); assert.equal(sessionSubmissionIssue(session),undefined);
    assert.ok(!selectProductAttention([snap]).some(row=>row.taskId===taskId && row.kind==='blocked'));
    base.mutateRuntimeProject(projectId,d=>{d.sessions[sid].runtime!.referenceRepair!.state='sending';});
    runtime.dispose();runtime=createRuntimeDataSource(base,driver);
    await runtime.syncRuntime(); await runtime.syncReviewDependencies(); assert.equal(controls.length,1);
    assert.equal((await base.load()).sessions[sid].runtime?.referenceRepair?.state,'unknown');
    runs[0].events!.push({id:'ack',runId:'source-run',sessionId:'source-session',sequence:0,at:new Date().toISOString(),referenceCorrectionAck:session.runtime!.referenceRepair!.messageId});
    await runtime.syncRuntime();assert.equal((await base.load()).sessions[sid].runtime?.referenceRepair?.state,'sent');
    await submit(['my-delivery.patch']);await runtime.syncReviewDependencies();assert.equal(controls.length,1);
    assert.ok(sessionSubmissionIssue((await base.load()).sessions[sid]));assert.equal((await base.load()).collaboration?.artifacts.length,0);
    await submit([]);snap=await base.load();assert.ok(snap.collaboration?.artifacts.some(a=>a.key===taskId));assert.equal(runs.length,1);
    console.log('引用纠正：权限等待、固定来源、一次自动发送、重启防重、二次错误可见、合法重交与原会话入库，通过');
  } finally {runtime.dispose();}
}
check().catch(error=>{console.error(error);process.exitCode=1;});
