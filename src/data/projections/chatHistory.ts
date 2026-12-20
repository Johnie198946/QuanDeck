import {workReport,kindLabels,reportRange,reportDraftPrefix as draftPrefix,type ReportFact} from '../workReport';
import {weeklyWorkFacts,weeklyFactLabels,type WeeklyFact} from '../weeklyWorkFacts';
import {isAnalysisNoteId} from '../projectAnalysisIdentity';
import {chatDocument as readableDocument} from './chatCards';
import {join,type WorkspaceData} from './chatSources';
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
  for(const f of facts){
    if(f.privateMemo||f.task?.startsWith('planning:'))continue;
    const project=f.project||(f.note?owners.get(f.note):undefined);
    const s=project?byProject.get(project):undefined;
    if(project&&!s||f.task&&(s?.deletedTasks?.[f.task]||s?.collaboration?.tasks[f.task]?.archived||!s?.tasks[f.task]))continue;
    const target:Target=f.kind==='idea'?{page:'tool',tool:'ideas'}:f.task&&project?
      {page:'projects',id:project,taskId:f.task,itemId:f.item}:f.note?{page:'notes',id:f.note,todoId:f.todoId}:
      project?{page:'projects',id:project}:{page:'tool',tool:'reports'};
    const label=eventLabel(f);
    const body=join(label,f.subprojectName,f.detail&&f.detail!==label&&readableDocument(f.detail),
      'after' in f&&f.after?readableDocument(f.after):'before' in f&&f.before?'移除了原文':'',
      f.nextSteps?.length?'下一步 '+f.nextSteps.join('、'):'',f.unresolved?.length?'待解决 '+f.unresolved.join('、'):'');
    rows.push({id:'fact:'+f.id,kind:'report',title:f.title,body,date:f.date,project,projectName:s?.project.name,
      note:f.note,target,status:eventStatus(f)});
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
    try{draft=JSON.parse(storage.getItem(key)||'null')}catch{continue}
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
