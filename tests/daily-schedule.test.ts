import assert from 'node:assert/strict';
import { LocalWorkdeckDataSource } from '../src/data/repository';
import { scheduleEntries } from '../src/data/agendaSchedule';
import { dailySchedule, pendingScheduleTasks, scheduleCapacity } from '../src/data/dailySchedule';
import { createEmptySnapshot } from '../src/data/projectStorage';
import { scheduleDayView, initialScheduleDate, scheduleClock, latestExecutionDay, scheduleDayStatus, scheduleDuration } from '../src/data/scheduleHistory';
import { planRanges, plannedRange, instant, dateInZone } from '../src/data/timeline';
import type { Snapshot } from '../src/data/types';
const memory=new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:(key:string)=>memory.get(key)??null,setItem:(key:string,value:string)=>memory.set(key,value)}});
(async()=>{
  const source=new LocalWorkdeckDataSource();
  const a=(await source.createProject({name:'旅行'})).projectId!;
  const note=await source.addBlock('text','随手笔记');
  const old=await source.addBlock('task','旧任务'); const fresh=await source.addBlock('task','新任务');
  let snap=await source.load(); assert.deepEqual(snap.journal.blocks.slice(0,2).map(b=>b.id),[fresh,old]);
  assert.deepEqual(pendingScheduleTasks([snap],snap.date).map(row=>row.task.title),['新任务','旧任务'],'new todo appears immediately, newest first');
  assert.equal(snap.plans.length,0,'a todo without a time never fabricates a plan');
  assert.equal(dailySchedule([snap],snap.date).planned,0);
  assert.equal(dailySchedule([snap],snap.date).actual,0);
  const idea=await source.createIdea('新的想法'); snap=await source.load();
  assert.equal((snap.journal.blocks[0] as {taskId:string}).taskId,idea.taskId);
  await source.convertTextToTask(note);snap=await source.load();assert.equal(snap.journal.blocks[0].id,note,'converted task moves to the top');
  const taskId=(snap.journal.blocks.find(b=>b.id===fresh) as {taskId:string}).taskId;
  const b=(await source.createProject({name:'工作'})).projectId!;
  await source.addBlock('task','写报告');
  await source.addPlan({taskId,title:'新任务',date:'2026-11-16',start:'23:30',minutes:90,kind:'flexible'},a);
  assert.equal((await source.load()).project.id,b,'cross-project scheduling does not switch the current project');
  assert.equal((await source.load()).plans.length,0);
  let projects=await source.listProjects(); let plan=projects.find(s=>s.project.id===a)!.plans[0];
  assert.equal(dailySchedule(projects,'2026-11-16').planned,30,'cross-midnight planned interval clips to its local day');
  assert.equal(dailySchedule(projects,'2026-11-17').planned,60);
  assert.equal(dailySchedule(projects,'2026-11-18').rows.length,0,'next day does not repeat old plans');
  await source.addPlan({taskId,title:'新任务',date:'2026-11-16',start:'21:00',minutes:60,kind:'fixed'},a);
  projects=await source.listProjects(); assert.equal(projects.find(s=>s.project.id===a)!.plans.length,1,'edit keeps identity');
  assert.equal(projects.find(s=>s.project.id===a)!.plans[0].id,plan.id);
  await source.addPlan({taskId,title:'新任务',date:'2026-11-17',start:'10:00',minutes:30,kind:'flexible'},a);
  assert.equal((await source.listProjects()).find(s=>s.project.id===a)!.plans.length,2,'same task supports multiple days');
  await assert.rejects(source.addPlan({taskId,title:'invalid',date:'2026-02-30',start:'10:00',minutes:30,kind:'fixed'},a));
  {
    const original=(await source.listProjects()).find(project=>project.project.id===a)!;
    source.mutateRuntimeProject(a,draft=>{draft.project.timeZone='America/Los_Angeles';});
    const slot={taskId,title:'跳时日',date:'2027-03-14',start:'02:30',minutes:30,kind:'fixed' as const};
    await assert.rejects(source.addPlan(slot,a),/该本地时间不存在/);
    const current=(await source.listProjects()).find(project=>project.project.id===a)!;
    assert.deepEqual(current.plans,original.plans,'a nonexistent local time cannot change existing bookings');
    const legacy={...current,plans:[{...slot,id:'old-gap',actual:[]}, {...slot,id:'valid',start:'03:30',actual:[]}]};
    assert.deepEqual(dailySchedule([legacy],slot.date).rows.map(row=>row.plan.id),['valid']);
    assert.equal(pendingScheduleTasks([legacy],slot.date).some(row=>row.task.id===taskId),false);
    source.mutateRuntimeProject(a,draft=>{draft.project.timeZone=original.project.timeZone;});
  }

  await source.addPlanProgress(plan.id,'p1','草稿已确认',a);
  await source.addPlanProgress(plan.id,'p1','草稿已确认',a);
  await source.addPlanProgress(plan.id,'p2','等待终稿',a);
  assert.deepEqual((await source.listProjects()).find(s=>s.project.id===a)!.plans[0].progress?.map(row=>row.text),['草稿已确认','等待终稿']);
  assert.equal((await source.load()).project.id,b,'progress in another project must not switch the current project');
  await assert.rejects(source.addPlanProgress(plan.id,'p3','      ',a));
  await source.setPlanTimer(plan.id,true,a);
  let running=(await source.listProjects()).find(s=>s.project.id===a)!;
  assert(running.plans[0].manualStartedAt);
  assert.equal(new LocalWorkdeckDataSource().mode,'local');
  await source.setPlanTimer(plan.id,false,a);
  running=(await source.listProjects()).find(s=>s.project.id===a)!;
  assert.equal(running.plans[0].manualStartedAt,undefined);assert.equal(running.plans[0].manualActual!.length,1);
  {
    const zone = running.project.timeZone;
    assert.ok(zone, 'new projects record the local time zone');
    const parent = running.plans.find(p=>p.id===plan.id)!;
    // Imported child records stay readable and follow the original when it is explicitly removed.
    source.mutateRuntimeProject(a, draft => {
      draft.plans.push({id:'archived-child', title:'历史记录', follows:{parentId:plan.id,progressId:'p2'},
        date:'2026-11-18',start:'11:00',minutes:15,kind:'flexible',actual:[]});
    });
    const finalDue = instant('18:00',dateInZone(Date.now()+7*86400_000,zone),zone);
    await source.addPlanProgress(plan.id,'changed','改到下周下班前',a,{dueAt:finalDue,expectedAt:Date.parse(instant(parent.start,parent.date!,zone))});
    const moved = (await source.listProjects()).find(s=>s.project.id===a)!.plans.find(p=>p.id===plan.id)!;
    assert.equal(Date.parse(instant(moved.start,moved.date!,zone))+moved.minutes*60_000,Date.parse(finalDue));
    const timeFix = {correctsProgressId:'changed', expectedAt:Date.parse(instant(moved.start,moved.date!,zone)),dueAt:new Date(Date.parse(finalDue)+60*60_000).toISOString()};
    await source.addPlanProgress(plan.id,'corrected','更正截止时间',a,timeFix);
    await source.addPlanProgress(plan.id,'corrected','更正截止时间',a,timeFix);
    const correctedPlan = (await new LocalWorkdeckDataSource().listProjects()).find(s=>s.project.id===a)!.plans.find(p=>p.id===plan.id)!;
    assert.equal(correctedPlan.minutes, moved.minutes);
    assert.equal(Date.parse(instant(correctedPlan.start,correctedPlan.date!,zone))+correctedPlan.minutes*60_000,Date.parse(timeFix.dueAt));
    assert.deepEqual(correctedPlan.progress!.slice(-2).map(row=>[row.id,row.scheduledFor]),[['changed',finalDue],['corrected',timeFix.dueAt]]);
    await assert.rejects(source.addPlanProgress(plan.id,'stale-correction','旧更正',a,timeFix), /新进展/);
    await source.completePlanFollowup(plan.id,true,a,'清单已交给同事',{id:'last',text:'已收齐'});
    const closed=(await source.listProjects()).find(s=>s.project.id===a)!;
    assert.equal(closed.plans.find(p=>p.id===plan.id)?.outcomeText,'清单已交给同事');
    assert(closed.plans.find(p=>p.id===plan.id)?.completedAt);
    await assert.rejects(source.completePlanFollowup(plan.id,true,a,'并发覆盖'),/其他窗口完成/);
    assert(!closed.tasks[taskId].completion,'logging a calendar result must not accept the entire project task');
  }
  await source.removePlan(plan.id,a);
  running=(await source.listProjects()).find(s=>s.project.id===a)!;
  assert(running.plans.filter(p=>p.follows).every(p=>p.cancelled));
  assert(running.tasks[taskId]);assert(running.plans[0].cancelled);assert.equal(running.plans[0].manualActual!.length,1,'cancelling preserves actual history');
  const merged=createEmptySnapshot({id:'one',name:'项目',timeZone:'Asia/Shanghai'});
  merged.date='2026-11-16';merged.tasks.t={id:'t',title:'任务',sessionIds:[],completion:null,manualLock:false,createdAt:'2026-11-16'};
  const p={id:'p',date:merged.date,title:'任务',taskId:'t',start:'10:00',minutes:60,kind:'fixed' as const,actual:[],manualActual:[[instant('10:00',merged.date),instant('10:30',merged.date)]] as [string,string][]};merged.plans=[p];
  merged.timeline={asOf:instant('11:00',merged.date),cursors:{},intervals:[{id:'i',executionId:'s',sessionId:'s',agentId:'a',taskId:'t',start:instant('10:15',merged.date),end:instant('11:00',merged.date),provenance:'event'}]};
  assert.equal(planRanges(p,merged).length,1);assert.equal(dailySchedule([merged],'2026-11-16').actual,60,'manual and Agent actuals use interval union');
  const duplicate:Snapshot={...structuredClone(merged),project:{id:'two',name:'项目2',timeZone:'Asia/Shanghai'}};
  assert.equal(dailySchedule([merged,duplicate],'2026-11-16').actual,60,'parallel projects do not double-count wall time');
  assert.equal(dailySchedule([merged,duplicate],'2026-11-16').rows.length,2,'rows retain project identity even if task IDs collide');
  assert(plannedRange(p,merged));
  const capacityProject=createEmptySnapshot({id:'capacity-a',name:'安排A',timeZone:'Asia/Shanghai'});capacityProject.date='2026-11-16';
  const setup=(id:string,start:string,minutes:number,kind:'fixed'|'flexible')=>{capacityProject.tasks[id]={id,title:id,sessionIds:[],completion:null,manualLock:false,createdAt:capacityProject.date};capacityProject.plans.push({id,taskId:id,title:id,date:capacityProject.date,start,minutes,kind,actual:[]});};
  setup('fixed','10:00',60,'fixed');setup('first','09:00',45,'flexible');setup('second','09:15',60,'flexible');
  const cap=scheduleCapacity([capacityProject],capacityProject.date,{start:'09:00',end:'13:00',now:Date.parse(instant('09:30',capacityProject.date))});
  assert.equal(cap.available,150);assert.equal(cap.demand,105);assert.equal(cap.conflicts.length,2);
  assert.deepEqual(cap.moves.map(m=>[m.planId,m.to]),[['first','11:00'],['second','11:45']],'whole flexible tasks skip fixed reservations; advancing now never changes fixed plans');
  assert.equal(capacityProject.plans[1].start,'09:00','preview is pure');
  const over=scheduleCapacity([capacityProject],capacityProject.date,{start:'09:00',end:'11:00',now:Date.parse(instant('09:30',capacityProject.date))});
  assert.equal(over.overload,75);assert.equal(over.unplaced.length,2);assert.equal(over.moves.length,0,'an unplaceable preview never partially changes plans');
  capacityProject.plans[1].manualActual=[[instant('09:00',capacityProject.date),instant('09:15',capacityProject.date)]];
  assert(scheduleCapacity([capacityProject],capacityProject.date,{start:'09:00',end:'13:00',now:0}).locked.some(r=>r.plan.id==='first'),'actual work locks an arrangement');
  const dst=createEmptySnapshot({id:'dst',name:'DST',timeZone:'America/New_York'});dst.date='2026-11-01';
  assert.equal(scheduleCapacity([dst],dst.date,{start:'00:00',end:'04:00',timeZone:'America/New_York',now:0}).available,300,'DST capacity counts real elapsed minutes');
  assert.throws(()=>scheduleCapacity([dst],dst.date,{start:'12:00',end:'11:00',now:0}));
  const midnight=scheduleCapacity([capacityProject],capacityProject.date,{start:'09:00',end:'24:00',now:Date.parse(instant('23:59',capacityProject.date))});
  assert.equal(midnight.available,1);assert.equal(midnight.moves.length,0);assert(midnight.unplaced.length>0,'late-night reflow never wraps tasks into the next date');
  const past=scheduleCapacity([capacityProject],'2026-11-16',{start:'09:00',end:'18:00',now:Date.parse('2026-11-17T00:00:00Z')});
  assert.equal(past.available,0);assert(past.expired);assert.equal(past.moves.length,0);
  const carry=structuredClone(capacityProject);carry.plans=[{...carry.plans[0],id:'carry',date:'2026-11-15',start:'23:30',minutes:90,kind:'flexible'}];
  const carryDay=scheduleCapacity([carry],capacityProject.date,{start:'00:00',end:'04:00',now:0});
  assert.equal(carryDay.moves.length,0);assert.equal(carryDay.locked.length,1,'a previous day carryover never rewrites the original plan date or start');
  setup('fixed-overlap','10:30',60,'fixed');
  const overlap=scheduleCapacity([capacityProject],capacityProject.date,{start:'09:00',end:'14:00',now:0});
  assert(overlap.conflicts.some(c=>c.a.plan.kind==='fixed'&&c.b.plan.kind==='fixed'));assert(!overlap.moves.some(m=>m.planId.startsWith('fixed')),'conflicting fixed arrangements are never moved');
  const projectsBefore=await source.listProjects();
  const movable=projectsBefore.find(s=>s.project.id===a)!.plans.find(p=>p.date==='2026-11-17')!;
  const move={projectId:a,planId:movable.id,date:'2026-11-17',from:movable.start,to:'11:00',minutes:movable.minutes};
  await assert.rejects(source.applyPlanMoves([move,{...move,projectId:b,planId:'missing'}]));
  assert.equal((await source.listProjects()).find(s=>s.project.id===a)!.plans.find(p=>p.id===movable.id)!.start,movable.start,'cross-project batch is atomic if any plan changed');
  await source.applyPlanMoves([move]);
  assert.equal((await new LocalWorkdeckDataSource().listProjects()).find(s=>s.project.id===a)!.plans.find(p=>p.id===movable.id)!.start,'11:00','reflow persists');
  await assert.rejects(source.applyPlanMoves([move]),/修改/,'stale preview cannot overwrite newer plan');
  assert.deepEqual((await source.listProjects()).map(s=>s.sessions),projectsBefore.map(s=>s.sessions),'reflow does not start or change execution');
  // The pending queue is a projection of real tasks, never another task/plan store.
  const pendingDate='2099-11-16';
  await source.switchProject(a);
  const block=await source.addBlock('task','队列闭环 45m');
  snap=await source.load();const pendingId=(snap.journal.blocks.find(v=>v.id===block) as {taskId:string}).taskId;
  const queued=()=>source.listProjects().then(projects=>pendingScheduleTasks(projects,pendingDate));
  let queue=await queued();assert.equal(queue[0].task.id,pendingId);assert.equal(queue[0].task.estimate,45);assert.equal(queue[0].project.id,a);
  const beforeQueue=JSON.stringify(await source.listProjects());pendingScheduleTasks(await source.listProjects(),pendingDate);assert.equal(JSON.stringify(await source.listProjects()),beforeQueue,'queue read is pure');
  await source.addPlan({taskId:pendingId,title:'队列闭环',date:pendingDate,start:'09:00',minutes:45,kind:'flexible'},a);
  assert(!(await queued()).some(row=>row.task.id===pendingId),'explicit arrangement removes task from pending queue');
  const original=(await source.listProjects()).find(v=>v.project.id===a)!.plans.find(p=>p.taskId===pendingId)!;
  await source.updateTaskTitle(pendingId,'已更新的安排标题');
  assert.equal(dailySchedule(await source.listProjects(),pendingDate).rows.find(row=>row.plan.taskId===pendingId)!.title,'已更新的安排标题','rename is immediately reflected in schedule');
  await source.addPlan({taskId:pendingId,title:'队列闭环',date:pendingDate,start:'11:00',minutes:60,kind:'fixed'},a);
  assert.equal(dailySchedule(await source.listProjects(),pendingDate).rows.find(row=>row.plan.taskId===pendingId)!.plan.id,original.id);
  await source.removePlan(original.id,a);assert((await queued()).some(row=>row.task.id===pendingId),'cancel returns unfinished task to pending');
  const child=(await source.addManualSubtask(pendingId,pendingId,'安排一部分')).itemId!;
  await source.addPlan({taskId:pendingId,workItemId:child,title:'安排一部分',date:pendingDate,start:'12:00',minutes:20,kind:'flexible'},a);
  assert((await queued()).find(row=>row.task.id===pendingId)!.partiallyScheduled,'child-only arrangement does not hide the unfinished root');
  await source.addPlan({taskId:pendingId,title:'队列闭环',date:'2099-11-17',start:'10:00',minutes:30,kind:'flexible'},a);
  assert(!(await queued()).some(row=>row.task.id===pendingId),'future root arrangement is already scheduled');
  const duplicateSource=(await source.listProjects()).find(v=>v.project.id===a)!;
  assert.equal(pendingScheduleTasks([duplicateSource,duplicateSource],pendingDate).length,pendingScheduleTasks([duplicateSource],pendingDate).length,'duplicate project snapshots never duplicate pending tasks');
  await source.addBlock('task','完成后移除');snap=await source.load();const completed=(snap.journal.blocks[0] as {taskId:string}).taskId;
  assert((await source.saveTaskOutput({taskId:completed,title:'待验收成果',body:'已整理交付内容，等待人工确认'})).ok);
  assert((await queued()).some(row=>row.task.id===completed),'candidate delivery stays pending until user acceptance');
  async function acceptSubmitted(id: string) {
    const project=await source.load(), row=project.collaboration!.tasks[id];
    const spec=project.collaboration!.specs.find(s=>s.key===id && s.revision===row.specRevision)!;
    assert.equal(row.status,'in_review');
    assert((await source.collaborate({projectId:a, taskId:id, expectedVersion:row.version, idempotencyKey:'schedule-accept:'+id, type:'review',payload:{submissionId:row.latestSubmissionId,verdict:'accepted',checks:spec.criteria.map(()=>true),note:'逐项核对日程夹具交付'}})).ok);
  }
  await assert.rejects(source.completeTask(completed),/逐项验收/);
  await acceptSubmitted(completed);assert(!(await queued()).some(row=>row.task.id===completed));
  const deletedBlock=await source.addBlock('task','删除后移除');snap=await source.load();const deleted=(snap.journal.blocks[0] as {taskId:string}).taskId;
  await source.deleteBlock(deletedBlock);assert(!(await queued()).some(row=>row.task.id===deleted),'unlisted task is absent from queue');
  const rebuilt=await new LocalWorkdeckDataSource().listProjects();assert.deepEqual(pendingScheduleTasks(rebuilt,pendingDate).map(row=>row.key),(await queued()).map(row=>row.key),'queue survives a reload without another persisted store');
  const timerBlock=await source.addBlock('task','实际计时闭环');snap=await source.load();const timerTask=(snap.journal.blocks.find(v=>v.id===timerBlock) as {taskId:string}).taskId;
  await source.addPlan({taskId:timerTask,title:'实际计时闭环',date:snap.date,start:'09:00',minutes:30,kind:'flexible'},a);
  snap=await source.load();const timerPlan=snap.plans.find(p=>p.taskId===timerTask)!;
  assert.equal(timerPlan.manualStartedAt,undefined,'planning alone never starts actual time');
  await source.setPlanTimer(timerPlan.id,true,a);assert((await source.load()).plans.find(p=>p.id===timerPlan.id)!.manualStartedAt);
  assert((await source.saveTaskOutput({taskId:timerTask,title:'计时任务交付',body:'人工交付证据已整理'})).ok);
  assert((await source.load()).plans.find(p=>p.id===timerPlan.id)!.manualStartedAt,'submission alone does not stop the manual acceptance interval');
  await acceptSubmitted(timerTask);snap=await source.load();const stopped=snap.plans.find(p=>p.id===timerPlan.id)!;
  assert.equal(stopped.manualStartedAt,undefined,'completing linked task closes active manual timer');assert.equal(stopped.manualActual?.length,1,'actual interval is retained');
  assert.equal(dailySchedule([snap],snap.date).rows.find(row=>row.plan.id===timerPlan.id)!.finished,true,'daily schedule reflects task completion');
  const colliding=structuredClone(duplicateSource);colliding.project={...colliding.project,id:'other-id',name:'另一个项目'};
  const firstQueue=pendingScheduleTasks([duplicateSource],pendingDate);
  assert.equal(pendingScheduleTasks([duplicateSource,colliding],pendingDate).length,firstQueue.length*2,'task IDs may repeat across projects without collision');
  // The same ledger powers history, unplanned rows and zero-state explanations.
  const history=createEmptySnapshot({id:'history',name:'跨午夜测试',timeZone:'Asia/Shanghai'});
  history.date='2026-11-16';history.now='23:59';
  history.timeline={asOf:'2026-11-16T16:02:00Z',cursors:{},intervals:[
    {id:'night',executionId:'session:night',sessionId:'night',agentId:'codex',taskId:'night-task',start:'2026-11-16T15:58:00Z',end:'2026-11-16T16:00:00Z',provenance:'event'},
    {id:'resume',executionId:'session:night',sessionId:'night',agentId:'codex',taskId:'night-task',start:'2026-11-16T16:01:00Z',end:'2026-11-16T16:02:00Z',provenance:'event'}
  ]};
  const savedHistory=JSON.stringify(history), beforeMidnight=Date.parse('2026-11-16T15:59:00Z'), afterMidnight=Date.parse('2026-11-16T17:02:00Z');
  assert.equal(scheduleDayView(history,null,beforeMidnight).date,'2026-11-16');
  const currentView=scheduleDayView(history,null,afterMidnight);
  assert.equal(currentView.date,'2026-11-17','today follows real clock across midnight without a repository write');
  assert.equal(scheduleClock(currentView,afterMidnight).label,'01:02');
  assert.equal(scheduleClock(currentView,afterMidnight).position,62,'hand and center use wall time, not last source event');
  const reopenedSelection=initialScheduleDate(history,'2026-11-16',afterMidnight);
  assert.equal(reopenedSelection,'2026-11-16','a closed sheet with a yesterday clock must preserve explicit history when opened after midnight');
  assert.equal(scheduleDayView(history,reopenedSelection,afterMidnight+15000).date,'2026-11-16','clock refresh after opening cannot override the selected historical date');
  assert.equal(initialScheduleDate(history,'2026-11-17',afterMidnight),null,'opening today intentionally follows the current day');
  assert.equal(initialScheduleDate(history,undefined,afterMidnight),null,'opening without a requested date follows today');
  const yesterday=scheduleDayView(history,'2026-11-16',afterMidnight);
  assert.equal(scheduleClock(yesterday,afterMidnight).position,null,'history has no misleading current-time hand');
  assert.equal(scheduleClock(yesterday,afterMidnight).label,'11/16');
  assert.equal(dailySchedule([history],'2026-11-16').actual,2);
  const realDay=dailySchedule([history],'2026-11-17');
  assert.equal(realDay.planned,0);assert.equal(realDay.actual,1);
  assert.equal(realDay.rows.length,0);assert.equal(realDay.unplanned.length,1,'unscheduled Agent work has a real row, not only a total');
  assert.equal(realDay.projectCount,1);assert.equal(realDay.unplanned[0].actualMinutes,1);
  assert.equal(dailySchedule([history,history],'2026-11-17').unplanned.length,1,'same project cannot duplicate execution rows');
  assert.equal(scheduleDayStatus(scheduleDayView(history,null,afterMidnight+3600000),afterMidnight+3600000).actual,1,'paused execution does not grow with UI clock');
  assert.equal(latestExecutionDay(history),'2026-11-17');
  assert.equal(latestExecutionDay({...history,timeline:{...history.timeline,intervals:history.timeline.intervals.slice(0,1)}}),'2026-11-16','exclusive midnight end belongs to yesterday');
  const emptyView=scheduleDayView(history,'2026-11-18',afterMidnight);
  assert.match(scheduleDayStatus(emptyView,afterMidnight).message,/这一天尚无执行记录/);
  assert.equal(scheduleDuration(.1),'<1m','a short real execution is not displayed as zero');
  assert.equal(JSON.stringify(history),savedHistory,'view ticks and day navigation cannot mutate ledger facts');
  const linked=structuredClone(history);linked.plans=[{id:'actual-plan',taskId:'night-task',title:'已排期',date:'2026-11-17',start:'00:30',minutes:30,kind:'fixed',actual:[]}];
  assert.equal(dailySchedule([linked],'2026-11-17').unplanned.length,0,'planned execution is not repeated as unplanned');
  assert.equal(dailySchedule([linked],'2026-11-16').unplanned.length,1,'tomorrow’s plan cannot hide yesterday’s unplanned execution');
  await source.addPlan({title:'日程编辑测试',taskId, date:'2027-02-06',start:'15:20',minutes:40,kind:'fixed'},a);
  const project = (await source.listProjects()).find(item=>item.project.id===a)!;
  const editedPlan = project.plans.find(item=>item.title==='日程编辑测试')!;
  const entry = scheduleEntries([], [project]).find(item=>'planId' in item && item.planId===editedPlan.id)!;
  const agendaEdit = {expectedTitle:entry.title,expectedAt:entry.at,title:'日程新标题',
    at:Date.parse(instant('10:25','2027-02-07',project.project.timeZone)),dayEnd:false,timeChanged:true};
  await source.editAgendaPlan(editedPlan.id,agendaEdit,a);
  await assert.rejects(source.editAgendaPlan(editedPlan.id,agendaEdit,a),/刚有变更/);
  const reopened = (await new LocalWorkdeckDataSource().listProjects()).find(item=>item.project.id===a)!;
  const scheduled = scheduleEntries([], [reopened]).find(item=>'planId' in item && item.planId===editedPlan.id)!;
  assert.deepEqual([scheduled.title,scheduled.at,scheduled.end! - scheduled.at],[agendaEdit.title,agendaEdit.at,40*60000]);
  assert.equal(reopened.tasks[taskId].title,project.tasks[taskId].title);
  console.log('daily schedule: immediate pending queue, explicit arrangement/cancellation, cross-project newest-first, partial children, completion/deletion/reload, date edits, timer persistence and interval union passed');
})().catch(error=>{console.error(error);process.exitCode=1;});

// A root project's schedule reconstructs its progress from the task's own receipts on reload.
import { agentScheduleProgress, mergeScheduleProgress } from '../src/data/agentScheduleProgress';
import type { CollaborationState } from '../src/data/collaboration';
const receipts = agentScheduleProgress({
  checkpoints:[{key:'root',id:'step',at:'2026-05-20T09:15Z',completed:['核对清单'],note:'核对清单'},
    {key:'other',id:'other',at:'2026-05-20T09:16Z',completed:[],note:'只有另一个任务能看到'}],
  artifacts:[{key:'root',id:'doc',title:'核对清单'}],
  submissions:[{key:'root',id:'submitted',at:'2026-05-20T09:20Z',artifactId:'doc'}],
  reviews:[{key:'root',id:'review',submissionId:'submitted',at:'2026-05-20T09:25Z',verdict:'needs_changes',note:'补上最后一项'}],
} as unknown as CollaborationState);
const manual = [{id:'mine',at:'2026-05-20T09:17Z',text:'我已联系负责人'}];
const log = mergeScheduleProgress(manual,receipts.get('root'))!;
assert.deepEqual(log.map(row=>row.text), ['核对清单','我已联系负责人','已提交《核对清单》','退回修改 · 补上最后一项']);
assert.equal(manual.length,1,'projection must never copy AI events back into the user log');
