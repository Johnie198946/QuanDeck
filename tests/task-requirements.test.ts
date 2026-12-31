import assert from 'node:assert/strict';
import {blankNote} from '../src/components/knowledge/noteDraft';
import {setup,quota} from './parallel-fixture';
import {hasSecret} from '../src/data/chat/privacy';
import {emptyKnowledge} from '../src/data/knowledgeNotes';
import {analysisNoteId} from '../src/data/projectAnalysisIdentity';
import {savedProjectDiscussion,previewProjectMemory} from '../src/data/projectBriefAgentInput';
import {projectDispatchRecords,projectDiscussionRecords,renderProjectRelayMemory} from '../src/data/projectRelayMemory';
import {readTaskRelayBrief,readWorkbenchTaskBrief,pruneTaskWorkbenchLinks} from '../src/data/workbenchTaskBrief';
import {briefKey,criterionKey,criteriaEditReason,cardSpec,type CriteriaNote} from '../src/data/projections/taskRequirements';
import {sentTaskMemory} from '../src/data/projections/dispatchMemory';
import {inboxPausedExecution,inboxRows} from '../src/data/projections/agentInboxData';
import {confirmRelayReplyCommand} from '../src/data/collaboration';
import {buildProjectBranches} from '../src/data/projections/projectBranches';
import {returnedRelayReply} from '../src/data/relayReply';
import type {RuntimeDriver} from '../src/data/runtimeContracts';

async function run(){
  const title='会议准备',criterion='演示布置与发言要求';
  const {api,base,projectId,taskId,read,driver}=await setup(title);
  try {
    const sub='exhibition',noteId='work-note',library=emptyKnowledge();
    const key=criterionKey(taskId,criterion);
    const original='六块屏幕展示 Token Factory。'+'材料按记录核对。'.repeat(42)+'展示配置在 2 月 12 日装车前完成。';
    const card={title:'展区使用要求',summary:'展览开场仅一分钟',detail:original,version:1,
      tags:[{text:'配置优先',tone:'green' as const}]};
    const note:CriteriaNote={...blankNote(analysisNoteId(projectId)),projectCriteriaCards:{
      [key]:card,[criterionKey('other',criterion)]:{...card,detail:'别的任务同名要求'},
      [criterionKey(taskId,'已移除')]:{...card,detail:'已删除说明'},
      [criterionKey(taskId+'::child',criterion)]:{...card,detail:'子任务私有说明'},
    },projectTaskBriefs:{[briefKey(taskId)]:{
      plan:{text:'一段话，控制在一分钟。',version:2,extra:[],hidden:[],refs:[]},
      deliverable:{text:'可照读的讲稿',version:1,extra:[],hidden:[],refs:[]},
    }}};
    library.notes.push(note);
    const relay:RuntimeDriver=driver;
    relay.readRelayBrief=(s,id,item)=>readTaskRelayBrief(s,library,id,item);
    base.mutateRuntimeProject(projectId,s=>{
      s.tasks[taskId].subprojectId=sub;
      s.tasks[taskId].brief={background:'园区展览',plan:'过期的长篇方案',deliverable:'原成品',criteria:[criterion]};
      s.projectPlanning={revision:1,tasks:{},subprojects:[{id:sub,name:'开放日'},{id:'other',name:'另一组'}]};
    });
    const snapshot=await read();
    const initial=readWorkbenchTaskBrief(snapshot,library,taskId)!;
    assert(initial.prompt.includes(original));
    const restored=previewProjectMemory(snapshot,[snapshot],library.notes);
    assert.deepEqual(restored.project.notebookMemory.taskRequirements?.[taskId].criterionNotes?.[0].tags,['配置优先']);
    const packet=projectDispatchRecords(restored,taskId);
    const text=renderProjectRelayMemory(packet);
    for(const expected of [original,'展览开场仅一分钟','配置优先','用户保存的验收说明','一段话，控制在一分钟','可照读的讲稿'])assert(text.includes(expected),expected);
    assert.doesNotMatch(text,/别的任务同名要求|已删除说明|子任务私有说明|过期的长篇方案|projectCriteriaCards|taskRequirements/);
    assert(!projectDiscussionRecords(projectId,[{...note,archivedAt:'now'}],snapshot).taskRequirements);
    const first=await api.dispatchProjectTask(projectId,taskId,'codex',undefined,false,undefined,'single');
    assert(first.ok,first.message);
    assert(driver.records[0].prompt?.includes(original));
    driver.reply(0,'旧建议采用四块屏幕。');
    driver.emit('run-1',{status:'paused',stoppedConfirmed:true,reviewWaitInterrupted:true});
    await api.flushRuntime();
    const pending=await read(),session=pending.sessions[first.sessionId!];
    assert(returnedRelayReply(pending,taskId,undefined,session));
    assert.equal(inboxPausedExecution(buildProjectBranches(pending).find(b=>b.taskId===taskId)!.row),undefined);
    const preserved=sentTaskMemory(pending,taskId,undefined,session);
    assert.equal(preserved?.original?.cardCount,1);
    assert(JSON.stringify(preserved).includes('2 月 12 日'));
    const legacy=structuredClone(session);
    delete legacy.runtime!.projectInputPin!.memoryReceipt;
    assert.equal(sentTaskMemory(pending,taskId,undefined,legacy)?.original?.cardCount,1);
    legacy.runtime!.context.prompt=legacy.runtime!.context.prompt.replace('2 月 12 日','2 月 19 日');
    assert.equal(sentTaskMemory(pending,taskId,undefined,legacy)?.original,undefined);
    legacy.dispatchPhase='rejected';
    assert.equal(sentTaskMemory(pending,taskId,undefined,legacy),undefined);
    const failed=structuredClone(pending);
    Object.assign(failed.sessions[session.id],{status:'failed',failure:quota.error});
    assert(!returnedRelayReply(failed,taskId,undefined,failed.sessions[session.id]));
    const changed=original.replace('2 月 12 日','2 月 19 日');
    note.projectCriteriaCards![key]={...card,detail:changed,version:2};
    assert.notEqual(readWorkbenchTaskBrief(snapshot,library,taskId)!.basis,initial.basis);
    const writing=savedProjectDiscussion(pending,library.notes,undefined,{sub,noteId,query:'请按展区要求写开场'});
    const active=writing.writingTasks![taskId];
    assert(active.matched);
    assert.equal(active.requirements.cards[0].detail,changed);
    assert.equal(active.requirements.plan,'一段话，控制在一分钟。');
    assert.equal(active.requirements.delivery,'可照读的讲稿');
    assert.equal(active.answer,'旧建议采用四块屏幕。');
    assert(!savedProjectDiscussion(pending,library.notes,undefined,{sub:'other',noteId}).writingTasks![taskId]);
    const next=await api.handoffSession(first.sessionId!,'antigravity');
    assert(next.ok,next.message);
    const received=driver.records[1].prompt!;
    for(const expected of [changed,'旧建议采用四块屏幕','配置优先','一段话，控制在一分钟'])assert(received.includes(expected),expected);
    assert.doesNotMatch(received,/2 月 12 日|已删除说明|子任务私有说明/);
    const after=await read();
    const receivedMemory=sentTaskMemory(after,taskId,undefined,after.sessions[next.sessionId!]);
    assert(receivedMemory?.handoff);
    const publicHistory=receivedMemory.original?.groups.find(g=>g.label==='接手前的公开回复');
    assert.equal(publicHistory?.count,1);
    assert(publicHistory?.items[0].includes('旧建议采用四块屏幕'));
    assert.deepEqual(after.sessions[session.id].runtime?.projectInputPin?.memoryReceipt,preserved?.original);
    assert(!sentTaskMemory(after,taskId,undefined,after.sessions[session.id]),'history never stands in for a live receipt');
    // Follow up before the background index refreshes. An acknowledged update
    // must leave the original receipt unchanged.
    const sent:string[]=[];
    const control=relay.control.bind(driver);
    relay.control=async(id,action,payload)=>{
      if(payload?.prompt)sent.push(String(payload.prompt));
      return control(id,action,payload);
    };
    note.projectCriteriaCards![key]={...card,detail:'改为 2 月 22 日装车。',version:3};
    const prompt='按最新说明校对开场。',inputId='latest-card';
    await api.addTaskInput(projectId,taskId,prompt,inputId);
    const follow=await api.controlSession(next.sessionId!,'reply',{prompt,inputId,attachmentIds:[]});
    assert(follow.ok,follow.message);
    assert.match(sent[0],/2 月 22 日/);
    assert.doesNotMatch(sent[0],/2 月 19 日|2 月 12 日/);
    const fresh=await read(),receipt=sentTaskMemory(fresh,taskId,undefined,fresh.sessions[next.sessionId!]);
    assert.deepEqual(receipt?.original,receivedMemory.original);
    assert.match(JSON.stringify(receipt?.latest?.receipt),/2 月 22 日/);
    const spec=cardSpec(restored,taskId)!;
    spec.reason=criteriaEditReason;spec.criteria=[];
    assert(!renderProjectRelayMemory(projectDispatchRecords(restored,taskId)).includes(original));
    assert(!readTaskRelayBrief(restored,library,taskId).requirements?.criterionNotes);
    assert(!hasSecret('展厅的 Token Factory 与算力协同。'));
    for(const sample of ['token: fake-only-123','token fake-only-123','token factory_test_123','token factory.opaque.123','token=Factory'])assert(hasSecret(sample));
    note.projectCriteriaCards![key]={...card,detail:'仅在本机处理草稿',summary:'密码：test-secret'};
    const safe=JSON.stringify(projectDiscussionRecords(projectId,library.notes,snapshot));
    assert.doesNotMatch(safe,/test-secret|仅在本机处理草稿/);
    delete snapshot.tasks[taskId];
    assert(pruneTaskWorkbenchLinks(library,snapshot,taskId));
    assert.deepEqual(Object.keys(note.projectCriteriaCards!),[criterionKey('other',criterion)]);
  }finally{api.dispose();}
}
async function completeReturnedReply(){
  const {api,projectId,taskId,read,driver}=await setup('整理场次小结');
  try{
    const start=await api.dispatchProjectTask(projectId,taskId,'codex',undefined,false,undefined,'single');
    assert(start.ok,start.message);
    driver.reply(0,'已整理好第一场小结。');
    driver.emit('run-1',{status:'paused',stoppedConfirmed:true,reviewWaitInterrupted:true});
    await api.flushRuntime();
    const pending=await read();
    assert.equal(inboxRows([pending]).find(row=>row.task.id===taskId)?.status,'Agent 已回复');
    const reply=returnedRelayReply(pending,taskId,undefined,pending.sessions[start.sessionId!]);
    assert(reply);
    const confirmed=await api.collaborate(confirmRelayReplyCommand(pending,taskId,undefined,reply,true));
    assert(confirmed.ok,confirmed.message);
    const completed=await read();
    assert.equal(completed.tasks[taskId].completion?.reason,'reply');
    assert.equal(inboxRows([completed]).find(row=>row.task.id===taskId)?.status,'已完成');
  }finally{api.dispose()}
}
run().then(completeReturnedReply).then(()=>console.log('Saved card requirements, scoped writing, verified handoff receipts and interrupted review states passed.'))
  .catch(e=>{console.error(e);process.exitCode=1;});
