import { readableCriteria } from './projections/taskRequirements';
import {sourceCoverage} from './ledgerCoverage';
import {fieldNames,labelledInputs} from './ledgerFields';
import type {buildProjectRelayMemory} from './projectRelayMemory';
import {memoryExcerpt,supersededProgress,workStateNames} from './projectMemoryFacts';
import type {TaskAnnotationRevision} from './annotationHistory';

type Memory = ReturnType<typeof buildProjectRelayMemory>;
type FileUse = Memory['ledger']['files'][number]['uses'][number];
const fileKey = (role:FileUse['role'],id:string)=>JSON.stringify([role,id]);

/** Join the authoritative records for display/export. Never copy the result
 * back into the workspace. Keys are scoped to exactly one project. */
export function projectLedgerTable({ledger,blackboard}:Memory) {
  const {origins}=ledger;
  const {origin,current:profile}=origins;
  const allFiles=ledger.files.map(file=>{
    const managed=file.evidence==='registered-attachment' && file.location.projectId===ledger.project.id &&
      file.location.attachmentId===file.id;
    return {...file,path:managed?file.path??null:null};
  });
  const paths=new Map(allFiles.map(file=>[file.id,file.path]));
  const locations=(ids:string[])=>ids.map(id=>paths.get(id)).filter((s):s is string=>!!s);
  const projectInputs={
    ...origins,paths:locations(profile.fileIds),
    initialPaths:locations([...new Set([...origin.fileIds,...origin.relatedInput?.fileIds??[]])]),
    extracts:labelledInputs([
      {id:'context',text:origin.context},{id:'supplement',text:origin.supplement},
      {id:'current-goal',text:profile.goal},{id:'current-background',text:profile.background!==origin.context?profile.background:null},
      {id:'source',text:origin.quote?.text}]),
  };
  const authors=new Map<string,Map<string,TaskAnnotationRevision>>();
  for(const entry of ledger.annotations){
    const byAuthor=authors.get(entry.key)??new Map<string,TaskAnnotationRevision>();
    if(entry.revision>(byAuthor.get(entry.author)?.revision??0))byAuthor.set(entry.author,entry);
    authors.set(entry.key,byAuthor);
  }
  const relations=new Map<string,Set<string>>();
  const fileOwners=new Map<string,string>();
  const downstream=new Map<string,Set<string>>();
  const board=new Map(blackboard.tasks.map(r=>[r.key,r]));
  for(const task of ledger.tasks){
    fileOwners.set(fileKey('task-input',task.key),task.key);
    for(const input of task.inputs??[])fileOwners.set(fileKey('reply-input',input.id),task.key);
    for(const key of task.dependencies){
      const targets=downstream.get(key)??new Set<string>();
      targets.add(task.key);
      downstream.set(key,targets);
    }
  }
  const artifacts=new Map(ledger.artifacts.map(item=>[item.id,item]));
  const handoffs=new Map(ledger.handoffs.map(item=>[item.artifactId,item]));
  const submissions=new Map(ledger.submissions.map(item=>[item.id,item]));
  const reviews=new Map(ledger.reviews.map(item=>[item.submissionId,item]));
  for(const artifact of ledger.artifacts)fileOwners.set(fileKey('output',artifact.id),artifact.key);
  for(const output of ledger.outputs)fileOwners.set(fileKey('output',output.id),
    output.workItemId?output.taskId+'::'+output.workItemId:output.taskId);
  for(const review of ledger.reviews)fileOwners.set(fileKey('review',review.id),review.key);
  for(const file of ledger.files)for(const use of file.uses){
    const key=use.taskKey??fileOwners.get(fileKey(use.role,use.recordId));
    if(!key)continue;
    const ids=relations.get(key)??new Set<string>();
    ids.add(file.id);
    relations.set(key,ids);
  }
  const byTask=new Map<string,typeof ledger.outputLinks>();
  for(const link of ledger.outputLinks){
    const entries=byTask.get(link.key)??[];
    entries.push(link);
    byTask.set(link.key,entries);
  }
  const rows=ledger.tasks.map(task=>{
    const comments=[...authors.get(task.key)?.values()??[]].sort((a,b)=>b.at.localeCompare(a.at));
    const current=board.get(task.key);
    const sub=task.latestSubmissionId?submissions.get(task.latestSubmissionId):undefined;
    const submission=sub?.key===task.key?sub:undefined;
    const artifact=submission && artifacts.get(submission.artifactId);
    const result=artifact?.key===task.key?artifact:undefined;
    const decision=submission && reviews.get(submission.id);
    const review=decision?.key===task.key?decision:undefined;
    const source=result && handoffs.get(result.id);
    const handoff=source?.key===task.key && source?.submissionId===submission?.id && source?.artifactHash===result?.hash ?source:undefined;
    const fileIds=[...relations.get(task.key)??[]];
    const mapped=byTask.get(task.key)??[];
    const evidence=mapped.map(item=>{
      const material=item.artifactId?artifacts.get(item.artifactId):undefined;
      return {...item,paths:locations(item.fileIds),
        authority:material?.authority??(item.kind==='reply'?item.confirmed?'confirmed-reply':'unconfirmed-reply':'reference'),
        usage:item.stale?'needs-review':item.manual?item.used.length||item.usedSources.length?'verified':'excluded':item.sent.length||item.sources.length?'sent':'unknown'};
    });
    const coverage=sourceCoverage(task,ledger.dimensions,mapped);
    const specHistory=ledger.pastRequirements.filter(item=>item.key===task.key);
    const requirement={id:task.specId,revision:task.specRevision,goal:task.goal||task.title,at:task.specRecordedAt,
      criteria:task.criteria,reason:task.specReason};
    const firstRequirement=task.specRevision===1?requirement:specHistory.find(item=>item.revision===1)??null;
    const inputs=(task.inputs??[]).map(i=>({...i,dimensions:ledger.dimensions.find(f=>f.key===task.key&&f.inputId===i.id),noteId:i.sourceNoteId??null,todoId:i.sourceTodoId??null,
      paths:locations(i.fileIds??[]),
      sentTo:mapped.filter(out=>out.sent.includes(i.id)).map(out=>out.id),
      usedBy:mapped.filter(out=>out.used.includes(i.id)).map(out=>out.id),
      reviewFor:mapped.filter(out=>out.stale && out.manual?.inputs.some(pin=>pin.id===i.id)).map(out=>out.id),
      viaFields:[...new Set(coverage.filter(ref=>ref.scope===task.key && ref.inputId===i.id).flatMap(ref=>ref.usedBy))],
    }));
    const isReplaced=supersededProgress(task.progress??[]);
    const progress=task.progress?.find(p=>!isReplaced(p));
    const reply=task.publicReply;
    const updates=[progress && {kind:'progress',at:progress.at,text:progress.text},
      reply && {kind:'reply',at:reply.at,text:reply.excerpt},
      result && {kind:'delivery',at:result.at,text:handoff?.content.summary||result.summary},
      review && {kind:'review',at:review.at,text:review.note},
      current?.progress && {kind:'checkpoint',at:current.progress.at,text:current.progress.note}]
      .filter(item=>item && item.text?.trim()).sort((a,b)=>b!.at.localeCompare(a!.at));
    const latest=updates[0];
    const updatedAt=[latest?.at,task.createdAt,comments[0]?.at,review?.at,reply?.confirmedAt,task.manualClosure?.at,
      task.specRecordedAt,...inputs.map(i=>i.at),...evidence.flatMap(e=>[e.at,e.manual?.at]),
      task.coordination?.startedAt,task.coordination?.final?.at,task.coordination?.merge?.at,
      ...task.coordination?.reviews?.map(r=>r.at)??[],...task.coordination?.attempts.map(a=>a.startedAt)??[],
      ...ledger.dimensions.filter(f=>f.key===task.key).map(f=>f.at)]
      .filter((at):at is string=>!!at).sort().at(-1)??null;
    return {
      reviewRequired:!!task.reviewRequired,key:task.key, taskId:task.taskId, workItemId:task.workItemId??null, subproject:task.subproject??null,
      title:task.title, owner:task.owner, executor:task.coordination?.board.agentId??current?.assignedTo??null,
      ...(task.coordination&&{coordination:task.coordination}),
      ...(task.pastCoordination&&{pastCoordination:task.pastCoordination}),
      state:task.state, settled:task.settled, archived:!!task.archived, accepted:!!task.accepted,
      taskVersion:task.taskVersion, specId:task.specId, specRevision:task.specRevision,
      projectId:ledger.project.id,originRevision:task.originRevision??null,assignedAgent:task.assignedAgent??null,
      priority:task.priority??null,estimate:task.estimate??null,planned:task.planning??null,originalTitle:task.originalTitle??null,
      background:task.background??null,approach:task.approach??null,specReason:task.specReason,specRecordedAt:task.specRecordedAt,
      goal:task.goal||task.title, criteria:task.criteria, readableCriteria:readableCriteria(task),
      ...(task.criterionNotes?.length&&{criterionNotes:task.criterionNotes}),delivery:task.delivery??null,
      due:task.due??null, schedule:task.schedule??[],
      inputs,evidence,coverage,fileIds,paths:locations(fileIds),comments,dimensions:ledger.dimensions.find(f=>f.key===task.key&&!f.inputId),
      extracts:labelledInputs([{id:'background',text:task.background},{id:'goal',text:task.goal},...inputs]),
      progress:task.progress??[],requirement,firstRequirement,specHistory,
      deliverySlots:ledger.deliverySlots.filter(slot=>slot.taskKey===task.key),
      runs:ledger.executions.filter(exec=>exec.key===task.key),
      reviews:ledger.reviews.filter(decision=>decision.key===task.key),
      handoffs:ledger.handoffs.filter(item=>item.key===task.key),
      latest:latest?{kind:latest.kind,at:latest.at,text:memoryExcerpt(latest.text!,180)}:null,
      reply:reply??null, submissionId:submission?.id??null,
      artifact:result?{id:result.id,version:result.version,hash:result.hash,authority:result.authority}:null,
      reviewId:review?.id??null, handoffId:handoff?.id??null,
      previous:task.dependencies, following:[...downstream.get(task.key)??[]],
      blocker:current?.blocker??null, nextStep:current?.nextStep??null, action:current?.next??null,
      createdAt:task.createdAt??null,updatedAt,
    };
  });
  return {schema:'quandeck.task-register.v2',projectId:ledger.project.id,projectInputs,rows,
    automatic:ledger.automatic,dimensions:ledger.dimensions,fieldsHistory:ledger.fieldsHistory,useHistory:ledger.useHistory,
    activeRules:blackboard.confirmedDecisions??[],spec:ledger.projectSpec??null,
    fileRoot:'workspace',files:allFiles,transfers:ledger.transfers,openKeys:blackboard.tasks.map(t=>t.key)};
}
export type ProjectRegisterTable=ReturnType<typeof projectLedgerTable>;
export type ProjectLedgerEntry=ProjectRegisterTable['rows'][number];

// The desktop reader exports business records only. Backups produced by
// exportCollaboration retain the versioned relay receipts in their own schema.
export function exportLedgerView(table:ProjectRegisterTable){
  const {projectId,projectInputs,dimensions,fieldsHistory,fileRoot,activeRules,spec,openKeys}=table;
  return {
    schema:'quandeck.ledger-view.v1',projectId,projectInputs,dimensions,fieldsHistory,fileRoot,activeRules,spec,openKeys,
    files:table.files.map(({id,name,path,sha256})=>({id,name,path,sha256})),
    automatic:table.automatic.map(({key,inputId,values,metrics,conflicts,metricConflicts})=>
      ({key,inputId,values,metrics,conflicts,metricConflicts})),
    rows:table.rows.map(({coverage:_coverage,evidence:_evidence,runs:_runs,inputs,...item})=>({
      ...item,inputs:inputs.map(({sentTo:_sent,usedBy:_used,reviewFor:_review,viaFields:_via,...entry})=>entry),
    })),
  };
}

export function registerOwner(owner:string){
  return owner==='me'||owner==='human'?'我':owner==='agent'?'Agent':owner==='unassigned'?'未分配':owner;
}
export function renderLedgerTable(table:ProjectRegisterTable,includeTrace=true) {
  const names=new Map(table.rows.map(row=>[row.key,row.title]));
  const files=new Map(table.files.map(file=>[file.id,file.name]));
  const titles=(keys:string[])=>keys.map(key=>names.get(key)??key).join('、');
  const line=(values:(string|undefined|null)[])=>'| '+values.map(v=>v
    ? v.replace(/\\/g,'\\\\').replace(/\|/g,'\\|').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/[\r\n]+/g,' ')
    :'—').join(' | ')+' |';
  const headers=['任务','子项目','负责人','状态','前置','批注','最新记录','附件','下一步','后续','要求版本'];
  const {origin,current,editions}=table.projectInputs;
  const exact=origin.quote?.text||origin.original;
  const taskTitles=new Map(table.rows.map(row=>[row.key,row.title]));
  const groupName=(group:{key?:string;inputId?:string})=>{
    if(!group.key)return '全项目';
    const label=taskTitles.get(group.key)??'历史任务';
    if(!group.inputId)return label;
    const item=table.rows.find(row=>row.key===group.key)?.inputs.findIndex(row=>row.id===group.inputId)??-1;
    return label+(item<0?' · 历史输入':' · 输入 '+(item+1));
  };
  const fields=table.dimensions.flatMap(group=>[
    ...Object.entries(group.values).map(([id,value])=>line([groupName(group),fieldNames.get(id),value,'v'+group.revision,group.replacedBy?'已替代':group.stale?'待核对':'已核对'])),
    ...group.metrics.map(metric=>line([groupName(group),metric.name,
      [metric.baseline||'—','→',metric.target,metric.unit,metric.due,metric.actual && '实测 '+metric.actual,metric.evidence].filter(Boolean).join(' '),
      'v'+group.revision,group.replacedBy?'已替代':group.stale?'待核对':'已核对']))]);
  for(const group of table.automatic){
    for(const [id,value] of Object.entries(group.values))
      fields.push(line([groupName(group),fieldNames.get(id),value,null,'自动整理 · 待核对']));
    for(const metric of group.metrics)
      fields.push(line([groupName(group),metric.name,[metric.target,metric.unit,metric.due].filter(Boolean).join(' '),null,'自动整理 · 待核对']));
  }
  const mapping=!includeTrace?[]:table.rows.flatMap(row=>row.evidence.map(out=>line([row.title,out.label,
    row.inputs.filter(i=>out.sent.includes(i.id)).map(i=>i.text).join(' / '),
    [...row.inputs.filter(i=>out.used.includes(i.id)).map(i=>i.text),
      ...out.sources.filter(item=>out.usedSources.includes(item.ref)).map(item=>item.label+(item.version!=null?' v'+item.version:'')+' · '+(files.get(item.id)??item.id))].join(' / '),
    out.manual?.locator,
    out.manual&&!out.stale?out.manual.reason:'待核对',out.criteria?.map(c=>(c.passed?'通过 ':'未通过 ')+c.text).join(' / ')])));
  return ['## 项目建档','',line(['字段','建项记录','当前']),line(['---','---','---']),
    line(['名称',origin.captured?editions[0]?.name:null,current.name]),line(['建项原文',exact,current.reference]),
    line(['项目目标',origin.source==='human'?origin.original:null,current.goal]),
    line(['背景',origin.context,current.background]),line(['补充',origin.supplement,current.supplement]),
    line(['负责人',origin.captured?editions[0]?.owner:null,current.owner]),line(['截止',origin.captured?editions[0]?.deadline:null,current.deadline]),
    line(['材料',table.projectInputs.initialPaths.join('、'),table.projectInputs.paths.join('、')]),
    '',...(fields.length?['## 业务字段与指标','',line(['范围','字段','内容','版本','核对']),line(Array(5).fill('---')),...fields,'']:[]),
    '## 任务台账','',line(headers),line(headers.map(()=>'---')),
    ...table.rows.map(row=>line([row.title,row.subproject?.name,registerOwner(row.owner),row.reviewRequired?'旧版拆分待核对':workStateNames[row.state]??row.state,
      titles(row.previous),row.comments.map(c=>c.text).join(' · '),
      [row.coordination?.board.phase,row.latest?.text].filter(Boolean).join(' · '),
      row.fileIds.map(id=>files.get(id)).join('、'),row.nextStep,titles(row.following),'v'+row.specRevision])),
    '',...(table.rows.length?['## 任务要求与补充','',line(['任务','初版要求','当前要求','验收口径','选段及补充']),line(Array(5).fill('---')),
      ...table.rows.map(row=>line([row.title,row.firstRequirement?.goal,[row.requirement.goal,row.background&&'背景：'+row.background,
        row.delivery&&'预期成果：'+row.delivery,row.approach&&'验收方案：'+row.approach].filter(Boolean).join(' / '),row.readableCriteria.join(' / '),
        row.inputs.map((item,i)=>String(i+1)+'. '+item.text).join(' / ')])),'']:[]),
    ...(includeTrace&&mapping.length?['## 输入与输出','',line(['任务','输出','已传递','已核对采用','输出位置','依据','验收项']),line(Array(7).fill('---')),...mapping,'']:[]),
    ...(table.files.length?['## 材料索引','',line(['原名','相对工作区的路径','校验值']),line(Array(3).fill('---')),
      ...table.files.map(file=>line([file.name,file.path??'仅报告地址，未登记',file.sha256]))]:[])].join('\n');
}
