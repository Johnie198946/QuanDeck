import assert from 'node:assert/strict';
import {test} from 'node:test';
import {planNoteSubprojects,requestedGroups} from './app/note-task-intake.mjs';

test('only explicit, current group counts can constrain a draft',()=>{
  assert.equal(requestedGroups('我要完成AI Lab的升级工作','整理 4 组材料、原有三个方向、第一个方向'),undefined);
  assert.equal(requestedGroups('三个月内拟 ３ 个方向，至少两个方向有演示稿'),3);
  assert.equal(requestedGroups('三个方向','新增一个子项目'),undefined);
  assert.equal(requestedGroups('三个方向','合并成两个子项目'),2);
  assert.equal(requestedGroups('两个方向','删除一个方向'),undefined);
  assert.equal(requestedGroups('拆分十一个子项目'),11);
});

const plan=n=>({understanding:'目标',questions:[],groups:Array.from({length:n},(_,i)=>({name:'方案'+i,tasks:[]}))});
const base={snapshot:{project:{id:'p'},tasks:{h:{title:'无关的旧任务'}}},agent:{tool:'codex',connectionId:'c'},
  source:'我要完成AI Lab的升级工作',instruction:'拆分为三个方向',files:[],memory:{constraints:[{text:'不改硬件'}]},readPlan:v=>v};
function simulation(...answers){
  const requests=[];
  return {requests,async assist(request){
    requests.push(request);
    return {...request,sourceSessionId:'s',toolPolicy:'read-only-isolated',contextPolicy:'new-isolated-session',output:answers.shift()};
  }};
}
test('an extra generated group gets one correction, never an automatic dispatch',async()=>{
  const probe=simulation(plan(4),plan(4));
  const result=await planNoteSubprojects({...base,assist:probe.assist});
  assert.equal(probe.requests.length,2);
  assert.notEqual(probe.requests[0].requestId,probe.requests[1].requestId);
  for(const request of probe.requests){
    assert.equal(request.agentRelay,false);
    assert.match(request.prompt,/不改硬件/);
    assert.doesNotMatch(request.prompt,/无关的旧任务/);
  }
  assert.equal(result.groups.length,0);
  assert.equal(result.questions.length,1);
  const fix=simulation(plan(4),plan(3));
  assert.equal((await planNoteSubprojects({...base,assist:fix.assist})).groups.length,3);
});
test('manual removal survives the next refinement and questions can precede a count',async()=>{
  const q=simulation({...plan(0),questions:['期望的交付是什么？']});
  assert.equal((await planNoteSubprojects({...base,assist:q.assist})).questions.length,1);
  assert.equal(q.requests.length,1);
  const next=simulation(plan(2));
  const previous={...plan(2),history:[{question:'期望的交付是什么？',answer:'原来是三个方向'}]};
  assert.equal((await planNoteSubprojects({...base,previous,answer:'把彩排交给我',assist:next.assist})).groups.length,2);
  assert.equal(next.requests.length,1);
  assert.doesNotMatch(next.requests[0].prompt,/必须恰好生成 3 组/);
  await assert.rejects(planNoteSubprojects({...base,assist:async()=>({projectId:'other'})}),/未能核对/);
});
