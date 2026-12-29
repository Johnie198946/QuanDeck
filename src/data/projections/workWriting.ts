import {visibleSubprojects} from '../businessTasks';
import {visibleWork} from './visibleWork';
import {hashText} from '../contentHash';
import type {KnowledgeNote} from '../knowledgeNotes';
import type {Snapshot} from '../types';
import {scopeKey,taskKey,type WorkReference,type WorkScope,type WorkUpdate} from '../workNote';
import {primaryAssignment} from '../noteTaskIdentity';
import {analysisNoteId} from '../projectAnalysisIdentity';
import {readableDocument} from '../documentText';
import {subprojectOverview,taskActivity} from './subprojects';
import {progressByTask,taskForTodo,writingProgress,type ProgressPoint} from './projectProgress';
import {currentRelayReply} from '../relayReply';
import {writingExcerpt} from '../projectMemoryFacts';
import {taskDeadline,taskCalendarSlot} from '../agentScheduleTime';

export type WorkTarget={
 key:string;task:string;title:string;owner:WorkScope;group:string;project:string;status:string;version?:number;
 assignmentNote?:string;arrangement?:{note:string;index:number};deadline?:string;slot?:ReturnType<typeof taskCalendarSlot>;
 assignee?:string;changeReason?:string;history?:ProgressPoint[];running?:boolean;reply?:{confirmed:boolean;text:string};
 personal:boolean;done:boolean;progress:ProgressPoint[];goal:string;
};
export const activityLabel=(t:WorkTarget)=>taskActivity(t.status,t.personal,t.done,!!t.progress.length);
export function taskTimingLabel({deadline,slot}:Pick<WorkTarget,'deadline'|'slot'>){
 return [deadline&&'截止 '+deadline,slot&&[(slot.reminder?'提醒':'日程'),slot.date,slot.start].filter(Boolean).join(' '),
   slot&&slot.minutes>0&&'预留 '+slot.minutes+' 分钟'].filter(Boolean).join(' · ')||'未排期';
}
// A stale child must never silently become a selection of the entire parent.
export function workScopePath(projects:Snapshot[],owner?:WorkScope){
 if(!owner)return;
 const parent=projects.find(s=>s.project.id===owner.project&&!s.project.deletedAt);
 if(!parent)return;
 if(!owner.sub)return parent.project.name;
 const group=visibleSubprojects(visibleWork(parent)).find(g=>g.id===owner.sub);
 if(group)return parent.project.name+' / '+group.name;
}
export function requireWorkScope(projects:Snapshot[],owner:WorkScope){
 const path=workScopePath(projects,owner);
 if(!path)throw Error('所属项目或子项目已变化，请重新选择。');
 return path;
}
export type WorkProject={id:string;title:string;group:string;scope:WorkScope;materials:WorkReference[]};
export type WorkDirectory={projects:WorkProject[];tasks:WorkTarget[]};
function excerpt(t:string,n=540){return t.trim().replace(/(?:data|file|attachment|blob):[^\s)]+/g,'').slice(0,n)}
export function taskReference(t:WorkTarget,point?:WorkTarget['progress'][number]):WorkReference{
 return {key:JSON.stringify([scopeKey(t.owner),point?.id||t.task]),project:t.owner.project,
   title:[t.project,t.group].filter(Boolean).join(' / '),label:point?t.title:'任务 · '+t.title,
   text:excerpt(point?.text??t.goal),stamp:point?.at||String(t.version||0)};
}
export {writingProgress};
type MaterialSource=KnowledgeNote|Pick<WorkReference,'key'|'label'|'text'|'stamp'>;
// Keep library order within each scope. Resolve the project note once per
// project and leave body conversion to the visible scopes below.
function materialSources(snapshots:Snapshot[],notes:KnowledgeNote[],excludeNoteId?:string){
 const byScope=new Map<string,MaterialSource[]>();
 if(!notes.length||!snapshots.length)return byScope;
 const analysisScopes=new Map<string,string>();
 for(const {project} of snapshots)if(!project.deletedAt)
   analysisScopes.set(analysisNoteId(project.id),scopeKey({project:project.id}));
 function append(scope:string,source:MaterialSource){
   const list=byScope.get(scope);
   if(list)list.push(source);
   else byScope.set(scope,[source]);
 }
 for(const n of notes){
   if(n.archivedAt||n.id===excludeNoteId)continue;
   const parent=analysisScopes.get(n.id),owner=scopeKey(n.studio?.work?.owner);
   if(parent)append(parent,n);
   if(owner&&owner!==parent)append(owner,n);
   for(const q of n.projectQuotes||[])append(scopeKey({project:q.projectId}),
     {key:q.id,label:n.title,text:q.text,stamp:q.at});
   for(const r of n.records||[])if(r.project?.id)append(scopeKey({project:r.project.id}),
     {key:r.id,label:r.title||n.title,text:r.body,stamp:r.createdAt});
 }
 return byScope;
}
export function writingDirectory(snapshots:Snapshot[],notes:KnowledgeNote[],excludeNoteId?:string,progressNotes=notes):WorkDirectory{
 const lookup=progressNotes.length?taskForTodo(snapshots,undefined,progressNotes):undefined;
 const sources=materialSources(snapshots,notes,excludeNoteId);
 const projects:WorkProject[]=[],tasks:WorkTarget[]=[];
 for(const s of snapshots){
   if(s.project.deletedAt)continue;
   const {groups,loose}=subprojectOverview(s,{notes:progressNotes,lookup});
   const updates=progressByTask(s,{notes:progressNotes,lookup,includeAgent:!!excludeNoteId});
   const project=s.project.id;
   const plans=new Map(s.plans.filter(p=>!p.cancelled).map(p=>[p.id,p]));
   for(const g of [{name:s.project.name,id:'',tasks:loose},...groups]){
     const scope={project,sub:g.id||undefined};
     const group=g.id?s.project.name:'';
     const id=scopeKey(scope),title=g.name;
     const materials:WorkReference[]=[];
     function add(key:string,label:string,v:string,stamp:string){
       const text=excerpt(v);
       if(!text||materials.some(x=>x.text===text))return;
       materials.push({key:JSON.stringify([id,key]),title:group?group+' / '+title:title,label,text,stamp,project});
     }
     if(!g.id&&s.project.description)add('description','项目说明',s.project.description,s.project.id);
     for(const source of sources.get(id)||[]){
       if('body' in source)add(source.id,source.title,readableDocument(source.body),String(source.revision));
       else add(source.key,source.label,source.text,source.stamp);
     }
     for(const row of g.tasks){
       const {task,state,label,personal,done}=row;
       const history=updates.get(task.id);
       const progress=writingProgress(history);
       const answer=row.hasReply?currentRelayReply(s,task.id):undefined;
       const text=writingExcerpt(answer?.round.reply,160);
       const reply=answer&&text?{text,confirmed:answer.confirmed}:undefined;
       const last=progress.at(-1);
       const goal=String(row.goal||task.title);
       const source=primaryAssignment(task)?.noteSource;
       const plan=task.schedulePlanId?plans.get(task.schedulePlanId):undefined;
       const slot=plan&&taskCalendarSlot(s,plan);
       const deadline=taskDeadline(s,task)?.display;
       const target={deadline,slot,reply,assignee:row.assignee,changeReason:row.changeReason,running:row.running,assignmentNote:source?.noteId,arrangement:source&&task.workIntake&&{note:source.noteId,index:task.workIntake.index},key:taskKey(project,task.id),task:task.id,owner:scope,title:task.title,project:s.project.name,group:g.id?g.name:'',
         status:label,version:state?.version,personal,done,progress,goal,...excludeNoteId&&{history}};
       tasks.push(target);
       const entries=last?[taskReference(target,last),taskReference(target)]:[taskReference(target)];
       materials.push(...entries.filter(entry=>entry.text));
     }
     projects.push({id,title,group,scope,materials});
   }
 }
 return {projects,tasks};
}
// These counts are independent facts. A suggestion, a scheduled slot and a
// running job are not progress reports. Only offer direct entry for follow-ups
// the user manages, with no existing evidence or pending hand-off.
export function workPreparation(rows:WorkTarget[]){
 const open=rows.filter(t=>!t.done);
 return {
   open:open.length,
   dated:open.filter(t=>t.deadline||t.slot).length,
   recorded:open.filter(t=>t.progress.length).length,
   running:open.filter(t=>t.running).length,
   replies:open.filter(t=>t.reply&&!t.reply.confirmed).length,
   missing:open.find(t=>t.personal&&!t.progress.length&&!t.running&&!t.reply),
 };
}
// Compare only the visible inputs for this assignment. Unrelated projects,
// background run heartbeats and updates to the note itself must not warn.
export function assignmentStamp(rows:WorkTarget[]){
 return Object.fromEntries(rows.map(t=>[t.key,hashText(JSON.stringify([t.title,t.group,t.personal,t.done,t.running,
   activityLabel(t),taskTimingLabel(t),t.progress.at(-1)?.id,t.progress.at(-1)?.text,t.reply?.text,t.reply?.confirmed]))]));
}
export function assignmentChanges(sent:Record<string,string>|undefined,rows:WorkTarget[]){
 const changed=new Set<string>();
 if(!sent)return changed;
 const current=assignmentStamp(rows);
 for(const key of [...Object.keys(sent),...Object.keys(current)])
   if(sent[key]!==current[key])changed.add(key);
 return changed;
}
export function arrangedTasks(info:NonNullable<NonNullable<KnowledgeNote['studio']>['work']>,noteId:string,tasks:WorkTarget[]){
 const intake=info.intake;
 if(!intake||intake.project!==info.owner?.project)return [];
 return tasks.filter(t=>inScope(t,info.owner)&&(t.arrangement?.note===noteId||intake.linked.includes(t.task)))
   .sort((a,b)=>(a.arrangement?.index??100)-(b.arrangement?.index??100));
}
export const inScope=(task:WorkTarget,owner?:WorkScope)=>!!owner&&owner.project===task.owner.project&&(!owner.sub||task.owner.sub===owner.sub);
export const pathFor=(t:WorkTarget)=>[t.project,t.group,t.title].filter(Boolean).join(' / ');

export function candidates({projects,tasks}:WorkDirectory,owner:WorkScope|undefined,text:string,refs:WorkReference[]){
 const named=projects.filter(p=>p.title.trim().length>1&&text.includes(p.title));
 const has=(t:WorkTarget)=>named.some(p=>inScope(t,p.scope));
 // A selected excerpt never grants access to every other task in that project.
 const linked=(t:WorkTarget)=>refs.some(r=>r.project===t.owner.project&&r.key===JSON.stringify([scopeKey(t.owner),t.task]));
 return tasks.filter(t=>has(t)||inScope(t,owner)||linked(t)).sort((a,b)=>
   Number(has(b))-Number(has(a))||Number(inScope(b,owner))-Number(inScope(a,owner))||Number(a.done)-Number(b.done)
 ).slice(0,36);
}
// Use the exact original (including its punctuation) only when the selected
// quotes account for the whole sentence. Never add a skipped clause to a task.
function covers(original:string,parts:string[]){
 let at=0;
 const gap=/^[\s，。！？；、,.;!?：:]*$/u;
 for(const part of parts){
   const i=original.indexOf(part,at);
   if(i<0||!gap.test(original.slice(at,i)))return false;
   at=i+part.length;
 }
 return gap.test(original.slice(at));
}
export function combineUpdates(list:WorkUpdate[],original:string):WorkUpdate[]{
 const groups=new Map<string,WorkUpdate[]>();
 for(const x of list){
   const key=JSON.stringify([x.task,x.schedule?.key]);
   const group=groups.get(key)||[];
   group.push(x);groups.set(key,group);
 }
 return [...groups.values()].map(group=>{
   const first=group[0];
   if(group.length===1)return first;
   if(group.some(x=>x.version!==first.version))throw Error('同一任务有不同版本，请重新识别。');
   const states=[...new Set(group.map(x=>x.state).filter(Boolean))];
   if(states.length>1)throw Error('同一任务只能选一种状态，请核对。');
   const parts=[...new Set(group.map(x=>x.text))];
   const text=covers(original,parts)?original:parts.join('\n');
   if(text.length>2000)throw Error('进展过长，请分次同步。');
   return {...first,text,state:states[0]};
 });
}
export function matchUpdates(updates:{text:string;match:string;state?:string;certain:boolean;reason?:string}[],
 original:string,options:WorkTarget[],owner?:WorkScope):WorkUpdate[]{
 const valid=updates.filter(u=>u.text&&original.includes(u.text));
 if(valid.length>1&&valid.length===updates.length&&/^T[1-9]\d*$/.test(valid[0].match)
   &&valid.every(u=>u.match===valid[0].match)&&covers(original,valid.map(u=>u.text))){
   const t=options[Number(valid[0].match.slice(1))-1];
   if(t)return [{key:crypto.randomUUID(),text:original,task:t.key,version:t.version,selected:false,
     reason:'多段进展均指向此任务，确认后将按原话记为一条。'}];
 }
 const single=valid.length===1&&updates.length===1;
 return (valid.length?valid:[{text:original,match:'',certain:false}]).map(u=>{
   const t=/^T[1-9]\d*$/.test(u.match)?options[Number(u.match.slice(1))-1]:undefined;
   const unique=t&&options.filter(c=>inScope(c,owner)&&c.title===t.title).length===1;
   // Completions are a separate explicit decision. A negative or conditional
   // sentence must never become an automatic status change.
   const explicit=!!t&&!!unique&&inScope(t,owner)&&single&&u.certain&&valid[0].text===original.trim()&&!t.done;
   return {text:u.text,task:t?.key||'',version:t?.version,selected:explicit,key:crypto.randomUUID(),state:undefined,reason:u.reason};
 });
}
