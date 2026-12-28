import type {ChatNote} from '../src/data/projectChatRecords';
import {dailyRecapEvidence} from '../src/data/projections/dailyRecapEvidence';
import {analysisNoteId} from '../src/data/projectAnalysisIdentity';
import type {KnowledgeLibrary, KnowledgeNote} from '../src/data/knowledgeNotes';
import {weeklyWorkFacts} from '../src/data/weeklyWorkFacts';
import {progressByTask} from '../src/data/projections/projectProgress';
import assert from 'node:assert/strict';
import {createEmptySnapshot} from '../src/data/projectStorage';
import {ensureCollaboration} from '../src/data/collaboration';
import {workReport, type ReportFact} from '../src/data/workReport';
import {dailyReportText, dailyWorkReport} from '../src/data/dailyWorkReport';

const date = '2027-01-06';
const at = (hour: string) => date + 'T' + hour + ':00:00Z';
const earlier = at('05'), later = at('09');
const s = createEmptySnapshot({id:'report', name:'春季展览'});
for (const id of ['a','b','c']) {
  s.tasks[id] = {id, title:id === 'c' ? '对接场地' : '比较展厅', createdAt:at('02'), sessionIds:[],
    completion:null, firstExecutionAt:at('03'), manualLock:true,
    inputs:[{id:'question-'+id, text:'原始问题'+id, at:later}]};
}
s.tasks.a.personalRecords = [{id:'update', progressOrigin:{kind:'project'}, text:'A 场地可用', at:earlier}];
s.tasks.b.personalRecords = [{id:'update', progressOrigin:{kind:'project'}, text:'**B 场地**可用，已确认时段。', at:later},
  {id:'later',progressOrigin:{kind:'project'},text:'第二天的内容',at:at('16')}];
const ledger = ensureCollaboration(s);
ledger.checkpoints.push({id:'plan', key:'a', runId:'one', completed:['核对了座位数'], remaining:['确认预算'], note:'', at:at('06')});
const before = structuredClone(s);
const facts = workReport([s],[],undefined,date,date,'Asia/Shanghai',true);
assert.deepEqual(s,before);
const day = dailyWorkReport(facts);
assert.equal(day.progress.length,1,'Same-name subjects in one project share a row');
assert.equal(day.progress[0].detail,'B 场地可用，已确认时段。');
assert.deepEqual(new Set(day.progress[0].rows.map(row => row.task)),new Set(['a','b']));
assert.deepEqual(day.next.map(x => x.detail),['确认预算']);
assert.equal(day.context[0].title,'对接场地','Creating, starting and asking alone are not progress');
assert(!facts.some(row=>row.detail.includes('第二天')));
assert(workReport([s],[],undefined,date,date,'Asia/Shanghai').some(row=>row.detail.includes('B 场地')),'Explicit progress is public in every period');
const draft = {summary:'',decisions:'',next:'明早与负责人确认'};
const text = dailyReportText(date,day,draft);
assert(!text.includes('对接场地') && !text.includes('原始问题') && !text.includes('**'));
assert(text.includes('确认预算') && text.includes('明早与负责人确认'));
const omitted = dailyWorkReport(facts, [day.progress[0].id]);
assert.equal(omitted.progress.length,0);
assert(!dailyReportText(date,omitted,draft).includes('B 场地'));
const result: ReportFact = {id:'submit',kind:'submission',title:'报价明细',taskTitle:'确认预算',
  date,at:earlier,project:'report',task:'d',delivery:'pricing',detail:'首版总预算已核对。',unresolved:['缺税费明细'],nextSteps:['送交审批']};
const block: ReportFact = {...result, id:'block',kind:'revision',at:later,detail:'请补齐税费。'};
const accepted: ReportFact = {...result, id:'accepted',kind:'accepted',at:at('10'),detail:'评审人 · 合成数据'};
const submitted = dailyWorkReport([result]);
assert.equal(submitted.attention[0].detail,'缺税费明细');
assert.equal(submitted.next[0].detail,'送交审批');
assert.equal(submitted.delivered[0].label, '提交成果');
const revised = dailyWorkReport([block,result]);
assert.equal(revised.delivered.length,0);
assert.equal(revised.attention[0].label,'退回修改');
const checked = dailyWorkReport([result,accepted,block]);
assert.equal(checked.attention.length,0);
assert.equal(checked.delivered[0].label,'验收通过');
assert.match(checked.delivered[0].detail,/首版总预算/);
assert.equal(checked.delivered[0].rows.length,3);
assert.equal(dailyWorkReport([result,{...result,id:'other',project:'elsewhere'}]).delivered.length,2);

const parallel = dailyWorkReport([result, block, {...accepted, delivery:'another', title:'场地平面图'}]);
assert.equal(parallel.delivered.length,1);
assert.equal(parallel.attention[0].detail,'报价明细 · 请补齐税费。');
assert.deepEqual(parallel.attention[0].rows.map(row => row.id),['block','submit']);

const planOnly = structuredClone(s);
planOnly.collaboration!.checkpoints.push({id:'empty', key:'c', runId:'one', completed:[], remaining:['联系供应商'], note:'', at:at('10')});
const planned = dailyWorkReport(workReport([planOnly],[],undefined,date,date,'Asia/Shanghai',true));
assert(!planned.progress.some(item => item.title === '对接场地'));
assert.equal(planned.next[0].detail,'联系供应商');

const transfer = createEmptySnapshot({id:'p', name:'项目'});
transfer.tasks.t = {id:'t', title:'询问路线', createdAt:earlier, manualLock:false, completion:null,sessionIds:['primary'],
  inputs:[{id:'selection', at:earlier,text:'怎么走',noteSource:{noteId:'note', lineIndex:0}}]};
const runtime = {runId:'turn', dispatchId:'request', purpose:'execution' as const, projectId:'p', taskId:'t', relay:true,
  context:{taskTitle:'询问路线', prompt:'PRIVATE_PROMPT', capturedAt:earlier}, sequence:1, eventIds:[],
  connection:{tool:'codex' as const,connectionId:'example',projectPath:''}, taskInputIds:['selection'], publicReplyIds:['first'], finalReplyId:'last'};
transfer.sessions.primary = {id:'primary', agentId:'codex', origin:'dispatch', taskId:'t', status:'waiting_reply', title:'询问路线',
  startedAt:earlier, lastActivity:later, step:null, tokens:null, subAgents:[], runtime, dispatchPhase:'acknowledged',
  rounds:[{id:'first', at:earlier, reply:'OLD'},{id:'partial', at:earlier, reply:'PRIVATE_DRAFT'},{id:'last', at:later, reply:'PUBLIC'}]};
const projected = workReport([transfer],[],undefined,date,date,'Asia/Shanghai',true);
assert.deepEqual(projected.filter(row => row.action === 'reply').map(row => row.detail),['OLD','PUBLIC']);
assert.equal(dailyWorkReport(projected).progress[0].detail,'PUBLIC');
assert.doesNotMatch(JSON.stringify(projected),/PRIVATE/);
const across=()=>[workReport([transfer],[],undefined,date,date,'Asia/Shanghai'),weeklyWorkFacts([transfer],[],undefined,date,date,'Asia/Shanghai')];
for(const rows of across()){
  assert.deepEqual(rows.filter(row=>row.action==='reply').map(r=>r.detail).sort(),['OLD','PUBLIC']);
  assert.doesNotMatch(JSON.stringify(rows),/PRIVATE/);
}
assert.deepEqual(progressByTask(transfer,{includeAgent:true}).get('t')?.map(p=>p.text),['PUBLIC','OLD']);
const guide = {id:'guide',at:earlier,title:'交通',template:'notebook' as const,body:'成果正文',sources:[]};
const library:KnowledgeLibrary = {schema:1,decisions:[],notes:[{
  id:analysisNoteId('p'),title:'成果',createdAt:earlier,updatedAt:earlier,revision:1,body:'',attachments:[],history:[],expansions:[],
  projectOutcome:guide,projectOutcomeDraft:{...guide,body:'PRIVATE_OUTCOME_DRAFT'},
}]};
const recapProject = structuredClone(transfer);
recapProject.outputs['out']={id:'out',taskId:'t',title:'站点',body:'已核对站台',origin:'human',status:'published',links:[],createdAt:earlier,updatedAt:later};
recapProject.outputs['draft']={...recapProject.outputs['out'],id:'draft',body:'PRIVATE_DRAFT',status:'draft'};
recapProject.tasks.t.personalRecords=[{id:'memo',at:earlier,text:'PRIVATE_MEMO'}];
const stable=structuredClone(recapProject);
const evidence = dailyRecapEvidence(date,'Asia/Shanghai',library,[recapProject]);
assert.deepEqual(recapProject,stable);
assert.ok(evidence.some(x=>x.detail.includes('任务公开回复') && x.detail.includes('PUBLIC')));
assert.ok(evidence.some(x=>x.detail.includes('成果正文') && x.noteRef==='note:'+analysisNoteId('p')));
assert.ok(evidence.some(x=>x.detail.includes('已核对站台')));
assert.doesNotMatch(JSON.stringify(evidence),/PRIVATE/);
assert.deepEqual(dailyRecapEvidence('2027-01-07','Asia/Shanghai',library,[recapProject]),[]);
// The save belongs to its own day, regardless of when the agent replied.
// Undated legacy saves and removed items do not become today's work.
const legacy='2027-01-04T05:00:00Z';
const input=structuredClone(library);
const owner:ChatNote=input.notes[0];
owner.projectAnalysisChat=['answer','undated','removed'].map(id=>({
  id,attempt:'a',at:legacy,status:'answered',question:'复核站点',reply:{source:'desktop',text:'复核说明 '+id},
}));
owner.projectCollectedReplies=['answer','undated'];
owner.projectCollectionTimes={answer:later,removed:later};
const saves=(day:string)=>dailyRecapEvidence(day,'Asia/Shanghai',input,[recapProject]).filter(f=>f.ref.includes(':saved:'));
assert.deepEqual(saves('2027-01-04'),[]);
assert.deepEqual(saves(date).map(f=>[f.ref,f.at]),[['project:p:saved:answer',later]]);
assert.match(saves(date)[0].detail,/收藏项目回复.*仅供参考.*复核说明 answer/);
assert.deepEqual(saves('2027-01-07'),[]);
runtime.taskInputIds = ['another'];
for(const rows of across())assert(!rows.some(row=>row.action==='reply'));
assert.equal(dailyWorkReport(workReport([transfer],[],undefined,date,date,'Asia/Shanghai',true)).progress.length,0);

const writing: KnowledgeNote = {id:'weekly',title:'项目进度',body:'周一确认',history:[],createdAt:'2027-01-03T03:00:00Z',updatedAt:earlier,
  attachments:[],expansions:[],revision:1,todos:[{id:'progress',text:'约评审',lineIndex:0,dueAt:later,createdAt:'2027-01-03T03:00:00Z',
    progress:[{id:'p1',at:earlier,text:'约好时间'}]}]};
const dayRows=workReport([], [writing], undefined, date, date, 'Asia/Shanghai', true);
assert.equal(dayRows.filter(row=>row.kind==='note').length,0,'progress does not redraft an older note');
assert.ok(dayRows.some(row=>row.detail==='约好时间'));
assert.ok(workReport([], [writing], undefined, '2027-01-03','2027-01-03','Asia/Shanghai').some(row=>row.detail==='周一确认'));
const changed={...writing,revision:2,changes:[{field:'正文' as const,at:earlier,before:'',after:'周三修订'}]};
assert.deepEqual(workReport([], [changed], undefined, date, date,'Asia/Shanghai').filter(row=>row.kind==='note').map(row=>row.detail),['周三修订']);

console.log('PASS Daily report grouping, chronological evidence, public replies, disclosure, explicit next steps and time zone.');
