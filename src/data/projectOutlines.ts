import type {KnowledgeLibrary} from './knowledgeNotes';
import {projectDiscussionRecords} from './projectRelayMemory';
import {planRevision} from './projections/projectPlanContext';
import {visibleSubprojects} from './businessTasks';
import {workingFields,fieldNames} from './ledgerFields';
import {confirmedConstraints} from './projectMemory';
import {currentProjectSpec} from './specLineage';
import {applyCollaboration} from './collaboration';
import {hashText} from './contentHash';
import {matchesNoteTaskSource} from './noteTaskSource';
import {validNoteDispatch} from './noteDispatchLogic';
import {projectProfile,projectUnderstandingPrompt} from './projectUnderstanding';
import type {NoteTaskOrigin} from './repository';
import {needsSplitReview} from './splitReview';
import {createSplitTasks,readSubprojectPlan,type SubprojectPlan} from './subprojects';
import {validateTaskAttachments} from './taskAttachments';
import type {Snapshot,OutputAttachment} from './types';

export type OutlineSource={
  text:string; instruction:string; agentId:string; attachments:OutputAttachment[];
  origin?:Pick<NoteTaskOrigin,'title'|'key'|'noteSource'|'logic'|'customTags'|'noteImageIds'>;
};
export type OutlineResponse=SubprojectPlan & {understanding:string;questions:string[];planRevision?:string};
export type OutlineContent=OutlineResponse & {summary?:string;history:{question:string;answer:string}[]};
export type ProjectOutline=OutlineSource & OutlineContent & {
  id:string;version:number;updatedAt:string;projectId:string;
};

function* openOutlines(projects:readonly Snapshot[]){
  for(const row of projects)if(!row.project.deletedAt)yield* row.projectPlanning?.outlines??[];
}

export function pendingOutlines(projects:readonly Snapshot[],noteId?:string){
  return [...openOutlines(projects)]
    .filter(draft=>!noteId||draft.origin?.noteSource?.noteId===noteId)
    .sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
}

/** Directory badges need only counts. Traverse the live projects once without sorting every card's inbox. */
export function pendingOutlineCounts(projects:readonly Snapshot[]){
  const counts=new Map<string,number>();
  for(const draft of openOutlines(projects)){
    const id=draft.origin?.noteSource?.noteId;
    if(id)counts.set(id,(counts.get(id)??0)+1);
  }
  return counts;
}

export type ApprovedOutline=Pick<ProjectOutline,'id'|'projectId'|'version'|'text'|'instruction'|'agentId'|'history'|'understanding'|'summary'|'groups'> & {
  approvedAt:string;sourceNoteId?:string;sourceLine?:number;goalRevision:number;
};
type OutlineChange=
  | {action:'propose';source:OutlineSource;response:OutlineResponse}
  | {action:'save'|'confirm';id:string;version:number;content:OutlineContent}
  | {action:'dismiss';id:string;version:number}
  | {action:'review';decision:'keep'|'archive';taskIds:string[]};
export type OutlineEdit=OutlineChange & {kind:'outline';expectedRevision:number};
export type OutlineInput=OutlineChange;
export type OutlineRequest=Pick<OutlineSource,'text'|'instruction'|'agentId'|'attachments'> & {
  previous?:OutlineContent;answer?:string;
};

function checked(value:unknown,max:number,optional=false):string {
  if(typeof value!=='string'||value.length>max||(!optional&&!value.trim())||value.includes('\0'))
    throw Error('拆分内容为空或过长，请检查后重试。');
  return value.trim();
}
export function readOutlineResponse(value:unknown):OutlineResponse {
  return outlineResponse(value,false);
}
function outlineResponse(value:unknown,reviewed:boolean):OutlineResponse {
  const raw=value as OutlineResponse;
  const questions=raw?.questions??[];
  if(!Array.isArray(questions)||questions.length>4 || !Array.isArray(raw?.groups))
    throw Error('拆分结构无效，请重新生成。');
  const understanding=checked(raw.understanding??'',2000,true);
  const groups=questions.length&&!raw.groups.length?[]:readSubprojectPlan(raw,reviewed).groups;
  const planRevision=typeof raw.planRevision==='string'&&/^[a-f0-9]{64}$/.test(raw.planRevision)?raw.planRevision:undefined;
  return {understanding,groups,...(planRevision&&{planRevision}),questions:questions.map(q=>checked(q,600))};
}
export function readOutlineContent(raw:OutlineContent):OutlineContent {
  if(!Array.isArray(raw?.history)||raw.history.length>24)throw Error('请先整理补充要求，再继续拆分。');
  return {...outlineResponse(raw,true),...(raw.summary!==undefined&&{summary:checked(raw.summary,2000,true)}),history:raw.history.map(item=>({
    question:checked(item.question,3200,true),answer:checked(item.answer,4000)
  }))};
}
function validSource(source:OutlineSource):OutlineSource {
  const attachments=validateTaskAttachments(source.attachments);
  const {text,origin}=source;
  checked(text,100000);
  if(origin){
    if(!origin.noteSource||!matchesNoteTaskSource(origin.noteSource,text,origin.key)||
        typeof origin.title!=='string'||origin.title.length>2000||
        !validNoteDispatch({agentId:'saved',logic:origin.logic??[],customTags:origin.customTags})||
        (origin.noteImageIds!==undefined&&(!Array.isArray(origin.noteImageIds)||origin.noteImageIds.some(id=>
          !attachments.some(file=>file.id===id && file.type.startsWith('image/'))))))
      throw Error('原文或配图已变化，请回到笔记重新选择。');
  }
  return {text,agentId:checked(source.agentId,180),instruction:checked(source.instruction,8000),
    attachments,...(origin&&{origin:structuredClone({key:origin.key,title:origin.title,noteSource:origin.noteSource,
      logic:origin.logic,customTags:origin.customTags,noteImageIds:origin.noteImageIds})})};
}
export function outlineKey(projectId:string,source:OutlineSource) {
  return 'outline-'+hashText(JSON.stringify([projectId,source.origin?.key??source.text,source.instruction.trim(),
    source.attachments.map(f=>[f.name,f.size,f.type])]));
}
export function planningContext(snapshot:Snapshot,library?:KnowledgeLibrary){
  const notebook=library?projectDiscussionRecords(snapshot.project.id,library.notes,snapshot):snapshot.project.notebookMemory;
  const projectPlan=notebook?.projectPlan;
  const savedFlights=notebook?.savedFlights;
  const revision=planRevision(projectPlan,savedFlights);
  const decisions=(snapshot.collaboration?.sharedDecisions?.items??[]).flatMap(row=>{
    if(row.closed||row.taskKeys?.length||!row.selectedOptionId)return [];
    const selected=row.options.find(option=>option.id===row.selectedOptionId)?.text;
    return selected?[{title:row.title,selected}]:[];
  });
  // An existing task or discussion is not a request to create it again.
  const profile=projectProfile(snapshot);
  const policy=currentProjectSpec(snapshot);
  const approved=workingFields(snapshot).find(row=>!row.key&&!row.inputId&&!row.stale&&!row.replacedBy);
  // Only current, project-wide decisions may constrain a new outline. Do not
  // revive withdrawn rules or disclose the contents of other work streams.
  return {name:snapshot.project.name,goal:profile.goal,
    ...(revision&&{revision,projectPlan,savedFlights}),
    ...((decisions.length||projectPlan?.choices.length)&&{blackboard:{decisions,collectionChoices:projectPlan?.choices}}),
    background:projectUnderstandingPrompt(snapshot),
    constraints:confirmedConstraints(snapshot,new Set()).map(({kind,text})=>({kind,text})),
    ...(policy&&{policy:policy.sections.map(({title,body})=>({title,body}))}),
    ...(approved&&{fields:Object.fromEntries(Object.entries(approved.values).map(([key,v])=>[fieldNames.get(key)??key,v])),metrics:approved.metrics}),
    groups:snapshot.projectPlanning?.subprojects?.length?visibleSubprojects(snapshot).map(group=>group.name):[]};
}

export function editOutline(snapshot:Snapshot,edit:OutlineEdit):string {
  const projectId=snapshot.project.id,planning=snapshot.projectPlanning!;
  const drafts=planning.outlines??=[];
  const at=new Date().toISOString();
  if(edit.action==='review'){
    if(!Array.isArray(edit.taskIds)||!edit.taskIds.length||edit.taskIds.length>64||
      new Set(edit.taskIds).size!==edit.taskIds.length||!['keep','archive'].includes(edit.decision))
      throw Error('请选择需要核对的原任务。');
    for(const id of edit.taskIds){
      const task=snapshot.tasks[id];
      if(!needsSplitReview(snapshot,task))throw Error('任务已有变化，请重新核对。');
      if(edit.decision==='archive'){
        const result=applyCollaboration(snapshot,{type:'archive_task',expectedVersion:1,idempotencyKey:'review-'+id,
          taskId:id,projectId,payload:{reason:'核对历史拆分后移出工作清单'}},{kind:'human'});
        if(!result.ok)throw Error(result.message);
      }else task.splitApproval={at};
    }
    return (edit.decision==='keep'?'保留':'归档')+edit.taskIds.length+' 项历史拆分任务';
  }
  if(edit.action==='propose'){
    const source=validSource(edit.source);
    const id=outlineKey(projectId,source);
    if(planning.approvedOutlines?.some(row=>row.id===id)||Object.values(snapshot.tasks).some(t=>t.splitApproval?.outlineId===id))
      throw Error('这份拆分已确认，请在项目管理调整原任务。');
    if(drafts.some(item=>item.id===id))throw Error('这份拆分已有草稿，请打开原草稿继续。');
    const response=readOutlineResponse(edit.response);
    drafts.push({...source,...response,id,projectId,version:1,updatedAt:at,history:[]});
    return response.questions.length?'拆分需要补充背景':'子项目草案待确认';
  }
  const draft=drafts.find(item=>item.id===edit.id&&item.projectId===projectId);
  if(!draft||draft.version!==edit.version)throw Error('这份拆分已变化，请重新打开核对。');
  if(edit.action==='dismiss'){
    planning.outlines=drafts.filter(item=>item.id!==edit.id);
    return '已收起并移除未确认的拆分草稿';
  }
  const content=readOutlineContent(edit.content);
  const nextAnswer=content.history[draft.history.length];
  const sameHistory=JSON.stringify(content.history.slice(0,draft.history.length))===JSON.stringify(draft.history);
  if(!sameHistory || content.history.length>draft.history.length+1 ||
    (nextAnswer && (edit.action!=='save'||nextAnswer.question!==draft.questions.join('\n'))) ||
    (!nextAnswer && (content.understanding!==draft.understanding||JSON.stringify(content.questions)!==JSON.stringify(draft.questions))))
    throw Error('拆分背景已变化，请从原草稿继续补充。');
  if(edit.action==='save'){
    Object.assign(draft,content,{version:draft.version+1,updatedAt:at});
    return content.questions.length?'更新拆分问题':'更新子项目草稿';
  }
  if(edit.action!=='confirm'||draft.questions.length||content.questions.length)throw Error('请先回答拆分问题。');
  const origin=draft.origin??{key:draft.id,title:snapshot.project.name};
  const context=content.history.map(item=>item.answer).join('\n');
  const original=[draft.text,'拆分要求\n'+draft.instruction,context&&'用户补充与追问\n'+context,
    content.summary&&content.summary!==content.understanding&&'用户修订的目标\n'+content.summary].filter(Boolean).join('\n\n');
  const result=createSplitTasks(snapshot,origin,original,draft.attachments,
    {instruction:draft.instruction,agentId:draft.agentId,plan:content},planning.revision,draft.id);
  if(!result.ok)throw Error(result.message||'这批任务未能创建。');
  // Collaboration replaces the working copy. Always update the new aggregate.
  snapshot.projectPlanning!.outlines=drafts.filter(item=>item.id!==edit.id);
  const source=draft.origin?.noteSource;
  (snapshot.projectPlanning!.approvedOutlines??=[]).push({
    id:draft.id,projectId,version:draft.version,approvedAt:at,agentId:draft.agentId,
    text:draft.text,instruction:draft.instruction,sourceNoteId:source?.noteId,sourceLine:source?.lineIndex,
    goalRevision:projectProfile(snapshot).revision,history:content.history,understanding:content.understanding,...(content.summary!==undefined&&{summary:content.summary}),groups:content.groups,
  });
  return result.message??'已确认子项目';
}
