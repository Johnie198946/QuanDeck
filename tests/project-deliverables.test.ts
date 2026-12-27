import assert from 'node:assert/strict';
import {deliveryOriginals,projectDeliverables,resultMatches} from '../src/data/projections/projectDeliverables';
import {analysisNoteId} from '../src/data/projectAnalysisIdentity';
import type {KnowledgeLibrary,KnowledgeNote} from '../src/data/knowledgeNotes';
import {guideChapterKey,guideSourceHash} from '../src/data/guideChapter';
import {LocalWorkdeckDataSource} from '../src/data/repository';
import {returnedHumanDelivery,taskReviewFollowUp} from '../src/data/projections/projectTaskDeliveries';
import {settleTask} from '../src/data/taskDisposition';

const storage=new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
  getItem:(key:string)=>storage.get(key)??null,setItem:(key:string,value:string)=>storage.set(key,value),
  removeItem:(key:string)=>storage.delete(key),
}});

(async()=>{
  const api=new LocalWorkdeckDataSource();
  const projectId=(await api.createProject({name:'场地协调',description:'',outcomeNoteTemplate:'briefing'})).projectId!;
  const title='确定灯光布置';
  const taskId=(await api.createTaskWithAttachments(title,[],projectId,undefined,'manual',{
    background:'灯光调整',plan:'按图布置',criteria:['标明灯位','给出功率'],deliverable:'灯位清单',
  })).taskId!;
  const read=async()=>(await api.getProjectSnapshot(projectId))!;
  const state=async()=>projectDeliverables(await read());
  assert.equal((await state()).targets[0].id,taskId);
  assert.equal((await state()).latest,undefined);
  assert.deepEqual((await state()).accepted,[]);
  await settleTask(api,(await read()),taskId,'complete');
  assert.deepEqual((await state()).accepted,[],'Closing work does not attest to a version');
  assert.equal((await state()).targets[0].reopen,true);
  assert.equal((await state()).versions.length,0);
  const fields={projectId,taskId,title:'布置方案',body:'主灯 2 盏',requireIdle:true};
  assert(!(await api.saveTaskOutput(fields)).ok);
  await settleTask(api,(await read()),taskId,'reopen');
  const saved=await api.saveTaskOutput({...fields,status:'draft'});
  assert(saved.ok,saved.message);
  assert.equal((await state()).latest?.kind,'draft');
  assert.equal((await state()).pending.length,0);
  assert.equal((await state()).versions.length,0);
  const draft=(await state()).targets[0].draft!;
  assert.equal(draft.id,saved.outputId);
  assert(!(await api.deleteTaskOutput(draft.id,'stale')).ok);
  assert(!(await api.saveTaskOutput({...fields,id:draft.id,draftUpdatedAt:'stale'})).ok);
  const file={id:'stage-light',name:'灯位图.html',size:2000,type:'text/html'};
  const first=await api.saveTaskOutput({...fields,id:draft.id,draftUpdatedAt:draft.updatedAt,attachments:[file]});
  assert(first.ok,first.message);
  assert(!(await api.deleteTaskOutput(draft.id,draft.updatedAt)).ok);
  const v1=(await state()).latest!;
  assert.equal(v1.kind,'delivery');
  assert.equal(v1.version,'v1');
  assert(resultMatches(v1,'灯位图'));
  assert.equal(v1.status,'待验收');
  assert.equal((await state()).targets.length,0);
  assert.equal((await state()).pending.length,1);
  assert.equal((await state()).versions.length,1);
  assert.equal((await state()).drafts.length,0);
  assert(!(await api.saveTaskOutput(fields)).ok);
  const review=async(verdict:'needs_changes'|'accepted')=>{
    const task=(await read()).collaboration!.tasks[taskId];
    const result=await api.collaborate({projectId,taskId,type:'review',expectedVersion:task.version,
      idempotencyKey:verdict,payload:{submissionId:task.latestSubmissionId,verdict,
        checks:[true,verdict==='accepted'],note:verdict==='accepted'?'已按施工图核对':'补充主灯功率'}});
    assert(result.ok,result.message);
  };
  await review('needs_changes');
  assert.equal((await state()).latest?.status,'已退回修改');
  assert.equal((await state()).pending.length,0);
  assert.equal((await state()).targets[0].reopen,false);
  const returned=returnedHumanDelivery(await read(),taskId)!;
  assert.equal(returned.note,'补充主灯功率');
  assert.equal(returned.artifact.id,v1.resultId);
  assert(!returnedHumanDelivery(await read(),taskId,'other'));
  const back=await read();
  assert.equal(taskReviewFollowUp(back,taskId)?.kind,'returned');
  assert.deepEqual(projectDeliverables(back).changes.get(taskId),{version:1,updated:false});
  assert.equal(projectDeliverables(back).accepted.length,0);
  const previous=structuredClone(back);
  previous.collaboration!.tasks[taskId].specRevision++;
  assert.equal(taskReviewFollowUp(previous,taskId)?.kind,'previous');
  assert(!returnedHumanDelivery(previous,taskId),'Do not auto-fill a revision under changed criteria');
  assert.deepEqual(projectDeliverables(previous).changes.get(taskId),{version:1,updated:true});
  const changing=structuredClone(back);
  const unit=changing.collaboration!.tasks[taskId];
  unit.activeRunId='new-run';
  assert(!taskReviewFollowUp(changing,taskId),'Do not interrupt an active run');
  delete unit.activeRunId;
  unit.latestSubmissionId='another';
  assert(!taskReviewFollowUp(changing,taskId));
  const fromAgent=structuredClone(back);
  fromAgent.collaboration!.submissions[0].runId='agent-run';
  assert.equal(taskReviewFollowUp(fromAgent,taskId)?.kind,'returned');
  assert(!returnedHumanDelivery(fromAgent,taskId),'No manual overwrite of agent outputs');
  const legacy=structuredClone(fromAgent);
  legacy.collaboration!.submissions[0].unresolved=['缺少签字记录'];
  const preset=legacy.collaboration!.reviews[0];
  Object.assign(preset,{reviewer:'用户回复成果',note:'请补齐本版交付后重新提交。缺少签字记录'});
  const system=taskReviewFollowUp(legacy,taskId);
  assert(system?.kind==='returned'&&system.supplement==='缺少签字记录'&&system.review.note==='');
  preset.note+='请保留原件。';
  const actual=taskReviewFollowUp(legacy,taskId);
  assert(actual?.kind==='returned'&&!actual.supplement&&actual.review.note===preset.note);
  const withScreenshot=structuredClone(back);
  Object.assign(withScreenshot.collaboration!.reviews[0],{note:'',attachments:[file]});
  assert.equal(taskReviewFollowUp(withScreenshot,taskId)?.review.attachments?.[0].id,file.id);
  const badScope=structuredClone(back);
  badScope.collaboration!.reviews[0].key=taskId+'::other';
  assert(!taskReviewFollowUp(badScope,taskId));
  assert(!(await api.saveTaskOutput({...fields,returnedArtifactId:'another'})).ok);
  const second=await api.saveTaskOutput({...fields,body:'主灯 2 盏，每盏 50 W',returnedArtifactId:v1.resultId});
  assert(second.ok,second.message);
  assert.deepEqual((await state()).versions.map(row=>row.version),['v2','v1']);
  assert.equal((await state()).pending[0].version,'v2');
  assert(!(await state()).changes.size);
  assert(!taskReviewFollowUp(await read(),taskId));
  await review('accepted');
  assert.equal((await state()).pending.length,0);
  assert.equal((await state()).latest?.status,'已验收');
  assert.deepEqual((await state()).versions[1].fileNames,[file.name]);
  assert.equal((await state()).versions[1].description,fields.body);
  assert.equal((await state()).targets.length,0);
  const snapshot=(await read());
  const approved=projectDeliverables(snapshot).accepted;
  assert.deepEqual(approved.map(v=>[v.taskId,v.version,v.at]),[[taskId,2,snapshot.collaboration!.reviews[1].at]]);
  assert.equal(taskReviewFollowUp(snapshot,taskId)?.kind,'accepted');
  const stale=structuredClone(snapshot);
  stale.collaboration!.freshness[approved[0].id]='stale';
  assert.equal(projectDeliverables(stale).accepted.length,0,'Invalidated work needs a fresh review');
  for(const changed of [{archived:true},{status:'ready'},{requiresRevalidation:true},{latestSubmissionId:'new'},{acceptedArtifactId:v1.resultId}]){
    const copy=structuredClone(snapshot);
    Object.assign(copy.collaboration!.tasks[taskId],changed);
    assert.equal(projectDeliverables(copy).accepted.length,0);
  }
  // Review time and delivery time need not have the same order.
  const mix=structuredClone(snapshot);
  const ledger=mix.collaboration!,other='older-delivery';
  mix.tasks[other]={...mix.tasks[taskId],id:other,title:'另一项任务'};
  ledger.tasks[other]={...ledger.tasks[taskId],key:other,taskId:other,title:'另一项任务',latestSubmissionId:'sub-3',acceptedArtifactId:'art-3'};
  ledger.specs.push({...ledger.specs[0],id:'spec-3',key:other});
  ledger.artifacts.push({...ledger.artifacts[1],id:'art-3',key:other,outputId:undefined,sourceIds:[],version:1});
  ledger.submissions.push({...ledger.submissions[1],id:'sub-3',key:other,artifactId:'art-3',at:'2025-01-01T00:00:00.000Z'});
  ledger.reviews.push({...ledger.reviews[1],id:'review-3',key:other,submissionId:'sub-3',at:'2099-01-01T00:00:00.000Z'});
  assert.deepEqual(projectDeliverables(mix).accepted.map(v=>v.taskId),[other,taskId]);
  const chapter={id:'briefing-section:后续行动',title:'后续行动',text:''};
  const at='2026-01-01T00:00:00Z';
  const note={id:analysisNoteId(projectId),title:'场地协调',createdAt:at,updatedAt:at,
    projectOutcome:{template:'briefing',title:'灯光检查',body:'## 05 后续行动\n旧版',at},
    projectGuideEdits:{[guideChapterKey(undefined,chapter.id)]:{sourceHash:guideSourceHash(chapter),text:'手动补充的灯位'}},
    projectBriefing:{presentation:{at,html:'<h1>演示</h1>',name:'照明.html'}}} as unknown as KnowledgeNote;
  const results=projectDeliverables(snapshot,note);
  assert.equal(results.working.length,2);
  assert.match(results.working.find(row=>row.kind==='guide')?.description??'',/手动补充的灯位/u);
  assert.doesNotMatch(results.working.find(row=>row.kind==='guide')?.description??'',/旧版/u);
  assert.equal(projectDeliverables(snapshot,{...note,id:'other'}).working.length,0);
  assert.equal(projectDeliverables(snapshot,{...note,archivedAt:at}).working.length,0);
  const library:KnowledgeLibrary={schema:1,decisions:[],notes:[]};
  snapshot.project.attachments=[file];
  assert.deepEqual(deliveryOriginals(snapshot,library).map(row=>[row.storage,row.file.id]),[[projectId,file.id]]);
  snapshot.project.deletedAt=at;
  assert.equal(deliveryOriginals(snapshot,library).length,0);
  const restored=new LocalWorkdeckDataSource();
  assert.equal(projectDeliverables((await restored.getProjectSnapshot(projectId))!).latest?.status,'已验收');
  console.log('Project drafts, manual completion, two immutable versions, review actions and project boundaries verified.');
})().catch(error=>{console.error(error);process.exitCode=1;});
