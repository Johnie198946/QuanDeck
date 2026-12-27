import {businessTasks} from '../businessTasks';
import {taskKey} from '../collaboration';
import {currentOutcomeText} from '../guideChapter';
import {KNOWLEDGE_FILES,type KnowledgeNote,type KnowledgeLibrary} from '../knowledgeNotes';
import {visibleCollection} from '../collectionChoices';
import {getProjectSpaceCollection,projectTripNote} from './projectSpaceCollection';
import {analysisNoteId} from '../projectAnalysisIdentity';
import {canSettleTask} from '../taskDisposition';
import {currentRelayReply} from '../relayReply';
import {isDiscarded} from '../taskClosure';
import type {Snapshot,TaskOutput} from '../types';
import {taskDeliveries,taskReviewFollowUp} from './projectTaskDeliveries';

export function projectPublications(snapshot: Snapshot) {
  const integration = snapshot.integration;
  if (!integration) return [];
  const eligible = Object.values(integration.bundles)
    .filter(bundle => bundle.purpose !== 'project_spec' && (!bundle.deliveryScopeKey || bundle.deliveryScopeKey === 'project'));
  const bundles=new Set(eligible.map(bundle=>bundle.id)),current=new Set(eligible.map(bundle=>bundle.publishedVersionId));
  return integration.versions.filter(version => bundles.has(version.bundleId) && version.purpose !== 'project_spec')
    .sort((a,b) => Number(current.has(b.id))-Number(current.has(a.id)) || b.at.localeCompare(a.at) || b.version-a.version);
}

export type ProjectResult={
  id:string;title:string;status:string;at:string;description?:string;fileNames?:string[];
  version?:string;taskTitle?:string;reviewable?:boolean;
} & (
  {kind:'guide'|'presentation'} |
  {kind:'publication';versionId:string} |
  {kind:'delivery';taskId:string;itemId?:string;resultId:string} |
  {kind:'reply';taskId:string;itemId?:string} |
  {kind:'draft';taskId:string;itemId?:string;output:TaskOutput}
);

/** Only original files filed to this project are eligible. The renderer
 * chooses a filing, never a storage scope, local path or arbitrary handle. */
export function deliveryOriginals(snapshot:Snapshot,library:KnowledgeLibrary) {
  const {id}=snapshot.project;
  if(snapshot.project.deletedAt)return [];
  const items=visibleCollection(getProjectSpaceCollection(library,id,snapshot),projectTripNote(library,id));
  return items.flatMap(item=>item.projectFile||item.noteId&&item.recordId ?
    (item.files??[]).map(file=>({itemId:item.id,noteId:item.noteId,storage:item.noteId?KNOWLEDGE_FILES:id,file})):[]);
}

export function resultMatches(row:ProjectResult,term:string){
  return [row.title,row.taskTitle,...row.fileNames??[]].some(text=>text?.toLocaleLowerCase().includes(term));
}

// A manual close, a confirmed reply and a draft have no delivery version.
// Only the version-specific review projection can put an item in the queue.
export function projectDeliverables(snapshot:Snapshot,note?:KnowledgeNote){
  const {project,collaboration:ledger}=snapshot;
  const working:ProjectResult[]=[],versions:ProjectResult[]=[],drafts:ProjectResult[]=[];
  if(note?.id===analysisNoteId(project.id)&&!note.archivedAt){
    const guide=currentOutcomeText(note);
    if(guide)working.push({kind:'guide',id:'guide',title:guide.title,at:guide.at,
      status:note.projectOutcome?.manual||!note.projectOutcome?'手写稿':'成果笔记',description:guide.text});
    const web=note.projectBriefing?.presentation;
    if(web?.html&&(project.outcomeNoteTemplate??note.projectOutcome?.template)==='briefing')
      working.push({kind:'presentation',id:'presentation',title:web.name,status:'演示稿',at:web.at??''});
  }
  for(const edition of projectPublications(snapshot)){
    versions.push({kind:'publication',id:'publication:'+edition.id,versionId:edition.id,title:edition.title,
      status:'已发布',at:edition.at,version:'v'+edition.version,description:edition.reviewNote});
  }
  const tasks=businessTasks(snapshot).filter(task=>!snapshot.deletedTasks?.[task.id]&&
    !ledger?.tasks[task.id]?.archived&&!isDiscarded(task.manualClosure));
  const current=new Map(tasks.map(task=>[task.id,task]));
  const outputs=Object.values(snapshot.outputs??{});
  const scopes=new Map<string,{taskId:string;itemId?:string}>();
  for(const sub of ledger?.submissions??[]){
    const task=ledger!.tasks[sub.key];
    if(task)scopes.set(task.key,{taskId:task.taskId,itemId:task.workItemId});
  }
  for(const output of outputs){
    const {taskId}=output,itemId=output.workItemId??undefined;
    const key=taskKey(taskId,itemId);
    if(!current.has(taskId)||ledger?.tasks[key]?.archived)continue;
    if(output.status==='draft'&&output.origin==='human'){
      drafts.push({kind:'draft',id:'draft:'+output.id,title:output.title,status:'交付草稿',at:output.updatedAt,
        fileNames:output.attachments?.map(file=>file.name),taskTitle:current.get(taskId)?.title,taskId,itemId,output});
    }else if(output.status==='published')scopes.set(key,{taskId,itemId});
  }
  const accepted:{taskId:string;itemId?:string;title:string;version:number;at:string;id:string}[]=[];
  const changes=new Map<string,{version:number;updated:boolean}>();
  const submitted=new Set<string>();
  for(const [key,{taskId,itemId}] of scopes){
    const task=current.get(taskId),state=ledger?.tasks[key];
    if(!task||state?.archived)continue;
    const taskTitle=state?.title||task.title;
    const decision=taskReviewFollowUp(snapshot,taskId,itemId);
    if(decision?.kind==='accepted')accepted.push({taskId,itemId,title:taskTitle,
      id:decision.artifact.id,version:decision.artifact.version,at:decision.review.at});
    if(decision&&decision.kind!=='accepted')changes.set(key,{version:decision.artifact.version,updated:decision.kind==='previous'});
    for(const row of taskDeliveries(snapshot,taskId,itemId)){
      const {artifact,result}=row;
      const record=result?.record;
      const resultId=artifact?.id??record?.outputId;
      if(!resultId)continue;
      const outputId=artifact?.outputId??record?.outputId;
      if(outputId&&snapshot.outputs?.[outputId]?.status==='draft')continue;
      submitted.add(key);
      versions.push({kind:'delivery',id:'delivery:'+row.id,taskId,itemId,resultId,taskTitle,
        title:row.title||taskTitle,at:row.at,version:artifact?row.label:undefined,status:row.status,
        reviewable:row.reviewable,description:artifact?.body??record?.text,
        fileNames:(artifact?.attachments??record?.attachments)?.map(file=>file.name)});
    }
  }
  for(const task of tasks){
    if(submitted.has(task.id)||!task.sessionIds?.length)continue;
    const reply=currentRelayReply(snapshot,task.id);
    if(reply?.confirmed)working.push({kind:'reply',id:'reply:'+task.id,taskId:task.id,title:task.title,
      at:reply.round.at,status:'已确认回复',description:reply.round.reply});
  }
  const newest=(a:ProjectResult,b:ProjectResult)=>(Date.parse(b.at)||0)-(Date.parse(a.at)||0);
  versions.sort(newest);working.sort(newest);drafts.sort(newest);
  const pending=versions.filter(row=>row.reviewable);
  const all=[...versions,...working,...drafts].sort(newest);
  const latest=all.find(row=>row.kind!=='draft')??drafts[0];
  const targets=tasks.flatMap(task=>{
    const state=ledger?.tasks[task.id];
    // A human submission fences the active run. Never offer that shortcut
    // for work still executing or a version currently awaiting review.
    if(state?.activeRunId||state?.status==='in_review')return [];
    const reopen=!!task.manualClosure||!!task.completion||state?.status==='done'||state?.status==='cancelled';
    if(reopen&&!canSettleTask(snapshot,task.id,'reopen'))return [];
    const draft=drafts.find(row=>row.kind==='draft'&&row.taskId===task.id&&!row.itemId);
    return [{id:task.id,title:task.title,reopen,draft:draft?.kind==='draft'?draft.output:undefined}];
  });
  // Reviewing an older submission today must put its task ahead of earlier decisions.
  accepted.sort((a,b)=>Date.parse(b.at)-Date.parse(a.at));
  return {all,latest,versions,working,drafts,pending,targets,accepted,changes};
}
export type ProjectDeliverables=ReturnType<typeof projectDeliverables>;
