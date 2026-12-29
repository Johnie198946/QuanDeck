import {projectGoal} from './projectGoal';
import {pruneTaskTodos, pruneWorkReferences} from './taskTodoDeletion';
import {analysisNoteId} from './projectAnalysisIdentity';
import {taskKey} from './collaboration';
import {savedTaskRequirements,taskRequirementsReader,type CriteriaNote} from './projections/taskRequirements';
import {isDefaultAcceptanceCriterion} from './taskBriefFields';
import { noteTaskIntake } from './noteTaskIntake';
import type { KnowledgeLibrary } from './knowledgeNotes';
import type { OutputAttachment, Snapshot } from './types';
import { createJapanTravelWorkflow } from './japanTravelWorkflow';
import { taskResultEntries } from './resultPresentation';
import { hashText } from './contentHash';
import { activeBriefRefs, taskCard, type BriefSection, briefBook, briefKey, briefSources, blankPart, fileKey, inheritedBrief, refKey, scopedFiles } from './projections/taskBriefData';
import { workflows, linkedWorkflows, workflowTaskKey } from './projections/taskMethodLinks';

export type WorkbenchFileOwner =
  | {kind:'trip';itemId:string}
  | {kind:'message';id:string}
  | {kind:'artifact';id:string;hash:string}
  | {kind:'result';taskId:string;itemId?:string;id:string}
  | {kind:'draft'}
  | {kind:'project'}
  | {kind:'task';taskId:string;itemId?:string}
  | {kind:'brief';taskId:string;itemId?:string;section:'background'|'plan'|'deliverable'};

const noteFor = (library:KnowledgeLibrary,projectId:string) => library.notes.find(note =>
  !note.archivedAt && !library.deletedNoteIds?.includes(note.id) && note.id===analysisNoteId(projectId)) as CriteriaNote|undefined;

export function pruneTaskWorkbenchLinks(library:KnowledgeLibrary,snapshot:Snapshot,taskId:string,itemId?:string,projects?:Snapshot[]) {
  const project=snapshot.project.id, note=noteFor(library,project);
  const removed=(task:string,item?:string|null)=>task===taskId &&
    (!itemId ? !snapshot.tasks[taskId] : !!item && !snapshot.orchestrations?.[taskId]?.items[item]);
  const removedScope=(key:string,projectScoped:boolean)=>{
    try {
      const parts=JSON.parse(key);
      if (!Array.isArray(parts) || parts.length!==(projectScoped?3:2)) return false;
      return (!projectScoped || parts.shift()===project) && removed(parts[0],parts[1]);
    } catch {return false;}
  };
  const original = !itemId && removed(taskId) && snapshot.deletedTasks?.[taskId]?.task;
  let changed = !!(original && projects && pruneTaskTodos(library, [original], projects));
  for (const key of Object.keys(library.taskWorkflowLinks??{})) if (removedScope(key,true)) {
    delete library.taskWorkflowLinks![key];
    changed=true;
  }
  if (pruneWorkReferences(library,(id,task,item)=>id===project && !!task && removed(task,item))) changed=true;
  const intake=note?.projectTaskIntakes?.[taskId];
  if (intake && removed(taskId)) {delete note!.projectTaskIntakes![taskId];changed=true;}
  if (note?.projectAnalysisChat) note.projectAnalysisChat=note.projectAnalysisChat.filter(turn=>{
    if (intake?.boardId===turn.id && removed(taskId)) return false;
    if (turn.scope && removed(turn.scope.taskId,turn.scope.itemId)) {delete turn.scope;changed=true;}
    if (turn.reply?.taskIds?.includes(taskId) && removed(taskId)) {
      turn.reply.taskIds=turn.reply.taskIds.filter(id=>id!==taskId);changed=true;
    }
    return true;
  });
  for (const key of Object.keys(note?.projectTaskBriefs??{})) {
    if (removedScope(key,false)) {delete note!.projectTaskBriefs![key];changed=true;}
  }
  for (const entry of Object.keys(note?.projectCriteriaCards??{})) {
    let key;
    try {key=JSON.parse(entry)?.[0];} catch {continue;}
    if(typeof key!=='string')continue;
    const prefix=taskKey(taskId)+'::';
    if(key===taskId&&removed(taskId) || key.startsWith(prefix)&&removed(taskId,key.slice(prefix.length))){
      delete note!.projectCriteriaCards![entry];changed=true;
    }
  }
  return changed;
}

export function findWorkbenchFile(snapshot:Snapshot,library:KnowledgeLibrary,owner:WorkbenchFileOwner,fileId:string) {
  if(snapshot.project.deletedAt || !owner || typeof fileId!=='string')return;
  if(owner.kind==='project')return snapshot.project.attachments?.find(file=>file.id===fileId);
  const project=snapshot.project.id;
  if(owner.kind==='trip') {
    const plan=noteFor(library,project)?.projectTripPlan;
    const item=plan && [...plan.ideas,...plan.days.flatMap(day=>day.items)].find(item=>item.id===owner.itemId);
    return item?.images.find(image=>(image.storageId ?? project)===project && image.file?.id===fileId)?.file;
  }
  if(owner.kind==='message' || owner.kind==='draft') {
    const note=noteFor(library,project);
    const entries=owner.kind==='draft'?note?.projectChatDraftMaterials:note?.projectAnalysisChat?.find(turn=>turn.id===owner.id)?.materials;
    const material = entries?.find(item=>item.kind!=='link' && item.file.id===fileId);
    return material?.kind!=='link' ? material?.file : undefined;
  }
  if(owner.kind==='artifact')return snapshot.collaboration?.artifacts.find(a=>a.id===owner.id && a.hash===owner.hash)?.attachments?.find(f=>f.id===fileId);
  if(owner.kind==='result')return taskResultEntries(snapshot,owner.taskId,owner.itemId??null).find(r=>r.record.id===owner.id)?.record.attachments?.find(f=>f.id===fileId);
  const task=snapshot.tasks[owner.taskId],entity=owner.itemId?snapshot.orchestrations?.[owner.taskId]?.items[owner.itemId]:task;
  if(!task || !entity)return;
  if(owner.kind==='task')return [...(entity.attachments??[]),...(entity.inputs??[]).flatMap(input=>input.attachments??[]),...(entity.personalRecords??[]).flatMap(record=>record.attachments??[])].find(f=>f.id===fileId);
  if(owner.kind==='brief')return briefBook(library,project)[briefKey(owner.taskId,owner.itemId)]?.[owner.section]?.extra.find(source=>source.storage===project && source.file.id===fileId)?.file;
}

export const workbenchBriefLabels = {background:'任务背景',plan:'验收方案',deliverable:'输出物'} as const;
export type WorkbenchBriefProposal = { fields: Partial<Record<BriefSection,string>>; basis: string };

/** A comparison consumes only the selected task's text, without resolving
 * attachment paths or expanding references to other tasks. */
export function readTaskRequirements(snapshot:Snapshot,library:KnowledgeLibrary,taskId:string,itemId?:string) {
  const note=noteFor(library,snapshot.project.id);
  return taskRequirementsReader(snapshot,note?[note]:[])(taskId,itemId);
}

/** User-entered card fields for direct Agent delivery. */
export function readTaskRelayBrief(snapshot:Snapshot,library:KnowledgeLibrary,taskId:string,itemId?:string) {
  const task=snapshot.tasks[taskId];
  const {fields,files}=taskCard(snapshot,library,task,itemId);
  const criteria=fields.criteria.filter(c=>!isDefaultAcceptanceCriterion(c));
  const text=[fields.background,fields.plan,fields.deliverable,...criteria]
    .filter(value=>value.trim());
  const direct=!itemId && task?.brief && !task.noteWork && !task.inputs?.some(input=>input.noteSource);
  const requirements=savedTaskRequirements(snapshot,noteFor(library,snapshot.project.id),taskId,itemId);
  // A live read wins even when the last card was cleared during notebook sync.
  const cached=snapshot.project.notebookMemory?.taskRequirements?.[taskKey(taskId,itemId)];
  return {text,files,...(direct&&{fields:{...fields,criteria}}),
    ...((requirements||cached)&&{requirements:requirements??null})};
}

let builtin:ReturnType<typeof createJapanTravelWorkflow>|undefined;

/** Resolve the saved cards from the same versions and owners the drawer displays. */
export function readWorkbenchTaskBrief(snapshot:Snapshot,library:KnowledgeLibrary,taskId:string,itemId?:string,required=false) {
  const project=snapshot.project.id, task=snapshot.tasks[taskId], item=itemId?snapshot.orchestrations?.[taskId]?.items[itemId]:undefined;
  if(!task || itemId && !item)throw Error('找不到任务或子任务。');
  const isAnalysisTask=task.inputs?.some(input=>input.noteSource?.noteId===analysisNoteId(project));
  const owner=briefKey(taskId,itemId), book=briefBook(library,project)[owner]??{};
  const linked=linkedWorkflows(library,workflows(library),workflowTaskKey(project,task,item),item??task);
  const intake=!itemId ? noteTaskIntake(library,project,taskId) : undefined;
  const requirements=savedTaskRequirements(snapshot,noteFor(library,project),taskId,itemId);
  const criterionNotes=requirements?.criterionNotes;
  if(!required && !criterionNotes && !task.brief && !task.noteIntakeRequested && !isAnalysisTask && !book.background && !book.plan && !book.deliverable && !linked.explicit)return;
  const base=inheritedBrief(snapshot,task,undefined,undefined,item,intake?.report);
  const refs=Object.values(book).some(part=>part.refs.length) ? briefSources(snapshot) : [];
  const files=new Map<string,OutputAttachment>();
  const missing:BriefSection[]=[];
  const sections=(['background','plan','deliverable'] as const).flatMap(section=>{
    const name=workbenchBriefLabels[section],part=book[section]??blankPart;
    const text=(part.text??base[section]).trim();
    const inherited=section==='background'?base.files.filter(file=>!part.hidden.includes(fileKey(file))):[];
    const attached=scopedFiles(project,[...inherited,...part.extra]);
    const references=activeBriefRefs(snapshot,part.refs).map(ref=>{
      const source=refs.find(source=>refKey(source.ref)===refKey(ref) && briefKey(ref.task,ref.item)!==owner);
      if(!source)throw Error(name+'中引用的成果版本已变化，请重新选择。');
      if(!source.body.trim() && !source.files.length && !source.links.length)throw Error(name+'中引用的成果没有可用内容。');
      return source;
    });
    if (!text && !attached.length && !references.length) { missing.push(section); return []; }
    for(const source of [...attached,...references.flatMap(ref=>ref.files)]) {
      if(source.storage!==project)throw Error('资料不属于当前项目。');
      const file=source.published?{...source.file,sha256:source.published.contentHash}:source.file;
      const old=files.get(file.id);
      if(old && (old.size!==file.size || old.name!==file.name || old.sha256 && file.sha256 && old.sha256!==file.sha256))throw Error('同一附件的版本不一致，请重新选择。');
      if(!old?.sha256)files.set(file.id,file);
    }
    return [{section:name,version:part.version,text,files:attached.map(x=>({id:x.file.id,name:x.file.name})),
      references:references.map(source=>({ref:source.ref,body:source.body,links:source.links,files:source.files.map(x=>({id:x.file.id,name:x.file.name}))}))}];
  });
  if(linked.explicit && !linked.picked)throw Error('原关联工作流已删除，请更换或解除关联后再开始。');
  const methods=linked.items.map(flow=>{
    const board=flow.kind==='builtin'?(builtin??=createJapanTravelWorkflow()):flow.entry.board;
    return {id:flow.id,kind:flow.kind,title:flow.title,
      steps:board.nodes.map(node=>({id:node.noteId,title:node.displayTitle||node.idea?.title||library.notes.find(note=>note.id===node.noteId)?.title,
        detail:node.idea?.detail,method:node.idea?.method,call:node.methodCall && {...node.methodCall,result:undefined},
        configuration:node.configuration,expected:node.resultCard?.expectation})),
      connections:board.links};
  });
  const basis=hashText(JSON.stringify([project,taskId,itemId,task.title,item?.title,base.criteria,criterionNotes,sections,
    missing.map(section=>[section,book[section]?.version??0]),projectGoal(snapshot.project).goal]));
  const instruction=[
    criterionNotes && '逐条核对用户保存的验收说明，保留其中的数量、范围和时间约束。历史回复不能覆盖用户要求。',
    missing.length && '部分任务字段尚未填写。依据用户原始指令执行，在成果中记录影响交付的假设和实际核对结果。',
    missing.includes('plan') && '验收方案由你拟定。执行时选择核对步骤并记录证据，不要求用户补写。',
    !base.criteria.some(text=>!isDefaultAcceptanceCriterion(text)) && '验收标准由你根据当前任务目标、项目背景和预期交付物制定。将可核验的具体标准及逐项结果写入成果。',
  ].filter(Boolean).join('\n');
  return {basis,missing,requirements:requirements??null,context:{title:item?.title??task.title,sections,criteria:base.criteria,criterionNotes},prompt:'以用户原始指令为准，结合项目背景和验收方案，交付“输出物”中列明的每项产物，并逐项核对验收标准。项目台账和黑板用于了解上下文，附件原件按执行输入中的路径读取。\n'+JSON.stringify({sections,workflows:methods,验收标准:base.criteria,用户验收说明:criterionNotes})+(instruction?'\n'+instruction:''),files:[...files.values()]};
}
