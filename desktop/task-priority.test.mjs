import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {createPriorityWorker} from './app/task-priority.mjs';

const verdict={priority:'P0',reason:'后续工作依赖这项确认',question:''};
function setup(reply,canStart) {
  const snapshot={project:{id:'p'},tasks:{a:{inputs:[]}},projectPlanning:{revision:0,tasks:{a:{end:'2026-12-18'}},
    priorityAssessments:{a:{taskId:'a',status:'queued'}}}};
  const calls=[];
  const worker=createPriorityWorker({canStart,read:async()=>snapshot,mutate:(_,fn)=>fn(snapshot),context:()=>({target:'a'}),
    connection:()=>({tool:'codex',connectionId:'agent'}),
    assist:async input=>{
      calls.push(input);
      return {...input,sourceSessionId:'isolated',contextPolicy:'new-isolated-session',toolPolicy:'read-only-isolated',output:await reply(input,snapshot,calls.length)};
    }});
  const status=()=>snapshot.projectPlanning.priorityAssessments.a;
  const until=async predicate=>{
    for(let i=0;i<150;i++){if(predicate())return;await wait(10);}
    assert.fail('priority worker did not settle');
  };
  return {snapshot,worker,calls,status,until};
}
test('background clarification resumes the same task, writes only its priority, and rejects duplicate answers',async()=>{
  const {snapshot,worker,calls,status,until}=setup((_input,_snapshot,count)=>count===1?{priority:'',reason:'',question:'是否阻塞出行？'}:verdict);
  worker.notify('p');worker.notify('p');
  await until(()=>status().status==='question');
  assert.equal(calls.length,1);
  assert.equal(calls[0].kind,'task-priority');
  const answer={projectId:'p',taskId:'a',question:status().question,answer:'阻塞整个行程'};
  worker.answer(answer);
  assert.throws(()=>worker.answer(answer),/问题已更新/);
  await until(()=>status().status==='ranked');
  assert.equal(calls.length,2);assert.match(calls[1].prompt,/阻塞整个行程/);
  assert.deepEqual(snapshot.projectPlanning.tasks.a,{end:'2026-12-18',priority:'P0'});
});
test('timeout is persisted with a backoff and a manual change wins a late reply',async()=>{
  const failure=setup(()=>{throw Object.assign(Error(),{incident:'network'});});
  failure.worker.notify('p');
  await failure.until(()=>failure.status().status==='retry');
  assert.match(failure.status().reason,/网络/);
  assert(failure.status().retryAt>Date.now());
  await wait(35);
  assert.equal(failure.calls.length,1);
  const manual=setup((_input,snapshot)=>{snapshot.projectPlanning.tasks.a.priority='P3';return verdict;});
  manual.worker.notify('p');
  await manual.until(()=>manual.calls.length===1);
  await wait(25);
  assert.equal(manual.snapshot.projectPlanning.tasks.a.priority,'P3');
});

test('confirm-and-start stores the exact answer once before re-evaluation and never launches from a stale card',async()=>{
  let ready=false;
  const {snapshot,worker,status,until}=setup((_input,_snapshot,count)=>count===1?
    {priority:'',reason:'',question:'行程第一天是哪一天？'}:verdict,(draft,id,item)=>ready && draft.tasks[id] && !item);
  worker.notify('p');
  await until(()=>status().status==='question');
  const input={projectId:'p',taskId:'a',start:true,question:status().question,answer:'  2027年2月4日  '};
  assert.throws(()=>worker.answer(input),/任务状态已变化/);
  assert.deepEqual(snapshot.tasks.a.inputs,[]);
  ready=true;
  const id=worker.answer(input);
  assert.equal(status().status,'queued');
  assert.equal(status().executionInputId,id);
  assert.equal(snapshot.tasks.a.inputs[0].text,'行程第一天是哪一天？\n2027年2月4日');
  assert.equal(snapshot.tasks.a.inputs[0].id,id);
  assert.throws(()=>worker.answer(input),/问题已更新/);
  await until(()=>status().status==='ranked');
  assert.equal(status().executionInputId,id,'delivery can be recovered across a concurrent priority update');
  assert.equal(snapshot.tasks.a.inputs.length,1);
});
