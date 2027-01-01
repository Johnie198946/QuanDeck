import { SampleWorkdeckDataSource } from '../src/data/repository';
import { projectAgendaQuestions, questionOnDay } from '../src/data/agendaQuestions';
import assert from 'node:assert/strict';
import { agendaReminders, type ReminderLedger } from '../src/data/agendaReminders';
import { carriedScheduleAt, overdueScheduleDays, scheduleEntries, type AgendaEntry } from '../src/data/agendaSchedule';

import type { Snapshot } from '../src/data/types';
import type { KnowledgeNote } from '../src/data/knowledgeNotes';
import { hasOccurrence, occurrences, scheduleOccurrence } from '../src/data/scheduleOccurrence';

const brokenTime = {
  project:{id:'sample',name:'安排', timeZone:'America/New_York'}, date:'2026-03-08',tasks:{},
  plans:['02:30','broken','11:00'].map((start,i)=>({id:String(i),title:start,start,minutes:20,actual:[]})),
} as unknown as Snapshot;
assert.deepEqual(scheduleEntries([], [brokenTime]).map(row => row.title), ['11:00'], 'skip nonexistent and invalid legacy times without losing good plans');
const withRemoved = {
  ...brokenTime, tasks:{root:{id:'root'}},
  orchestrations:{root:{items:{stopped:{id:'stopped',status:'cancelled'}}}},
  plans:[
    {id:'cancelled-child',taskId:'root',workItemId:'stopped'},
    {id:'deleted-child',taskId:'root',workItemId:'missing'},
    {id:'deleted-root',taskId:'missing'},
    {id:'cancelled-plan',cancelled:true},
    {id:'standalone'},
  ].map(plan=>({...plan,title:plan.id,start:'11:30',minutes:20,actual:[]})),
} as unknown as Snapshot;
assert.deepEqual(scheduleEntries([], [withRemoved]).map(row=>row.title),['standalone']);
const zone = 'Asia/Shanghai';
const at = (local: string) => Date.parse(local + ':00+08:00');
const due = at('2026-11-26T17:00');
const entry: AgendaEntry = {key:'note:n:t',noteId:'n',todoId:'t',title:'核对清单',source:'笔记',at:due,done:false};
{
  const today = '2026-11-27';
  const examples: AgendaEntry[] = [
    entry,
    {...entry, dayEnd:true, at:at('2026-11-27T00:00')},
    {...entry, end:at('2026-11-28T01:00')},
    {...entry, done:true, completedAt:new Date(at('2026-11-28T17:00')).toISOString()},
    {...entry, createdAt:at('2026-11-25T09:00')},
    {...entry, cancelled:true},
    {...entry, followup:true},
  ];
  for (const day of ['2026-11-25','2026-11-26',today,'2026-11-28','2026-11-29']) {
    for (const sample of [[], ...examples.map(row => [row]), examples])
      assert.equal(hasOccurrence(sample,day,today,zone), occurrences(sample,day,today,zone).length > 0);
  }
  const unread = new Proxy(entry, {get: () => {throw Error('week strip did not stop at the first match');}});
  assert.equal(hasOccurrence([entry,unread],'2026-11-26',today,zone),true);
}
let ledger: ReminderLedger = {};
function tick(time: number, rows = [entry]) {
  const update = agendaReminders(rows, ledger, time, zone);
  ledger = JSON.parse(JSON.stringify(update.ledger)); // Simulate a persisted ledger on every tick.
  return update;
}
assert.equal(tick(due - 3600001).nextAt, due - 3600000);
assert.deepEqual(tick(due - 3600000).alerts.map(a=>a.phase), ['warning']);
assert.equal(tick(due - 1).alerts.length, 0);
assert.deepEqual(tick(due).alerts.map(a=>a.phase), ['due']);
assert.equal(tick(due).changed, false);
assert.deepEqual(tick(at('2026-11-26T18:00')).alerts.map(a=>a.phase), ['overdue']);
for (const day of ['27','28']) for (const hour of ['08','18']) {
  const when = at('2026-11-' + day + 'T' + hour + ':00');
  assert.equal(tick(when - 1).alerts.length, 0);
  assert.deepEqual(tick(when).alerts.map(a=>a.phase), ['overdue']);
  assert.equal(tick(when + 9000).alerts.length, 0);
}
assert.equal(tick(at('2026-12-02T20:55')).alerts.length, 1, 'wake after several missed days');
assert.equal(tick(at('2026-12-02T21:00')).alerts.length, 0);
assert.equal(tick(at('2026-12-03T08:00'), [{...entry,done:true}]).alerts.length, 0);
assert.deepEqual(Object.keys(ledger), [], 'completed records expire');
assert.deepEqual(tick(at('2026-12-03T16:00'), [{...entry,at:at('2026-12-03T17:00')}]).alerts.map(a=>a.phase), ['warning']);
assert.equal(tick(at('2026-12-03T17:00'), []).alerts.length, 0, 'removed or cancelled before time');
const coincident = {...entry, at:at('2026-11-26T18:00')};
assert.deepEqual(tick(coincident.at, [coincident]).alerts.map(a=>a.phase), ['due']);
assert.equal(tick(coincident.at, [coincident]).nextAt, at('2026-11-27T08:00'));
assert.equal(overdueScheduleDays(due, at('2026-11-27T00:01'), zone), 1);
assert.equal(overdueScheduleDays(due, at('2026-11-29T00:01'), zone), 3);
assert.equal(carriedScheduleAt(due, '2026-11-27', zone), at('2026-11-27T17:00'));
const ny = 'America/New_York';
const untilGap = Date.parse('2026-03-07T02:30:00-05:00');
assert.equal(carriedScheduleAt(untilGap, '2026-03-08', ny), Date.parse('2026-03-08T03:00:00-04:00'));
assert.equal(overdueScheduleDays(untilGap,Date.parse('2026-03-10T00:01:00-04:00'),ny),3);
console.log('日程截止、提醒时点、重复启动、延后唤醒、完成及取消、跨日与夏令时通过');

const waitingNote = {id:'wait',title:'材料记录',todos:[{id:'t',text:'问同事要材料',dueAt:new Date(due).toISOString(),
  completedAt:new Date(due).toISOString(),followup:{dueAt:'2026-11-27T10:00:00+08:00',note:'已联系',progress:[{id:'p',text:'收到初稿',at:'2026-11-27T09:20:00+08:00'}]}}]} as import('../src/data/knowledgeNotes').KnowledgeNote;
const recorded = scheduleEntries([waitingNote], []);
assert.equal(recorded.length,1,'the embedded legacy follow-up does not schedule a new row');
assert.equal(recorded[0].done,true);
assert.deepEqual(recorded[0].progress?.map(row=>row.text),['已联系','收到初稿']);
assert.equal(agendaReminders(recorded,{},at('2026-11-27T09:00'),zone).alerts.length,0);

const automatic: AgendaEntry = {
  key:'plan:p:task', projectId:'p', planId:'task', title:'整理资料', source:'资料',
  at:due, remindAt:due, timeSource:'manual', timing:'immediate', done:false,
  taskUpdate:{status:'进行中',text:''},
};
const soon = agendaReminders([automatic],{},due - 3600000,zone);
assert.deepEqual(soon.alerts.map(({phase,due:instant})=>[phase,instant]), [['warning',due]]);
const reached = agendaReminders([automatic],soon.ledger,due,zone);
assert.deepEqual(reached.alerts.map(row=>row.phase), ['due']);
assert.equal(agendaReminders([automatic],reached.ledger,due + 1,zone).alerts.length,0);
assert.equal(agendaReminders([{...automatic,done:true}],reached.ledger,due,zone).alerts.length,0);

const linked = {...automatic,reminderSourceKey:entry.key};
const shared = agendaReminders([linked,entry],{},due,zone);
assert.deepEqual(shared.alerts.map(row=>row.entry.key),[entry.key], 'linked task shares the original notification');
assert.equal(agendaReminders([linked,{...entry,done:true}],shared.ledger,due,zone).alerts.length,0);
assert.equal(agendaReminders([linked],shared.ledger,due,zone).alerts.length,0,'removing the note must not replay a notification already sent');
assert.deepEqual(agendaReminders([{...linked,remindAt:due+7200000},entry],shared.ledger,due+7200000,zone).alerts.filter(row=>row.entry.key===linked.key).map(row=>row.phase),['due']);


// Saving an existing checkbox as my own task creates a reminder, not another calendar slot.
{
  const dueAt='2026-11-26T08:00:00Z', at=Date.parse(dueAt);
  const todo={id:'t',text:'联系旅馆',dueAt};
  const note={id:'n',title:'准备',todos:[todo]} as unknown as KnowledgeNote;
  const plan={id:'p',taskId:'root',title:todo.text,timing:'immediate',minutes:0,actual:[],
    reminder:{source:'note',sourceKey:'note:n:t',at:dueAt}};
  const task={id:'root',title:todo.text,owner:'me',schedulePlanId:'p',sessionIds:[],
    inputs:[{id:'in',noteSource:{noteId:'n',todoId:'t'}}],personalRecords:[
      {id:'update',at:dueAt,text:'已取得电话',progressOrigin:{kind:'project'}},
    ]};
  const sample={project:{id:'proj',name:'行程',timeZone:zone},sessions:{},tasks:{root:task},plans:[plan]} as unknown as Snapshot;
  const rows=scheduleEntries([note],[sample]);
  assert.deepEqual(rows.map(row=>[row.key,row.mirroredPlanKey,row.progress?.[0].text]),
    [['note:n:t','plan:proj:p','已取得电话']]);
  const [standalone]=scheduleEntries([],[sample]);
  assert.equal(standalone.key,'plan:proj:p','the project calendar still has its stored plan');
  assert.equal(scheduleEntries([note],[sample])[0].progress?.length,1,'projection does not mutate saved history');
  const [personal]=scheduleEntries([note],[]);
  assert.equal(agendaReminders([standalone,{...personal,done:true}],{},at,zone).alerts.length,0,
    'separate cached projections cannot replay the reminder after the note is complete');
  assert.deepEqual(agendaReminders([standalone,personal],{},at,zone).alerts.map(a=>a.entry.key),['note:n:t']);
  const independent=(patch:object)=>scheduleEntries([note],[{...sample,plans:[{...sample.plans[0],...patch}]}]);
  for (const patch of [{minutes:30},{scheduleTitle:'单独约见'},{completedAt:dueAt},{calendarEvent:{place:'酒店'}},
    {progress:[{id:'u',text:'独立记录',at:dueAt}]},{reminder:{...plan.reminder,source:'manual'}},
    {reminder:{...plan.reminder,at:'2026-11-27T08:00:00Z'}}])
    assert.equal(independent(patch).length,2,'keep a separate appointment with '+JSON.stringify(patch));
  const other={...note,id:'other'};
  assert.equal(scheduleEntries([other],[sample]).length,2,'identical words and time in another note cannot match');
  const unlinked={...sample,tasks:{root:{...sample.tasks.root,inputs:[]}}};
  assert.equal(scheduleEntries([note],[unlinked]).length,2,'a reminder key alone cannot conceal a task');
  const twin={...sample,project:{...sample.project,id:'twin'}};
  assert.equal(scheduleEntries([note],[sample,twin]).length,3,'ambiguous assignments are not folded together');
  const delegated={...sample,tasks:{root:{...sample.tasks.root,owner:'agent' as const}}};
  assert.equal(scheduleEntries([note],[delegated]).length,2,'a delegated appointment keeps its own execution controls');
  const followup={...sample.plans[0],id:'follow',follows:{parentId:'p',progressId:'u'}};
  assert.equal(scheduleEntries([note],[{...sample,plans:[...sample.plans,followup]}]).length,3,'preserve the parent of a follow-up');
}

// The notebook and its Agent share a point in time. “今晚24:00” also states which calendar day owns it.
{
  const dueAt = '2026-11-27T16:00:00.000Z', key = 'note:notebook:night';
  const todo = {id:'night',lineIndex:0,text:'今晚24:00归还钥匙',dueAt,dayEnd:true,createdAt:'2026-11-27T02:00:00Z'};
  const note = {id:'notebook',title:'借用清单',body:todo.text,todos:[todo]} as KnowledgeNote;
  const task = {id:'agent',title:'准备交接',schedulePlanId:'p',owner:'agent',sessionIds:[]};
  const plan = {id:'p',taskId:task.id,title:task.title,timing:'immediate',date:'2026-11-27',start:'10:00',minutes:0,
    reminder:{source:'note',at:dueAt,sourceKey:key}};
  const project = {project:{id:'sample',name:'交接',timeZone:zone},date:'2026-11-27',tasks:{agent:task},plans:[plan]} as unknown as Snapshot;
  const ai = () => scheduleEntries([note],[project]).find(row=>'planId' in row)!;
  const midnight = Date.parse(dueAt), shared = ai();
  assert.ok(shared.taskUpdate);
  assert.equal(scheduleOccurrence(shared,'2026-11-27','2026-11-27',zone)?.dayEnd,true);
  assert.equal(scheduleOccurrence(shared,'2026-11-28','2026-11-27',zone),undefined);
  // Electron caches the two projections separately and combines them before notifying.
  const notifications = [...scheduleEntries([note],[]),...scheduleEntries([],[project])];
  const first = agendaReminders(notifications,{},midnight,zone);
  assert.deepEqual(first.alerts.map(alert=>[alert.entry.key,alert.due]),[[key,midnight]]);
  assert.equal(agendaReminders(notifications,first.ledger,midnight,zone).alerts.length,0);
  plan.reminder.at = '2026-11-28T16:00:00.000Z';
  assert.equal(ai().dayEnd,undefined,'a changed due time no longer inherits the original day');
  plan.reminder.at = dueAt;
  plan.reminder.source = 'manual';
  assert.equal(ai().dayEnd,undefined,'a manual midnight remains midnight even if an old source key is present');
  plan.reminder.source = 'note';
  plan.reminder.sourceKey = 'note:another:night';
  assert.equal(ai().dayEnd,undefined,'another note at the same instant cannot donate its day-end meaning');
  plan.reminder.sourceKey = key;
  todo.dayEnd = false;
  assert.equal(ai().dayEnd,undefined,'a true 00:00 due remains on the new day');
}

// A linked question is already executed by the note Agent. Reading the agenda should
// show its actual reply without registering a second execution or a human acceptance.
{
  const projectId = 'linked-project', answerId = 'answer';
  const sent = at('2026-12-03T22:55'), answered = at('2026-12-04T00:05');
  const question = {id:answerId, discussionProjectId:projectId, question:'去京都站怎么走', answer:'向南步行', askedAt:new Date(sent).toISOString(), at:new Date(answered).toISOString()};
  const note = {id:'n', expansions:[question,{...question,id:'private',discussionProjectId:undefined}]} as KnowledgeNote;
  const live = {noteId:note.id, answerId, projectId, question:question.question, askedAt:sent};
  const projects = [{project:{id:projectId}} as Snapshot];
  assert.equal(projectAgendaQuestions([],projects,[live])[0].answeredAt,undefined);
  const rows = projectAgendaQuestions([note],projects,[live]);
  assert.equal(rows.length,1);
  assert.equal(questionOnDay(rows[0],'2026-12-03',zone),sent);
  assert.equal(questionOnDay(rows[0],'2026-12-04',zone),answered);
  assert.equal(questionOnDay(rows[0],'2026-12-05',zone),undefined);
  const late = Date.parse('2026-11-01T23:59:59.999-05:00');
  const dst = {...rows[0], askedAt:late, answeredAt:late+1};
  assert.equal(questionOnDay(dst,'2026-11-01','America/New_York'),late);
  assert.equal(questionOnDay(dst,'2026-11-02','America/New_York'),late+1);
  assert.equal(questionOnDay({...dst,askedAt:late-1,answeredAt:late},'2026-11-01','America/New_York'),late-1);
  assert.deepEqual(projectAgendaQuestions([{...note, archivedAt:new Date().toISOString()}],projects,[]),[]);
  assert.deepEqual(projectAgendaQuestions([note],[],[]),[]);
  const historic = projectAgendaQuestions([{...note,expansions:[{...note.expansions[0],askedAt:undefined}]}],projects,[]);
  assert.equal(historic[0].askedAt,answered);
  const reminder = {...entry, at:answered, remindAt:answered, createdAt:sent, timing:'immediate' as const};
  assert.equal(scheduleOccurrence(reminder,'2026-12-03','2026-12-03',zone)?.at,sent);
  assert.equal(scheduleOccurrence(reminder,'2026-12-04','2026-12-03',zone)?.at,reminder.at);
  assert.equal(scheduleOccurrence({...reminder,createdAt:undefined},'2026-12-03','2026-12-03',zone),undefined);
}


// Loading a snapshot directly also ignores old automatic times before storage migration.
{
  const created=at('2026-12-03T22:55');
  const task={id:'t',title:'核对交通接驳',createdAt:new Date(created).toISOString(),owner:'agent',schedulePlanId:'p',sessionIds:[]};
  const plan={id:'p',title:task.title,taskId:task.id,start:'22:55',date:'2026-12-03',minutes:0,timing:'immediate',
    reminder:{source:'default',at:new Date(created+8*3600000).toISOString()}};
  const snapshot={project:{id:'project',name:'交通',timeZone:zone},date:'2026-12-03',tasks:{t:task},plans:[plan]} as unknown as Snapshot;
  const [createdOnly]=scheduleEntries([],[snapshot]);
  assert.equal(createdOnly.at,created);
  assert.equal(createdOnly.timeSource,undefined);
  assert.equal(scheduleOccurrence(createdOnly,'2026-12-03','2026-12-04',zone)?.at,created);
  assert.equal(scheduleOccurrence(createdOnly,'2026-12-04','2026-12-04',zone),undefined);
  const oldLedger={[createdOnly.key]:{due:created+8*3600000,sent:created}};
  const muted=agendaReminders([createdOnly],oldLedger,created+24*3600000,zone);
  assert.equal(muted.alerts.length,0);
  assert.equal(muted.nextAt,Infinity);
  assert.deepEqual(Object.keys(muted.ledger),[]);
  const migrated=structuredClone(snapshot);
  assert.equal(SampleWorkdeckDataSource.fillAgentSchedules(migrated),true);
  assert.equal(migrated.plans[0].reminder,undefined);
  assert.equal(SampleWorkdeckDataSource.fillAgentSchedules(migrated),false);
  assert.equal(scheduleEntries([],[migrated])[0].at,created);
  snapshot.tasks.t.due={date:'2026-12-04',time:'17:00',precision:'time',rawText:'明天下午五点'};
  const [scheduled]=scheduleEntries([],[snapshot]);
  assert.equal(scheduled.timeSource,'deadline');
  assert.equal(scheduled.at,at('2026-12-04T17:00'));
  assert.deepEqual(agendaReminders([scheduled],{},scheduled.at,zone).alerts.map(alert=>alert.phase),['due']);
}
