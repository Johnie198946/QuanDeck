import assert from 'node:assert/strict';
import {weeklyReportHtml} from '../src/components/homepage/weeklyReportExport';
import {dailyWorkReport} from '../src/data/dailyWorkReport';
import type {KnowledgeNote} from '../src/data/knowledgeNotes';
import {createEmptySnapshot} from '../src/data/projectStorage';
import {briefScope} from '../src/data/reportBrief';
import {freezeEvidence,reportEdition} from '../src/data/reportChanges';
import {recordExcerpt,relatedRecords,reportRecords,writtenUpdate} from '../src/data/reportRecords';
import {showsProgress,visibleReportRows} from '../src/data/reportReview';
import {reportNoteBodyAt} from '../src/data/weeklyNoteChanges';
import {weeklyWorkFacts,weeklyWorkReport} from '../src/data/weeklyWorkReport';
import {reportRange,workReport,type ReportFact} from '../src/data/workReport';

const day='2026-12-28', zone='Asia/Shanghai', next='2026-12-29';
const at=(time:string,date=day)=>date+'T'+time+':00+08:00';
const text=['检查起点 <标签> &',...Array.from({length:21},(_,i)=>(i+1)+' · '+'中间记录'.repeat(32)),'原文尾行 H93'].join('\n');
const project=createEmptySnapshot({id:'sample',name:'样例工程'});
project.tasks.one={id:'one',title:'同名事项',manualLock:true,sessionIds:[],createdAt:at('08:00'),
  completion:{reason:'manual',at:at('16:34')},personalRecords:[{id:'private',at:at('14:12'),text:'私记不可见'}]};
project.plans.push({id:'separate',date:day,title:'独立计划',kind:'fixed',start:'10:00',minutes:30,actual:[],
  progress:[{id:'a',at:at('10:30'),text:'独立计划的原文'}]});
function note(id:string,title:string,body:string,createdAt=at('08:00')):KnowledgeNote {
  return {id,title,body,revision:1,createdAt,updatedAt:createdAt,attachments:[],expansions:[],history:[]};
}
const events=note('schedule-note-'+day+'-sample','日程','同名事项');
events.todos=[
  {id:'a',lineIndex:0,text:'同名事项',scheduleLine:'同名事项',createdAt:at('08:00'),dueAt:at('10:00'),completedAt:at('17:01'),
    association:{projectId:'sample'},progress:[{id:'first',at:at('10:43'),text:'此前填写的详细进展',progressOrigin:{kind:'home'}}]},
  {id:'b',lineIndex:1,text:'同名事项',createdAt:at('09:43'),dueAt:at('11:34',next),
    progress:[{id:'first',at:at('16:35'),text:'先核对场地'},
      {id:'b',at:at('17:02'),text,progressOrigin:{kind:'home'},correctsProgressId:'first',nextStep:'继续复核',scheduledFor:at('11:34',next)}]},
  {id:'c',lineIndex:2,text:'全天日程',createdAt:at('17:00','2026-12-27'),dueAt:at('00:00',next),dayEnd:true},
];
const first=note('first','新建笔记','这是首版，未做第二次编辑。',at('20:06'));
const revise={...note('draft','草拟安排','原文新旧',at('15:00','2026-12-27')),revision:3,updatedAt:at('00:01',next),changes:[
  {field:'正文' as const,before:'',after:'新',offset:2,at:at('23:59'),editVisit:'together'},
  {field:'正文' as const,before:'',after:'旧',offset:3,at:at('00:01',next),editVisit:'together'},
]};
const notes=[first,events,revise,{...note('archived','已归档','不应出现'),archivedAt:at('20:07')}];
const prior=structuredClone({project,notes});
const week=weeklyWorkFacts([project],notes,undefined,day,'2027-01-03',zone);
const daily=workReport([project],notes,undefined,day,day,zone,true);
const month=workReport([project],notes,undefined,'2026-12-01','2026-12-31',zone);
assert.equal(reportRange(day,'week').end,'2027-01-03');
for (const rows of [visibleReportRows(daily,dailyWorkReport(daily)),week,month]) {
  const list=reportRecords(rows,day);
  assert.equal(list.progress.length,4);
  assert.equal(list.tasks.length,1);
  assert.equal(list.agenda.length,4);
  assert.deepEqual(list.notes.map(group=>group.rows[0].note).sort(),['draft','first']);
  assert.equal(list.all.flatMap(g=>g.rows).length,rows.filter(row=>row.date===day).length);
  assert(!JSON.stringify(rows).includes('私记不可见'));
  assert(!JSON.stringify(rows).includes('不应出现'));
  const original=reportRecords(rows,day,'h93').progress;
  assert.equal(original.length,1);
  const row=original[0].rows[0];
  assert.equal(row.detail,text,'no length limit or markdown conversion on the source');
  assert.equal(row.correction,true);
  assert.equal(row.rescheduledFor,at('11:34',next));
  assert.equal(row.at,at('17:02'));
  assert.match(recordExcerpt(row),/下一步 · 继续复核/);
  assert.equal(reportRecords(rows,next).progress.length,0);
  assert.equal(reportRecords(rows,day,'继续复核').progress.length,1);
  assert.equal(rows.find(r=>r.todoId==='c'&&r.action==='scheduled')?.date,day);
  assert(!rows.some(r=>r.todoId==='b'&&r.action==='scheduled'&&r.date===day));
  assert(!rows.filter(r=>r.kind==='schedule').some(showsProgress));
  const same=relatedRecords(row,rows);
  assert(same.some(r=>r.detail==='先核对场地'));
  assert(same.every(r=>r.todoId==='b'),'a matching project or title is insufficient');
  const completed=rows.find(r=>r.todoId==='a'&&r.kind==='done')!;
  assert.equal(relatedRecords(completed,rows).find(writtenUpdate)?.detail,'此前填写的详细进展');
  assert(!relatedRecords(rows.find(r=>r.task==='one'&&r.kind==='done')!,rows).some(writtenUpdate));
  const frozen=freezeEvidence(rows);
  const changed=rows.map(r=>r===row?{...r,detail:'更正后'}:r);
  const edition=reportEdition(frozen.evidence,frozen.snapshot,changed);
  assert.equal(reportRecords(edition.rows,day,'h93').progress.length,1,'do not rewrite frozen content');
  assert(reportEdition(frozen.evidence,frozen.snapshot,changed.filter(r=>r.id!==row.id)).blocked);
}
assert.deepEqual({project,notes},prior);
assert.equal(week.filter(r=>r.note==='draft').length,2,'one visit can span midnight');
assert.equal(week.find(r=>r.note==='draft'&&r.date===day)?.after,'原文新');
assert.equal(reportNoteBodyAt(revise,day,zone),'原文新');
assert.equal(reportNoteBodyAt(revise,next,zone),'原文新旧');
assert.equal(reportNoteBodyAt({...revise,changes:revise.changes.map(c=>({...c,offset:undefined}))},day,zone),undefined);
assert.equal(reportNoteBodyAt(notes[3],day,zone),undefined);
const later={...revise,createdAt:at('10:30'),changes:revise.changes.slice(-1)};
for (const result of [workReport([], [later],undefined,day,day,zone),weeklyWorkFacts([], [later],undefined,day,day,zone)]) {
  assert.deepEqual(result.map(r=>r.detail),['新建笔记'],'do not quote a later edit under the original creation time');
}
const partial:ReportFact={kind:'note',id:'n1',note:'n',date:day,title:'记事',detail:'短摘录'};
const parts=[partial,{...partial,id:'n2',detail:'另一次输入'}];
assert.equal(reportRecords(parts).all.length,1);
assert.equal(reportRecords(parts,day,'仅正文有').notes.length,0);
assert.equal(reportRecords(parts,day,'仅正文有',()=> '仅正文有').notes[0].rows.length,1);
const weekly=weeklyWorkReport(week,day,'2027-01-03');
const html=(names:boolean,excerpts:boolean)=>weeklyReportHtml('周报',next,'2027-01-03',
  {summary:'',decisions:'',next:''},weekly,week,{names,excerpts,behavior:false});
assert.doesNotMatch(html(false,true)+html(true,false),/原文尾行|这是首版/);
assert.equal(html(true,true).split('原文尾行 H93').length,2);
assert.match(html(true,true),/检查起点 &lt;标签&gt; &amp;/);
assert.match(html(true,true),/这是首版/);
assert(!briefScope('week',day,next,week).rows.some(row=>row.kind==='schedule'));
const noise:ReportFact[]=Array.from({length:250},(_,i)=>({id:'n'+i,at:at('22:30'),date:day,kind:'done',
  project:'p'+(i%12),task:'t'+i,title:'摘要取样测试',detail:'普通状态'.repeat(50)}));
const busy=briefScope('month','2026-12-01',next,[...noise,...month]);
assert(busy.rows.length<=80);
assert.equal(busy.rows.filter(writtenUpdate).length,4,'status noise must not drown out progress');
assert(!JSON.stringify(busy.input).includes('原文尾行'),'the local list does not lift the Agent excerpt limit');
console.log('PASS day, week and month · original progress, separate identities, note edits, privacy and opt-in export');
