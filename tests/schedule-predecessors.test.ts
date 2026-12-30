import assert from 'node:assert/strict';
import {noteTaskKey} from '../src/data/noteTaskSource';
import {checkScheduleLink} from '../src/data/planningImpact';
import {schedulePredecessors} from '../src/data/projections/schedulePredecessors';
import {taskConnections} from '../src/data/projections/taskConnections';
import {LocalWorkdeckDataSource} from '../src/data/repository';

const store=new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
  getItem:(key:string)=>store.get(key)??null,setItem:(key:string,value:string)=>store.set(key,value),removeItem:(key:string)=>store.delete(key),
}});
function check(result:{ok:boolean;message?:string}){assert.ok(result.ok,result.message)}

async function run(){
  const api=new LocalWorkdeckDataSource();
  const create=async(name:string)=>{
    const result=await api.createProject({name,ownerName:'我',color:'#527264'});
    assert.ok(result.ok&&result.projectId,result.message);
    return result.projectId;
  };
  const pid=await create('校园展览');
  const read=async()=>(await api.getProjectSnapshot(pid))!;
  const revision=async()=>(await read()).projectPlanning?.revision??0;
  const add=async(title:string,project=pid)=>{
    const result=await api.createTaskWithAttachments(title,[],project,undefined,'manual');
    assert.ok(result.ok&&result.taskId,result.message);
    return result.taskId;
  };
  const done=await add('校对清单');
  check(await api.endTask(pid,done,undefined,(await read()).collaboration!.tasks[done].version,{manual:'complete'}));
  const discarded=await add('取消的方案');
  check(await api.endTask(pid,discarded,undefined,(await read()).collaboration!.tasks[discarded].version,{manual:'discard'}));
  const open=await add('校对清单');
  const text='准备展览手册';
  const result=await api.createTaskWithAttachments(text,[],pid,{
    key:noteTaskKey('agenda',2,text),title:'日程待办',noteSource:{noteId:'agenda',todoId:'todo',lineIndex:2},
    organization:{expectedRevision:await revision(),personal:true},
  });
  assert.ok(result.ok&&result.taskId,result.message);
  const active=result.taskId;
  const child=await add('印刷样张');
  const edit=async(taskId:string,scheduleAfter:string|null,expectedRevision:number)=>
    api.updateProjectPlanning(pid,{kind:'task',taskId,fields:{priority:'P2'},expectedRevision,scheduleAfter});
  check(await edit(child,active,await revision()));
  const elsewhere=await add('校对清单',await create('艺术家访谈'));
  const source=await read();
  assert.equal(source.collaboration!.tasks[done].status,'cancelled');
  const choices=schedulePredecessors(source,active);
  assert.deepEqual(choices.map(t=>t.key),[done,open],'keep same-title tasks distinct, exclude self, discarded, other projects and cycles');
  assert.equal(choices[0].status,'已手动完成');
  assert.equal(choices[0].end,undefined,'finishing a task never creates a scheduled date');
  assert.equal(source.projectPlanning?.scheduleAfter?.[active],undefined);
  for(const key of [child,active,elsewhere,discarded])assert.equal((await edit(active,key,await revision())).ok,false);
  const stale=await revision();
  check(await edit(active,done,stale));
  assert.equal((await edit(active,open,stale)).ok,false);
  const reloaded=(await new LocalWorkdeckDataSource().getProjectSnapshot(pid))!;
  assert.equal(reloaded.projectPlanning?.scheduleAfter?.[active],done);
  assert.equal(taskConnections(reloaded,active).find(c=>c.key===done)?.reason,'排期前置');
  assert.deepEqual(reloaded.collaboration!.tasks[active].dependencies,[]);
  assert.deepEqual(reloaded.tasks[done].manualClosure,source.tasks[done].manualClosure);
  assert.equal(schedulePredecessors(reloaded,active).filter(t=>t.key===done).length,1);
  check(await edit(active,open,await revision()));
  assert.equal((await read()).projectPlanning?.scheduleAfter?.[active],open);
  check(await edit(active,null,await revision()));
  assert.equal((await read()).projectPlanning?.scheduleAfter?.[active],undefined);

  const blocked=structuredClone(source);
  blocked.deletedTasks={[open]:{task:blocked.tasks[open],deletedAt:blocked.now}};
  blocked.collaboration!.tasks[done].archived=true;
  assert.deepEqual(schedulePredecessors(blocked,active),[]);
  for(const key of [open,done])assert.throws(()=>checkScheduleLink(blocked,active,key),/不可用/);
  const already=structuredClone(source);
  already.collaboration!.tasks[active].dependencies=[done];
  assert.deepEqual(schedulePredecessors(already,active).map(t=>t.key),[open]);
  assert.deepEqual(schedulePredecessors(source,done).map(t=>t.key).filter(k=>k===active),[active],'note-derived task is eligible once');
  console.log('PASS schedule history · project scope, manual finish, source identity, cycles, persistence and unlinking');
}
void run().catch(error=>{console.error(error);process.exitCode=1});
