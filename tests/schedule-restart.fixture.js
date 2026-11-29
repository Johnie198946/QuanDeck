import { LocalWorkdeckDataSource } from '../src/data/repository';
import { createRuntimeDataSource } from '../src/data/runtimeDataSource';
import { sendNoteDispatch } from '../src/data/sendNoteDispatch';
import { noteTaskKey } from '../src/data/noteTaskSource';

export async function exercise(phase) {
  function check(condition, message) { if (!condition) throw Error(message); }
  const source = () => JSON.parse(localStorage.getItem('fixture.source') || '[]');
  const base = new LocalWorkdeckDataSource();
  const runtime = createRuntimeDataSource(base, {
    subscribe:()=>()=>{}, scan:async()=>[], control:async()=>({}),
    listRuns:async()=>phase==='before'?[]:source(),
    run:async input=>{
      const rows=source();
      rows.push({...input,runId:'test-run-'+(rows.length+1),sessionId:'test-source-'+(rows.length+1),acceptedAt:new Date().toISOString(),status:'queued',acceptance:'acknowledged',events:[]});
      localStorage.setItem('fixture.source',JSON.stringify(rows));
      throw Error('test transport: timeout after durable acceptance');
    }
  });
  try {
    let ids=JSON.parse(localStorage.getItem('fixture.ids')||'null');
    if(phase==='before') {
      check(!ids && !source().length,'test profile is not empty');
      const projectId=(await runtime.createProject({name:'定时恢复测试'})).projectId;
      const agentId='dsh'; await runtime.registerAgent({id:agentId,name:'Test',short:'T',color:'#526dc5'});
      const bind=await runtime.bindRuntimeConnection(agentId,{connectionId:'test-only',tool:'dsh',projectPath:'/fixture',capabilities:{observe:true,dispatch:true,resume:true,usage:true,subAgents:true,sourceOpen:true,permissions:true}}); check(bind.ok,bind.message);
      const text='核对测试清单'; const saved=await sendNoteDispatch(runtime,{projectId,text,origin:{key:noteTaskKey('smoke',0,text),title:'smoke',noteSource:{noteId:'smoke',lineIndex:0},dispatch:{agentId,logic:[]},schedule:{date:'2099-01-02',start:'09:00',minutes:30}}});
      check(saved.ok,saved.message); await runtime.syncRuntime();check(!source().length,'early dispatch');
      const plan=(await base.load()).plans.find(row=>row.taskId===saved.taskId);await base.addPlan({...plan,date:'2020-01-02'},projectId);
      ids={projectId,taskId:saved.taskId,planId:plan.id};
    }
    await runtime.syncRuntime(); const snapshot=await base.load();const task=snapshot.tasks[ids.taskId]; const sessions=task.sessionIds.map(id=>snapshot.sessions[id]);const plans=snapshot.plans.filter(plan=>plan.taskId===task.id);const rows=source();
    check(snapshot.project.id===ids.projectId && plans.length===1 && plans[0].id===ids.planId,'duplicate or changed schedule');check(rows.length===1 && sessions.length===1,'duplicate dispatch or session');
    const session=sessions[0];check(rows[0].dispatchId===session.runtime.dispatchId,'dispatch identity changed');check(session.dispatchPhase===(phase==='before'?'unknown':'acknowledged'),'unexpected phase: '+session.dispatchPhase);
    if(phase==='before') localStorage.setItem('fixture.ids',JSON.stringify({...ids,sessionId:session.id})); else check(session.id===ids.sessionId && session.source.sessionId===rows[0].sessionId,'wrong recovered session');
    return {...ids,sessionId:session.id,dispatchId:session.runtime.dispatchId,sourceRun:rows[0].runId,sourceExecutions:rows.length,plans:plans.length,phase:session.dispatchPhase};
  } finally {runtime.dispose();}
}
