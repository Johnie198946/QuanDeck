import {foldName as fold} from './noteTaskIdentity';
import {applyCollaboration} from './collaboration';
import {hashText} from './contentHash';
import type {NoteTaskOrigin} from './repository';
import type {OutputAttachment,Snapshot,Task} from './types';
import type {NoteDispatchRegistration} from './noteWorkSharing';

export interface Subproject {id:string;name:string}
export interface SubprojectTask {title:string;goal:string;owner:'me'|'agent';agentId?:string;deliverable?:string;criteria?:string[]}
export interface SubprojectPlan {groups:{name:string;tasks:SubprojectTask[]}[]}
export interface NoteOrganization {
  expectedRevision:number;
  /** Existing groups are addressed by ID. Name-only callers can still create or reuse a group. */
  subprojectId?:string;
  name?:string;
  personal?:boolean;
  personalGoal?:string;
}
export type PlannedRecipient={agentId?:string;automatic?:true};
export type SubprojectEdit={kind:'subproject';expectedRevision:number} & (
  ({action:'add';name:string;task?:string;goal?:string}&PlannedRecipient) |
  ({action:'revise';taskId:string;expectedVersion:number;title:string;goal:string}&PlannedRecipient) | {action:'rename';id:string;name:string} |
  ({action:'assign';taskId:string;expectedVersion:number}&PlannedRecipient) |
  {action:'move';taskId:string;id?:string} | {action:'remove';id:string});


function line(input:unknown,label:string,max:number) {
  if(typeof input!=='string' || !input.trim() || input.trim().length>max || /[\x00-\x08\x0b\x0c\x0e-\x1f]/u.test(input))throw Error(label+'需要填写 1 到 '+max+' 个字。');
  return input.trim();
}
function nameOf(raw:unknown){return line(raw,'子项目名称',80).replace(/\s+/gu,' ');}
export function readSubprojectPlan(data:unknown,reviewed=false):SubprojectPlan {
  const raw=data as SubprojectPlan;
  if(!Array.isArray(raw?.groups)||!raw.groups.length||raw.groups.length>16)throw Error('每次可创建 1 到 16 个子项目，请调整后重试。');
  let total=0;
  const names=new Set<string>();
  const groups=raw.groups.map(group=>{
    const name=nameOf(group?.name);
    if(names.has(fold(name)))throw Error('子项目名称重复，请合并后重试。');
    names.add(fold(name));
    if(!Array.isArray(group.tasks)||!group.tasks.length)throw Error('「'+name+'」还没有任务。');
    total+=group.tasks.length;
    if(total>64)throw Error('一次最多创建 64 项任务。');
    const titles=new Set<string>();
    const tasks=group.tasks.map(task=>{
      const title=line(task?.title,'任务名称',160);
      if(titles.has(fold(title)))throw Error('「'+name+'」中有同名任务，请合并后重试。');
      titles.add(fold(title));
      if(task.owner!=='me' && task.owner!=='agent')throw Error('请标明每项任务由自己还是 Agent 负责。');
      if(task.criteria!==undefined&&(!Array.isArray(task.criteria)||task.criteria.length<1||task.criteria.length>6))
        throw Error('请为「'+title+'」填写 1 到 6 条验收标准。');
      return {title,goal:line(task.goal,'任务目标',1800),owner:task.owner,
        // Only a human-reviewed draft can pin a particular account.
        ...(reviewed&&task.owner==='agent'&&task.agentId!==undefined&&{agentId:line(task.agentId,'执行者',180)}),
        ...(task.deliverable!==undefined&&{deliverable:line(task.deliverable,'预期成果',600)}),
        ...(task.criteria!==undefined&&{criteria:task.criteria.map(item=>line(item,'验收标准',300))})};
    });
    return {name,tasks};
  });
  return {groups};
}

// Only preselect a likely destination. The user still confirms scope and creation.
export function projectIntent(text:string){
  const match=/^(?:我要|我想|计划|我们要)(?:完成|推进|启动|筹备|开展)?([^。！？\n]{1,48}?)(?:的)?(升级|改造|改版|建设|上线|筹备)(?:工作|项目|计划)?[。！\s]*$/u.exec(text.trim());
  const topic=match?.[1].trim();
  if(!match||!topic||/不要|暂不|无需|不用|是否|别做/u.test(topic))return;
  return {topic,name:topic+match[2]};
}
export function projectDestination(intent:ReturnType<typeof projectIntent>,projects:Snapshot[]){
  if(!intent)return;
  const key=(name:string)=>fold(name).replace(/\s+/gu,'');
  const found=projects.filter(row=>!row.project.deletedAt&&[intent.topic,intent.name].some(name=>key(name)===key(row.project.name)));
  return found.length===1?found[0].project.id:'';
}

export function asksToOrganize(instruction:string) {
  if(/(?:不要|不用|别|暂不|仅建议|只(?:需|要)?分析|先不).{0,8}(?:拆|建|创建|管理|生成)/u.test(instruction))return false;
  return /(?:拆解|拆成|拆分|分解|划分|分成|建立|创建|新建|生成|建成|列为).{0,32}(?:子项目|子任务|任务结构|任务树)|(?:子项目|子任务|任务结构).{0,24}(?:帮你管|建起来|管理起来)|(?:拆|分解).{0,50}帮你管/su.test(instruction);
}

function scopeOf(snapshot:Snapshot,name:string) {
  const planning=snapshot.projectPlanning??={revision:0,tasks:{}};
  const scopes=planning.subprojects??=[];
  const display=nameOf(name);
  const prior=scopes.find(row=>fold(row.name)===fold(display));
  if(prior)return prior;
  const created={id:'group-'+crypto.randomUUID(),name:display};
  scopes.push(created);
  return created;
}
export function checkOrganization(snapshot:Snapshot,settings:NoteOrganization) {
  if(settings.expectedRevision!==(snapshot.projectPlanning?.revision??0))throw Error('项目内容已更新，请重新选择子项目后发送。');
  if(settings.personalGoal!==undefined && (!settings.personal || !line(settings.personalGoal,'任务说明',1000)))throw Error('请填写个人任务说明。');
  if(settings.name!==undefined)nameOf(settings.name);
  if(settings.subprojectId!==undefined){
    const group=snapshot.projectPlanning?.subprojects?.find(g=>g.id===settings.subprojectId);
    if(!group||settings.name!==undefined&&group.name!==settings.name)throw Error('子项目已变化，请重新选择。');
  }
  if(settings.personal!==undefined && typeof settings.personal!=='boolean')throw Error('负责人无效。');
}
export function placeTask(snapshot:Snapshot,task:Task,settings:NoteOrganization) {
  if(settings.subprojectId)task.subprojectId=settings.subprojectId;
  else if(settings.name)task.subprojectId=scopeOf(snapshot,settings.name).id;
  if(settings.personal)task.personalChecklist=true;
}

export function createProjectItem(snapshot:Snapshot,name:string|undefined,spec:SubprojectTask,request:string) {
  const scope=name===undefined?undefined:scopeOf(snapshot,name);
  const created=applyCollaboration(snapshot,{type:'create_task',projectId:snapshot.project.id,idempotencyKey:request,
    payload:{title:spec.title,goal:spec.goal,owner:spec.owner,...(spec.criteria&&{criteria:spec.criteria})}},{kind:'human'});
  if(!created.ok || !created.resourceId)throw Error(created.message || '未能创建子任务。');
  const task=snapshot.tasks[created.resourceId];
  if(!task)throw Error('该任务已移除，请核对项目。');
  if(scope)task.subprojectId=scope.id;
  if(spec.deliverable||spec.criteria)task.brief={background:spec.goal,plan:'',deliverable:spec.deliverable??'',criteria:spec.criteria??[]};
  if(spec.owner==='me')task.personalChecklist=true;
  return task;
}

/** Changing an executor is a revision, never permission to run.
 * Delivery and started work use the normal hand-off flow. */
export function canPlanOwner(snapshot:Snapshot,id:string){
  const task=snapshot.tasks[id],state=snapshot.collaboration?.tasks[id];
  // Planning an Agent also associates an immediate calendar entry. Only
  // actual execution or recorded work on that entry binds the executor.
  const slot=task?.schedulePlanId?snapshot.plans.find(p=>p.id===task.schedulePlanId&&p.taskId===id):undefined;
  return !!task&&!!state&&!state.archived&&state.status==='ready'&&!state.activeRunId&&!state.latestSubmissionId&&
    !state.acceptedArtifactId&&!state.requiresRevalidation&&!task.sessionIds.length&&!task.manualClosure&&
    !task.completion&&!task.noteWork&&!task.parallel&&!task.firstExecutionAt&&!task.scheduleDispatch&&
    !task.personalRecords?.length&&!snapshot.orchestrations?.[id]&&!slot?.manualStartedAt&&!slot?.progress?.length&&!slot?.completedAt&&
    !task.inputs?.some(i=>i.noteSource||'progressOrigin' in i)&&
    (state.owner==='me'||state.owner==='agent'&&!!task.plannedAgentId);
}

/** Task-linked dates move with the task. Standalone dates and documents
 * still refer directly to the group even if its task list is empty. */
export function hasSubprojectRecords(projectId:string,id:string,notes:readonly import('./knowledgeNotes').KnowledgeNote[]){
  return notes.some(note=>!note.archivedAt&&(
    note.studio?.work?.owner?.project===projectId&&note.studio.work.owner.sub===id||
    note.todos?.some(({association:ref})=>ref?.projectId===projectId&&ref.subprojectId===id&&!ref.taskId)));
}

export function setPlannedRecipient(task:Task,{agentId,automatic}:PlannedRecipient){
  if(automatic!==undefined&&(!agentId||automatic!==true))throw Error('请核对自动派发的默认 Agent。');
  if(automatic)task.plannedAutomatic=true;
  else delete task.plannedAutomatic;
  if(agentId){task.plannedAgentId=agentId;delete task.personalChecklist;}
  else {delete task.plannedAgentId;task.personalChecklist=true;}
}

export function editSubproject(snapshot:Snapshot,edit:SubprojectEdit,eventId:string,notes?:()=>import('./knowledgeNotes').KnowledgeNote[]) {
  const all=snapshot.projectPlanning?.subprojects??[];
  if(edit.action==='assign'){
    const task=snapshot.tasks[edit.taskId],ledger=snapshot.collaboration;
    const state=ledger?.tasks[edit.taskId];
    if(!canPlanOwner(snapshot,edit.taskId)||!state||state.version!==edit.expectedVersion)
      throw Error('任务已有新进展，请在任务详情核对。');
    const agent=edit.agentId===undefined?undefined:line(edit.agentId,'执行者',180);
    const spec=ledger!.specs.find(s=>s.key===task.id&&s.revision===state.specRevision);
    if(!spec||task.plannedAgentId===agent&&task.plannedAutomatic===edit.automatic)throw Error('任务分工已变化或未修改，请重新核对。');
    const result=applyCollaboration(snapshot,{projectId:snapshot.project.id,type:'revise_task',taskId:task.id,
      expectedVersion:edit.expectedVersion,idempotencyKey:eventId,payload:{goal:spec.goal,criteria:spec.criteria,
        owner:agent?'agent':'me',reason:'调整任务负责人'}},{kind:'human'});
    if(!result.ok)throw Error(result.message||'分工未更新。');
    const saved=snapshot.tasks[task.id];
    setPlannedRecipient(saved,{agentId:agent,automatic:edit.automatic});
    return '调整任务「'+saved.title+'」的负责人';
  }
  if(edit.action==='revise'){
    const task=snapshot.tasks[edit.taskId];
    const state=snapshot.collaboration?.tasks[edit.taskId];
    if(!task?.subprojectId || !state || state.archived || state.version!==edit.expectedVersion ||
      state.status!=='ready' || task.sessionIds.length || state.activeRunId || state.latestSubmissionId ||
      task.completion || task.manualClosure || task.noteWork || task.firstExecutionAt || task.scheduleDispatch ||
      snapshot.orchestrations?.[task.id] || (!task.personalChecklist && !task.plannedAgentId))
      throw Error('任务已有新进展，请在任务详情核对。');
    const title=line(edit.title,'任务名称',160),goal=line(edit.goal,'完成条件',1800);
    const agentId=edit.agentId===undefined?undefined:line(edit.agentId,'执行者',180);
    const spec=snapshot.collaboration!.specs.find(s=>s.key===task.id && s.revision===state.specRevision);
    const result=applyCollaboration(snapshot,{projectId:snapshot.project.id,type:'revise_task',
      taskId:task.id,expectedVersion:edit.expectedVersion,idempotencyKey:eventId,
      payload:{goal,criteria:spec?.criteria??[],owner:agentId?'agent':'me',reason:'调整子项目任务与负责人'}},{kind:'human'});
    if(!result.ok)throw Error(result.message||'任务未更新。');
    const saved=snapshot.tasks[edit.taskId];
    saved.title=title;
    if(saved.brief)saved.brief={...saved.brief,background:goal};
    snapshot.collaboration!.tasks[saved.id].title=title;
    setPlannedRecipient(saved,{agentId,automatic:edit.automatic});
    for(const slot of snapshot.plans)if(slot.id===saved.schedulePlanId && slot.taskId===saved.id)slot.title=title;
    (saved.inputs??=[]).push({id:eventId,at:new Date().toISOString(),text:['用户更新任务要求',title,goal].join('\n')});
    return '更新子项目任务「'+title+'」';
  }
  if(edit.action==='add') {
    const name=nameOf(edit.name);
    if(edit.task!==undefined){
      const title=line(edit.task,'任务名称',160);
      const agent=edit.agentId===undefined?undefined:line(edit.agentId,'执行者',180);
      const goal=edit.goal===undefined?title:line(edit.goal,'完成条件',1800);
      const created=createProjectItem(snapshot,name,{title,goal,owner:agent?'agent':'me'},eventId);
      setPlannedRecipient(created,{agentId:agent,automatic:edit.automatic});
      return '在「'+name+'」添加任务 '+title;
    }
    if(all.some(item=>fold(item.name)===fold(name)))throw Error('已有同名子项目。');
    const created=scopeOf(snapshot,name);
    return {detail:'新建子项目「'+name+'」',subprojectId:created.id};
  }
  const target=all.find(group=>group.id===edit.id);
  if(edit.action==='move') {
    const task=snapshot.tasks[edit.taskId];
    if(!Object.prototype.hasOwnProperty.call(snapshot.tasks,edit.taskId) || snapshot.collaboration?.tasks[edit.taskId]?.archived || (edit.id!==undefined&&!target))throw Error('项目或任务已变更。');
    if(target)task.subprojectId=target.id;else delete task.subprojectId;
    return '调整任务所属子项目';
  }
  if(!target)throw Error('子项目已移除。');
  if(edit.action==='rename'){
    const name=nameOf(edit.name);
    if(all.some(item=>item!==target && fold(item.name)===fold(name)))throw Error('已有同名子项目。');
    target.name=name;
    return '子项目更名为「'+name+'」';
  }
  if(edit.action!=='remove' || Object.values(snapshot.tasks).some(t=>t.subprojectId===target.id && !snapshot.collaboration?.tasks[t.id]?.archived))throw Error('请先移出子项目里的任务。');
  if(notes&&hasSubprojectRecords(snapshot.project.id,target.id,notes()))throw Error('请先调整子项目中的日程或文档归属。');
  snapshot.projectPlanning!.subprojects=all.filter(item=>item!==target);
  return '移除空子项目「'+target.name+'」';
}

// Run only inside the repository's project transaction. There is no second
// project or checklist store. All tasks live on this project's ledger.
export function createSplitTasks(snapshot:Snapshot,origin:Pick<NoteTaskOrigin,'key'|'title'|'noteSource'|'logic'|'noteImageIds'|'customTags'>,
  text:string,files:OutputAttachment[],breakdown:{instruction:string;agentId:string;plan:SubprojectPlan},expectedRevision:number,outlineId:string):NoteDispatchRegistration {
  const instruction=line(breakdown.instruction,'拆分要求',8000);
  const agentId=line(breakdown.agentId,'规划者',180);
  const request=hashText(JSON.stringify([origin.key,instruction,files.map(file=>[file.name,file.size,file.type])]));
  if(!outlineId || !snapshot.projectPlanning?.outlines?.some(row=>row.id===outlineId && !row.questions.length))
    throw Error('请先打开草案确认本次拆分。');
  if(Object.values(snapshot.tasks).some(t=>t.breakdownKey===request))
    throw Error('同一要求已有拆分记录，请核对原任务或修改拆分要求。');
  checkOrganization(snapshot,{expectedRevision});
  const plan=readSubprojectPlan(breakdown.plan,true);
  const tasks:string[]=[];
  const approvedAt=new Date().toISOString();
  for(const group of plan.groups)for(const spec of group.tasks) {
    const key='plan-'+hashText(JSON.stringify([request,group.name,spec.title]));
    const task=createProjectItem(snapshot,group.name,spec,key);
    task.breakdownKey=request;
    task.splitApproval={at:approvedAt,outlineId};
    if(spec.owner==='agent')setPlannedRecipient(task,spec.agentId?{agentId:spec.agentId}:
      {agentId:snapshot.defaultAgent||agentId,automatic:true});
    task.attachments=structuredClone(files);
    task.inputs=[{id:key,at:task.createdAt,noteSource:structuredClone(origin.noteSource),
      ...(files.length && {attachments:structuredClone(files)}),...(origin.noteImageIds && {noteImageIds:origin.noteImageIds}),
      ...(origin.logic?.length && {noteLogic:structuredClone(origin.logic)}),
      ...(origin.customTags?.length && {noteCustomTags:structuredClone(origin.customTags)}),
      text:[origin.noteSource?'来自笔记《'+origin.title+'》':'项目拆分 · '+origin.title,text,'子项目 · '+group.name,'本项任务 · '+spec.title,spec.goal,
        spec.deliverable&&'交付：'+spec.deliverable,spec.criteria&&'验收标准：'+spec.criteria.join('；')].filter(Boolean).join('\n')}];
    tasks.push(task.id);
  }
  return {ok:true,taskId:tasks[0],createdCount:tasks.length,groupCount:plan.groups.length,
    message:'已在项目中创建 '+plan.groups.length+' 个子项目、'+tasks.length+' 项任务。'};
}
