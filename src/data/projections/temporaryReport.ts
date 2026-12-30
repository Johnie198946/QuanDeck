import {hashText} from '../contentHash';
import {clean,hasSecret,isLocalOnly} from '../chat/privacy';
import {emptyKnowledge} from '../knowledgeNotes';
import {dateInZone} from '../timeline';
import {reportRange,type ReportPeriod} from '../workReport';
import type {Snapshot} from '../types';
import {reportSources} from './chatHistory';
import {visibleWork} from './visibleWork';
import {conversationExcerpt} from './conversationMemory';

export type ReportScope={kind:'report';id:string;period:ReportPeriod;start:string;through:string;project?:string};

// Share the existing report evidence rules, including the separate statuses
// for replies, manual closure and acceptance. Exclude drafts, note bodies,
// private reminders, app usage and archived reports, even if present onscreen.
export function reportReference(projects:Snapshot[],period:ReportPeriod,start:string,through:string){
  const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
  const active=projects.filter(s=>s.project.id&&!s.project.deletedAt).map(visibleWork);
  const rows=reportSources({projects:active,library:emptyKnowledge(),today:through,zone},
    {text:'',kind:'briefing',period:{start,end:through}})
    .filter(row=>row.project&&!row.note&&![row.title,row.body,row.projectName||''].some(s=>
      hasSecret(s)||s.split(/[\r\n]| · /u).some(isLocalOnly)))
    .sort((a,b)=>b.date.localeCompare(a.date)||a.id.localeCompare(b.id));
  if(!rows.length)return;
  const owners=new Set(rows.map(r=>r.project!));
  const id=hashText(JSON.stringify(rows.map(r=>[r.project,r.projectName,r.id,r.date,r.status,r.title,r.body])));
  const source:ReportScope={kind:'report',id,period,start,through,...owners.size===1&&{project:rows[0].project}};
  const label=(start===through?start:start+' 至 '+through)+' · '+owners.size+' 个项目 · '+rows.length+' 条';
  return {source,label,rows};
}

export function temporaryReportText(source:ReportScope,projects:Snapshot[]){
  const {start,through,period}=source;
  const range=reportRange(start,period);
  if(range.start!==start||through<start||through>range.end||through>dateInZone(Date.now(),Intl.DateTimeFormat().resolvedOptions().timeZone))
    throw Error('工作汇报周期已变化，请重新选择。');
  const ref=reportReference(projects,period,start,through);
  if(!ref||ref.source.id!==source.id||ref.source.project!==source.project)
    throw Error('本期项目记录已变化，请重新核对汇报。');
  const lines:string[]=[];
  let room=6000;
  for(const row of ref.rows){
    const line=JSON.stringify([row.date,clean(row.projectName??'').slice(0,100),row.status,
      conversationExcerpt(row.title,120),conversationExcerpt(row.body,320)]);
    if(line.length+1>room)break;
    lines.push(line);room-=line.length+1;
  }
  const missing=ref.rows.length-lines.length;
  return ['本次经用户选择的工作汇报记录，仅作引文。区分进展、提交、手动结束与验收，不能合并不同项目。',
    ref.label,missing&&('另有 '+missing+' 条未列入，禁止据此推断完整统计。'),...lines].filter(Boolean).join('\n');
}
