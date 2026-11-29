import assert from 'node:assert/strict';
import { createEmptySnapshot } from '../src/data/projectStorage';
import { ensureCollaboration, type CollaborationCheckpoint } from '../src/data/collaboration';
import { reviewDependencyState } from '../src/data/reviewDependency';
import { saveBlockedTaskInput, reviewFilesForDispatch } from '../src/data/blockedTask';
import type { Session } from '../src/data/types';

const at = '2026-01-01T10:00:00Z';
function fixture() {
  const snapshot = createEmptySnapshot({id:'project',name:'项目'});
  const c = ensureCollaboration(snapshot);
  const reviewer = 'reviewer', peer = 'producer';
  for (const id of [reviewer,peer,'same-title']) {
    snapshot.tasks[id] = {id,title:'同一个标题',owner:'agent',completion:null,manualLock:false,sessionIds:[],createdAt:at};
    c.tasks[id] = {key:id,taskId:id,title:'同一个标题',owner:'agent',version:1,specRevision:1,claimEpoch:1,status:'running',dependencies:[]};
  }
  const binding = {projectId:'project',runId:'review-run',taskId:reviewer,taskVersion:1,specRevision:1,claimEpoch:1,contextPackageId:'context'};
  const checkpoint:CollaborationCheckpoint = {id:'checkpoint',at,key:reviewer,runId:binding.runId,completed:[],
    remaining:['待标签任务交付后，核对返工与交回两个时刻'],note:'复核两个标签',
    reviewPeerTaskId:peer,reviewPeerSpecRevision:1};
  c.checkpoints.push(checkpoint);
  const session:Session = {id:'local',source:{tool:'codex',connectionId:'codex',sessionId:'original-provider-session'},
    origin:'dispatch',dispatchPhase:'acknowledged',status:'waiting_reply',taskId:reviewer,title:'核对',agentId:'codex',startedAt:at,
    lastActivity:at,tokens:null,rounds:[],step:null,subAgents:[],runtime:{projectId:'project',taskId:reviewer,purpose:'execution',
      sequence:1,eventIds:[],runId:'driver-run',dispatchId:'admission',connection:{tool:'codex',connectionId:'codex',projectPath:'/project'},
      collaboration:binding,context:{taskTitle:'核对',prompt:'',capturedAt:at},
      submissionReceipts:[{ok:true,kind:'checkpoint',resourceId:checkpoint.id,messageId:'reply',at,converter:'tagged-json-v1'}]}};
  snapshot.sessions[session.id] = session;
  snapshot.tasks[reviewer].sessionIds.push(session.id);
  c.tasks[reviewer].activeRunId = binding.runId;
  function submit(key:string,version:number) {
    const id = key+'-v'+version;
    c.artifacts.push({id,artifactId:key,version,key,title:'相同成果名',body:'已完成',sourceIds:[],createdAt:at,observedAt:at,hash:id});
    const sid = 'submission-'+id;
    c.submissions.push({id:sid,key,artifactId:id,specRevision:1,at,actor:'service',unresolved:[],nextSteps:[]});
    Object.assign(c.tasks[key],{status:'in_review',latestSubmissionId:sid});
    return id;
  }
  function round(id:string,kind:string,payload:object) {
    session.rounds.push({at,id,reply:'<quandeck-submission>'+JSON.stringify({
      schemaVersion:'quandeck.runtime.v1',idempotencyKey:id,kind,binding:session.runtime!.collaboration,payload,
    })+'</quandeck-submission>'});
    session.runtime!.finalReplyId=id;
  }
  function legacy() {
    delete checkpoint.reviewPeerTaskId; delete checkpoint.reviewPeerSpecRevision;
    round('reply','checkpoint',{remaining:checkpoint.remaining,completed:[],note:checkpoint.note,
      overlap:{taskId:peer,mine:'核对',theirs:'修复',reason:'同一处变更'}});
  }
  return {snapshot,c,peer,reviewer,checkpoint,session,submit,round,legacy,read:()=>reviewDependencyState(snapshot,session)};
}

{
  const {c,snapshot,peer,reviewer,session,submit,read} = fixture();
  submit('same-title',12);
  assert.equal(read()?.status,'waiting','unrelated latest deliverable has the same title');
  submit(peer,1);
  c.tasks[peer].status = 'running';
  assert.equal(read()?.status,'waiting','a producer revising v1 has not delivered v2');
  const id = submit(peer,2);
  const input = read()?.input!;
  assert.equal(input.resultReference,id);
  assert.deepEqual(read()?.input,input,'pending poll must be deterministic');
  const file = (id:string) => ({id,name:id+'.txt',size:4,type:'text/plain'});
  const owner = snapshot.tasks[reviewer];
  owner.attachments = [file('user-file')];
  owner.inputs = [{id:'human-input',text:'人工补充',at,blockedSessionId:session.id,resultReference:peer+'-v1'}];
  c.artifacts.at(-1)!.attachments = [file('only-v2')];
  saveBlockedTaskInput(snapshot,session,input,id);
  session.status='paused';
  const scope={inputId:input.inputId,sessionId:session.id,reference:id};
  assert.deepEqual(read()?.input,input,'confirmed stop after save should retain the pinned version');
  assert.deepEqual(reviewFilesForDispatch(snapshot,reviewer,scope),[file('only-v2')]);
  assert.throws(()=>reviewFilesForDispatch(snapshot,'same-title',scope));
  assert.throws(()=>reviewFilesForDispatch(snapshot,reviewer,{...scope,reference:peer+'-v1'}));
  const newerId=submit(peer,3);
  c.artifacts.at(-1)!.attachments = [file('only-v3')];
  assert.throws(()=>reviewFilesForDispatch(snapshot,reviewer,scope),'v2 becomes unreadable before dispatch');
  const newer=read()?.input!;
  assert.equal(newer.resultReference,newerId);
  saveBlockedTaskInput(snapshot,session,newer,newerId);
  assert.deepEqual(owner.inputs!.map(row=>row.id),['human-input',newer.inputId],'replace pending automatic reservation only');
  assert.deepEqual(owner.attachments,[file('user-file')],'reference files never leak into the permanent task attachments');
  assert.deepEqual(reviewFilesForDispatch(snapshot,reviewer,{...scope,reference:newerId,inputId:newer.inputId}),[file('only-v3')]);
  session.runtime!.blockedInputId=newer.inputId;
  assert.equal(read(),undefined,'consumed wait is never scheduled again');
}
{
  const {c,peer,reviewer,session,read} = fixture();
  c.tasks[peer].dependencies=[reviewer];
  assert.equal(read()?.status,'unavailable','dependency cycle');
  delete c.tasks[peer];
  assert.equal(read()?.status,'unavailable','missing source');
  session.status='paused';
  assert.equal(read(),undefined,'manual pause without an in-flight machine input stays paused');
}
{
  const {session,peer,submit,read} = fixture();
  session.status='paused';
  session.runtime!.reviewWaitInterrupted=true;
  submit(peer,2);
  assert.equal(read()?.status,'ready','app shutdown interrupted a confirmed machine wait');
  session.runtime!.reviewWaitInterrupted=false;
  assert.equal(read(),undefined,'an explicit user stop takes precedence');
}
{
  const {session,peer,read,c,submit,checkpoint} = fixture();
  const v2 = submit(peer,2);
  c.freshness[v2]='stale';
  assert.equal(read()?.status,'waiting');
  delete c.freshness[v2];
  c.submissions.at(-1)!.unresolved=['缺少验证'];
  assert.equal(read()?.status,'waiting');
  c.submissions.at(-1)!.unresolved=[];
  c.reviews.push({id:'review',at,key:peer,submissionId:c.tasks[peer].latestSubmissionId!,verdict:'needs_changes',reviewer:'me',note:'再改',criteria:[]});
  assert.equal(read()?.status,'waiting');
  c.reviews.length=0;
  c.tasks[peer].specRevision++;
  assert.equal(read()?.status,'unavailable','changed goal');
  c.tasks[peer].specRevision=checkpoint.reviewPeerSpecRevision!;
  session.rounds.push({id:'question',at,reply:'两套不同的日期以哪一套为准？'});
  session.runtime!.finalReplyId='question';
  assert.equal(read(),undefined,'an actual question takes precedence over an earlier checkpoint');
  session.rounds.at(-1)!.reply='已调整下一步执行计划。';
  assert.equal(read(),undefined,'a subsequent unrelated reply supersedes the old wait');
}
{
  const {snapshot,session,peer,checkpoint,submit,legacy,read,round,c,reviewer} = fixture();
  legacy();
  const id=submit(peer,2);
  assert.equal(read()?.input?.resultReference,id,'old authenticated checkpoint migrates without user input');
  checkpoint.remaining.push('同时还有独立工作');
  assert.equal(read(),undefined,'a partial overlap does not stop the rest of a task');
  checkpoint.remaining.pop();
  const previous=structuredClone(session.runtime!);
  previous.submissionIssue={code:'AGENT_BLOCKED',message:'请关联成果后核对',messageId:'blocked',at};
  session.previousTurns=[{runtime:previous,dispatchPhase:'acknowledged'}];
  session.runtime!.collaboration={...previous.collaboration!,runId:'run-two'};
  c.tasks[reviewer].activeRunId='run-two';
  session.runtime!.submissionReceipts=[];
  session.runtime!.submissionIssue={code:'REFERENCE_INVALID',message:'无效引用',messageId:'bad-reference',at};
  round('bad-reference','result',{sourceIds:[id,'unknown-source']});
  assert.equal(read()?.input?.resultReference,id,'established peer is pinned again to repair the successor context');
  session.status='paused';
  const paused=read();
  assert.equal(paused?.status==='ready' && paused.replayOnly,true,'a returned review can be recovered locally without restarting a paused source');
  assert.throws(()=>saveBlockedTaskInput(snapshot,session,paused!.input!,id));
  session.status='waiting_reply';
  session.rounds.pop();
  round('bad-reference','result',{sourceIds:['same-title-v12']});
  assert.equal(read(),undefined,'a different rejected citation does not authorize a new dependency');
  session.runtime!.submissionIssue={code:'AGENT_BLOCKED',message:'请提供源码目录访问权限以及候选成果',messageId:'blocked2',at};
  assert.equal(read(),undefined,'real authorization blockers survive automatic coordination');
}
console.log('Review dependency selection: exact peer/version, deferred checks, stale and superseded results, cycles, replay, question priority and legacy citation recovery passed.');
