import {isDiscarded,closureLabel} from '../taskClosure';
import type {KnowledgeLibrary} from '../knowledgeNotes';
import type {Snapshot,OutputAttachment} from '../types';
import {businessTasks} from '../businessTasks';
import {homeBoardCards,boardStates} from './homeBoardData';
import {progressByTask,taskForTodo} from './projectProgress';
import {taskCloseouts} from '../taskCloseout';
import {projectProfile} from '../projectUnderstanding';
import {noteDefaultDelivery,noteReplyDelivery} from '../noteRequirement';
import {planningTask} from '../projectPlanning';

export type ManagementFile=Pick<OutputAttachment,'id'|'type'|'size'|'name'|'sha256'>;
export function fileIdentity({id,name,size,sha256,type}:OutputAttachment):ManagementFile{return {id,name,size,sha256,type};}

export const managementInstructions=[
  '项目管理以项目目标、台账、材料、进展和交付为依据。先用一段话说明离目标还有多远，本次发生了什么变化，有哪些证据。',
  '用二级标题组织「已实现的结果」「里程碑与变化」「风险与待决策」「下一步与交付」。每段写明具体对象、影响与 [S编号]。对比有日期的前后记录；没有可比记录时注明首次基线。',
  '指出新资料修正了哪条判断，保留冲突与未读附件。任务名称、计划、发出消息、上传、手动结束都不能作为已验收的依据。Agent 回执和用户确认分开标注。',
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
    const ids=refs.get(note.id);
    if(!ids||note.archivedAt||library.deletedNoteIds?.includes(note.id))return [];
    const allowed=new Set(ids);
    for(const todo of note.todos??[])if(todo.follows&&allowed.has(todo.follows.parentId))allowed.add(todo.id);
    return [{...note,todos:note.todos?.filter(t=>allowed.has(t.id))}];
  });
  const assigned=taskForTodo([snapshot]);
  const progress=progressByTask(snapshot,{notes,lookup:assigned,includeAgent:true});
  const byId=new Map(tasks.map(t=>[t.id,t]));
  const closeouts=taskCloseouts(snapshot);
  const now=Date.parse((snapshot.date||'2000-01-01')+'T00:00:00Z');
  const rows=homeBoardCards([snapshot],notes,new Map(),now).flatMap(card=>{
    if(card.projectId!==project.id)return [];
    const task=card.taskId?byId.get(card.taskId):undefined;
    if(card.taskId&&!task)return [];
    const lane=task?planningTask(snapshot,task.id):undefined;
    const record=task&&snapshot.collaboration?.tasks[task.id];
    const state=task&&closeouts.get(task.id);
    const status=task?.manualClosure?closureLabel(task.manualClosure):state?.root.accepted?'已验收':
      card.queryLabel||card.reason||boardStates[card.state];
    const events=task?progress.get(task.id)??[]:card.progress.map(point=>({...point,origin:'schedule' as const,nextStep:undefined}));
    const latest=events[0]&&task?events[0]:events.at(-1);
    const due=card.due??(card.schedule?.find(p=>!p.cancelled&&!p.done&&(!p.timing||p.timing==='scheduled'||p.timeSource))?.at);
    const deadline=typeof due==='number'?new Date(due).toISOString():due;
    const updates=events.slice(task?0:-5,task?5:undefined).map(p=>({at:p.at,text:p.text.slice(0,520),next:p.nextStep,origin:p.origin}));
    const files=Array.from(new Map([...(task?.attachments??[]),...(task?.inputs??[]).flatMap(i=>i.attachments??[])]
      .map(file=>[file.id,fileIdentity(file)])).values());
    const needsAttention=card.state==='review'||card.state==='blocked'||!!state?.root.returned||!!state?.root.needsUpdate;
    const intended=task?.brief?.deliverable||lane?.deliverable;
    const deliverable=intended===noteDefaultDelivery||intended===noteReplyDelivery?undefined:intended;
    const evidence={
      group:card.subproject,owner:card.ownerName,deadline,priority:lane?.priority,milestone:lane?.milestone,
      updates,deliverable,goal:state?.root.goal?.slice(0,1400),
      criteria:task?.brief?.criteria?.length?task.brief.criteria:state?.root.criteria,
      remaining:state?.root.remaining,block:record?.blockReason,manualClosure:task?.manualClosure,
      children:card.steps.map(s=>({title:s.title,state:s.state})),outcome:card.noteResult?.text,
    };
    return [{key:card.key,title:card.title,taskId:task?.id,files,status,state:card.state,
      milestone:!!lane?.milestone,owner:card.ownerName,group:card.subproject,latest,
      due:deadline,at:[card.at,latest?.at??''].sort().at(-1)!,needsAttention,evidence}];
  });
  const done=rows.filter(r=>r.state==='done').length;
  const groups=new Map<string,{name:string;done:number;total:number}>();
  for(const row of rows){
    const name=row.group||'项目任务';
    const group=groups.get(name)??{name,total:0,done:0};
    group.total++;if(row.state==='done')group.done++;
    groups.set(name,group);
  }
  const profile=projectProfile(snapshot);
  const info={goal:profile.goal,background:profile.background,owner:project.ownerName,deadline:project.deadline,
    confirmed:project.understanding?.summary,completed:done,total:rows.length};
  const projectFiles=(project.attachments??[]).map(fileIdentity);
  const sources=[
    {title:'项目目标与范围',status:'项目概况',at:project.createdAt??'',taskId:undefined,files:projectFiles,body:JSON.stringify(info)},
    ...rows.map(row=>({title:row.title,status:row.status,at:row.at,taskId:row.taskId,files:row.files,body:JSON.stringify(row.evidence)})),
  ];
  return {info,groups:[...groups.values()],rows,projectFiles,sources};
}
export type ManagementOverview=ReturnType<typeof managementOverview>;
