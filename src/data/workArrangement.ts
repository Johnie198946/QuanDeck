import type {KnowledgeNote} from './knowledgeNotes';
import {readKnowledge} from './knowledgeStore';
import type {WorkdeckDataSource} from './repository';
import {createStudio,editStudio,stageIntake} from './studioStore';
import {checkedProductionBrief,switchWorkBinding} from './workProduction';
import {editionNames} from './workEditions';
import {checkBatch,matchingBatch,intakeFingerprint,type WorkBatch,type WorkArrangement} from './workIntake';
import {scopeKey,type EditionKind,type WorkInfo} from './workNote';
import type {Studio} from './travelStudio';
import type {ParallelPlan} from './parallelTask';
import {startSubprojectTasks} from './startSubprojectTasks';
import type {RuntimeCommands} from './runtimeContracts';

type Source=Pick<WorkdeckDataSource,'listProjects'|'updateProjectPlanning'>;
type SourceWithRuntime=Source&Pick<WorkdeckDataSource,'collaborate'>&Partial<Pick<RuntimeCommands,'dispatchProjectTask'|'runParallelTask'>>;
export type ArrangementDraft={
  blank:KnowledgeNote;existing?:KnowledgeNote;prepared?:boolean;batch:WorkBatch;edition?:EditionKind;
  refs:WorkInfo['refs'];clips:Studio['clips'];
};

async function activeProject(api:Source,id:string){
  const found=(await api.listProjects()).find(s=>s.project.id===id&&!s.project.deletedAt);
  if(!found)throw Error('所属项目已移除，请重新选择。');
  return found;
}
export async function prepareArrangement(api:Source,{blank,existing,prepared,batch,edition,refs,clips}:ArrangementDraft){
  if(prepared&&!existing?.taskPreparation)throw Error('请重新核对任务草稿。');
  const current=await activeProject(api,batch.project);
  if(existing?.studio?.work?.production?.approval?.marks.length)throw Error('请先回到文案处理成品批注，再安排工作。');
  if(existing?.studio?.work?.intake?.pending&&matchingBatch(current,existing.id,existing.studio.work.intake.pending))return existing;
  checkBatch(current,batch,existing?.id);
  const intake:WorkArrangement={project:batch.project,linked:batch.linked,edition,pending:batch};
  const info={owner:{project:batch.project,sub:batch.sub},refs,intake};
  return existing?stageIntake(existing,intake,refs,prepared):
    createStudio(blank,batch.request,false,false,edition?editionNames[edition]:undefined,clips,undefined,info);
}

// Project and knowledge storage have separate revision checks. Commit the
// reviewed batch once, then acknowledge it in the note. Losing either reply
// can only resume the missing step, never resend work to a provider.
export async function syncArrangement(api:Source,note:KnowledgeNote){
  const batch=note.studio?.work?.intake?.pending;
  if(!batch)throw Error('没有待同步的工作安排。');
  const same=(pending?:WorkBatch)=>!!pending&&pending.expectedRevision===batch.expectedRevision&&
    intakeFingerprint(note.id,pending)===intakeFingerprint(note.id,batch);
  let snapshot=await activeProject(api,batch.project);
  let tasks=matchingBatch(snapshot,note.id,batch);
  const replayed=!!tasks;
  if(!replayed){
    checkBatch(snapshot,batch,note.id);
    const active=(await readKnowledge()).notes.find(n=>n.id===note.id&&!n.archivedAt);
    if(active?.revision!==note.revision||!same(active.studio?.work?.intake?.pending))throw Error('笔记有变化，请重新核对。');
    if(batch.jobs.length){
      const result=await api.updateProjectPlanning?.(batch.project,{kind:'work-intake',noteId:note.id,batch,expectedRevision:batch.expectedRevision});
      if(!result?.ok)throw Error(result?.message||'当前连接未能保存工作安排。');
      snapshot=await activeProject(api,batch.project);
      tasks=matchingBatch(snapshot,note.id,batch);
      if(!tasks)throw Error('未能核对已保存的任务，请重试同步。');
    }
  }
  const sub=tasks?.[0]?.subprojectId??batch.sub;
  const saved=await editStudio(note.id,(_,s)=>{
    const intake=s.work?.intake;
    if(!intake||intake.project!==batch.project||s.work?.owner?.project!==batch.project||!same(intake.pending))
      throw Error('笔记关联已有变化，请重新核对任务。');
    delete intake.pending;
    if(batch.newGroup&&sub){
      const key=scopeKey(s.work.owner);
      // Only the intake and the previously unbound turns move into this
      // new subproject. A root-level proof remains with the root binding.
      delete s.work.intake;
      switchWorkBinding(s.work,{project:batch.project,sub});
      s.work.intake=intake;
      for(const turn of s.turns)if(intake.unboundTurns?.includes(turn.id)&&turn.memoryScope===key&&!turn.memoryOmitted)turn.memoryScope=scopeKey({project:batch.project,sub});
    }
    delete intake.unboundTurns;
    s.work.owner={project:batch.project,sub};
    if(batch.brief){
      const previous=s.work.production;
      const scope=scopeKey(s.work.owner);
      if(previous?.approval?.marks.length)throw Error('请先处理成品批注。');
      s.work.production={scope,version:(previous?.version??0)+1,baseRevision:previous?.baseRevision??note.revision,
        brief:checkedProductionBrief(batch.brief),editions:previous?.editions,feedback:previous?.scope===scope?previous.feedback:undefined};
    }
    intake.origin={scope:scopeKey(s.work.owner),at:new Date().toISOString(),
      ...batch.request!==s.seed&&{request:batch.request}};
  });
  const plans=new Map<string,ParallelPlan>();
  const single=new Set<string>();
  const dispatch=replayed?[]:(tasks||[]).flatMap((task,i)=>{
    const job=batch.jobs[i];
    if(!job.agentId||task.plannedAgentId!==job.agentId||task.plannedAutomatic!==job.automatic||task.title!==job.title||
      task.subprojectId!==sub||snapshot.collaboration?.tasks[task.id]?.version!==1)return [];
    if(job.parallel)plans.set(task.id,job.parallel);
    else if(!job.automatic)single.add(task.id);
    return [task.id];
  });
  return {saved,snapshot,dispatch,replayed,plans,single};
}

// Starting a task is a distinct, user-confirmed action. The source itself
// decides whether to acknowledge it. A recovery never invokes this function.
export async function dispatchArrangement(api:SourceWithRuntime,receipt:Awaited<ReturnType<typeof syncArrangement>>){
  const {dispatch,snapshot}=receipt;
  if(!dispatch.length||receipt.replayed)throw Error('没有本次确认的待派发任务。');
  return startSubprojectTasks(api,snapshot,dispatch,undefined,receipt.plans,receipt.single);
}
