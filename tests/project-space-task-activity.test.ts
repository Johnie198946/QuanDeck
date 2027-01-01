import {scheduleEntries} from '../src/data/agendaSchedule';
import {taskScope,progressByTask} from '../src/data/projections/projectProgress';
import {progressOccurrences} from '../src/data/projections/progressTargets';
import assert from 'node:assert/strict';
import { LocalWorkdeckDataSource } from '../src/data/repository';
import { createRuntimeDataSource } from '../src/data/runtimeDataSource';
import type { RuntimeDriver, RuntimeEvent, RuntimeRunInput } from '../src/data/runtimeContracts';
import { projectSpaceTaskActivity, submissionInputId, taskInputDeliveryState } from '../src/data/projections/projectSpaceTaskActivity';
import { projectSpaceLiveEvents } from '../src/data/projections/taskExecutionStream';
import { buildProjectBranches } from '../src/data/projections/projectBranches';
import { appendTaskReplyPreview, currentSessionProgress, taskExecutionStream } from '../src/data/projections/taskExecutionStream';
import { createEmptySnapshot } from '../src/data/projectStorage';
import { inheritedBrief } from '../src/data/projections/taskBriefData';
import { applyCollaboration } from '../src/data/collaboration';
import { isCurrentPublishedOutput } from '../src/data/resultPresentation';
import { projectSpaceTaskReports } from '../ui/workbench/projectSpaceTaskReports';
import { sendProjectSpaceTaskInput } from '../src/data/projectTaskInput';

const memory=new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
  getItem:(key:string)=>memory.get(key)??null,
  setItem:(key:string,value:string)=>memory.set(key,value),
  removeItem:(key:string)=>memory.delete(key),
}});

// A saved note dispatch id is for deduplication, never a user instruction.
{
  const projectId='note-goal',title='整理复测安排';
  const snapshot=createEmptySnapshot({id:projectId,name:'试点'});
  const taskId=applyCollaboration(snapshot,{projectId,idempotencyKey:'note-task',type:'create_task',
    payload:{title,goal:title,owner:'me',criteria:['注明时间']}},{kind:'human'}).resourceId!;
  const task=snapshot.tasks[taskId],request='send-'+'a'.repeat(64);
  task.noteWork={request,logicKey:'source',agentId:'codex',units:[title],shared:[],waitsFor:[]};
  delete task.originalTitle;
  task.inputs=[{id:request,at:'2026-12-12T09:00:00Z',text:'来自笔记《周报》\n'+title,noteSource:{noteId:'weekly',lineIndex:0}}];
  assert.equal(inheritedBrief(snapshot,task).background,title);
  assert(!projectSpaceTaskActivity(snapshot,taskId).some(event=>event.body===request));
  task.noteGoal='核对周五复测时间';
  assert.equal(inheritedBrief(snapshot,task).background,task.noteGoal);
  // The same legacy note can be opened from the agenda, the day summary or a progress picker.
  const stored=task.title='源代码：/local/.worktrees/weekly';
  const plan:typeof snapshot.plans[number]={
    id:'weekly-plan',taskId,kind:'fixed',date:'2026-12-12',start:'10:00',minutes:20,actual:[],title:stored,
    progress:[{id:'progress',at:task.inputs[0].at,text:'完成第一版'}],
  };
  task.schedulePlanId=plan.id;
  snapshot.plans.push(plan);
  assert.equal(scheduleEntries([],[snapshot])[0].title,title);
  assert.equal(taskScope(snapshot,task).taskTitle,title);
  assert.equal(progressByTask(snapshot).get(taskId)?.[0].occurrence?.title,title);
  const occurrence=progressOccurrences([snapshot],[])[0];
  assert.equal(occurrence.slot.title,title);
  assert(occurrence.path.endsWith(' / '+title));
  assert.equal(plan.title,stored);
  assert.equal(task.title,stored);
  plan.scheduleTitle='周报核对会';
  assert.equal(scheduleEntries([],[snapshot])[0].title,plan.scheduleTitle);
  assert.equal(progressByTask(snapshot).get(taskId)?.[0].occurrence?.title,plan.scheduleTitle);
  assert.equal(inheritedBrief(snapshot,task).background,task.noteGoal);
  assert(projectSpaceTaskActivity(snapshot,taskId).some(event=>event.body===task.noteGoal));
  const spec=snapshot.collaboration!.specs.find(s=>s.key===taskId)!;
  spec.goal='交一页复测说明，附温度与签字记录';
  assert.equal(inheritedBrief(snapshot,task).background,spec.goal);
}

// A note follow-up can reuse the original relay while a formal delivery still needs a human review.
for(const pendingDelivery of [false,true]){
  const projectId='stream',title='查机票',at='2026-12-12T09:00:00Z';
  const snapshot=createEmptySnapshot({id:projectId,name:'测试'});
  const taskId=applyCollaboration(snapshot,{projectId,idempotencyKey:'task',type:'create_task',
    payload:{title,goal:title,owner:'me',criteria:['机票']}},{kind:'human'}).resourceId!;
  if(pendingDelivery)assert(applyCollaboration(snapshot,{projectId,taskId,idempotencyKey:'first',type:'submit',
    expectedVersion:snapshot.collaboration!.tasks[taskId].version,payload:{title:'上一次',body:'待验收'}},{kind:'human'}).ok);
  const task=snapshot.tasks[taskId];
  task.inputs=[{id:'input',at,text:title,noteSource:{noteId:'note',lineIndex:0}}];
  task.sessionIds=['live'];
  snapshot.sessions.live={id:'live',agentId:'codex',taskId,title,origin:'dispatch',status:'running',startedAt:at,
    lastActivity:at,step:null,tokens:null,subAgents:[],dispatchPhase:'acknowledged',rounds:[{id:'old',reply:'旧回复',at}],
    runtime:{purpose:'execution',relay:true,projectId,taskId,runId:'run',dispatchId:'dispatch',taskInputIds:['input'],
      context:{capturedAt:at,taskTitle:title,prompt:title},connection:{tool:'codex',connectionId:'c',projectPath:'/test'},
      finalReplyId:'old',sequence:4,eventIds:[]}};
  const branch=buildProjectBranches(snapshot).find(b=>b.taskId===taskId)!;
  assert.equal(branch.tone,pendingDelivery ? 'warning' : 'neutral');
  const stream=taskExecutionStream(branch);
  assert.equal(stream.runId,'run');
  assert.equal(stream.label,'执行中');
  assert.deepEqual(stream.steps,[]);
  snapshot.sessions.live.status='waiting_permission';
  assert.equal(taskExecutionStream(branch).running,false);
}

(async()=>{
  const base=new LocalWorkdeckDataSource();
  const project=(await base.createProject({name:'Activity regression'})).projectId!;
  const task=(await base.createTaskWithAttachments('住宿',[],project)).taskId!;
  const child=(await base.addManualSubtask(task,task,'第一晚')).itemId!;
  const sibling=(await base.addManualSubtask(task,task,'第二晚')).itemId!;
  await base.registerAgent({id:'codex',name:'执行助手',short:'助手',color:'#555555'});
  await base.setDefaultAgent('codex');
  const childInput=submissionInputId('shared-id');
  const privateFile={id:'personal-file',name:'private.txt',type:'text/plain',size:1};
  assert((await base.addTaskInput(project,task,'私人预算不能外发','private',[privateFile],{itemId:child,personal:true})).ok);
  assert((await base.addTaskInput(project,task,'私人预算不能外发','private',[privateFile],{itemId:child,personal:true})).ok);
  assert((await base.addTaskInput(project,task,'第一晚交通便利',childInput,[],{itemId:child})).ok);
  assert((await base.addTaskInput(project,task,'第二晚独立材料',childInput,[],{itemId:sibling})).ok);
  assert.equal((await base.addTaskInput(project,task,'不能关联','invalid',[],{itemId:'no-such-item'})).ok,false);
  await assert.rejects(sendProjectSpaceTaskInput(base,project,task,child,childInput),/桌面端/);
  const saved=(await new LocalWorkdeckDataSource().load()).orchestrations![task].items[child];
  assert.equal(saved.personalRecords!.length,1);
  assert.equal(saved.personalRecords![0].attachments![0].id,'personal-file');
  assert.equal(saved.inputs!.length,1);
  assert(!saved.attachments?.some(file=>file.id==='personal-file'));
  const initial=await base.load();
  assert.equal(projectSpaceTaskActivity(initial,task,child).find(event=>event.inputId===childInput)?.status,'尚无受理回执');
  assert(!projectSpaceTaskActivity(initial,task).some(event=>event.inputId===childInput));
  assert(!projectSpaceTaskActivity(initial,task,sibling).some(event=>event.id==='note:private'));

  const runs:RuntimeRunInput[]=[],controls:Record<string,unknown>[]=[],prepared: {workItemId?:string;ids:string[]}[]=[];
  let listener=(_event:RuntimeEvent)=>{};
  const driver:RuntimeDriver={
    subscribe:f=>{listener=f;return ()=>{};},listRuns:()=>[],scan:async()=>({sessions:[]}),
    readTaskBrief:()=>({prompt:'请交付住宿建议',files:[]}),
    prepareAttachments:async request=>{prepared.push(request);return request.ids.map(id=>({id,name:'交通.txt',path:'/project/交通.txt'}));},
    run:async input=>{runs.push(input);return {runId:'run-1',sessionId:'native-1',connectionId:input.connectionId,acceptedAt:new Date().toISOString()};},
    control:async (_run,_action,payload)=>{controls.push(payload??{});},
  };
  const api=createRuntimeDataSource(base,driver);
  await api.bindRuntimeConnection('codex',{tool:'codex',connectionId:'conn',projectPath:'/project'});
  await sendProjectSpaceTaskInput(api,project,task,child,childInput);
  await sendProjectSpaceTaskInput(api,project,task,child,childInput);
  assert.equal(runs.length,1,'retry of accepted initial instruction cannot dispatch again');
  assert.match(runs[0].prompt,/第一晚交通便利/);
  assert.doesNotMatch(runs[0].prompt,/私人预算不能外发|personal-file|第二晚独立材料/);
  let snapshot=await api.load();
  const session=Object.values(snapshot.sessions).find(s=>s.runtime?.runId==='run-1')!;
  assert.deepEqual(session.runtime!.taskInputIds,[childInput]);
  assert.equal(taskInputDeliveryState(snapshot,task,sibling,childInput),'unsent','same input id in a sibling does not reuse the receipt');
  const accepted=projectSpaceTaskActivity(snapshot,task,child);
  assert.equal(accepted.filter(event=>event.inputId===childInput).length,1);
  assert.equal(accepted.find(event=>event.inputId===childInput)?.receiptDetails?.length,1);
  assert(!accepted.some(event=>event.title==='已受理任务'),'bound acceptance merges with the original submission');

  listener({id:'waiting',sequence:1,at:new Date().toISOString(),runId:'run-1',sessionId:'native-1',status:'waiting_reply'});
  await api.flushRuntime();
  const followup=submissionInputId('child-file');
  const file={id:'routing-file',name:'交通.txt',size:3,type:'text/plain'};
  assert((await api.addTaskInput(project,task,'看附件',followup,[file],{itemId:child})).ok);
  await sendProjectSpaceTaskInput(api,project,task,child,followup);
  await sendProjectSpaceTaskInput(api,project,task,child,followup);
  assert.equal(controls.length,1,'an accepted paper-plane follow-up is sent only once');
  assert.equal(prepared.at(-1)?.workItemId,child);
  assert.deepEqual(prepared.at(-1)?.ids,['routing-file']);
  assert.equal(controls[0].inputItemId,undefined,'local routing fields are not exposed to the provider');
  assert.match(String(controls[0].prompt),/看附件/);
  assert.match(String(controls[0].prompt),/交通.txt/);
  snapshot=await api.load();
  let events=projectSpaceTaskActivity(snapshot,task,child);
  assert.equal(events.find(event=>event.inputId===followup)?.status,'已收到回执');
  assert.equal(events.find(event=>event.inputId===followup)?.receiptDetails?.length,1);
  assert(!events.some(event=>event.title==='已收到补充内容'));

  const runtime=snapshot.sessions[session.id].runtime!;
  const outcome=runtime.controlDeliveries!['item-input:'+followup];
  runtime.controlDeliveries!['input:'+followup]={...outcome,status:'sent'}; // A legacy journal follow-up routed to this run owns its parent input.
  outcome.status='unknown';
  assert.equal(taskInputDeliveryState(snapshot,task,child,followup),'unconfirmed');
  assert.equal(projectSpaceTaskActivity(snapshot,task,child).find(event=>event.inputId===followup)?.retryable,false);
  outcome.status='failed';
  assert.equal(projectSpaceTaskActivity(snapshot,task,child).find(event=>event.inputId===followup)?.retryable,true);
  snapshot.sessions[session.id].status='waiting_reply';
  const earlier={id:'round-1',at:'2026-10-01T10:00:00Z',reply:'先确认第一晚的到达时间。'};
  const latest={id:'round-2',at:'2026-10-01T11:00:00Z',reply:'推荐车站附近的住宿。'};
  snapshot.sessions[session.id].rounds=[earlier,latest];
  events=projectSpaceTaskActivity(snapshot,task,child);
  assert.deepEqual(events.filter(event=>[earlier.reply,latest.reply].includes(event.body??'')).map(event=>event.body),[earlier.reply,latest.reply],'each reply appears once, oldest first');
  assert(!projectSpaceTaskActivity(snapshot,task,sibling).some(event=>event.body===latest.reply));
  const history={sessionId:'old-independent',transferredToTaskId:'elsewhere',at:earlier.at,title:'历史',status:'archived' as const,rounds:[earlier]};
  snapshot.tasks[task].sessionHistory=[history];
  (snapshot.outputs??={}).published={id:'published',taskId:task,workItemId:child,title:'住宿指南',body:'这是另一个单独交付的成果。',links:[],createdAt:earlier.at,updatedAt:latest.at,origin:'human',status:'published'};
  const artifactEvent=projectSpaceTaskActivity(snapshot,task,child).find(event=>event.delivery?.result?.record.outputId==='published');
  assert.equal(artifactEvent?.title,'提交了交付物');
  assert.equal(artifactEvent?.actor,'user');
  assert.equal(artifactEvent?.body,'这是另一个单独交付的成果。');
  assert(!projectSpaceTaskActivity(snapshot,task,sibling).some(event=>event.delivery?.result?.record.outputId==='published'));
  assert.equal(projectSpaceTaskActivity(snapshot,task).filter(event=>event.title==='历史会话回复').length,1,'an independent historical reply survives');
  const reports=projectSpaceTaskReports(snapshot,task,child);
  assert.deepEqual(reports.map(row=>row.record.title),['住宿指南'],'registered delivery enters reports, raw messages do not');
  assert.equal(isCurrentPublishedOutput(snapshot,task,child,reports[0].record),true);
  assert.equal(isCurrentPublishedOutput(snapshot,task,sibling,reports[0].record),false);
  assert.equal(isCurrentPublishedOutput(snapshot,'another-task',child,reports[0].record),false);
  assert.equal(isCurrentPublishedOutput(snapshot,task,child,{...reports[0].record,attachments:[privateFile]}),false,'an old or unrelated file list cannot open a new output');
  assert.equal(isCurrentPublishedOutput(snapshot,task,child,{...reports[0].record,at:earlier.at}),false,'a different output version must be reselected');
  assert.equal(reports[0].state,'已提交','a published output alone does not prove task acceptance');
  assert.equal(projectSpaceTaskReports(snapshot,task,sibling).length,0);
  const live=structuredClone(snapshot);
  const run=live.collaboration!.runs[runtime.collaboration!.runId];
  run.status='running'; run.sessionId=session.id;
  const current=live.sessions[session.id];
  current.status='running';
  current.runtime!.context.capturedAt='2026-10-01T10:30:00Z';
  current.runtime!.progressUpdates=[{id:'stage',at:latest.at,label:'正在执行',stage:'核对去车站的路线',amount:''}];
  live.collaboration!.checkpoints.push({id:'route',runId:run.id,key:run.key,at:latest.at,completed:['核对地点'],remaining:[],note:'已收到位置'});
  const stream=projectSpaceLiveEvents(live,task,child,current);
  assert(stream.some(row=>row.text==='核对去车站的路线'));
  assert(stream.some(row=>row.text.includes('已收到位置')));
  assert(stream.some(row=>row.text===latest.reply));
  assert(!stream.some(row=>row.text===earlier.reply),'an earlier turn is not a current run event');
  assert.deepEqual(projectSpaceLiveEvents(live,task,sibling,current),[],'a different child cannot see this stream');
  const branch=buildProjectBranches(live).find(b=>b.taskId===task && b.itemId===child)!;
  const result=taskExecutionStream(branch);
  assert.equal(result.runId,'run-1');
  assert.equal(currentSessionProgress(current).stage,'核对去车站的路线');
  assert.deepEqual(result.steps.map(step=>step.label),['核对去车站的路线','已收到位置\n已完成 · 核对地点'],
    'the execution panel keeps milestones, without duplicating saved replies');
  const delta={projectId:project,taskId:task,itemId:child,runId:'run-1',messageId:'upcoming',delta:'正在'};
  const started=appendTaskReplyPreview(undefined,delta,branch);
  assert.equal(started?.text,'正在');
  for(const unrelated of [{projectId:'another'},{taskId:'another'},{itemId:sibling},{itemId:undefined},{runId:'another'},{messageId:latest.id}]){
    assert.equal(appendTaskReplyPreview(started,{...delta,...unrelated},branch),started);
  }
  const next=appendTaskReplyPreview(started,{...delta,delta:'核对'},branch);
  assert.equal(next?.text,'正在核对');
  const answer={...delta,messageId:'answer'};
  const partial=appendTaskReplyPreview(next,{...answer,delta:'已找到。\n```quande'},branch);
  const metadata=appendTaskReplyPreview(partial,{...answer,delta:'ck-travel\n{'},branch);
  assert.equal(appendTaskReplyPreview(metadata,{...answer,delta:'"cards":[]}'},branch)?.text,'已找到。');
  const masked=appendTaskReplyPreview(next,{...answer,delta:'Bearer secret-key'},branch);
  assert.equal(masked?.text,'Bearer [已隐藏]');
  assert.equal(appendTaskReplyPreview(masked,{...answer,delta:'-tail 后续'},branch)?.text,'Bearer [已隐藏] 后续');
  const resumed=structuredClone(branch), resumedSession=resumed.row.session!;
  resumedSession.runtime!.progressTurnStartedAt='2026-10-01T12:00:00Z';
  resumedSession.step={label:''};
  assert.equal(currentSessionProgress(resumedSession).stage,'','previous turn updates are not current');
  resumedSession.step={label:'mcp__private__browser'};
  assert.equal(currentSessionProgress(resumedSession).stage,'','a hidden command does not become a generic step');
  assert.deepEqual(taskExecutionStream(resumed).steps,[]);
  Reflect.deleteProperty(resumedSession.runtime!,'context');
  delete resumedSession.runtime!.progressTurnStartedAt;
  assert.equal(taskExecutionStream(resumed).progress?.stage,'','legacy runtime records may omit context');
  const quiet=structuredClone(live), old=quiet.sessions[current.id];
  old.runtime!.progressUpdates=['任务执行','正在执行','正在运行任务工具','正在调用任务工具','本轮已结束','mcp__private__browser','等待你的授权',
    '正在执行座位核对','正在执行座位核对','执行中'].map((stage,i)=>({stage,id:String(i),at:latest.at,label:'正在执行',amount:i===9?'本轮 60%':''}));
  quiet.collaboration!.checkpoints.push({id:'quiet',runId:run.id,key:run.key,at:latest.at,
    completed:['正在执行','核对路线'],remaining:['任务执行','核对出发时间'],note:'已记录 secret=synthetic'});
  old.rounds.push({id:'literal',at:latest.at,reply:'任务执行'});
  const before=JSON.stringify(quiet);
  const timeline=projectSpaceTaskActivity(quiet,task,child);
  assert.deepEqual(timeline.filter(e=>e.id.startsWith('progress:')).map(e=>[e.title,e.body,e.tool]),
    [['正在执行座位核对','',old.runtime!.connection.tool],['','本轮 60%',old.runtime!.connection.tool]]);
  assert.equal(timeline.find(e=>e.id==='checkpoint:quiet')?.body,'已记录 secret=[已隐藏]\n已完成 · 核对路线\n待完成 · 核对出发时间');
  assert(timeline.some(e=>e.kind==='reply' && e.body==='任务执行'),'a public answer is never a placeholder');
  assert.equal(JSON.stringify(quiet),before,'filtering never erases runtime evidence');
  run.status='paused';
  assert.deepEqual(projectSpaceLiveEvents(live,task,child,current),[],'stopped runs do not retain a live feed');
  assert.equal(appendTaskReplyPreview(undefined,delta,branch),undefined,'an idle run cannot restart the preview');
  delete runtime.taskInputIds;
  assert.equal(taskInputDeliveryState(snapshot,task,child,childInput),'unsent','older acceptance cannot be guessed from a nearby input');
  assert.equal(projectSpaceTaskActivity(snapshot,task,child).filter(event=>event.title==='已受理任务').length,1,'unbound historical receipt still appears');
  const htmlInput=submissionInputId('marked-report');
  const source={sessionId:session.id,runId:'run-1'};
  assert((await api.addTaskInput(project,task,'HTML 批注',htmlInput,[],{itemId:child,annotationSource:source})).ok);
  const newer=new Date(Date.now()+60000).toISOString();
  base.mutateRuntimeProject(project,p=>{
    const old=p.sessions[session.id];
    p.sessions['new-html-source']={...structuredClone(old),id:'new-html-source',startedAt:newer,lastActivity:newer,
      runtime:{...structuredClone(old.runtime!),runId:'new-html-run',context:{...old.runtime!.context!,capturedAt:newer}}};
  });
  const controlsBefore=controls.length;
  await assert.rejects(sendProjectSpaceTaskInput(api,project,task,child,htmlInput),/原执行已变化/);
  assert.equal(controls.length,controlsBefore,'a pending annotation must not dispatch into a new run');
  api.dispose();
  console.log('project-space task activity: scoped original material, private persistence, adapter dispatch and follow-up receipts, attachments, safe retry, historic reply deduplication');
})().catch(error=>{console.error(error);process.exitCode=1;});
