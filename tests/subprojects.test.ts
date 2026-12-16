import {weeklyWorkFacts} from '../src/data/weeklyWorkFacts';
import {workReport} from '../src/data/workReport';
import {progressByTask,taskForTodo} from '../src/data/projections/projectProgress';
import assert from 'node:assert/strict';
import {LocalWorkdeckDataSource} from '../src/data/repository';
import {noteTaskKey} from '../src/data/noteTaskSource';
import {asksToOrganize,readSubprojectPlan} from '../src/data/subprojects';
import {subprojectOverview} from '../src/data/projections/subprojects';
import {taskCloseouts} from '../src/data/taskCloseout';

const memory=new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
  getItem:(k:string)=>memory.get(k)??null,setItem:(k:string,v:string)=>{memory.set(k,v);},removeItem:(k:string)=>memory.delete(k),
}});

async function test(){
  const api=new LocalWorkdeckDataSource();
  const project=(await api.createProject({name:'Orchid 上市'})).projectId!;
  const text='Orchid 上线准备（定位 + 竞争分析 + 试用调研 + 演示视频）';
  const instruction='定位、竞争分析、试用调研、演示视频，帮我拆解成对应的任务结构，然后在帮你管中管理起来';
  assert.equal(asksToOrganize(instruction),true);
  for(const value of ['总结这篇文章','不要拆成子项目，只解释内容','先不创建子项目'])assert.equal(asksToOrganize(value),false);
  const plan=readSubprojectPlan({groups:['定位','竞争分析','试用调研','演示视频'].map((name,i)=>({name,
    tasks:(i===1?['内部洞察','外部洞察']:['准备'+name]).map((title,j)=>({title,goal:title+'的评审稿',owner:j?'agent':'me'}))}))});
  for(const invalid of [{},{groups:[]},{groups:[...plan.groups,plan.groups[0]]},{groups:[{name:'test',tasks:[{title:'a',goal:'b',owner:'system'}]}]}])
    assert.throws(()=>readSubprojectPlan(invalid));
  const from={key:noteTaskKey('note',0,text),title:'工作笔记',noteSource:{noteId:'note',lineIndex:0}};
  const origin={...from,organization:{expectedRevision:0,breakdown:{instruction,agentId:'codex',plan}}};
  const get=async()=> (await api.getProjectSnapshot(project))!;
  assert.equal((await api.createTaskWithAttachments(text,[],project,origin)).ok,false,'旧接口不能跳过核对');
  const proposed=await api.updateProjectPlanning(project,{kind:'outline',expectedRevision:0,action:'propose',
    source:{origin:from,text,agentId:'codex',instruction,attachments:[]},response:{...plan,understanding:'上市计划',questions:[]}});
  assert.ok(proposed.ok,proposed.message);
  const pending=await get(),draft=pending.projectPlanning!.outlines![0];
  assert.equal(Object.keys(pending.tasks).length,0);
  const send=()=>api.updateProjectPlanning(project,{kind:'outline',expectedRevision:1,action:'confirm',
    id:draft.id,version:draft.version,content:draft});
  const result=await send();
  assert.ok(result.ok,result.message);
  const first=await get();
  const {groups}=subprojectOverview(first);
  assert.equal(groups.length,4);
  assert.equal(groups[1].tasks.length,2);
  assert.equal(groups[1].tasks[0].source?.noteId,'note');
  assert.equal(groups[1].tasks[1].source?.lineIndex,0);
  assert.equal(groups[1].tasks[1].owner,'agent');
  assert.equal(groups[1].tasks[1].task.plannedAgentId,'codex');
  assert.equal(groups[1].tasks[0].owner,'me');
  assert.equal(Object.keys(first.sessions).length,0);
  assert.equal(Object.keys(first.tasks).length,5);
  assert.equal(first.journal.blocks.filter(b=>b.kind==='task').length,5);
  assert.equal((await send()).ok,false);
  assert.equal(Object.keys((await get()).tasks).length,5);
  const id=groups[1].tasks[0].task.id;
  const personal={personal:true,nextStep:'交叉复核',progressOrigin:{kind:'note' as const,noteId:'note'}};
  const detail='已完成三次内部访谈';
  const progressId=crypto.randomUUID();
  assert.equal((await api.addTaskInput(project,id,detail,progressId,[],{...personal,personal:false})).ok,false);
  for(let i=0;i<2;i++)assert.equal((await api.addTaskInput(project,id,detail,progressId,[],personal)).ok,true);
  assert.equal((await api.addTaskInput(project,id,'重试修改',progressId,[],personal)).ok,false);
  assert.equal((await api.addTaskInput(project,id,'常规随记',crypto.randomUUID(),[],{personal:true})).ok,true);
  const recorded=await get();
  assert.equal(Object.keys(recorded.sessions).length,0);
  const points=progressByTask(recorded).get(id)!;
  assert.equal(points.length,1);
  assert.equal(points[0].nextStep,'交叉复核');
  assert.equal((await api.addTaskInput(project,id,detail,progressId,[],{...personal,nextStep:'另一条'})).ok,false);
  assert.equal((await api.addTaskInput(project,id,detail,crypto.randomUUID(),[],{...personal,nextStep:'x'.repeat(241)})).ok,false);
  const day=points[0].at.slice(0,10);
  const args:Parameters<typeof weeklyWorkFacts>=[[recorded],[],undefined,day,day,'UTC'];
  for(const rows of [workReport(...args,true),workReport(...args),weeklyWorkFacts(...args)]){
    const updates=rows.filter(point=>point.detail===detail);
    assert.equal(updates.length,1);
    assert.equal(updates[0].task,id);
    assert.equal(updates[0].subprojectName,'竞争分析');
    assert.equal(updates[0].progressSource,'note');
    assert.equal(updates[0].note,'note');
    assert.deepEqual(updates[0].nextSteps,['交叉复核']);
  }
  const shared=structuredClone(recorded);
  const firstLink=shared.tasks[id].inputs![0].noteSource!;
  firstLink.todoId='shared';
  assert.equal(taskForTodo([shared])('note','shared')?.task,id);
  shared.tasks[groups[1].tasks[1].task.id].inputs![0].noteSource!.todoId='shared';
  assert.equal(taskForTodo([shared])('note','shared'),undefined);
  const change=async(taskId:string,status:string)=>{
    const row=(await get()).collaboration!.tasks[taskId];
    return api.collaborate({projectId:project,taskId,idempotencyKey:crypto.randomUUID(),expectedVersion:row.version,
      type:status==='reopen'?'reopen':'set_task_state',payload:status==='reopen'?{}:{status}});
  };
  assert.equal((await change(groups[1].tasks[1].task.id,'done')).ok,false);
  for(const status of ['running','paused','done']){
    const changed=await change(id,status);assert.ok(changed.ok,changed.message);
    assert.equal((await get()).collaboration!.tasks[id].status,status);
  }
  assert.equal(subprojectOverview(await get()).groups[1].done,1);
  assert.equal(taskCloseouts(await get()).get(id)!.root.accepted,false);
  assert.equal((await change(id,'reopen')).ok,true);
  assert.equal(subprojectOverview(await get()).groups[1].done,0);
  const edit=async()=>({kind:'subproject' as const,expectedRevision:(await get()).projectPlanning!.revision});
  const scope=groups[1];
  assert.equal((await api.updateProjectPlanning(project,{...await edit(),action:'remove',id:scope.id})).ok,false);
  const added=await api.updateProjectPlanning(project,{...await edit(),action:'add',name:scope.name,task:'拜访两位客户'});
  assert.ok(added.ok,added.message);
  assert.equal(subprojectOverview(await get()).groups[1].total,3);
  assert.equal((await api.updateProjectPlanning(project,{...await edit(),action:'move',taskId:id,id:groups[0].id})).ok,true);
  assert.equal(subprojectOverview(await get()).groups[1].total,2);
  const manual=await api.createTaskWithAttachments(text,[],project,{...from,organization:{expectedRevision:(await edit()).expectedRevision,
    personal:true,personalGoal:'约同事评审',name:'评审'}});
  assert.ok(manual.ok,manual.message);
  const task=(await get()).tasks[manual.taskId!];
  assert.equal(task.title,'约同事评审');
  assert.equal(task.noteIntakeRequested,undefined);
  const completed=await change(task.id,'done');assert.ok(completed.ok,completed.message);
  const again=new LocalWorkdeckDataSource();
  await again.load();
  const frozen=(await again.getProjectSnapshot(project))!;
  assert.equal(subprojectOverview(frozen).groups.at(-1)?.done,1);
  assert.equal(Object.keys(frozen.tasks).length,7);
  assert.equal((await again.listProjects()).filter(p=>p.project.id).length,1);
  console.log('PASS • note → four subprojects • five tasks • atomic replay • personal lifecycle • move • restart');
}
void test().catch(error=>{console.error(error);process.exitCode=1;});
