import assert from 'node:assert/strict';
import {blankNote} from '../src/components/knowledge/noteDraft';
import {readKnowledge} from '../src/data/knowledgeStore';
import {LocalWorkdeckDataSource} from '../src/data/repository';
import {studioRoute,studioIntent} from '../src/data/studioIntents';
import {homeAction} from '../src/data/studioCapture';
import {scheduleEntries} from '../src/data/agendaSchedule';
import {workBrief,suggestedScope,requestedEdition,suggestsWork} from '../src/data/workBrief';
import {localCommand} from '../src/data/chat/commands';
import {prepareArrangement,syncArrangement,dispatchArrangement} from '../src/data/workArrangement';
import {intakeTasks,checkBatch} from '../src/data/workIntake';
import {writingDirectory,arrangedTasks,writingProgress,assignmentStamp,assignmentChanges,workPreparation} from '../src/data/projections/workWriting';
import {requestWork} from '../src/data/workRequest';
import {projectNoteReceipts,receiptSelection} from '../src/data/noteReceipts';
import {taskDeadline,taskCalendarSlot} from '../src/data/agentScheduleTime';
import {savedProjectDiscussion} from '../src/data/projectBriefAgentInput';
import {noteChatActivity} from '../src/data/projections/chatTasks';
import {noteWorkGroups} from '../src/data/projections/noteWork';
import {progressByTask,progressSummary} from '../src/data/projections/projectProgress';
import {dateInZone,timeInZone,instant} from '../src/data/timeline';

const storage=new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{value:{
  getItem:(k:string)=>storage.get(k)??null,setItem:(k:string,v:string)=>storage.set(k,v),removeItem:(k:string)=>storage.delete(k)
}});
Object.defineProperty(globalThis,'window',{value:new EventTarget()});
const request='我要去给领导汇报一下北岸今年要上的内容，我代表市场部介绍整体进展，林青代表研发讲解支持内容；周然代表设计讲一下新版和渠道团队的沟通。我准备让你帮我梳理一下思路写一个整体进展汇报的html。';
const review=(text:string)=>homeAction(text,studioRoute(text));
const now=new Date(2032,8,13,10,0,0);
assert.equal(review(request),'manage');
const brief=workBrief(request,now);
assert.equal(brief.jobs.length,3,JSON.stringify(brief.jobs));
assert.ok(brief.jobs.every(j=>!j.agentId&&!j.due));
assert.equal(brief.jobs[0].title,'我 · 市场部 · 整体进展');
assert.equal(brief.jobs[1].title,'林青 · 研发 · 支持内容');
assert.match(brief.jobs[1].title,/林青/);
assert.match(brief.jobs[2].title,/周然/);
assert.equal(brief.kind,'briefing');
assert.equal(studioRoute(request).mode,'write');
assert.equal(studioIntent(request,undefined,studioRoute(request)),undefined);
assert.equal(requestedEdition('请只列提纲，先不要写工作汇报 HTML'),undefined);
assert.equal(requestedEdition('给我一份 HTML 表单代码'),undefined);
assert.equal(review('请分派这个任务，林青负责检查，周然负责发版'),'manage');
assert.equal(review('新建项目「冬季布展」，目标是设计展区'),'project');
const withGoal='新建项目「展览材料」，目标是确认文档归档和恢复，记录新建项目流程';
assert.equal(review(withGoal),'project');
assert.equal(localCommand(withGoal,undefined)?.text,'确认文档归档和恢复，记录新建项目流程');
const existingTask='把任务「核对展区预算」派给 Agent';
assert.equal(suggestsWork(existingTask),false);
assert.equal(localCommand(existingTask,undefined)?.tool,'dispatch');
assert.equal(review('把这组任务分派给 Agent，林青负责检查，周然负责发版'),'manage');
assert.equal(review('新建项目 春季展览规划'),'project');
assert.equal(review('在「冬季布展」新建任务「核对展区预算」'),'task');
assert.equal(review('帮我创建一个项目，林青负责布置，周然负责运输'),'manage');
assert.equal(review('新建一组任务，准备秋季巡展'),'manage');
assert.equal(review('新建项目并拆成任务，请安排分工'),'manage');
assert.equal(review('写进展：新建项目的审批已完成'),'progress');
assert.equal(review('怎么创建一个项目？'),'ask');
for(const [text,edition] of [['帮我写一份给领导的 HTML 汇报材料','briefing'],['做一份 HTML 报告','briefing'],
  ['生成一份 Markdown 研究报告','study'],['帮我生成一份 HTML 项目执行计划','management']]){
  assert.equal(review(text),'manage',text);
  const plan=workBrief(text,now);
  assert.equal(plan.kind,edition);
  assert.equal(plan.jobs.length,3);
}
for(const text of ['如何分配任务？','仅用本机准备工作汇报HTML','如何用 HTML 写汇报？','帮我写一个 HTML 报告代码示例','帮我翻译“请创建项目和任务”','只需要写一篇汇报，不要建任务',
  '我已经分配了任务','写日程：周五评审','明天去开会','写进展：已交给小王','/本机 创建任务',
  '把文章拆分成三段','请解释项目管理功能','帮我写一份工作汇报','帮我研究任务管理系统']){
  assert.notEqual(review(text),'manage',text);
}
const timed=workBrief('明天下午三点汇报，我负责统筹，林青负责研发案例，周然负责设计',now);
assert.equal(timed.jobs[0].due?.time,'15:00');
assert.equal(timed.jobs.filter(j=>j.due).length,1);

(async()=>{
  const api=new LocalWorkdeckDataSource();
  const project=(await api.createProject({name:'北岸'})).projectId!;
  const active=async()=>(await api.listProjects()).find(s=>s.project.id===project)!;
  const revision=async()=>(await active()).projectPlanning?.revision??0;
  assert.deepEqual(suggestedScope(request,await api.listProjects()),{project,sub:undefined});
  const batch={project,title:brief.title,request,newGroup:'第三季汇报',linked:[],expectedRevision:await revision(),
    jobs:[{...brief.jobs[0],due:{date:'2032-09-15',time:'10:30'}},{...brief.jobs[1],agentId:'a'},brief.jobs[2]]};
  const draft={blank:blankNote(),batch,edition:brief.kind,refs:[],clips:[]};
  await assert.rejects(prepareArrangement(api,{...draft,batch:{...batch,request:'仅本机整理内容'}}),/仅本机/);
  await assert.rejects(prepareArrangement(api,{...draft,batch:{...batch,jobs:[{title:'口令为示例占位符'}]}}),/凭据/);
  const initialSnapshot=await active();
  assert.throws(()=>checkBatch(initialSnapshot,{...batch,title:'密码是示例占位符'}),/凭据/);
  const note=await prepareArrangement(api,draft);
  assert.equal(intakeTasks(await active(),note.id).length,0);
  assert.equal((await readKnowledge()).notes[0].studio!.seed,request);
  const receipt=await syncArrangement(api,note);
  const {snapshot,saved}=receipt;
  const tasks=intakeTasks(snapshot,note.id);
  assert.equal(tasks.length,3);
  assert.equal(snapshot.projectPlanning!.subprojects!.length,1);
  assert.equal(saved.studio!.work!.intake!.pending,undefined);
  const sub=saved.studio!.work!.owner!.sub;
  assert.ok(sub);
  assert.ok(tasks.every(t=>t.subprojectId===sub&&t.inputs?.[0].noteSource?.noteId===note.id));
  assert.ok(tasks[0].personalChecklist);
  assert.equal(tasks[1].plannedAgentId,'a');
  assert.equal(tasks[0].due?.date,'2032-09-15');
  assert.equal(tasks[0].due?.time,'10:30');
  const anchors=projectNoteReceipts([snapshot],[saved]).get(saved.id)!;
  assert.equal(anchors.length,3);
  assert.ok(anchors.every(a=>a.arrangement&&receiptSelection(a,a.quote)===undefined));
  assert.equal(taskDeadline(snapshot,tasks[0])?.display,'2032-09-15 10:30');
  const moved=structuredClone(snapshot);
  moved.projectPlanning!.tasks[tasks[0].id].end='2032-09-17';
  assert.equal(taskDeadline(moved,tasks[0])?.display,'2032-09-17');
  assert.equal(writingDirectory([moved],[saved]).tasks.find(t=>t.task===tasks[0].id)?.deadline,'2032-09-17');
  const edited=structuredClone(snapshot);
  const at='2032-09-01T12:00:00.000Z',earlier='2032-09-01T10:00:00.000Z';
  edited.tasks[tasks[0].id].personalRecords=[
    {id:'2',at,progressOrigin:{kind:'home'},text:'核对以最新排期为准'},
    {id:'1',at:earlier,progressOrigin:{kind:'home'},text:'已失效的预估'},
    {id:'3',at,text:'私人备忘'}];
  const panel=noteWorkGroups(saved,[edited],anchors)[0].rows;
  assert.equal(panel.find(row=>row.taskId===tasks[0].id)?.status,'进行中');
  assert.equal(panel.find(row=>row.taskId===tasks[0].id)?.progress?.text,'核对以最新排期为准');
  assert.equal(panel.find(row=>row.taskId===tasks[2].id)?.personal,true);
  assert.equal(panel.find(row=>row.taskId===tasks[1].id)?.personal,false);
  const latest=writingDirectory([edited],[saved]);
  assert.deepEqual(latest.tasks.find(t=>t.task===tasks[0].id)?.progress.map(p=>p.id.split(':').at(-1)),['1','2']);
  const tied=structuredClone(edited);
  tied.tasks[tasks[0].id].personalRecords!.push({id:'z',at,progressOrigin:{kind:'home'},text:'同一时刻最后补充的说明'});
  const last=writingDirectory([tied],[saved]).tasks.find(t=>t.task===tasks[0].id)!.progress.at(-1);
  assert.equal(last?.text,'同一时刻最后补充的说明');
  const chatRow=noteChatActivity(saved,[tied],anchors).rows.find(row=>row.task.id===tasks[0].id)!;
  assert.equal(chatRow.preview,last!.text);
  assert.equal(chatRow.status,'进行中');
  assert.equal(chatRow.deadline,'2032-09-15 10:30');
  assert.equal(noteChatActivity(saved,[moved],anchors).rows.find(row=>row.task.id===tasks[0].id)?.deadline,'2032-09-17');
  const linked=structuredClone(saved);
  linked.id='new-topic';
  linked.studio!.work!.intake!.linked=[tasks[0].id];
  const linkedRow=noteChatActivity(linked,[tied],[]).rows[0];
  assert.equal(linkedRow.preview,last!.text);
  assert.equal(linkedRow.status,chatRow.status);
  assert.equal(linkedRow.latest,undefined);
  assert.equal(savedProjectDiscussion(tied,[saved],undefined,{noteId:'follow',sub}).recentProgress?.find(p=>p.task===tasks[0].id)?.text,last?.text);
  const fresh=requestWork(saved,latest,'准备稿件','briefing');
  assert.match(fresh.context,/核对以最新排期为准/);
  assert.match(fresh.context,/进行中/);
  assert.equal(latest.tasks.find(t=>t.task===tasks[0].id)?.status,chatRow.status);
  assert.doesNotMatch(fresh.context,/已失效的预估|私人备忘/);
  const slot={title:'碰头',at:Date.parse(at),planId:'a'};
  const point={text:'旧进度',at:earlier,id:'same',occurrence:slot,origin:'schedule' as const};
  const action={id:'main',origin:'home' as const,text:'主任务已沟通',nextStep:'准备样稿',at:earlier};
  const update={...point,text:'本次会议记录',at};
  assert.deepEqual(progressSummary([update,action]),{progress:update,taskNext:action});
  assert.equal(progressSummary([update,{...action,id:'new',nextStep:undefined},action]).taskNext,undefined);
  assert.equal(progressSummary([{...update,nextStep:'调整会议安排'},action]).taskNext,undefined);
  assert.deepEqual(writingProgress([
    {...point,id:'reply',origin:'agent',text:'建议'}, {...point,at,id:'v2',correctsProgressId:'same',text:'更正'},
    {...point,occurrence:{...slot,planId:'b'},text:'另一场'},point,
  ]).map(p=>p.text),['另一场','更正']);
  assert.deepEqual(receipt.dispatch,[tasks[1].id]);
  const calls:string[]=[];
  const result=await dispatchArrangement({listProjects:()=>api.listProjects(),collaborate:v=>api.collaborate(v),
    dispatchProjectTask:async(_,id,agent)=>{calls.push(id+agent);return {ok:true}}},receipt);
  assert.deepEqual(calls,[tasks[1].id+'a']);
  assert.deepEqual(result.started,[tasks[1].id]);
  const events=scheduleEntries([saved],[snapshot]).filter(e=>'taskId' in e&&tasks.some(t=>t.id===e.taskId));
  assert.equal(events.length,1,JSON.stringify(events));
  const zone=snapshot.project.timeZone||'Asia/Shanghai';
  assert.equal(dateInZone(events[0].at,zone),'2032-09-15');
  assert.equal(timeInZone(events[0].at,zone),'10:30');
  const calendar=structuredClone(snapshot);
  const assigned=calendar.tasks[tasks[0].id];
  const reminder=calendar.plans.find(p=>p.id===assigned.schedulePlanId)!;
  assert.equal(taskCalendarSlot(calendar,reminder),undefined);
  reminder.reservedMinutes=30;
  assert.equal(taskCalendarSlot(calendar,reminder)?.minutes,30);
  assert.equal(taskCalendarSlot(calendar,reminder)?.start,'10:30');
  reminder.reminder={source:'manual',at:instant('10:15','2032-09-15',zone)};
  reminder.reservedMinutes=15;
  const timing=()=>taskCalendarSlot(calendar,reminder);
  const memory=()=>savedProjectDiscussion(calendar,[saved],undefined,{noteId:'next',sub}).ledger.tasks.find(t=>t.key===assigned.id)!;
  const row=memory();
  if(!('inputs' in row))throw Error('缺少关联任务');
  assert.equal(row.deadline,'2032-09-15 10:30');
  assert.deepEqual(row.schedule,[timing()]);
  const planning=requestWork(saved,writingDirectory([calendar],[saved]),'准备汇报','briefing');
  assert.match(planning.context,/截止 2032-09-15 10:30 · 提醒 2032-09-15 10:15 · 预留 15 分钟/);
  const primary=reminder.progress=[{id:'same',at,text:'第一次讨论'}];
  calendar.plans.push({...reminder,id:'another',progress:[{...primary[0],text:'另一场讨论'}]});
  assert.equal(progressByTask(calendar).get(assigned.id)?.filter(point=>point.id==='same').length,2);
  reminder.scheduleDayEndAt=reminder.reminder.at;
  assert.equal(timing()?.start,'');
  reminder.completedAt=at;
  assert.equal(timing(),undefined);
  delete reminder.completedAt;
  reminder.cancelled=true;
  assert.equal(timing(),undefined);
  const dir=writingDirectory([snapshot],[saved]);
  assert.equal(arrangedTasks(saved.studio!.work!,saved.id,dir.tasks).length,3);
  const input=requestWork(saved,dir,request,'briefing');
  assert.match(input.context,/林青/);assert.match(input.context,/2032-09-15 10:30/);
  assert.equal(input.question,request);
  assert.equal(input.selection.action,'briefing');
  const linkedRows=arrangedTasks(saved.studio!.work!,saved.id,dir.tasks);
  const stamp=input.selection.assignmentStamp;
  assert.deepEqual(stamp,assignmentStamp(linkedRows));
  const first=linkedRows[0],rest=linkedRows.slice(1);
  assert.equal(assignmentChanges(stamp,[...rest,{...first,version:998}]).size,0);
  assert.equal(assignmentChanges(undefined,linkedRows).size,0);
  assert.deepEqual([...assignmentChanges(stamp,rest)],[first.key]);
  assert.deepEqual([...assignmentChanges(assignmentStamp(rest),linkedRows)],[first.key]);
  const incoming={id:'new',text:'范围待定',origin:'schedule' as const,at};
  for(const change of [{title:'变更分工'},{deadline:'2032-09-16 12:30'},{progress:[incoming]},
    {reply:{confirmed:false,text:'待评建议'}},{reply:{confirmed:true,text:'待评建议'}}])
    assert.deepEqual([...assignmentChanges(stamp,[{...first,...change},...rest])],[first.key]);
  const follow={...first,personal:true,running:false,done:false,progress:[],reply:undefined};
  const facts=workPreparation([{...follow,done:true},{...follow,running:true},{...follow,personal:false},
    {...follow,progress:[incoming]},{...follow,reply:{text:'待评建议',confirmed:false}},follow]);
  assert.equal(facts.recorded,1);assert.equal(facts.replies,1);assert.equal(facts.running,1);
  assert.equal(facts.open,5);assert.equal(facts.missing,follow);
  assert.throws(()=>checkBatch(snapshot,batch),/项目计划已变化/);
  assert.throws(()=>checkBatch(snapshot,{...batch,newGroup:undefined,sub,expectedRevision:snapshot.projectPlanning!.revision}),/已有任务/);
  const known={...batch,newGroup:undefined,sub,linked:[tasks[0].id],jobs:[],expectedRevision:await revision()};
  const links=await prepareArrangement(api,{...draft,blank:blankNote(),batch:known});
  const aligned=await syncArrangement(api,links);
  assert.equal(arrangedTasks(aligned.saved.studio!.work!,links.id,dir.tasks).length,1);
  assert.equal(intakeTasks(await active(),links.id).length,0);
  const again=await prepareArrangement(api,{...draft,blank:blankNote(),batch:{...batch,newGroup:undefined,
    jobs:[{title:'准备另一份资料',agentId:'a'}],expectedRevision:await revision()}});
  const pending=again.studio!.work!.intake!.pending!;
  assert.ok((await api.updateProjectPlanning(project,{kind:'work-intake',noteId:again.id,batch:pending,expectedRevision:pending.expectedRevision})).ok);
  const recovered=await syncArrangement(api,again);
  assert.ok(recovered.replayed);
  assert.deepEqual(recovered.dispatch,[]);
  assert.equal(intakeTasks(await active(),again.id).length,1);
  const reopened=new LocalWorkdeckDataSource();
  const live=(await reopened.listProjects()).find(s=>s.project.id===project)!;
  assert.equal(intakeTasks(live,note.id).length,3);
  assert.equal(scheduleEntries([saved],[live]).filter(e=>'taskId'in e&&e.taskId===tasks[0].id).length,1);
  console.log('work arrangement passed');
})().catch(error=>{console.error(error);process.exitCode=1});
