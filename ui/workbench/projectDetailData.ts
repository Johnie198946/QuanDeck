import { deletedKey, deletedWork } from '../../src/data/projections/visibleWork';
import { businessTasks } from '../../src/data/businessTasks';
import type { CollaborationEvent } from '../../src/data/collaboration';
import { redactRuntimeText } from '../../src/data/runtimePresentation';
import { LOCAL_PRINCIPAL } from '../../src/data/governance';
import type { Agent, Snapshot } from '../../src/data/types';
import type { ProjectTreeRow } from '../../src/components/projects/ProjectGantt';

const timeFormats=new Map<string,Intl.DateTimeFormat>();
export function formatProjectActivityTime(at:string,timeZone?:string) {
  const ms=Date.parse(at);
  if(!Number.isFinite(ms))return '';
  const key=timeZone ?? '';
  let format=timeFormats.get(key);
  if(!format){
    const options: Intl.DateTimeFormatOptions={year:'numeric',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false};
    try{format=new Intl.DateTimeFormat('zh-CN',{...options,timeZone});}
    catch{format=new Intl.DateTimeFormat('zh-CN',options);}
    timeFormats.set(key,format);
  }
  return format.format(ms);
}

const verbs: Record<string,string> = {
  project_created:'建立了项目',task_created:'建立了任务',task_metadata_changed:'更新了任务信息',
  project_planning_changed:'更新了任务计划',task_annotation_saved:'记录了任务批注',task_ended:'结束了任务',
  task_cancelled:'取消了任务',task_reopened:'重新打开了任务',task_hidden_from_journal:'从日志移除了任务',
  human_task_state:'更新了任务状态',run_task_state_changed:'更新了执行状态',dependency_state_changed:'更新了依赖状态',
  source_child_state:'同步了子任务状态',spec_revised:'修订了任务要求',legacy_scope_revised:'更新了任务范围',
  result_submitted:'提交了成果',result_reviewed:'审核了成果',goal_plan_materialized:'确认了任务计划',
  decision_recorded:'记录了决定',dependencies_changed:'调整了前置任务',
  run_claimed:'接手了任务',checkpoint_saved:'记录了执行进展',plan_proposed:'提出了方案',
  plan_adopted:'采用了方案',plan_rejected:'退回了方案',shared_decision_create:'建立了共同决定',
  shared_decision_confirm:'确认了共同决定',shared_decision_propose:'添加了备选方案',shared_decision_link:'关联了共同决定',
  membership_changed:'更新了成员权限',artifact_access_granted:'授权读取成果',artifact_access_revoked:'撤销了成果访问权限',
  automation_authorized:'更新了自动执行授权',goal_automation_authorized:'更新了目标执行授权',policy_changed:'更新了协作设置',
  annotation_judgment_recorded:'核对了任务批注',memory_note_recorded:'写入了项目记忆',plan_auto_adopted:'自动采用了方案',
  external_action_proposed:'提出了外部操作',external_action_resolved:'处理了外部操作',task_context_restarted:'重新整理了执行上下文',
  run_fenced:'隔离了失效的执行',run_lease_lost:'记录了执行连接中断',partial_submission_continued:'继续处理了未完成的交付',
  run_executor_fallback:'切换了执行者',review_dependency_ready:'确认复核条件已就绪',goal_plan_retained:'保留了计划版本',
  goal_delivery_structure_recovered:'恢复了交付结构',cross_project_source_invalidated:'标记了失效的跨项目来源',
  assembly_task_created:'建立了汇总任务',assembly_inputs_pinned:'确定了汇总资料',assembly_inputs_invalidated:'标记了需要重新核对的汇总资料',
  shared_decision_unlink:'解除了任务关联',shared_decision_dismiss:'忽略了共同决定提示',context_built:'整理了任务资料',
};

export function projectIdentity(snapshot: Snapshot, id?: string) {
  const agent = snapshot.agents.find(a=>a.id===id || a.name===id);
  if (agent) return {name:agent.name,agent};
  const names: Record<string,string> = { [LOCAL_PRINCIPAL]:'我',me:'我',human:'用户',user:'用户',system:'QuanDeck',service:'系统服务',
    runtime:'执行服务','runtime-adapter':'运行时适配器','runtime-dispatch':'派发服务',agent:'Agent' };
  const internal=!!id && (/^(?:[a-z0-9]+:|(?:run|session|event|service|agent|custom|user|principal|member)[-_])/i.test(id)
    || /[_{}\[\]<>]/.test(id) || /[0-9a-f]{8}-[0-9a-f]{4}-/i.test(id));
  const member=!!id && snapshot.collaboration?.governance?.members[id];
  return {name:id ? names[id] ?? (internal ? member?'项目成员':'身份未识别' : id) : '操作者未记录',agent:undefined};
}

function readableDetail(value:string) {
  const text=value.trim();
  // Unknown event payloads can contain JSON, internal keys or technical parameters.
  // Use a plain description only when the source supplied readable prose.
  if(!text || /^[{[<]/u.test(text) || /(?:https?:\/\/|[A-Za-z]+[-_:][A-Za-z0-9_-]*[0-9][A-Za-z0-9_-]*|[0-9a-f]{8}-[0-9a-f]{4}-)/iu.test(text))return;
  if(!/[\p{Script=Han}]/u.test(text) && !/\p{L}\s+\p{L}/u.test(text))return;
  return redactRuntimeText(text).replace(/\s+/gu,' ').slice(0,180);
}

type Activity = {id:string;at:string;who:string;agent?:Agent;text:string;detail?:string;taskKey?:string;sequence:number};
export function projectActivityRows(snapshot: Snapshot): Activity[] {
  const ledger=snapshot.collaboration, events=ledger?.events ?? [];
  const authored=(event: CollaborationEvent) => {
    const review=event.type==='result_reviewed' ? ledger?.reviews.find(r=>r.id===event.detail) : undefined;
    const submission=event.type==='result_submitted' ? ledger?.submissions.find(s=>s.id===event.detail) : undefined;
    const run=submission?.runId ? ledger?.runs[submission.runId] : undefined;
    const annotation=event.type==='task_annotation_saved' ? ledger?.taskAnnotations?.find(a=>a.id===event.detail) : undefined;
    return {review,submission,annotation,identity:projectIdentity(snapshot,review?.reviewer || annotation?.author ||
      (run && ['runtime','agent'].includes(event.actor) ? run.executor : event.actor))};
  };
  const activities: Activity[] = events.filter(e=>e.type!=='task_registered' && !deletedKey(snapshot,e.taskKey)).map(event=>{
    const {review,submission,annotation,identity}=authored(event);
    const decision=event.type.startsWith('shared_decision_') ? ledger?.sharedDecisions?.items.find(d=>d.id===event.detail) : undefined;
    const artifact=submission && ledger?.artifacts.find(a=>a.id===submission.artifactId);
    const task=event.taskKey ? ledger?.tasks[event.taskKey] : undefined;
    const text=review ? review.verdict==='accepted'?'验收了成果':'退回了成果' : verbs[event.type] ?? '记录了项目更新';
    const detail=artifact?.title || decision?.title || annotation?.text || review?.note ||
      (!verbs[event.type] ? readableDetail(event.detail) : undefined) || task?.title ||
      (event.type==='project_created' ? snapshot.project.name : event.type==='membership_changed' ? projectIdentity(snapshot,event.detail).name : undefined);
    return {id:event.id,at:event.at,who:identity.name,agent:identity.agent,text,detail,taskKey:task?.key,sequence:event.sequence};
  });
  // Earlier snapshots preserve the date of task or project creation without an author.
  // An assignment describes current ownership; it does not identify who created a task.
  for (const task of businessTasks(snapshot)) {
    if(!events.some(e=>e.type==='task_created' && e.taskKey===task.id)) activities.push({id:'created:'+task.id,at:task.createdAt,
      who:'操作者未记录',text:'建立了任务',detail:task.title,taskKey:task.id,sequence:0});
    const ended=task.manualClosure?.at ?? task.completion?.at;
    if(ended && !events.some(e=>['task_ended','human_task_state','result_reviewed'].includes(e.type)&&e.taskKey===task.id&&e.at===ended))
      activities.push({id:'ended:'+task.id,at:ended,who:task.manualClosure || task.completion?.reason==='manual' ? '用户' : 'QuanDeck',
        text:'完成了任务',detail:task.title,taskKey:task.id,sequence:0});
  }
  if(snapshot.project.createdAt && !events.some(e=>e.type==='project_created')) activities.push({id:'created-project',at:snapshot.project.createdAt,
    who:'操作者未记录',text:'建立了项目',detail:snapshot.project.name,sequence:0});
  return activities.filter(e=>Number.isFinite(Date.parse(e.at))).sort((a,b)=>Date.parse(b.at)-Date.parse(a.at)||b.sequence-a.sequence||a.id.localeCompare(b.id));
}

type Participant = {key:string;name:string;agent?:Agent;roles:Set<string>};
export function projectParticipants(snapshot: Snapshot, rows: ProjectTreeRow[]) {
  const people=new Map<string,Participant>();
  function person(key:string,name:string,role?:string,agent?:Agent){
    const p=people.get(key) ?? {key,name,agent,roles:new Set<string>()};
    if(role)p.roles.add(role);
    people.set(key,p);
  }
  const owner=snapshot.project.ownerName?.trim();
  for(const member of Object.values(snapshot.collaboration?.governance?.members ?? {})) {
    if(member.active)person(member.principalId,projectIdentity(snapshot,member.principalId).name,
      {owner:'项目所有者',editor:'可编辑',reader:'可查看'}[member.role]);
  }
  if(owner){
    const match=[...people.values()].find(p=>p.name===owner || p.key===owner);
    person(match?.key??'owner:'+owner,match?.name??owner,'项目负责人');
  }
  for(const {node} of rows) {
    if(!node.taskId)continue;
    const id=node.agentId || (!node.itemId && snapshot.tasks[node.taskId]?.noteWork?.agentId);
    if(id) {const identity=projectIdentity(snapshot,id);person(id,identity.name,'任务执行者',identity.agent);}
    else if(node.owner==='我' || node.owner==='本人')person(LOCAL_PRINCIPAL,'我','任务负责人');
  }
  for(const session of Object.values(snapshot.sessions)) {
    if(!session.taskId || deletedWork(snapshot,session.taskId,session.runtime?.workItemId) || !snapshot.tasks[session.taskId] || session.runtime && session.runtime.projectId!==snapshot.project.id)continue;
    const identity=projectIdentity(snapshot,session.agentId);
    person(session.agentId,identity.name,'参与会话',identity.agent);
  }
  return [...people.values()];
}
