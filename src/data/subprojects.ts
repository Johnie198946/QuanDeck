import {applyCollaboration} from './collaboration';
import {hashText} from './contentHash';
import type {NoteTaskOrigin} from './repository';
import type {OutputAttachment,Snapshot,Task} from './types';
import type {NoteDispatchRegistration} from './noteWorkSharing';

export interface Subproject {id:string;name:string}
export interface SubprojectTask {title:string;goal:string;owner:'me'|'agent'}
export interface SubprojectPlan {groups:{name:string;tasks:SubprojectTask[]}[]}
export interface NoteOrganization {
  expectedRevision:number;
  /** An existing name reuses the same scope. An omitted name keeps work at the project root. */
  name?:string;
  personal?:boolean;
  personalGoal?:string;
  breakdown?:{instruction:string;agentId:string;plan:SubprojectPlan};
}
export type SubprojectEdit={kind:'subproject';expectedRevision:number} & (
  {action:'add';name:string;task?:string} | {action:'rename';id:string;name:string} |
  {action:'move';taskId:string;id?:string} | {action:'remove';id:string});

const fold=(title:string)=>title.normalize('NFKC').trim().toLowerCase().replace(/\s+/gu,' ');
function line(input:unknown,label:string,max:number) {
  if(typeof input!=='string' || !input.trim() || input.trim().length>max || /[\x00-\x08\x0b\x0c\x0e-\x1f]/u.test(input))throw Error(label+'需要填写 1 到 '+max+' 个字。');
  return input.trim();
}
function nameOf(raw:unknown){return line(raw,'子项目名称',80).replace(/\s+/gu,' ');}
export function readSubprojectPlan(data:unknown):SubprojectPlan {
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
      return {title,goal:line(task.goal,'任务目标',1800),owner:task.owner};
    });
    return {name,tasks};
  });
  return {groups};
}

// Match only the user's instruction. Pasted material, quotes and model output
// cannot switch a normal request into a project-creation command.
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
  if(settings.personal!==undefined && typeof settings.personal!=='boolean')throw Error('负责人无效。');
}
export function placeTask(snapshot:Snapshot,task:Task,settings:NoteOrganization) {
  if(settings.name)task.subprojectId=scopeOf(snapshot,settings.name).id;
  if(settings.personal)task.personalChecklist=true;
}

function createItem(snapshot:Snapshot,name:string,spec:SubprojectTask,request:string) {
  const scope=scopeOf(snapshot,name);
  const created=applyCollaboration(snapshot,{type:'create_task',projectId:snapshot.project.id,idempotencyKey:request,
    payload:{title:spec.title,goal:spec.goal,owner:spec.owner}},{kind:'human'});
  if(!created.ok || !created.resourceId)throw Error(created.message || '未能创建子任务。');
  const task=snapshot.tasks[created.resourceId];
  if(!task)throw Error('该任务已移除，请核对项目。');
  task.subprojectId=scope.id;
  if(spec.owner==='me')task.personalChecklist=true;
  return task;
}

export function editSubproject(snapshot:Snapshot,edit:SubprojectEdit,eventId:string) {
  const all=snapshot.projectPlanning?.subprojects??[];
  if(edit.action==='add') {
    const name=nameOf(edit.name);
    if(edit.task!==undefined){
      const title=line(edit.task,'任务名称',160);
      createItem(snapshot,name,{title,goal:title,owner:'me'},eventId);
      return '在「'+name+'」添加任务 '+title;
    }
    if(all.some(item=>fold(item.name)===fold(name)))throw Error('已有同名子项目。');
    scopeOf(snapshot,name);
    return '新建子项目「'+name+'」';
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
  snapshot.projectPlanning!.subprojects=all.filter(item=>item!==target);
  return '移除空子项目「'+target.name+'」';
}

// Run only inside the repository's project transaction. There is no second
// project or checklist store. All tasks live on this project's ledger.
export function registerNotePlan(snapshot:Snapshot,origin:NoteTaskOrigin,text:string,files:OutputAttachment[]):NoteDispatchRegistration {
  const config=origin.organization!,breakdown=config.breakdown!;
  if(!origin.noteSource || origin.dispatch || origin.continuation || config.personal || config.name || origin.schedule)throw Error('请单独发送拆分要求。');
  const instruction=line(breakdown.instruction,'拆分要求',8000);
  const agentId=line(breakdown.agentId,'规划者',180);
  const request=hashText(JSON.stringify([origin.key,instruction,files.map(file=>[file.name,file.size,file.type])]));
  const prior=Object.values(snapshot.tasks).filter(t=>t.breakdownKey===request && !snapshot.collaboration?.tasks[t.id]?.archived);
  if(prior.length)return {ok:true,taskId:prior[0].id,message:'已在帮你管中创建过这组任务。',createdCount:prior.length,groupCount:new Set(prior.map(t=>t.subprojectId)).size};
  checkOrganization(snapshot,config);
  const plan=readSubprojectPlan(breakdown.plan);
  const tasks:string[]=[];
  for(const group of plan.groups)for(const spec of group.tasks) {
    const key='plan-'+hashText(JSON.stringify([request,group.name,spec.title]));
    const task=createItem(snapshot,group.name,spec,key);
    task.breakdownKey=request;
    if(spec.owner==='agent')task.plannedAgentId=agentId;
    task.attachments=structuredClone(files);
    task.inputs=[{id:key,at:task.createdAt,noteSource:structuredClone(origin.noteSource),
      ...(files.length && {attachments:structuredClone(files)}),...(origin.noteImageIds && {noteImageIds:origin.noteImageIds}),
      ...(origin.logic?.length && {noteLogic:structuredClone(origin.logic)}),
      text:['来自笔记《'+origin.title+'》',text,'子项目 · '+group.name,'本项任务 · '+spec.title,spec.goal].join('\n')}];
    tasks.push(task.id);
  }
  snapshot.projectPlanning!.revision++;
  return {ok:true,taskId:tasks[0],createdCount:tasks.length,groupCount:plan.groups.length,
    message:'已在帮你管创建 '+plan.groups.length+' 个子项目、'+tasks.length+' 项任务。'};
}
