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

test('an adjustment reuses the scoped report, actual arrival night, unbooked flight and decisions',async()=>{
  const original={...plan(0),questions:['请提供现有行程，尤其是第一天的出发地和到达时间。']};
  const memory={projectPlan:{outcome:{body:'旅行报告'},days:[{day:2,date:'2031-03-05',report:'原计划住大阪两晚'}],
    dates:{first:'2031-03-05',last:'2031-03-14'}},savedFlights:[{text:'08:20 抵达 · 未预订'}],
    blackboard:{collectionChoices:[{topic:'首晚住宿',selected:'京都'}]}};
  const input={...base,source:'首晚改去京都，返程前购物',instruction:'只拆住宿变更',memory,
    previous:{...original,history:[]},answer:'沿用项目资料'};
  const retry=simulation(original,plan(2));
  const updated=await planNoteSubprojects({...input,assist:retry.assist});
  assert.equal(updated.groups.length,2);
  assert.equal(retry.requests.length,2);
  assert.notEqual(retry.requests[0].requestId,retry.requests[1].requestId);
  for(const {prompt} of retry.requests){
    assert.match(prompt,/旅行报告/);assert.match(prompt,/原计划住大阪两晚/);
    assert.match(prompt,/03-14/);assert.match(prompt,/08:20 抵达 · 未预订/);
    assert.match(prompt,/collectionChoices.*京都/);assert.doesNotMatch(prompt,/无关的旧任务/);
  }
  const unknown=simulation({...original,questions:['第二天是否必须参加大阪早会？']});
  assert.equal((await planNoteSubprojects({...input,assist:unknown.assist})).questions.length,1);
  assert.equal(unknown.requests.length,1);
  const fresh=simulation(original);
  await planNoteSubprojects({...input,memory:{},assist:fresh.assist});
  assert.equal(fresh.requests.length,1);
});
