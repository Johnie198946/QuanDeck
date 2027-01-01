import assert from "node:assert/strict";
import { createRuntimeDataSource } from '../src/data/runtimeDataSource';
import { scheduleEntries } from '../src/data/agendaSchedule';
import { boardCardStatus, homeBoardCards } from '../src/data/projections/homeBoardData';
import { sendNoteDispatch } from '../src/data/sendNoteDispatch';
import { deliveryReview, deliveryReviewCommand } from '../src/data/deliveryReview';
import { selectProductAttention } from '../src/data/productAttention';
import { LocalWorkdeckDataSource } from "../src/data/repository";
import {
  type CollaborationActor,
  type CollaborationCommand,
  applyCollaboration,
  ensureCollaboration,
  exportCollaboration,
} from "../src/data/collaboration";
import { noteWorkGuard, renderNoteWorkBoundary } from "../src/data/noteWorkSharing";
import { noteRequirement, noteReplyDelivery } from "../src/data/noteRequirement";
import { noteSelectionTaskKey, noteTaskKey, selectedTaskText } from "../src/data/noteTaskSource";
import { findNoteLogicGroups, noteLogicPrompt, validNoteDispatch, type NoteLogicStep } from "../src/data/noteDispatchLogic";
import type { Snapshot } from "../src/data/types";

{
  const label = '会场安排：\n\n\n\n先联系讲者。\u00a0请重新排期';
  const quote = '会场安排：**\n\n**\n**\n\n**先联系讲者。** 请重新排期';
  assert.equal(selectedTaskText(quote, label), '会场安排：\n\n先联系讲者。 请重新排期');
  assert.equal(selectedTaskText('甲**<!-- -->*乙', '甲乙'), '甲乙');
  assert.equal(selectedTaskText(quote), quote);
  assert.equal(selectedTaskText(quote, '错误的段落'), quote);
  for (const [raw, displayed] of [
    ['请读**\n\n[链接](https://example.org)', '请读\n\n链接'],
    ['资料**\n\n![照片](attachment:pic)', '资料'],
    ['**清单**\n\n* 讲台\n* 桌子', '清单\n讲台\n桌子'],
    ['**代码**\n\n`**`', '代码\n\n**'],
    ['**表格**\n\n| 项目 |\n| --- |\n| 数量 |', '表格\n\n项目\n数量'],
  ]) assert.equal(selectedTaskText(raw, displayed), raw);
}

const memory = new Map<string, string>();
let failSave = false;
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (k: string) => memory.get(k) ?? null,
    setItem: (k: string, v: string) => {
      if (failSave) throw new Error("disk full");
      memory.set(k, v);
    },
    removeItem: (k: string) => memory.delete(k),
  },
});
let seq = 0;
function act(
  s: Snapshot,
  id: string,
  type: CollaborationCommand["type"],
  payload: Record<string, unknown>,
  actor: CollaborationActor = { kind: "service" },
  key = "call" + ++seq,
) {
  const c = ensureCollaboration(s);
  return applyCollaboration(
    s,
    {
      projectId: s.project.id,
      taskId: id,
      expectedVersion: c.tasks[id].version,
      type,
      idempotencyKey: key,
      payload,
    },
    actor,
  );
}
async function main() {
  {
    const local = new LocalWorkdeckDataSource();
    const wizard = await local.createProject({name:'方案入口',description:'测试',setup:{requestId:crypto.randomUUID(),tasks:[{key:'root',title:'整理清单',expected:'清单',owner:'agent',deps:[],lineIds:[],phase:'执行',include:true}]}});
    assert.ok(wizard.ok,wizard.message);
    const initial = await local.load();
    const root = Object.values(initial.tasks).find(task=>task.title==='整理清单')!;
    assert.ok(root.schedulePlanId);
    const projectId = (await local.createProject({name:'普通入口'})).projectId!;
    const created = (await local.createTaskWithAttachments('核对项目',[],projectId)).taskId!;
    const human = (await local.createTaskWithAttachments('人工任务',[],projectId)).taskId!;
    await local.setTaskOwner(created,'agent');
    await local.addBlock('task','日志任务');
    const journal = Object.values((await local.load()).tasks).find(task=>task.title==='日志任务')!.id;
    await local.setTaskOwner(journal,'agent');
    const key='quandeck.projects.v1', db=JSON.parse(memory.get(key)!);
    const active=db.projects[projectId], inactive=db.projects[wizard.projectId!];
    for(const id of [created,journal]) {assert.ok(active.tasks[id].schedulePlanId);delete active.tasks[id].schedulePlanId;delete active.tasks[id].scheduleDispatch;}
    const retained=active.plans.find((p:any)=>p.taskId===journal); retained.start='10:45';
    active.plans=active.plans.filter((p:any)=>p.taskId!==created);
    inactive.plans=[];delete inactive.tasks[root.id].schedulePlanId;
    memory.set(key,JSON.stringify(db));
    for(let boot=0;boot<2;boot++) {
      await new LocalWorkdeckDataSource().load();
      const persisted=JSON.parse(memory.get(key)!);
      for(const [project,id] of [[projectId,created],[projectId,journal],[wizard.projectId!,root.id]]) {
        const snapshot=persisted.projects[project],task=snapshot.tasks[id];
        assert.equal(snapshot.plans.filter((p:any)=>p.taskId===id).length,1);
        assert.ok(task.schedulePlanId); assert.equal(task.scheduleDispatch,undefined); assert.deepEqual(task.sessionIds,[]);
      }
      assert.equal(persisted.projects[projectId].tasks[journal].schedulePlanId,retained.id);
      assert.equal(persisted.projects[projectId].plans.find((p:any)=>p.id===retained.id).start,'10:45');
      assert.equal(persisted.projects[projectId].tasks[human].schedulePlanId,undefined);
    }
    memory.clear();
  }
  {
    const base = new LocalWorkdeckDataSource();
    const projectId = (await base.createProject({name:'独立选段派工'})).projectId!;
    const quote = '抵达京都后逛车站周边或市区';
    const noteSource = {noteId:'kyoto',lineIndex:0,selection:{offset:0,before:'',after:'',quote}};
    const dispatch = {agentId:'dsh',logic:[]};
    const calls: import('../src/data/runtimeContracts').RuntimeRunInput[] = [];
    const runtime = createRuntimeDataSource(base,{subscribe:()=>()=>{},scan:async()=>[],control:async()=>({}),run:async input=>{
      calls.push(input);
      return {connectionId:input.connectionId,runId:'run-'+input.taskId,sessionId:'source-'+input.taskId,acceptedAt:new Date().toISOString()};
    }});
    try {
      await runtime.registerAgent({id:'dsh',name:'Fixture',short:'F',color:'#667788'});
      assert((await runtime.bindRuntimeConnection('dsh',{connectionId:'fixture',tool:'dsh',projectPath:'/fixture',
        capabilities:{observe:true,dispatch:true,resume:true,usage:true,subAgents:true,sourceOpen:true,permissions:true}})).ok);
      const send=(requirement:string)=>sendNoteDispatch(runtime,{projectId,text:quote,origin:{
        key:noteSelectionTaskKey(noteSource,quote),noteSource,title:'京都笔记',assignment:{requirement},dispatch
      }});
      const [a,b]=await Promise.all([send('查古建筑和传统街区'),send('查京都北面的景点并排序')]);
      assert.ok(a.ok,a.message); assert.ok(b.ok,b.message); assert.notEqual(a.taskId,b.taskId);
      const snapshot=await base.load();
      for (const [receipt,own] of [[a,'查古建筑和传统街区'],[b,'查京都北面的景点并排序']] as const) {
        const task=snapshot.tasks[receipt.taskId!];
        assert.equal(task.sessionIds.length,1);
        const session=snapshot.sessions[task.sessionIds[0]];
        assert.equal(session.dispatchPhase,'acknowledged');
        assert.equal(session.source.sessionId,'source-'+task.id);
        assert.equal(session.runtime!.taskId,task.id);
        assert.deepEqual(task.noteWork?.units,[own]);
        assert.equal(task.inputs?.[0].noteSource?.selection?.quote,quote);
        assert.equal(snapshot.projectPlanning?.tasks[task.id]?.priority,'P2');
        assert.equal(task.noteIntakeRequested,undefined);
        const call=calls.find(row=>row.taskId===task.id)!;
        assert.equal(call.sourceSessionId,undefined);
        assert(call.prompt.includes(own) && call.prompt.includes(quote));
        assert(call.prompt.includes('项目记忆'));
      }
      assert.notEqual(calls[0].collaboration?.contextPackageId,calls[1].collaboration?.contextPackageId);
      const replay=await send('查古建筑和传统街区');
      assert.equal(replay.taskId,a.taskId);
      assert.equal(calls.length,2);
      // Earlier builds kept the selected sentence as the work unit and the real request in tags.
      for(const id of [a.taskId!,b.taskId!]){
        const task=snapshot.tasks[id];delete task.noteWork!.independent;task.noteIntakeRequested=true;
        task.noteWork!.units=[quote];task.inputs![0].noteCustomTags=[task.title];
      }
      assert.equal(noteWorkGuard(snapshot,b.taskId!),undefined);
      // Simulate the previous client on disk. A confirmed parallel start can be restored
      // after upgrading; an unanswered task or a declined parallel start must stay idle.
      const addLegacy=async (tag:string,answer?:string)=>{
        const result=await base.createTaskWithAttachments(quote,[],projectId,{key:noteSelectionTaskKey(noteSource,quote),
          analyzeOnArrival:true,title:'京都笔记',noteSource,dispatch:{...dispatch,customTags:[tag]}});
        assert.ok(result.ok,result.message);
        const id=result.taskId!;
        if(answer) base.mutateRuntimeProject(projectId,d=>{
          const inputId='priority-'+id;
          d.tasks[id].inputs!.push({id:inputId,at:new Date().toISOString(),text:'是否独立于同内容任务另行完成？\n'+answer});
          d.projectPlanning!.priorityAssessments![id]={taskId:id,status:'ranked',executionInputId:inputId};
        });
        return id;
      };
      const noAnswer=await addLegacy('没有提供确认');
      const declined=await addLegacy('不再需要', '不必同时完成');
      const confirmed=await addLegacy('查京都北面美术馆并排序','同时完成');
      const restored=await base.load();
      assert.equal(restored.tasks[confirmed].scheduleDispatch?.agentId,'dsh');
      assert.equal(restored.tasks[noAnswer].scheduleDispatch,undefined);
      assert.equal(restored.tasks[declined].scheduleDispatch,undefined);
      await runtime.syncRuntime();
      await runtime.syncRuntime();
      const after=await base.load();
      assert.equal(calls.length,3);
      assert.equal(after.tasks[confirmed].sessionIds.length,1);
      assert.equal(after.tasks[confirmed].scheduleDispatch,undefined);
      assert.equal(after.tasks[noAnswer].sessionIds.length,0);
      assert.equal(after.tasks[declined].sessionIds.length,0);
      assert.ok(calls[2].prompt.includes('查京都北面美术馆并排序'));
      for(const item of [a,b]) assert.deepEqual(after.tasks[item.taskId!].sessionIds,snapshot.tasks[item.taskId!].sessionIds);
    } finally {runtime.dispose(); memory.clear();}
  }
  let api = new LocalWorkdeckDataSource();
  const projectId = (await api.createProject({ name: "京都" })).projectId!;
  const settings = (note: string, text: string, logic: NoteLogicStep[] = []) => ({
    key: noteTaskKey(note, 0, text),
    title: note,
    noteSource: { noteId: note, lineIndex: 0 },
    dispatch: { agentId: "codex", logic },
  });
  const send = (note: string, text: string, logic: NoteLogicStep[] = []) =>
    api.createTaskWithAttachments(text, [], projectId, settings(note, text, logic));
  {
  const projectId = (await api.createProject({ name: '排期回归' })).projectId!;
  const requirement = '修复甘特图显示';
  const { dispatch: _agent, ...origin } = settings('schedule-test', requirement);
  const saved = await api.createTaskWithAttachments(requirement, [], projectId, origin);
  const taskIdForPlan = saved.taskId!;
  assert.ok(saved.ok && taskIdForPlan);
  const restarted = new LocalWorkdeckDataSource();
  const replay = await restarted.createTaskWithAttachments(requirement, [], projectId, origin);
  assert.equal(replay.taskId,taskIdForPlan);
  const readProject = async () => (await restarted.listProjects()).find(project=>project.project.id===projectId)!;
  const current = await readProject();
  const plans = current.plans.filter(plan=>plan.taskId===taskIdForPlan);
  assert.equal(plans.length,1);
  const [plan] = plans;
  assert.equal(plan.id,current.tasks[taskIdForPlan].schedulePlanId);
  assert.equal(current.tasks[taskIdForPlan].sessionIds.length,0);
  assert.equal(plan.timing,'immediate');
  assert.equal(plan.minutes,0);
  assert.equal(plan.reminder,undefined);
  const entry=scheduleEntries([],[current]).find(row=>'planId' in row && row.planId===plan.id)!;
  assert.equal(entry.at,Date.parse(current.tasks[taskIdForPlan].createdAt));
  assert.equal(entry.end,undefined);
  assert.equal(entry.remindAt,undefined);
  assert.equal(entry.taskUpdate,undefined,'saving the note to myself does not assign the task to an Agent');
  await restarted.completePlanFollowup(plan.id,true,projectId,'人工核对完成');
  assert.equal(scheduleEntries([],[await readProject()]).find(row=>'planId' in row && row.planId===plan.id)?.done,true);
  await restarted.completePlanFollowup(plan.id,false,projectId);
  const due=new Date(Date.now()+3*86400000).toISOString();
  await restarted.addPlanProgress(plan.id,'user-move','改到新的截止时间',projectId,{dueAt:due,expectedAt:entry.at});
  const moved=(await readProject()).plans.find(row=>row.id===plan.id)!;
  assert.equal(moved.start,plan.start); assert.equal(moved.reminder?.source,'manual');assert.equal(moved.reminder.at,due);

  await restarted.addPlanProgress(plan.id,'ordinary-update','等补充资料',projectId);
  const savedPlans=(await readProject()).plans;
  assert.equal(savedPlans.length,1);
  assert.equal(savedPlans[0].reminder?.at,due);
  await assert.rejects(restarted.addPlanProgress(plan.id,'stale','改期',projectId,{dueAt:due,expectedAt:entry.at}));
  await restarted.addPlan({...plan,date:'2030-01-02',start:'10:15',minutes:45},projectId);
  assert.deepEqual((await readProject()).plans.filter(row=>row.taskId===taskIdForPlan).map(row=>[row.id,row.date,row.start,row.minutes]),[[plan.id,'2030-01-02','10:15',45]]);
  let launches=0;
  const runtime = createRuntimeDataSource(restarted,{subscribe:()=>()=>{},scan:async()=>[],control:async()=>({}),run:async input=>({connectionId:input.connectionId,runId:'scheduled-'+ ++launches,sessionId:'source-'+launches,acceptedAt:new Date().toISOString()})});
  try {
    const agentId='dsh';
    await runtime.registerAgent({id:agentId,name:'Test',short:'T',color:'#526dc5'});
    assert((await runtime.bindRuntimeConnection(agentId,{connectionId:'test-only',tool:'dsh',projectPath:'/fixture',capabilities:{observe:true,dispatch:true,resume:true,usage:true,subAgents:true,sourceOpen:true,permissions:true}})).ok);
    const savedText='核对事先保存的待办';
    const source=settings('promote',savedText);
    const noteSource={...source.noteSource,todoId:'old-todo'};
    const savedDue='2035-01-02T07:30:00.000Z';
    const firstSave=await restarted.createTaskWithAttachments(savedText,[],projectId,{...source,noteSource,dispatch:undefined,sourceDueAt:savedDue});
    let savedPlan=(await readProject()).plans.find(row=>row.taskId===firstSave.taskId)!;
    assert.equal(savedPlan.reminder?.at,savedDue);assert.equal(savedPlan.reminder.source,'note');
    const promoted=await sendNoteDispatch(runtime,{projectId,text:savedText,origin:{...source,noteSource,dispatch:{agentId,logic:[]},schedule:{date:'2099-01-03',start:'08:00'}}});
    assert.ok(promoted.deferred); assert.equal(promoted.taskId,firstSave.taskId);
    const promotedPlan=(await readProject()).plans.find(row=>row.taskId===firstSave.taskId)!;
    assert.equal(promotedPlan.id,savedPlan.id);assert.equal(promotedPlan.timing,'scheduled');assert.equal(promotedPlan.minutes,0);assert.equal(promotedPlan.reminder,undefined);
    assert.equal((await readProject()).tasks[firstSave.taskId!].scheduleDispatch?.agentId,agentId);
    const text='核对测试报表';
    const receipt=await sendNoteDispatch(runtime,{projectId,text,origin:{...settings('due-test',text),dispatch:{agentId,logic:[]},schedule:{date:'2099-01-02',start:'09:00',minutes:30}}});
    assert(receipt.ok,receipt.message);await runtime.syncRuntime();assert.equal(launches,0);
    const due=(await readProject()).plans.find(row=>row.taskId===receipt.taskId)!;
    await restarted.addPlan({...due,date:'2020-01-02'},projectId);
    await Promise.all([runtime.syncRuntime(),runtime.syncRuntime()]);assert.equal(launches,1);
    await runtime.syncRuntime();assert.equal(launches,1);
    assert.equal((await readProject()).tasks[taskIdForPlan].sessionIds.length,0);
  } finally { runtime.dispose(); }
  await restarted.setTaskOwner(taskIdForPlan,'agent');
  await restarted.completePlanFollowup(plan.id,true,projectId,'人工完成了这条跟进日程');
  const afterSchedule=(await readProject());
  assert.ok(scheduleEntries([],[afterSchedule]).find(row=>'planId' in row && row.planId===plan.id)?.done);
  assert.equal(afterSchedule.tasks[taskIdForPlan].completion,null,'日程完成不等于验收任务');
  await restarted.completePlanFollowup(plan.id,false,projectId);
  assert.equal((await readProject()).tasks[taskIdForPlan].schedulePlanId,plan.id);
  const readStage=async()=>{
    const snapshot=await readProject(), entries=scheduleEntries([],[snapshot]).filter(row=>'planId' in row && row.planId===plan.id);
    assert.equal(entries.length,1);
    const cards=homeBoardCards([snapshot],[],new Map(),Date.now()).filter(card=>card.taskId===taskIdForPlan);
    assert.equal(cards.length,1);assert.deepEqual(cards[0].schedule,entries);
    assert.equal(boardCardStatus(cards[0]),entries[0].taskUpdate?.status);
    return {snapshot,entry:entries[0],alerts:selectProductAttention([snapshot]).filter(row=>row.taskId===taskIdForPlan && row.kind==='review')};
  };
  for (const [title,verdict] of [['第一版','needs_changes'],['第二版','accepted']] as const) {
    assert((await restarted.saveTaskOutput({taskId:taskIdForPlan,title,body:title+'核验正文',status:'published'})).ok);
    const {snapshot,entry,alerts}=await readStage();
    assert.equal(entry.taskUpdate?.status,'待确认');assert.equal(alerts.length,1);
    const artifact=entry.taskUpdate!.artifactId!, view=deliveryReview(snapshot,artifact)!;
    assert.equal(view.artifact.title,title);assert(view.reviewable);
    const review=await restarted.collaborate(deliveryReviewCommand(snapshot,artifact,verdict,view.spec!.criteria.map(()=>verdict==='accepted'),'核对本版'));
    assert(review.ok,review.message);
    const next=await readStage();assert.equal(next.entry.taskUpdate?.status,verdict==='accepted'?'已完成':'受阻');assert.equal(next.alerts.length,0);
    assert.equal(next.entry.taskUpdate?.artifactId,verdict==='accepted'?artifact:undefined);
    if(verdict==='needs_changes') {
      await restarted.setTaskOwner(taskIdForPlan,'agent');
      restarted.mutateRuntimeProject(projectId,draft=>{const claim=act(draft,taskIdForPlan,'claim',{executor:'codex',runId:'schedule-test-rework'});assert(claim.ok,claim.message);});
      const queued=await readStage();
      assert.equal(queued.snapshot.collaboration!.runs['schedule-test-rework'].status,'queued');
      assert.equal(queued.entry.taskUpdate?.status,'进行中');assert.equal(queued.alerts.length,0);
      restarted.mutateRuntimeProject(projectId,draft=>{
        const started=act(draft,taskIdForPlan,'run_status',{runId:'schedule-test-rework',status:'running'});
        assert(started.ok,started.message);
      });
      const resumed=await readStage();assert.equal(resumed.entry.taskUpdate?.status,'进行中');assert.equal(resumed.alerts.length,0);
      for (const [status,label] of [['waiting_permission','待确认'],['waiting_input','待确认'],['paused','受阻'],['running','进行中']]) {
        restarted.mutateRuntimeProject(projectId,draft=>{
          const update=act(draft,taskIdForPlan,'run_status',{runId:'schedule-test-rework',status});
          assert(update.ok,update.message);
        });
        const step=await readStage();
        assert.equal(step.entry.taskUpdate?.status,label);
        assert.equal(step.entry.done,false);
      }
    } else assert(next.entry.completedAt);
  }
  // The pre-restart instance has a stale directory. Continue with the writer
  // that actually recorded the plan and the accepted deliverable.
  api = restarted;
  }
  await api.switchProject(projectId);
  for (const text of ["增加导出按钮","让列表支持拖拽排序","选中原图后可以复制到微信","添加夜间模式","打包页面资源"]) {
    const spec = noteRequirement(text);
    assert.notEqual(spec.deliverable,noteReplyDelivery,text);
    assert.ok(spec.criteria.includes(text));
  }
  for (const text of ["把「添加夜间模式」翻译成英文","比较京都和大阪两条路线","只解释如何修改代码"]) {
    assert.equal(noteRequirement(text).deliverable,noteReplyDelivery,text);
  }
  assert.deepEqual(noteRequirement("需求：导出清单\n背景：月底核对库存\n验收标准：\n- 列名保留\n- 共有四列\n交付物：库存表.xlsx"), {
    title:"导出清单",goal:"导出清单",information:"月底核对库存",criteria:["列名保留","共有四列"],deliverable:"库存表.xlsx"
  });
  const [first, second] = await Promise.all([
    send("a", "核对京都班次"),
    send("b", "请核实一下京都班次"),
  ]);
  assert.equal(first.dispatchMode, "start");
  assert.equal(second.dispatchMode, "joined");
  assert.equal(second.taskId, first.taskId);
  const firstId = first.taskId!;
  let snapshot = await api.load();
  assert.deepEqual(snapshot.noteWorkChanges?.[0].noteIds.sort(), ["a", "b"]);
  const split = await send("c", "- 核对京都班次\n- 比较酒店价格");
  assert.equal(split.dispatchMode, "split");
  snapshot = await api.load();
  assert.deepEqual(snapshot.tasks[split.taskId!].noteWork?.units, ["比较酒店价格"]);
  assert.equal(snapshot.tasks[split.taskId!].originalTitle, "比较酒店价格");
  const titleJobs = Object.values(snapshot.intelligence!.jobs).filter(job => job.kind === "title");
  assert.equal(titleJobs.length, 2, "a joined source must reuse the original naming request");
  const splitTitleJob = titleJobs.find(job => "taskId" in job.input && job.input.taskId === split.taskId);
  assert(splitTitleJob && "goal" in splitTitleJob.input);
  assert.equal(splitTitleJob.input.goal, "比较酒店价格", "the model names only the task's assigned portion");
  assert.deepEqual(
    snapshot.tasks[firstId].inputs?.map((i) => i.noteSource?.noteId),
    ["a", "b", "c"],
  );
  assert(!noteWorkGuard(snapshot, split.taskId!));
  assert((await send("c", "- 核对京都班次\n- 比较酒店价格")).dispatchMode === "existing");
  const restored = new LocalWorkdeckDataSource();
  const restoredSnapshot = await restored.load();
  assert.deepEqual(restoredSnapshot.noteWorkChanges, snapshot.noteWorkChanges);
  assert.equal(
    (
      await restored.createTaskWithAttachments(
        "请核实一下京都班次",
        [],
        projectId,
        settings("b", "请核实一下京都班次"),
      )
    ).dispatchMode,
    "joined",
  );
  assert.equal((await restored.load()).tasks[firstId].inputs?.length, 3);
  api = restored;
  const exported = exportCollaboration(restoredSnapshot);
  assert.match(exported.ledger, /比较酒店价格/);
  assert.match(exported.ledger, /重复部分已让给原任务/);
  assert.doesNotMatch(exported.blackboard, /重复部分已让给原任务/);
  const alternative: NoteLogicStep[] = [
    {
      id: "edge",
      from: "1",
      to: "2",
      fromTitle: "京都",
      toTitle: "大阪",
      label: "前往",
      detail: "依照车次",
    },
  ];
  const tagged = { ...settings("labels","汇总票价",alternative), customTags:["只写人民币"] };
  const selected = {...tagged,dispatch:{...tagged.dispatch,customTags:tagged.customTags}};
  assert(validNoteDispatch(selected.dispatch));
  assert(!validNoteDispatch({...selected.dispatch,customTags:[""]}));
  const taggedSend = await api.createTaskWithAttachments("汇总票价",[],projectId,selected);
  assert.equal(taggedSend.dispatchMode,"start");
  assert.deepEqual((await api.load()).tasks[taggedSend.taskId!].inputs![0].noteCustomTags,tagged.customTags);
  const changed = await api.createTaskWithAttachments("汇总票价",[],projectId,{
    ...selected,dispatch:{...selected.dispatch,customTags:["只写日元"]}
  });
  assert.equal(changed.dispatchMode,"conflict","a changed user instruction requires its own scope");
  const otherText="核对景点";
  const other=settings("shared-path",otherText);
  const taggedWriter=await api.createTaskWithAttachments(otherText,[],projectId,{...other,dispatch:{...other.dispatch,customTags:["写入 routes.csv"]}});
  assert.equal(taggedWriter.dispatchMode,"start");
  assert.equal((await send("path-overlap","修改 routes.csv 的首行")).dispatchMode,"conflict");
  const prompt = noteLogicPrompt(alternative,tagged.customTags);
  assert.match(prompt,/依照车次/);
  assert.match(prompt,/用户补充\n- 只写人民币/);
  const group = {id:"r",noteIds:["1","2"],title:"京都 → 大阪",steps:alternative};
  assert.deepEqual(findNoteLogicGroups([group],"京阪 依车"),[group]);
  assert.deepEqual(findNoteLogicGroups([group],"冰岛"),[]);
  const held = await send("d", "核对京都班次", alternative);
  assert.equal(held.dispatchMode, "conflict");
  snapshot = await api.load();
  assert.equal(
    act(snapshot, held.taskId!, "claim", { executor: "codex" }).code,
    "NOTE_WORK_OVERLAP",
  );
  assert.equal((await send("e", "不要核对京都班次")).dispatchMode, "start");
  const file = await send("f", "更新 trip.md 的班次");
  assert.equal(file.dispatchMode, "start");
  const writer = await send("g", "修改 trip.md 的住宿");
  assert.equal(writer.dispatchMode, "conflict");
  const quotedFile = await send("path1", "更新「资料/我的 交通.xlsx」");
  assert.equal(quotedFile.dispatchMode, "start");
  assert.equal((await send("path2", "修改“资料/旧/../我的 交通.xlsx”")).dispatchMode, "conflict");
  const lateWriter = (await api.createTaskWithAttachments("编辑 trip.md 的图例", [], projectId))
    .taskId!;
  await api.setTaskOwner(lateWriter, "agent");
  snapshot = await api.load();
  assert(act(snapshot, file.taskId!, "claim", { executor: "codex", runId: "file-owner" }).ok);
  assert.equal(
    act(snapshot, lateWriter, "claim", { executor: "codex", runId: "late-writer" }).code,
    "NOTE_WORK_OVERLAP",
  );
  const read = await send("h", "阅读 trip.md 的住宿");
  assert.equal(read.dispatchMode, "start");
  failSave = true;
  await assert.rejects(send("failed", "核对京都班次"), /未保存/);
  failSave = false;
  assert(
    !(await api.load()).tasks[firstId].inputs?.some(
      (input) => input.noteSource?.noteId === "failed",
    ),
  );
  const p2 = (await api.createProject({ name: "独立项目" })).projectId!;
  assert.equal(
    (await api.createTaskWithAttachments("核对京都班次", [], p2, settings("a", "核对京都班次")))
      .dispatchMode,
    "start",
  );
  assert(!(await api.load()).noteWorkChanges?.length);
  const writersProject = (await api.createProject({ name: "写入范围检查" })).projectId!;
  const dispatchWriter = (text: string) =>
    api.createTaskWithAttachments(text, [], writersProject, settings(text, text));
  const knownA = await dispatchWriter("编辑 a.md 的日期");
  const knownB = await dispatchWriter("编辑 b.md 的署名");
  assert.equal(knownA.dispatchMode, "start");
  assert.equal(knownB.dispatchMode, "start");
  const moreNamed = await dispatchWriter("更新 edit.md和d.md");
  assert.equal(moreNamed.dispatchMode, "start");
  assert.equal((await dispatchWriter("修改 d.md 的日期")).dispatchMode, "conflict");
  const unnamed = await dispatchWriter("修改项目配置文件");
  assert.equal(unnamed.dispatchMode, "conflict");
  assert.match(unnamed.message!, /尚未指明目标文件/);
  assert.equal((await dispatchWriter("更新 c.md 的内容")).dispatchMode, "conflict");
  const anotherUnnamed = await dispatchWriter("重构旧版代码");
  assert.equal(anotherUnnamed.dispatchMode, "conflict");
  for (const text of [
    "阅读 a.md 并总结",
    "撰写摘要",
    "生成一段回复",
    "生成代码示例",
    "说明如何修改配置文件",
    "不要修改项目配置文件",
  ]) {
    assert.equal((await dispatchWriter(text)).dispatchMode, "start", text);
  }
  api = new LocalWorkdeckDataSource();
  const heldSnapshot = await api.load();
  assert(heldSnapshot.tasks[unnamed.taskId!].noteWork!.waitsFor.includes(knownA.taskId!));
  assert(heldSnapshot.tasks[unnamed.taskId!].noteWork!.waitsFor.includes(knownB.taskId!));
  assert(
    heldSnapshot.noteWorkChanges!.some(
      (change) => change.taskId === unnamed.taskId && change.kind === "conflict",
    ),
  );
  assert(act(heldSnapshot, knownA.taskId!, "claim", { executor: "codex" }).ok);
  assert(act(heldSnapshot, knownB.taskId!, "claim", { executor: "codex" }).ok);
  // Pre-existing reservations need the same check at claim, even without a saved wait.
  heldSnapshot.tasks[unnamed.taskId!].noteWork!.waitsFor = [];
  assert.equal(
    act(heldSnapshot, unnamed.taskId!, "claim", { executor: "codex" }).code,
    "NOTE_WORK_OVERLAP",
  );
  await api.switchProject(projectId);
  const testText = "- 核对京都站时间\n- 汇总行李限额";
  const live = await send("live", testText);
  const manual = (await api.createTaskWithAttachments("请帮我核实一下京都站时间", [], projectId))
    .taskId!;
  await api.setTaskOwner(manual, "agent");
  snapshot = await api.load();
  const id = live.taskId!;
  const claim = act(snapshot, id, "claim", { executor: "codex", runId: "run-test" });
  assert(claim.ok, claim.message);
  assert.match(claim.context!.prompt, /汇总行李限额/);
  assert.match(claim.context!.prompt, /请帮我核实一下京都站时间/);
  const actor: CollaborationActor = {
    kind: "runtime",
    runId: "run-test",
    claimEpoch: snapshot.collaboration!.runs["run-test"].claimEpoch,
  };
  const checkpoint = {
    runId: "run-test",
    completed: [],
    remaining: ["汇总行李限额"],
    note: "改做其余工作",
    overlap: {
      taskId: manual,
      mine: "核对京都站时间",
      theirs: "请帮我核实一下京都站时间",
      reason: "同一站同一时间核查",
    },
  };
  assert.equal(
    act(
      snapshot,
      id,
      "checkpoint",
      { ...checkpoint, overlap: { ...checkpoint.overlap, taskId: "other-project" } },
      actor,
    ).ok,
    false,
  );
  const report = act(snapshot, id, "checkpoint", checkpoint, actor, "checkpoint-1");
  assert(report.ok, report.message);
  assert.deepEqual(snapshot.tasks[id].noteWork?.units, ["汇总行李限额"]);
  assert.match(renderNoteWorkBoundary(snapshot, id), /不要重复：核对京都站时间/);
  assert.equal(snapshot.tasks[manual].inputs?.at(-1)?.noteSource?.noteId, "live");
  assert.equal(snapshot.noteWorkChanges?.at(-1)?.kind, "split");
  const uncertain = act(
    snapshot,
    id,
    "checkpoint",
    {
      ...checkpoint,
      overlap: { ...checkpoint.overlap, mine: "汇总行李限额", reason: "两份旅行材料可能相近" },
    },
    actor,
  );
  assert(uncertain.ok, uncertain.message);
  assert.deepEqual(snapshot.tasks[id].noteWork?.units, ["汇总行李限额"]);
  assert.equal(snapshot.noteWorkChanges?.at(-1)?.kind, "conflict");
  const luggage = (await api.createTaskWithAttachments("汇总行李限额", [], projectId)).taskId!;
  await api.setTaskOwner(luggage, "agent");
  const registered = await api.load();
  snapshot.tasks[luggage] = structuredClone(registered.tasks[luggage]);
  ensureCollaboration(snapshot);
  const ceded = act(
    snapshot,
    id,
    "checkpoint",
    {
      ...checkpoint,
      remaining: [],
      overlap: {
        taskId: luggage,
        mine: "汇总行李限额",
        theirs: "汇总行李限额",
        reason: "原任务已包含同一交付",
      },
    },
    actor,
  );
  assert(ceded.ok, ceded.message);
  assert(noteWorkGuard(snapshot, id));
  assert.equal(
    act(snapshot, id, "submit", { title: "重复回报", body: "不要覆盖原任务" }, actor).code,
    "NOTE_WORK_OVERLAP",
  );
  const plan = await send("plan", "规划京都行程，整理交通和住宿");
  snapshot = await api.load();
  const planId = plan.taskId!;
  const planClaim = act(snapshot, planId, "claim", { executor: "codex", runId: "plan-run" });
  assert(planClaim.ok, planClaim.message);
  const generatedStep = act(
    snapshot,
    planId,
    "checkpoint",
    {
      runId: "plan-run",
      note: "发现需要核对具体班次",
      completed: [],
      remaining: ["请核对京都班次", "收集酒店地址"],
    },
    {
      kind: "runtime",
      runId: "plan-run",
      claimEpoch: snapshot.collaboration!.runs["plan-run"].claimEpoch,
    },
  );
  assert(generatedStep.ok, generatedStep.message);
  assert.deepEqual(snapshot.collaboration!.checkpoints.at(-1)?.remaining, ["收集酒店地址"]);
  assert.deepEqual(snapshot.tasks[planId].noteWork?.units, ["规划京都行程，整理交通和住宿"]);
  assert.match(renderNoteWorkBoundary(snapshot, planId), /不要重复：请核对京都班次/);
  assert.equal(snapshot.noteWorkChanges?.at(-1)?.title, "执行中已让出重复步骤");
  console.log(
    "note work sharing: concurrent ownership, exact and partial joins, durable notices and rollback, project isolation, write conflicts, and authenticated mid-run changes",
  );
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
