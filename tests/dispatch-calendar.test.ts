import assert from 'node:assert/strict';
import {dispatchableProfiles,reusableAgentProfiles} from '../src/integration/agentProfiles';
import {SampleWorkdeckDataSource} from '../src/data/repository';
import {taskSchedules,scheduleFollowUps} from '../src/data/projections/taskSchedule';
import {createScheduleTodo,readKnowledge} from '../src/data/knowledgeStore';
import {registerProjectTodo} from '../src/data/projectTodo';
import {projectNoteReceipts,receiptSelection} from '../src/data/noteReceipts';
import {scheduleEntries} from '../src/data/agendaSchedule';
import {readTaskBriefFields} from '../src/data/taskBriefFields';
import {blankNote} from '../src/components/knowledge/noteDraft';
import {prepareArrangement,syncArrangement,dispatchArrangement} from '../src/data/workArrangement';
import {checkBatch,intakeFingerprint} from '../src/data/workIntake';
import {plan,setup,until} from './parallel-fixture';

Object.defineProperty(globalThis,'window',{value:new EventTarget()});
const path='/test';
const valid={tool:'codex' as const,agentId:'codex',connectionId:'c',projectPath:path,capabilities:{dispatch:true}};
const buddy={...valid,tool:'workbuddy' as const,agentId:'workbuddy',connectionId:'w'};
const candidates=[valid,buddy];
assert.deepEqual(dispatchableProfiles(candidates,[]),[]);
assert.deepEqual(dispatchableProfiles(candidates,[valid,{...buddy,capabilities:{dispatch:false}}]),[valid]);
assert.deepEqual(dispatchableProfiles(candidates,[{...valid,agentId:'stale'},{...buddy,connectionId:'stale'}]),[]);
assert.deepEqual(dispatchableProfiles(candidates,[{...valid,health:{status:'unavailable',connectionId:'c',checkedAt:new Date().toISOString(),
  expiresAt:new Date(Date.now()+30000).toISOString(),canStart:false,checks:[]}},buddy]),[buddy]);
assert.deepEqual(dispatchableProfiles([...candidates,valid],candidates),candidates);
assert.equal(reusableAgentProfiles([valid,{...valid,model:'conflict'}]).profiles.length,0);

async function run(){
  const {api,base,driver,projectId,read,start,send}=await setup();
  const profiles=(['codex','antigravity'] as const).map(tool=>({id:tool,tool,connectionId:'test-'+tool,capabilities:{dispatch:true}}));
  driver.dispatchProfiles=()=>profiles.slice(0,1);
  assert.equal((await send(start)).ok,false);
  assert.equal(driver.records.length,0);
  let reads=0;
  driver.dispatchProfiles=()=>++reads===1?profiles:profiles.slice(0,1);
  assert.equal((await send(start)).ok,false);
  assert.equal(driver.records.length,0);
  driver.dispatchProfiles=()=>profiles;
  const title='筹备内部会议';
  const first=await createScheduleTodo(title,'2032-05-20','15:00','Asia/Shanghai','a');
  await createScheduleTodo(title,'2032-05-20','18:00','Asia/Shanghai','b');
  const id=await registerProjectTodo(api,projectId,first);
  assert.equal(await registerProjectTodo(api,projectId,first),id);
  const next=await api.createTaskWithAttachments('补充会场建议',[],projectId,undefined,'manual',readTaskBriefFields({materialRequestId:'follow-cal',background:'',plan:'',deliverable:'',criteria:[]}),{followUp:{projectId,taskId:id}});
  assert.ok(next.taskId,next.message);
  const {notes}=await readKnowledge();
  const s=await read();
  const schedules=(task:string)=>taskSchedules([s],notes,projectId,task);
  assert.deepEqual(schedules(id).map(row=>[row.slot.todoId,row.inherited]),[['a',false]]);
  assert.deepEqual(schedules(next.taskId).map(row=>[row.slot.todoId,row.inherited]),[['a',true]]);
  const entries=scheduleEntries(notes,[s]);
  const row=(key:string)=>entries.find(e=>'todoId' in e&&e.todoId===key)!;
  assert.deepEqual(scheduleFollowUps(s,row('a')).map(t=>t.id),[next.taskId]);
  assert.deepEqual(scheduleFollowUps(s,row('b')),[]);
  assert.deepEqual(taskSchedules([s],notes,'unrelated',id),[]);
  {
    const copy=structuredClone(s),child=copy.tasks[next.taskId];
    child.owner='agent';
    const third=copy.tasks.third={...child,id:'third',followUp:{projectId,taskId:child.id}};
    SampleWorkdeckDataSource.fillAgentSchedules(copy);
    assert.equal(copy.plans.some(p=>p.taskId===child.id||p.taskId===third.id),false);
    assert.deepEqual(taskSchedules([copy],notes,projectId,third.id).map(e=>e.slot.todoId),['a']);
    assert.deepEqual(scheduleFollowUps(copy,row('a')).map(r=>r.id),[child.id,third.id]);
    child.followUp={projectId,taskId:third.id};
    assert.deepEqual(taskSchedules([copy],notes,projectId,third.id),[]);
    child.followUp={projectId,taskId:id};
    child.due={date:'2032-05-21',time:'09:15',precision:'time',rawText:'5月21日 09:15'};
    SampleWorkdeckDataSource.fillAgentSchedules(copy);
    const planned=copy.plans.filter(p=>p.taskId===child.id);
    assert.equal(planned.length,1);
    assert.equal(child.schedulePlanId,planned[0].id);
    assert.deepEqual(scheduleFollowUps(copy,row('a')).map(r=>r.id),[child.id]);
    delete child.due;
    planned[0].title='我手动保留的日程';
    planned[0].timing='scheduled';
    const saved=structuredClone(planned);
    SampleWorkdeckDataSource.fillAgentSchedules(copy);
    assert.deepEqual(copy.plans.filter(p=>p.taskId===child.id),saved);
    assert.equal(copy.plans.filter(p=>p.taskId===third.id).length,0);
  }

  const anchor=projectNoteReceipts([s],notes).get(first.noteId)!.find(a=>a.sources?.some(t=>t.taskId===id))!;
  assert.equal(receiptSelection(anchor,notes.find(n=>n.id===first.noteId)!.body)?.offset,0);
  const batch={project:projectId,title:'会议组织',request:'整理会议预算和交通',expectedRevision:s.projectPlanning?.revision??0,linked:[],
    jobs:[{title:'梳理资料',agentId:plan.coordinatorId,parallel:plan},{title:'统计参会名单'}]};
  assert.throws(()=>checkBatch(s,{...batch,jobs:[{...batch.jobs[0],agentId:'other'}]}),/主 Agent/);
  assert.notEqual(intakeFingerprint('n',batch),intakeFingerprint('n',{...batch,jobs:[{title:'梳理资料',agentId:plan.coordinatorId},batch.jobs[1]]}));
  const note=await prepareArrangement(base,{blank:blankNote(),batch,refs:[],clips:[]});
  const receipt=await syncArrangement(base,note);
  assert.equal(receipt.dispatch.length,1);
  const task=receipt.dispatch[0];
  assert.deepEqual(receipt.plans.get(task),plan);
  const noRuntime=await dispatchArrangement(base,receipt);
  assert.equal(noRuntime.failed.length,1);
  assert.equal(driver.records.length,0);
  const sent=await dispatchArrangement(api,receipt);
  assert.deepEqual(sent.failed,[]);
  assert.deepEqual(sent.started,[task]);
  assert.deepEqual(driver.records.map(r=>r.taskId),[task]);
  const root=driver.records[0];
  assert(root.masterTurn);
  const input=JSON.parse(root.prompt!.split('\n').find(line=>line.startsWith('{"goal"')&&line.includes('"roster"'))!);
  driver.reply(0,JSON.stringify({turn:root.masterTurn,objective:'梳理资料',actions:'分别核对',method:'逐份核准',
    overlap:'按明细核对',criteria:['保留来源'],assignments:plan.assignments.map((a,i)=>({agent:'A'+(i+1),
      instruction:a.instruction,boundary:'只核对本项',quote:input.goal.slice(0,24)}))}));
  await until(async()=>driver.records.length===3,'按日程中指定的名单分工');
  assert.deepEqual(driver.records.map(r=>r.taskId),[task,task,task]);
  await dispatchArrangement(api,receipt);
  assert.equal(driver.records.length,3);
  api.dispose();
  console.log('PASS connected roster, mid-flight disconnect, exact agenda links, anchored repeated text, scoped parallel intake and no replay');
}
void run().catch(e=>{console.error(e);process.exitCode=1;});
