import { readProtected } from '../../integration/protectedStorage';
import {workReport,kindLabels,reportRange,reportDraftPrefix as draftPrefix,type ReportFact} from '../workReport';
import {weeklyWorkFacts,weeklyFactLabels,type WeeklyFact} from '../weeklyWorkFacts';
import {isAnalysisNoteId} from '../projectAnalysisIdentity';
import {chatDocument as readableDocument} from './chatCards';
import {legacyNoteSources} from '../noteTaskSource';
import {taskForTodo} from './projectProgress';
import {timeInZone} from '../timeline';
import {noteDueEndsDay} from '../noteTodos';
import {localDay,join,type WorkspaceData} from './chatSources';
import type {Query,Source,Target} from '../chat/catalog';

function eventStatus(r:ReportFact|WeeklyFact){
  if(r.discarded)return 'discarded';
  if(r.manual)return 'manual';
  if(r.action)return r.action;
  if('weeklyKind' in r){
    const k=r.weeklyKind;
    if(['created','started','plan','waiting','cancelled','reopened','milestone','closed','withdrawn','repair'].includes(k))return k;
  }
  return r.kind;
}
function eventLabel(r:ReportFact|WeeklyFact){
  if(r.discarded)return '已废止';
  if(r.manual)return '手动结束，未验收';
  if(r.action==='reply')return '公开回复';
  if(r.action==='created')return '新建任务';
  if(r.action==='started')return '开始执行';
  return 'weeklyKind' in r?weeklyFactLabels[r.weeklyKind]:kindLabels[r.kind];
}
export function reportSources({projects,library,archive,today,zone}:WorkspaceData,q:Query):Source[]{
  const start=q.period?.start||'1970-01-01',end=q.period&&q.period.end<today?q.period.end:today;
  if(start>end)return [];
  const notes=library.notes.filter(n=>!isAnalysisNoteId(n.id));
  const owners=new Map(notes.map(n=>[n.id,n.specProjectId||n.studio?.work?.owner?.project]));
  const byProject=new Map(projects.map(s=>[s.project.id,s]));
  const week=reportRange(start,'week');
  const daily=start===end;
  const weekly=!daily&&week.start===start&&end<=week.end;
  const facts:(ReportFact|WeeklyFact)[]=weekly?weeklyWorkFacts(projects,notes,archive,start,end,zone):
    workReport(projects,notes,archive,start,end,zone,daily);
  const rows:Source[]=[];
  const todos=new Map(notes.flatMap(n=>(n.todos||[]).map(t=>[n.id+':'+t.id,t] as const)));
  for(const f of facts){
    if(f.kind==='schedule'||(f.action==='outcome'&&f.todoId)||f.privateMemo||f.task?.startsWith('planning:'))continue;
    const project=f.project||(f.note?owners.get(f.note):undefined);
    const s=project?byProject.get(project):undefined;
    if(project&&!s||f.task&&(s?.deletedTasks?.[f.task]||s?.collaboration?.tasks[f.task]?.archived||!s?.tasks[f.task]))continue;
    const target:Target=f.kind==='idea'?{page:'tool',tool:'ideas'}:f.task&&project?
      {page:'projects',id:project,taskId:f.task,itemId:f.item}:f.note?{page:'notes',id:f.note,todoId:f.todoId}:
      project?{page:'projects',id:project}:{page:'tool',tool:'reports'};
    const label=eventLabel(f);
    const todo=f.note&&f.todoId?todos.get(f.note+':'+f.todoId):undefined;
    const outcome=todo?.outcome;
    const result=f.kind==='done'&&outcome?.text&&localDay(outcome.at||todo?.completedAt,zone)<=end&&
      !/^(已完成|如上|ok|完成)[。！]?$/i.test(outcome.text)?readableDocument(outcome.text):'';
    const body=join(label,f.subprojectName,f.detail&&f.detail!==label&&readableDocument(f.detail),
      'after' in f&&f.after?readableDocument(f.after):'before' in f&&f.before?'移除了原文':'',
      result&&'完成说明 '+result,
      f.nextSteps?.length?'下一步 '+f.nextSteps.join('、'):'',f.unresolved?.length?'待解决 '+f.unresolved.join('、'):'');
    // Weekly facts wrap the same immutable reply key with the project id.
    const key=weekly&&f.action==='reply'?JSON.parse(f.id)[1]:f.id;
    rows.push({id:'fact:'+key,kind:'report',title:f.title,body,date:f.date,project,projectName:s?.project.name,
      note:f.note,target,status:eventStatus(f),eventTime:f.at?Date.parse(f.at):undefined});
  }
  // Attribute pending work to its creation, a recorded update or a due date inside the
  // report window. A later deadline does not move an unrelated backlog into this week.
  if((q.kind==='summary'||q.kind==='reference')&&todos.size){
    const lookup=taskForTodo(projects,legacyNoteSources(projects,notes),notes);
    for(const n of notes)for(const t of n.todos||[]){
      const date=(at?:string)=>localDay(at,zone);
      const inPeriod=(at?:string)=>date(at)>=start&&date(at)<=end;
      if(date(t.createdAt)>end||t.completedAt&&date(t.completedAt)<=end)continue;
      const point=t.progress?.filter(p=>inPeriod(p.at)).sort((a,b)=>Date.parse(b.at)-Date.parse(a.at))[0];
      const at=point?.at||(inPeriod(t.createdAt)?t.createdAt:inPeriod(t.dueAt)?t.dueAt:'');
      if(!at||!t.text.trim())continue;
      const owner=lookup(n.id,t.id),project=owner?.project||t.association?.projectId||owners.get(n.id);
      const s=project?byProject.get(project):undefined,task=owner?.task;
      if(project&&!s||task&&(!s?.tasks[task]||s.deletedTasks?.[task]||s.collaboration?.tasks[task]?.archived))continue;
      const dueDate=date(t.dueAt);
      const time=dueDate&&timeInZone(Date.parse(t.dueAt),zone);
      const due=time&&!(t.dayEnd===undefined&&time==='23:59')&&!noteDueEndsDay(t,n.updatedAt)?dueDate+' '+time:dueDate;
      rows.push({id:'pending:'+n.id+':'+t.id,kind:'report',note:n.id,project,projectName:s?.project.name,
        title:t.text,body:join('截至 '+end+' 未勾选',due&&'日程 '+due,point&&'进展 '+readableDocument(point.text)),
        date:date(at),eventTime:Date.parse(at),due,status:'open',target:{page:'notes',id:n.id,todoId:t.id}});
    }
  }
  return rows;
}

/** The daily archive is useful for finding a topic, but a second copy of a summary must not count as another completion. */
export function archivedSources({archive}:WorkspaceData):Source[]{
  if(!archive)return [];
  const rows:Source[]=[];
  for(const day of Object.values(archive.days)){
    const brief=day.brief;
    const body=brief&&('topics' in brief?brief.topics.map(t=>join(t.title,t.summary)).join('\n'):join(brief.work,brief.result,brief.pending));
    if(body)rows.push({kind:'report',id:'daily:'+day.date,date:day.date,title:'每日总结',body,status:'已归档概述',target:{page:'tool',tool:'reports',date:day.date,period:'day'}});
  }
  for(const report of Object.values(archive.reports)){
    const body=join(report.work,report.strengths,report.gaps,report.next);
    if(body)rows.push({kind:'report',id:'monthly:'+report.month,title:report.month+' 月度回顾',date:report.date,body,status:'历史月报',target:{page:'tool',tool:'reports',date:report.date,period:'month'}});
  }
  return rows;
}

export function savedReports(storage:Storage,includeDrafts=false):Source[]{
  const rows:Source[]=[];
  for(let i=0;i<storage.length;i++){
    const key=storage.key(i);
    if(!key?.startsWith(draftPrefix))continue;
    const [period,date]=key.slice(draftPrefix.length).split(':');
    if(!['day','week','month'].includes(period)||!/^\d{4}-\d{2}-\d{2}$/.test(date))continue;
    let draft;
    try{draft=JSON.parse(readProtected(storage,key)||'null')}catch{continue}
    const form=period==='day'?'日报':period==='month'?'月报':'周报';
    const target:Target={page:'tool',tool:'reports',date,period:period==='day'||period==='month'?period:'week'};
    const bodyOf=(v:Record<string,unknown>)=>[v?.summary,v?.decisions,v?.next].filter(t=>typeof t==='string'&&t).join('\n');
    if(includeDrafts&&draft&&bodyOf(draft)&&!draft.finalizedAt)
      rows.push({id:'draft:'+period+date,kind:'report',date,title:form,body:bodyOf(draft),status:'未定稿',target});
    if(!Array.isArray(draft?.versions))continue;
    for(const [n,v] of draft.versions.entries()){
      if(!v||typeof v.at!=='string')continue;
      const body=bodyOf(v);
      if(body)rows.push({id:'final:'+period+date+':'+n,kind:'report',date,title:form,
        body,status:'定稿 '+(n+1),target});
    }
  }
  return rows;
}
