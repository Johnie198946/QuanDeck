import assert from 'node:assert/strict';
import {blankNote} from '../src/components/knowledge/noteDraft';
import {dispatchSourceKey} from '../src/data/noteTaskSource';
import {emptyPreparation,preparationText} from '../src/data/notePreparation';
import {destinationGroup,explicitTasks,taskMatches} from '../src/data/noteTaskIdentity';
import {checkBatch,intakeTasks,type WorkBatch} from '../src/data/workIntake';
import {dispatchArrangement,prepareArrangement,syncArrangement} from '../src/data/workArrangement';
import {writingDirectory} from '../src/data/projections/workWriting';
import {projectConversations} from '../src/data/projections/conversationMemory';
import {taskDeadline} from '../src/data/agentScheduleTime';
import {sendNoteDispatch} from '../src/data/sendNoteDispatch';
import type {Snapshot} from '../src/data/types';
import {plan,setup} from './parallel-fixture';

Object.defineProperty(globalThis,'window',{value:new EventTarget()});
const goal='核对场地容量，调研酒店环境，汇总交通方案';
function prepared(noteId:string,objective=goal,data=''){
  const noteSource={noteId,prepared:true as const,lineIndex:0};
  const text=preparationText({...emptyPreparation(),goal:objective,data});
  const origin={title:'会场安排',noteSource,key:dispatchSourceKey(noteSource,text,'line'),instruction:objective,
    assignment:{requirement:objective},dispatch:{agentId:'codex',logic:[],customTags:[]}};
  return {origin,text};
}
const revision=(s:Snapshot)=>s.projectPlanning?.revision??0;
async function fromArrangement(){
  const {api,driver,projectId,read}=await setup();
  try{
    const due={date:'2032-09-15',time:'10:30'};
    const batch:WorkBatch={project:projectId,title:'场地手记',request:goal,linked:[],expectedRevision:revision(await read()),
      jobs:[{title:goal,agentId:'codex'},{title:'记录通行要求',due}]};
    const draft=await prepareArrangement(api,{blank:blankNote(),batch,refs:[],clips:[]});
    const receipt=await syncArrangement(api,draft);
    const {saved}=receipt;
    const [task,personal]=intakeTasks(receipt.snapshot,draft.id);
    assert.equal(receipt.dispatch.length,1);
    const sent=await dispatchArrangement(api,receipt);
    assert.equal(sent.started.length,1);
    assert.deepEqual(driver.records.map(r=>r.agentId),['codex']);
    const before=await read();
    const input=prepared(saved.id);
    const more=prepared(saved.id,goal,'新补充的内容，不应静默写入');
    const res=await Promise.all([sendNoteDispatch(api,{projectId,...input}),
      sendNoteDispatch(api,{projectId,...more,parallel:plan}),
      sendNoteDispatch(api,{projectId,...input,origin:{...input.origin,dispatch:{...input.origin.dispatch,agentId:'antigravity'},
        schedule:{date:'2032-09-16',start:'11:20'}}})]);
    for(const result of res){
      assert.equal(result.taskId,task.id);
      assert.equal(result.dispatchMode,'joined');
      assert.match(result.message!,/未发送/);
    }
    const manual=prepared(saved.id,personal.title);
    assert.equal((await sendNoteDispatch(api,{projectId,...manual})).taskId,personal.id);
    const savedOnly=await api.createTaskWithAttachments(manual.text,[],projectId,{
      key:manual.origin.key,noteSource:manual.origin.noteSource,title:'会场安排',organization:{expectedRevision:revision(before),personal:true}});
    assert.equal(savedOnly.taskId,personal.id);
    const after=await read();
    assert.deepEqual(Object.keys(after.tasks),Object.keys(before.tasks));
    assert.deepEqual(after.tasks[task.id].inputs,before.tasks[task.id].inputs);
    assert.deepEqual(after.plans,before.plans);
    assert.deepEqual(after.projectPlanning,before.projectPlanning);
    assert.deepEqual(after.tasks[personal.id],before.tasks[personal.id]);
    assert.equal(after.tasks[personal.id].owner,'me');
    assert.ok(taskDeadline(after,after.tasks[personal.id])?.display.includes('2032-09-15'));
    assert.equal(driver.records.length,1);
    assert.equal(after.tasks[task.id].parallel,undefined);
    const memory=projectConversations(projectId,[saved],after);
    assert.ok(memory.some(m=>m.tasks?.includes(personal.id)&&m.tasks.includes(task.id)));
    const old=structuredClone(after);
    const original=old.tasks[task.id];
    delete original.noteGoal;
    original.title='修改后的简短标题';
    const scope={noteId:saved.id};
    assert.equal(taskMatches(old,goal,scope)[0].id,original.id);
    assert.equal(taskMatches(old,goal,{},true)[0].id,original.id,'a renamed task is still suggested on the home screen');
    assert.equal(taskMatches(old,goal,{}).length,0,'no linked source, no automatic routing');
    assert.equal(taskMatches(old,original.title,scope).length,0);
    assert.equal(taskMatches(old,goal,{noteId:'other'}).length,0);
    assert.equal(taskMatches(old,goal+'第二版',scope).length,0);
    assert.equal(taskMatches(old,goal,{...scope,sub:destinationGroup(old,'全新子项目')}).length,0);
    original.inputs!.push({id:'follow-up',text:'其他笔记中的补充',at:original.createdAt,noteSource:{noteId:'other',lineIndex:0}});
    assert.equal(intakeTasks(old,'other').length,0);
    const other={...saved,id:'other'};
    assert.ok(!projectConversations(projectId,[other],old).some(m=>m.tasks?.includes(original.id)));
    const linked=explicitTasks({...saved,relatedWork:[{kind:'task',project:projectId,task:original.id}]},projectId);
    assert.equal(taskMatches(old,original.title,{noteId:'other',linked})[0].id,original.id);
    assert.equal(taskMatches(old,goal,{noteId:'other',linked})[0].id,original.id);
    assert.equal(explicitTasks(saved,'different').size,0);
    const state=old.collaboration!.tasks[original.id];
    state.archived=true;
    assert.equal(taskMatches(old,goal,scope).length,0);
    state.archived=false;state.status='cancelled';
    assert.equal(taskMatches(old,goal,scope).length,0);
    state.status='done';
    assert.equal(taskMatches(old,goal,scope).length,0);
    state.status='running';original.manualClosure={at:old.now,manual:'discard'};
    assert.equal(taskMatches(old,goal,scope).length,0);
  }finally{api.dispose()}
}

async function fromPreparation(){
  const {api,driver,projectId,read}=await setup();
  try{
    const noteId='prepared-source';
    const {origin,text}=prepared(noteId,goal,'目标：其他内容只是摘录');
    const create=async(name?:string)=>api.createTaskWithAttachments(text,[],projectId,
      {...origin,...name&&{organization:{expectedRevision:revision(await read()),name}}});
    const first=await create('第二会场');
    assert.ok(first.ok,first.message);
    const root=await create();
    const sibling=await create('第三会场');
    assert.equal(new Set([first.taskId,root.taskId,sibling.taskId]).size,3);
    assert.equal((await create(' 第二会场 ')).taskId,first.taskId);
    assert.equal((await create()).taskId,root.taskId);
    const s=await read();
    const sub=destinationGroup(s,'第二会场')!;
    const original=s.tasks[first.taskId!];
    const directory=writingDirectory([s],[]).tasks;
    assert.equal(directory.find(t=>t.task===first.taskId)?.assignmentNote,noteId);
    const placement={subprojectId:sub,expectedRevision:revision(s)};
    const home=(group=placement)=>api.createTaskWithAttachments('场地图',[],projectId,undefined,'manual',undefined,group);
    assert.equal((await home({...placement,subprojectId:'unknown'})).ok,false);
    const placed=await home();
    assert.ok(placed.ok,placed.message);
    assert.equal((await home()).ok,false,'reject stale project revisions');
    const updated=await read();
    assert.equal(updated.tasks[placed.taskId!].subprojectId,sub);
    assert.equal(Object.keys(updated.tasks).length,Object.keys(s.tasks).length+1);
    assert.equal(taskMatches(updated,'场地图',{sub},true).length,1);
    assert.equal(taskMatches(updated,'场地图',{},true).length,0);
    original.title='更短的标题';
    const batch={project:projectId,sub,title:'会场安排',request:goal,linked:[],expectedRevision:revision(s),jobs:[{title:goal}]};
    assert.throws(()=>checkBatch(s,batch,noteId),/关联已有任务/);
    assert.doesNotThrow(()=>checkBatch(s,batch,'other'));
    assert.doesNotThrow(()=>checkBatch(s,{...batch,jobs:[],linked:[original.id]},noteId));
    delete original.noteGoal;
    assert.throws(()=>checkBatch(s,batch,noteId),/关联已有任务/);
    assert.equal(taskMatches(s,'其他内容只是摘录',{sub,noteId}).length,0);
    const elsewhere=prepared('different');
    const created=await api.createTaskWithAttachments(elsewhere.text,[],projectId,elsewhere.origin);
    assert.notEqual(created.taskId,root.taskId);
    const changed=prepared(noteId,goal+'第二版');
    const another=await api.createTaskWithAttachments(changed.text,[],projectId,changed.origin);
    assert.notEqual(another.taskId,root.taskId);
    assert.equal(driver.records.length,0);
  }finally{api.dispose()}
}

fromArrangement().then(fromPreparation).then(()=>console.log('PASS one approved task across entry points, schedule, inputs, memory and subproject boundaries.'));
