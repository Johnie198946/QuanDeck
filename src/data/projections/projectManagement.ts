import { criterionWithNotes, taskRequirementsReader } from './taskRequirements';
import {retainedNotes} from '../deleteKnowledgeNote';
import {isDiscarded} from '../taskClosure';
import type {KnowledgeLibrary} from '../knowledgeNotes';
import type {Snapshot,OutputAttachment} from '../types';
import {businessTasks} from '../businessTasks';
import {homeBoardCards,boardCardStatus,reviewReason} from './homeBoardData';
import {appointmentsByTask,progressOccurrences} from './progressTargets';
import {associationScope,progressByTask,taskForTodo} from './projectProgress';
import {reviewableArtifact,taskCloseouts} from '../taskCloseout';
import {projectProfile} from '../projectUnderstanding';
import {noteDefaultDelivery,noteReplyDelivery} from '../noteRequirement';
import {taskDependencyReady} from '../collaboration';
import {currentProjectLog,logKinds} from '../projectLog';
import {dateInZone} from '../timeline';
import {dateDay,planningTask} from '../projectPlanning';

export type ManagementFile=Pick<OutputAttachment,'id'|'type'|'size'|'name'|'sha256'>;
export function fileIdentity({id,name,size,sha256,type}:OutputAttachment):ManagementFile{return {id,name,size,sha256,type};}

export function managementFileKey(file:ManagementFile) {
  return JSON.stringify([file.sha256||file.id,file.name,file.size,file.type]);
}

export const managementInstructions=[
  '项目管理以项目目标、台账、材料、进展和交付为依据。先用一段话说明离目标还有多远，本次发生了什么变化，有哪些证据。',
  '用二级标题组织「已实现的结果」「里程碑与变化」「风险与待决策」「下一步与交付」。每段写明具体对象、影响与 [S编号]。对比有日期的前后记录；没有可比记录时注明首次基线。',
  '指出新资料修正了哪条判断，保留冲突与未读附件。任务名称、计划、发出消息、上传、手动结束都不能作为已验收的依据。Agent 回执和用户确认分开标注。',
  '按交付物和子项目归纳工作。对里程碑比较首次排期与当前计划，写清哪些前置交付尚未就绪、影响了什么，区分计划日期和实际完成时间。',
  '跟进记录中，风险是可能发生的事，问题已发生，待决策与拟议变更不能写成结论。写明影响、措施、责任和期限，已经处理的记录引用实际结论，避免重复催办。',
  '行动项写负责人、截止时间、要交什么和怎样检查。缺失项标明待定。建议单独标注，禁止声称已经代建任务或变更台账。'
].join('');

/** The project's live read model is built from the same cards shown on Home.
 * Only explicitly linked todo lines may contribute progress. Surrounding note text,
 * private task memos, unpublished drafts and unrelated appointments are excluded. */
export function managementOverview(snapshot:Snapshot,library:KnowledgeLibrary){
  const {project}=snapshot;
  const tasks=businessTasks(snapshot).filter(task=>!isDiscarded(task.manualClosure));
  const refs=new Map<string,Set<string>>();
  for(const task of tasks)for(const input of task.inputs??[]){
    const ref=input.noteSource;
    if(!ref?.todoId)continue;
    if(!refs.has(ref.noteId))refs.set(ref.noteId,new Set());
    refs.get(ref.noteId)!.add(ref.todoId);
  }
  const notes=library.notes.flatMap(note=>{
    if(note.archivedAt||library.deletedNoteIds?.includes(note.id))return [];
    const allowed=new Set(refs.get(note.id));
    for(const todo of note.todos??[])if(todo.association?.projectId===project.id&&associationScope([snapshot],todo.association))allowed.add(todo.id);
    if(!allowed.size)return [];
    for(const todo of note.todos??[])if(todo.follows&&allowed.has(todo.follows.parentId))allowed.add(todo.id);
    return [{...note,todos:note.todos?.filter(t=>allowed.has(t.id))}];
  });
  const assigned=taskForTodo([snapshot],undefined,notes);
  const progress=progressByTask(snapshot,{notes,lookup:assigned,includeAgent:true});
  const byId=new Map(tasks.map(t=>[t.id,t]));
  const closeouts=taskCloseouts(snapshot);
  const requirements=taskRequirementsReader(snapshot,retainedNotes(library));
  const firstPlan=new Map<string,string>();
  for(const change of snapshot.projectPlanning?.changes??[]){
    const end=change.previous?.end??change.fields.end;
    if(end&&dateDay(end)!==undefined&&!firstPlan.has(change.key))firstPlan.set(change.key,end);
  }
  const now=Date.parse((snapshot.date||'2000-01-01')+'T00:00:00Z');
  const rows=homeBoardCards([snapshot],notes,new Map(),now).flatMap(card=>{
    if(card.projectId!==project.id)return [];
    const task=card.taskId?byId.get(card.taskId):undefined;
    if(card.taskId&&!task)return [];
    const lane=task?planningTask(snapshot,task.id):undefined;
    const record=task&&snapshot.collaboration?.tasks[task.id];
    const state=task&&closeouts.get(task.id);
    const accepted=!!state?.root.accepted&&!task?.manualClosure;
    const status=boardCardStatus(card);
    const events=task?progress.get(task.id)??[]:card.progress.map(point=>({...point,origin:'schedule' as const,nextStep:undefined}));
    const latest=events[0]&&task?events[0]:events.at(-1);
    const due=card.due??(card.schedule?.find(p=>!p.cancelled&&!p.done&&(!p.timing||p.timing==='scheduled'||p.timeSource))?.at);
    const deadline=typeof due==='number'?new Date(due).toISOString():due;
    const updates=events.slice(task?0:-5,task?5:undefined).map(p=>({at:p.at,text:p.text.slice(0,520),next:p.nextStep,origin:p.origin}));
    const files=Array.from(new Map([...(task?.attachments??[]),...(task?.inputs??[]).flatMap(i=>i.attachments??[])]
      .map(file=>[file.id,fileIdentity(file)])).values());
    const latestDelivery=state?.root.needsUpdate?undefined:card.results.find(result=>
      !result.itemId&&result.status!=='需重新核对'&&result.text.trim());
    const result=latestDelivery&&{at:latestDelivery.at,label:latestDelivery.ai?'Agent 交回':'任务交付',
      status:latestDelivery.status,text:latestDelivery.text};
    const current=task&&requirements(task.id);
    const criteria=current?.criteria.map(c=>criterionWithNotes(c,current.criterionNotes)).filter(c=>c!==card.title);
    const needsAttention=card.state==='review'||card.state==='blocked'||!!state?.root.returned||!!state?.root.needsUpdate;
    const intended=current?.deliverable;
    const deliverable=intended===noteDefaultDelivery||intended===noteReplyDelivery?undefined:intended;
    const firstEnd=task&&firstPlan.get(task.id);
    const slipDays=firstEnd&&lane?.end&&dateDay(lane.end)!==undefined?dateDay(lane.end)!-dateDay(firstEnd)!:undefined;
    const waitingFor=(record?.dependencies??[]).flatMap(key=>{
      if(taskDependencyReady(snapshot,record!.key,key))return [];
      const dep=snapshot.collaboration?.tasks[key];
      return [dep&&!dep.archived&&byId.has(dep.taskId)?dep.title:'前置交付待核对'];
    });
    const evidence={
      accepted,needsUpdate:!!state?.root.needsUpdate,returned:!!state?.root.returned,waitingFor,firstEnd,slipDays,
      group:card.subproject,owner:card.ownerName,deadline,priority:lane?.priority,milestone:lane?.milestone,
      updates,deliverable,goal:state?.root.goal?.slice(0,1400),
      criteria,plan:current?.plan||undefined,background:current?.background||undefined,
      remaining:state?.root.remaining,block:record?.blockReason,manualClosure:task?.manualClosure,
      children:card.steps.map(s=>({title:s.title,state:s.state})),outcome:state?.root.needsUpdate?undefined:card.noteResult?.text,
    };
    const reviewArtifact=reviewableArtifact(state);
    return [{key:card.key,title:card.title,result,reviewArtifact,taskId:task?.id,files,status,state:card.state,review:reviewReason(card),
      milestone:!!lane?.milestone,owner:card.ownerName,group:card.subproject,latest,
      due:deadline,at:[card.at,latest?.at??''].sort().at(-1)!,needsAttention,evidence}];
  });
  const occurrences=progressOccurrences([snapshot],notes);
  const byTask=appointmentsByTask(occurrences);
  const appointments=occurrences.filter(o=>o.slot.projectId===project.id&&!o.slot.taskId&&o.entry.association);
  const done=rows.filter(r=>r.state==='done').length;
  const groups=new Map<string,{name:string;done:number;total:number}>();
  for(const row of rows){
    const name=row.group||'项目任务';
    const group=groups.get(name)??{name,total:0,done:0};
    group.total++;if(row.state==='done')group.done++;
    groups.set(name,group);
  }
  const profile=projectProfile(snapshot);
  const log=currentProjectLog(snapshot);
  const info={accepted:rows.filter(r=>r.evidence.accepted).length,manual:rows.filter(r=>r.evidence.manualClosure).length,
    goal:profile.goal,background:profile.background,owner:project.ownerName,deadline:project.deadline,
    confirmed:project.understanding?.summary,completed:done,total:rows.length};
  const projectFiles=(project.attachments??[]).map(fileIdentity);
  const sources=[
    {title:'项目目标与范围',status:'项目概况',at:project.createdAt??'',taskId:undefined,files:projectFiles,body:JSON.stringify(info)},
    ...rows.map(row=>({...(row.taskId?{}:{id:row.key}),title:row.title,status:row.status,at:row.at,taskId:row.taskId,files:row.files,body:JSON.stringify(row.evidence)})),
    ...appointments.map(({slot,entry})=>{
      const updates=(entry.progress??[]).filter(p=>!p.source).slice(-5).map(p=>({at:p.at,text:p.text.slice(0,520),next:p.nextStep}));
      return {id:slot.key,title:slot.title,status:entry.done?'日程已完成':'项目日程',taskId:undefined,
        at:entry.completedAt??updates.at(-1)?.at??new Date(slot.at).toISOString(),files:[],
        body:JSON.stringify({group:entry.subproject,deadline:new Date(slot.at).toISOString(),updates})};
    }),
    ...log.map(({id,kind,subject,taskId,impact,action,owner,due,resolution,at})=>{
      const task=taskId?byId.get(taskId):undefined;
      return {logId:id,title:logKinds[kind]+' · '+subject,status:resolution?'已处理':'待跟进',at,taskId:task?.id,
        files:[],body:JSON.stringify({impact,action,owner,due,resolution,task:task?.title})};
    }),
  ];
  return {info,log,groups:[...groups.values()],rows,appointments,byTask,projectFiles,sources};
}
export type ManagementOverview=ReturnType<typeof managementOverview>;

export type ManagementRow=ManagementOverview['rows'][number];

export function projectDay(value:string|undefined,zone:string){
  if(!value)return;
  if(dateDay(value)!==undefined)return value;
  const ms=Date.parse(value);
  return Number.isFinite(ms)?dateInZone(ms,zone):undefined;
}

/** The local clock changes the attention list, never a saved source hash.
 * A planned date is an inclusive calendar day in the project time zone. */
export function managementAgenda(model:ManagementOverview,zone:string,clock:number){
  const today=dateInZone(clock,zone);
  const projectEnd=projectDay(model.info.deadline,zone);
  const rows=model.rows.map(row=>{
    const date=projectDay(row.due,zone);
    const days=date?dateDay(date)!-dateDay(today)!:undefined;
    const open=row.state!=='done'||row.evidence.needsUpdate;
    const tags:string[]=[];
    if(open){
      if(row.review)tags.push(row.review==='回复待确认'?'待确认回复':row.review);
      else if(row.evidence.needsUpdate)tags.push('需复核');
      else if(row.evidence.returned)tags.push('待修改');
      if(days!==undefined&&days<0)tags.push('逾期 '+(-days)+' 天');
      else if(days===0)tags.push('今天到期');
      if(date&&projectEnd&&date>projectEnd)tags.push('晚于项目截止日');
      if(row.evidence.waitingFor.length)tags.push('前置未就绪');
      else if(row.state==='blocked'&&!row.evidence.returned)tags.push('受阻');
      if((row.evidence.slipDays??0)>0)tags.push('较首次排期推迟 '+row.evidence.slipDays+' 天');
      if(row.milestone&&!date)tags.push('里程碑未排期');
    }
    return {...row,date,days,open,tags,watch:row.needsAttention||tags.length>0};
  });
  const active=rows.filter(r=>r.open).sort((a,b)=>Number(b.watch)-Number(a.watch)
    ||(a.date||'9999').localeCompare(b.date||'9999')||Number(b.milestone)-Number(a.milestone)
    ||(a.evidence.priority||'Z').localeCompare(b.evidence.priority||'Z'));
  const due=active.filter(r=>r.date).sort((a,b)=>a.date!.localeCompare(b.date!));
  const milestones=rows.filter(r=>r.milestone).sort((a,b)=>Number(b.open)-Number(a.open)||
    (a.date||'9999').localeCompare(b.date||'9999'));
  const watch=active.filter(r=>r.watch);
  const deliveries=rows.flatMap(row=>row.result?[{...row.result,row}]:[]).sort((a,b)=>b.at.localeCompare(a.at));
  return {today,rows,active,watch,milestones,due,projectEnd,deliveries,
    pending:model.log.filter(entry=>!entry.resolution),
    updates:rows.flatMap(row=>row.evidence.updates.map(point=>({...point,row}))).sort((a,b)=>b.at.localeCompare(a.at))};
}
export type ManagementAgenda=ReturnType<typeof managementAgenda>;
