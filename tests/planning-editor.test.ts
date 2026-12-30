import assert from 'node:assert/strict';
import {adjustSlot,slotBetween,scheduleWeek,weekStart,calendarActivity,calendarConflicts,calendarPreview,calendarTracks,freeCalendarSlot} from '../src/data/weekSchedule';
import {reportChanges,factStamp} from '../src/data/reportChanges';
import {planningImpact,checkScheduleLink,planningParents} from '../src/data/planningImpact';
import type {AgendaEntry} from '../src/data/agendaSchedule';
import type {ReportFact} from '../src/data/workReport';
import type {KnowledgeNote} from '../src/data/knowledgeNotes';
import type {Snapshot} from '../src/data/types';
import {documentImpact,impactContext} from '../src/data/projections/documentImpact';

const at=(date:string)=>Date.parse(date+'+09:00');
const slot=(key:string,start:string,end?:string)=>({key,title:key,at:at(start),end:end?at(end):undefined} as AgendaEntry);
assert.equal(weekStart('2027-01-03'),'2026-12-28');
assert.deepEqual(slotBetween(690,615),{start:615,minutes:75});
assert.deepEqual(slotBetween(1425,1485),{start:1425,minutes:15});
assert.deepEqual(adjustSlot(825,60,1,false),{start:840,minutes:60});
assert.deepEqual(adjustSlot(825,60,-1,true),{start:825,minutes:45});
assert.deepEqual(adjustSlot(1390,50,1,true),{start:1390,minutes:50});
assert.deepEqual(adjustSlot(1435,480,-1,false,'overnight'),{start:1420,minutes:480});
assert.deepEqual(adjustSlot(1420,480,1,false,'overnight'),{start:1435,minutes:480});
assert.deepEqual(adjustSlot(1435,480,1,false,'overnight'),{start:1435,minutes:480});
assert.deepEqual(adjustSlot(5,0,-1,false,'overnight'),{start:5,minutes:0});
assert.deepEqual(adjustSlot(1435,480,1,true,'overnight'),{start:1435,minutes:495});
assert.deepEqual(adjustSlot(1435,1440,1,true,'overnight'),{start:1435,minutes:1440});
const week=scheduleWeek([
  slot('A','2027-02-05T12:15','2027-02-05T13:30'),
  slot('B','2027-02-05T13:15','2027-02-05T14:15'),
  slot('C','2027-02-05T14:15','2027-02-05T14:45'),
  slot('instant','2027-02-05T13:17'),
  {...slot('D','2027-02-05T14:20','2027-02-05T14:34'),done:true},
  {...slot('E','2027-02-05T14:20','2027-02-05T14:34'),cancelled:true},
  {...slot('late','2027-02-05T23:45'),reservedMinutes:30},
  {...slot('todo','2027-02-06T16:00'),dayEnd:true}
],'2027-02-01','Asia/Tokyo');
assert.equal(week.length,7);
const personal=calendarTracks(week,[],'2027-02-05')[0];
assert.equal(personal.blocks.find(x=>x.entry.key==='late')?.stack,1,'stack only overlapping bars');
assert.equal(personal.blocks.find(x=>x.entry.key==='C')?.width,30);
assert.equal(personal.blocks.find(x=>x.entry.key==='instant')?.conflict,false);
const projectedBar=calendarPreview(personal,{id:'C',start:750,minutes:20},week[4]);
assert.equal(projectedBar.byId.get('C')?.stack,3);
assert.deepEqual([...projectedBar.conflicts].sort(),['A','B','C']);
assert.equal(personal.blocks.find(x=>x.entry.key==='C')?.start,855,'a drag preview leaves saved times unchanged');
const separated=calendarPreview(personal,{id:'B',start:980,minutes:60},week[4]);
assert.equal(separated.conflicts.size,0);
assert.equal(separated.byId.get('B')?.stack,1);
assert.equal(freeCalendarSlot(week[4],12*60),14*60+45);
assert.equal(freeCalendarSlot(week[4],23*60),undefined);
const projected=scheduleWeek([
  {...slot('A','2027-02-05T10:00','2027-02-05T11:00'),projectId:'a',planId:'p'},
  {...slot('B','2027-02-05T10:15','2027-02-05T11:15'),linkedTask:{task:'t',project:'b'}},
  {...slot('C','2027-02-05T10:45','2027-02-05T11:00'),done:true},
],'2027-02-01','Asia/Tokyo');
const projectsByDay=calendarTracks(projected,[{id:'a',name:'项目'},{id:'b',name:'项目'}],'2027-02-05','open');
const added=calendarPreview(projectsByDay[1],{id:'new',start:660,minutes:30},projected[4]);
assert.deepEqual([...added.conflicts].sort(),['A','B','new']);
assert.equal(added.byId.get('new')?.stack,1,'another project warns but leaves this row free');
// Preview drives the badge, the rows and the selected bar until save or cancel.
assert.equal(calendarConflicts([personal]).count,2);
assert.equal(calendarConflicts([personal],projectedBar).count,3);
assert.equal(calendarConflicts([personal],separated).count,0);
assert.equal(calendarActivity(personal,830,separated).busyUntil,undefined);
assert.equal(calendarActivity(personal,830,separated).next,855);
assert.equal(calendarActivity(personal,830).busyUntil,855,'cancel uses saved times');
assert.equal(calendarConflicts(projectsByDay,added).count,3,'include the unsaved block once');
assert.equal(calendarActivity(projectsByDay[1],undefined,added).count,2);
assert.equal(calendarActivity(projectsByDay[2],undefined,added).count,1);
const noOverlap=calendarPreview(projectsByDay[1],{id:'A',start:675,minutes:60},projected[4]);
assert.equal(calendarConflicts(projectsByDay,noOverlap).count,0,'moving a project block clears both tracks');
assert.equal(calendarActivity(projectsByDay[1],635,noOverlap).next,675);
assert.equal(calendarActivity(projectsByDay[1],680,noOverlap).busyUntil,735);
assert.equal(calendarActivity(projectsByDay[2],635,noOverlap).busyUntil,675);
const callback=calendarPreview(projectsByDay[0],{id:'call',start:649,minutes:15},projected[4]);
assert.equal(calendarConflicts(projectsByDay,callback).count,3);
assert.deepEqual(calendarActivity(projectsByDay[0],650,callback),{count:1,busyUntil:664,next:undefined});
const onlyDone=calendarTracks(projected,[],'2027-02-05','done');
const newTime=calendarPreview(onlyDone[0],{id:'new',start:600,minutes:15},projected[4]);
assert.equal(calendarConflicts(onlyDone,newTime).count,2,'respect hidden open entries while choosing a new time');
assert.deepEqual(projectsByDay.map(r=>r.blocks.map(b=>[b.entry.key,b.stack,b.conflict])),[[],[['A',1,true]],[['B',1,true]]]);
assert.equal(calendarTracks(projected,[],undefined,'done')[4].blocks[0].entry.key,'C');
assert.equal(calendarTracks(week,[],'2027-02-06')[0].allDay[0].key,'todo');
assert.deepEqual(week[4].blocks.filter(b=>b.conflict).map(b=>b.entry.key),['A','B']);
assert.equal(week[4].lanes,3);
const late=scheduleWeek([slot('night','2027-02-05T23:59'),slot('quarter','2027-02-05T23:40','2027-02-05T23:55')],'2027-02-01','Asia/Tokyo')[4];
assert.equal(late.lanes,2);
assert.equal(late.blocks[1].start,1439);
assert.equal(late.blocks[1].left+late.blocks[1].width,1440);
assert.equal(late.blocks[1].label,'23:59');
assert.equal(late.blocks[0].width,60);
assert.ok(late.blocks.every(b=>!b.conflict));
assert.equal(week[4].blocks.at(-1)!.end,1440);
assert.equal(week[5].blocks[0].end,15);
assert.equal(week[5].allDay.length,1);
assert.equal(week[4].blocks.some(b=>b.entry.key==='E'),false);
const dst=scheduleWeek([{...slot('late','2027-11-07T14:30'),reservedMinutes:20},
  {...slot('later','2027-11-07T15:30'),reservedMinutes:20}],'2027-11-01','America/New_York');
assert.equal(dst[6].lanes,2);
assert.ok(dst[6].blocks.every(b=>!b.conflict));

const stamp=(n:number)=>'2027-02-'+String(n).padStart(2,'0');
const fields=(a:number,b:number)=>({start:stamp(a),end:stamp(b)});
function project(){
  const t=(taskId:string,...dependencies:string[])=>({taskId,key:taskId,title:taskId,dependencies,status:'ready',version:1});
  const tasks=Object.fromEntries(['a','b','c','d','free'].map(id=>[id,{id}]));
  return {project:{},tasks,sessions:{},projectPlanning:{tasks:{
    a:fields(1,2),b:fields(3,5),c:fields(4,5),d:fields(6,7),free:fields(15,16)}},
    collaboration:{tasks:{a:t('a'),b:t('b','a'),c:t('c','a'),d:t('d','b','c'),free:t('free','d')}}} as unknown as Snapshot;
}
const impact=(s:Snapshot)=>planningImpact(s,'a',undefined,fields(1,4));
const snapshot=project();
const preview=impact(snapshot);
assert.deepEqual(preview.moves.map(m=>[m.taskId,m.start,m.end]),
  [['b',stamp(5),stamp(7)],['c',stamp(5),stamp(6)],['d',stamp(8),stamp(9)]]);
assert.equal(snapshot.projectPlanning!.tasks.b.start,stamp(3));
snapshot.collaboration!.tasks.c.version++;
assert.notEqual(impact(snapshot).stamp,preview.stamp);
snapshot.projectPlanning!.tasks.b.milestone=true;
assert.ok(impact(snapshot).warnings.some(t=>t.includes('里程碑')));
snapshot.collaboration!.tasks.c.status='done';
assert.equal(impact(snapshot).moves.length,0);
snapshot.collaboration!.tasks.a.dependencies=['d'];
assert.match(impact(snapshot).warnings.join(' '),/循环/);
const barrier=project();
barrier.project.deadline=stamp(7);
assert.ok(impact(barrier).warnings.some(t=>t.includes('截止')));
assert.equal(impact(barrier).moves.length,2);
assert.equal(planningImpact(project(),'a',undefined,fields(1,1)).moves.length,0);
const linked=project();
const tasks=linked.collaboration!.tasks;
tasks.b.dependencies=[];
linked.projectPlanning!.scheduleAfter={b:'a'};
checkScheduleLink(linked,'b','a');
assert.deepEqual(planningParents(linked,tasks.b),['a']);
assert.deepEqual(tasks.b.dependencies,[]);
assert.deepEqual(impact(linked).moves.map(m=>[m.taskId,m.start]),[['b',stamp(5)],['c',stamp(5)],['d',stamp(8)]]);
assert.throws(()=>checkScheduleLink(linked,'a','b'),/循环/);
assert.throws(()=>checkScheduleLink(linked,'a','d'),/循环/);
assert.throws(()=>checkScheduleLink(linked,'a','a'),/循环/);
assert.throws(()=>checkScheduleLink(linked,'b','__proto__'),/前置任务/);
assert.throws(()=>checkScheduleLink(linked,'b','unknown'),/前置任务/);
assert.ok(planningImpact(linked,'b',undefined,fields(2,5)).warnings.length>0);
assert.equal(planningImpact(linked,'b',undefined,fields(2,5),null).warnings.length,0);
linked.projectPlanning!.tasks.b=fields(2,3);
assert.equal(impact(linked).moves[0].start,stamp(5));
const scheduled=project();
scheduled.tasks.b.schedulePlanId='log';
scheduled.plans=[{id:'log',timing:'immediate',minutes:0} as Snapshot['plans'][number]];
assert.ok(impact(scheduled).moves.some(m=>m.key==='b'));
scheduled.plans[0].reservedMinutes=15;
assert.ok(!impact(scheduled).moves.some(m=>m.key==='b'));
delete scheduled.plans[0].reservedMinutes;
scheduled.plans[0].reminder={at:'2027-02-05T15:59:00.000Z',source:'deadline'};
assert.equal(impact(scheduled).moves.find(m=>m.key==='b')?.calendar,true);
scheduled.plans[0].reminder.source='manual';
assert.ok(!impact(scheduled).moves.some(m=>m.key==='b'));
scheduled.plans[0].reminder.source='note';
assert.ok(!impact(scheduled).moves.some(m=>m.key==='b'));
delete scheduled.plans[0].reminder;
scheduled.plans[0].timing='scheduled';
assert.ok(!impact(scheduled).moves.some(m=>m.key==='b'));
scheduled.tasks.b.manualClosure={at:'2026-12-12T00:00:00Z',manual:'discard'};
assert.throws(()=>checkScheduleLink(scheduled,'c','b'),/不可用/);
scheduled.collaboration!.tasks.b.status='cancelled';
scheduled.tasks.b.manualClosure={at:'2026-12-12T00:00:00Z',manual:'complete'};
checkScheduleLink(scheduled,'c','b');
assert.throws(()=>checkScheduleLink(scheduled,'a','b'),/循环/);
delete scheduled.tasks.b.manualClosure;
assert.throws(()=>checkScheduleLink(scheduled,'c','b'),/不可用/);
delete linked.projectPlanning!.scheduleAfter;
assert.ok(!impact(linked).moves.some(m=>m.taskId==='b'));
const report={id:'budget',detail:'40 笔'} as ReportFact;
const fact={...report,id:'research'},next={...report,id:'extra'};
const difference=reportChanges(['budget','research','missing'],[factStamp(report),factStamp(fact),'old'],
  [{...report,detail:'48 笔'},next],[fact]);
assert.deepEqual([difference.changed.map(e=>e.id),difference.removed,difference.added.map(e=>e.id)],[['budget'],1,['extra']]);
assert.equal(reportChanges(['research'],undefined,[fact]).total,0);
const before='## 样本\n统计 40 笔\n## 结论\n40 笔的样本\n## 另一节\n140 笔';
const note={title:'研究',body:before.replace('40','48'),history:[],studio:{generated:{body:before}}} as unknown as KnowledgeNote;
const advice=documentImpact(note);
assert.match(impactContext(note,advice),/「结论」/);
assert.deepEqual(advice.related.map(r=>r.section),['结论']);
assert.deepEqual(advice.related[0].matches,['40笔']);
console.log('Calendar intervals, project dependencies, research and report review passed');
