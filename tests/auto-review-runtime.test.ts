import assert from 'node:assert/strict';
import {LocalWorkdeckDataSource} from '../src/data/repository';
import {createRuntimeDataSource} from '../src/data/runtimeDataSource';
import {noteTaskKey} from '../src/data/noteTaskSource';
import {reviewDependencyState} from '../src/data/reviewDependency';
import type {RuntimeDriver,RuntimeEvent,RuntimeRunRecord} from '../src/data/runtimeContracts';

const memory = new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
  getItem:(key:string)=>memory.get(key) ?? null,
  setItem:(key:string,value:string)=>memory.set(key,value),
  removeItem:(key:string)=>memory.delete(key),
}});

async function verify(){
  const base = new LocalWorkdeckDataSource({
    managedWorkspace:async()=>'/fixture/review',
    prepareProjectWorkspace:async(path,bindings={},_project,agentId)=>({
      workspacePath:path,issues:[],bindings:agentId ? {...bindings,[agentId]:{connectionId:'local',projectPath:path,tool:'codex'}} : bindings,
    }),
  });
  let listener: (event:RuntimeEvent)=>void = ()=>{};
  const records:RuntimeRunRecord[] = [];
  const emit = (r:RuntimeRunRecord,event:Partial<RuntimeEvent>) => {
    const sequence = r.events!.length+1;
    const next = {runId:r.runId,sessionId:r.sessionId!,id:'event-'+r.runId+'-'+sequence,at:new Date().toISOString(),sequence,...event};
    if (next.status) r.status = next.status;
    if (next.stoppedConfirmed !== undefined) r.stoppedConfirmed = next.stoppedConfirmed;
    r.events!.push(next);
    listener(next);
  };
  const driver:RuntimeDriver = {
    subscribe:fn=>{listener=fn;return ()=>{};}, scan:async()=>[], listRuns:()=>records,
    run:async input=>{
      const n=records.length+1;
      const run:RuntimeRunRecord = {...input,runId:'native-'+n, sessionId:input.sourceSessionId ?? 'thread-'+n,
        acceptance:'acknowledged',acceptedAt:new Date().toISOString(),stoppedConfirmed:false,events:[]};
      records.push(run);
      return run;
    },
    control:async(id,action)=>{
      assert.equal(action,'stop');
      emit(records.find(r=>r.runId===id)!,{status:'paused',stoppedConfirmed:true});
      return {stoppedConfirmed:true};
    },
  };
  const runtime = createRuntimeDataSource(base,driver);
  try {
    const projectId=(await base.createProject({name:'交付复核'})).projectId!;
    await base.registerAgent({id:'codex',name:'Codex',short:'C',color:'#343434'});
    const makeTask=async(unit:string,note:string)=>{
      const r=await base.createTaskWithAttachments(unit,[],projectId,{
        title:unit,key:noteTaskKey(note,0,unit),noteSource:{noteId:note,lineIndex:0},dispatch:{agentId:'codex',logic:[]},
      });
      assert.ok(r.ok,r.message);return r.taskId!;
    };
    const producerUnit='整理交付清单',reviewUnit='核对清单中的说明';
    const producer=await makeTask(producerUnit,'note-a'), reviewer=await makeTask(reviewUnit,'note-b');
    const main=await runtime.dispatchProjectTask(projectId,producer,'codex');
    const review=await runtime.dispatchProjectTask(projectId,reviewer,'codex');
    assert.ok(main.ok,main.message);assert.ok(review.ok,review.message);
    const sid=review.sessionId!, old=records[1];
    const submit=async(sid:string,run:RuntimeRunRecord,kind:string,payload:Record<string,unknown>)=>{
      const binding=(await base.load()).sessions[sid].runtime!.collaboration!;
      const id=kind+'-'+run.runId;
      emit(run,{status:'waiting_reply',reply:{id,text:'<quandeck-submission>'+JSON.stringify({schemaVersion:'quandeck.runtime.v1',
        idempotencyKey:id,binding,kind,payload})+'</quandeck-submission>'},turnCompleted:true});
      await runtime.flushRuntime();
    };
    await submit(sid,old,'checkpoint',{completed:[],remaining:['核对清单'],note:'等待清单交付',overlap:{
      taskId:producer,mine:reviewUnit,theirs:producerUnit,reason:'复核需要已交付的清单',waitForResult:true,
    }});
    let snapshot=await base.load();
    assert.equal(reviewDependencyState(snapshot,snapshot.sessions[sid])?.status,'waiting');
    await runtime.syncReviewDependencies();assert.equal(records.length,2);
    await submit(main.sessionId!,records[0],'result',{title:'清单',body:'已列出三项，并核对日期。',sourceIds:[]});
    snapshot=await base.load();
    const dep=reviewDependencyState(snapshot,snapshot.sessions[sid]);
    assert.equal(dep?.status,'ready',JSON.stringify(dep));
    const artifact=dep!.input!.resultReference!;
    await Promise.all([runtime.syncReviewDependencies(),runtime.syncReviewDependencies()]);
    snapshot=await base.load();
    assert.equal(records.length,3,JSON.stringify(snapshot.sessions[sid].runtime?.reviewDispatch));
    const resumed=records[2];
    assert.equal(resumed.sessionId,old.sessionId);
    assert.equal(resumed.resumeFromRunId,old.runId);
    assert.ok(resumed.prompt.includes(artifact));
    assert.equal(snapshot.tasks[reviewer].inputs!.filter(i=>i.resultReference===artifact).length,1);
    await submit(sid,resumed,'result',{title:'清单复核',body:'三项均有日期。',sourceIds:[artifact]});
    snapshot=await base.load();
    assert.equal(snapshot.collaboration!.tasks[reviewer].status,'in_review',snapshot.sessions[sid].runtime?.submissionIssue?.message);
    await runtime.syncReviewDependencies();
    assert.equal(records.length,3);
    console.log('Automatic peer review waited, pinned the delivery, resumed the original thread once and accepted the cited review.');
  } finally { runtime.dispose(); }
}
verify().catch(error=>{console.error(error);process.exitCode=1;});
