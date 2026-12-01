import assert from 'node:assert/strict';
import { LocalWorkdeckDataSource } from '../src/data/repository';
import { sendNoteDispatch } from '../src/data/sendNoteDispatch';
import { noteTaskKey } from '../src/data/noteTaskSource';
import { emptyKnowledge, parseKnowledge } from '../src/data/knowledgeNotes';
import { canvasWorkflowPlan } from '../src/data/canvasWorkflow';
import { noteTaskIntake, recordNoteTaskIntake, type IntakeReport } from '../src/data/noteTaskIntake';
import { readWorkbenchTaskBrief } from '../src/data/workbenchTaskBrief';
import { projectDiscussionRecords } from '../src/data/projectRelayMemory';
import { methodBoards } from '../src/data/methodBoards';
import { noteWorkGuard } from '../src/data/noteWorkSharing';
import type { Session } from '../src/data/types';
import { ensureCollaboration } from '../src/data/collaboration';

async function run(){
  const stored=new Map<string,string>();
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:(key:string)=>stored.get(key)??null,setItem:(key:string,value:string)=>stored.set(key,value),removeItem:(key:string)=>stored.delete(key),
  }});
  const local=new LocalWorkdeckDataSource();
  const project=(await local.createProject({name:'街区书店'})).projectId!;
  const text='复核访谈记录里的时间',origin={analyzeOnArrival:true,title:'走访记录',key:noteTaskKey('访谈',0,text),
    noteSource:{noteId:'访谈',lineIndex:0},dispatch:{agentId:'codex',logic:[]}};
  const claimed=await sendNoteDispatch({
    createTaskWithAttachments:local.createTaskWithAttachments.bind(local),listProjects:local.listProjects.bind(local),
    dispatchProjectTask:async()=>{throw Error('分析建任务时不应启动执行');},
  },{projectId:project,text,origin});
  assert.ok(claimed.ok,claimed.message);
  const id=claimed.taskId!, snapshot=(await local.listProjects()).find(s=>s.project.id===project)!;
  const task=snapshot.tasks[id];
  const peerId='older-review';
  const peer=structuredClone(task);
  peer.id=peerId;
  peer.title='待验收的旧任务';
  peer.sessionIds=['old-execution'];
  snapshot.tasks[peerId]=peer;
  task.noteWork!.waitsFor=[peerId];
  snapshot.sessions['old-execution']={status:'paused',dispatchPhase:'acknowledged',
    runtime:{purpose:'execution',stoppedConfirmed:true}} as Session;
  assert.equal(noteWorkGuard(snapshot,id),undefined);
  snapshot.sessions['old-execution'].runtime!.stoppedConfirmed=false;
  assert.match(noteWorkGuard(snapshot,id)??'',/待验收的旧任务/);
  snapshot.sessions['old-execution'].runtime!.stoppedConfirmed=true;
  delete snapshot.tasks[peerId];

  assert.equal(task.noteIntakeRequested,true);
  assert.equal(task.scheduleDispatch,undefined);
  assert.deepEqual(task.sessionIds,[]);
  assert.ok(task.inputs?.some(i=>i.noteSource?.noteId==='访谈'&&i.text.endsWith(text)));
  const collaboration=ensureCollaboration(snapshot), owner=collaboration.tasks[id];
  const spec=collaboration.specs.find(s=>s.key===id&&s.revision===owner.specRevision)!;
  spec.criteria=['保留录音时间码'];
  const at='2026-01-02T13:00:00Z';
  const report:IntakeReport={background:'已有访谈材料，需要核对摘录。',acceptancePlan:'用原录音逐句复核。',criteria:['每条有出处'],
    steps:[{title:'摘录',action:'列出需要核对的句子',output:'摘录清单'},{title:'复核',action:'逐条标记出处',output:'已核对的清单'}],
    conclusion:'先列出原话，再听一次录音确认。'};
  const library=emptyKnowledge();
  const ready={at,attempt:'first',status:'ready' as const,report,existingCriteria:spec.criteria,sessionId:'isolated'};
  assert.equal(recordNoteTaskIntake(library,project,'街区书店',id,task.title,{at,attempt:'first',status:'working'}),true);
  assert.equal(recordNoteTaskIntake(library,project,'街区书店',id,task.title,{...ready,attempt:'stale'}),false);
  assert.equal(noteTaskIntake(library,project,id)?.status,'working');
  assert.equal(recordNoteTaskIntake(library,project,'街区书店',id,task.title,ready,'connected'),true);
  assert.equal(recordNoteTaskIntake(library,project,'街区书店',id,task.title,ready,'connected'),false);
  const reread=parseKnowledge(JSON.stringify(library)), record=noteTaskIntake(reread,project,id)!;
  assert.equal(noteTaskIntake(reread,'elsewhere',id),undefined);
  assert.equal(record.report?.conclusion,report.conclusion);
  assert.equal(record.taskTitle,task.title);
  assert.equal(methodBoards(reread).length,1);
  assert.equal(reread.taskWorkflowLinks?.[JSON.stringify([project,id,null])].id,record.boardId);
  const plan=canvasWorkflowPlan(reread,record.boardId!);
  assert.deepEqual(plan.cards.flatMap(c=>c.methodCall?.steps??[]),report.steps.map(s=>s.action));
  assert.deepEqual(plan.targets.map(r=>r.title),['验收结果']);
  for(const criterion of [...report.criteria,...spec.criteria])assert.ok(plan.targets[0].expectation.includes(criterion));
  assert.equal(plan.links.length,3);
  const second='second-task';
  recordNoteTaskIntake(reread,project,'街区书店',second,'新问题',{at,attempt:'second',status:'working'});
  recordNoteTaskIntake(reread,project,'街区书店',second,'新问题',{...ready,attempt:'second'},'connected');
  assert.equal(reread.inspirationBoards?.active?.id,record.boardId);
  assert.equal(methodBoards(parseKnowledge(JSON.stringify(reread))).length,2);
  const dispatch=readWorkbenchTaskBrief(snapshot,reread,id,undefined,true)!;
  for(const term of [report.background,report.acceptancePlan,...report.criteria,...spec.criteria,...report.steps.map(s=>s.action)])assert.ok(dispatch.prompt.includes(term),term);
  const chat=projectDiscussionRecords(project,reread.notes).chat!;
  assert.equal(chat.length,2);assert.equal(chat[0].answer,report.conclusion);
  assert.doesNotMatch(chat[0].answer!,/attachment:/);
}
void run().catch(error=>{console.error(error);process.exitCode=1;});
