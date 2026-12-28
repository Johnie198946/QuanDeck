import {randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {profileKey,questionRequest,questionAnswer} from './assistant-protocol.mjs';

// Only the dedicated command can introduce an authorization. An ordinary
// editor save may contain a stale copy, or be creating a duplicate note.
export function preserveFollows(previous,notes,sync,now){
  const saved=new Map(previous.map(n=>[n.id,n.agentFollows]));
  const ids=new Set();
  let changed=false;
  for(const note of notes){
    const existing=saved.get(note.id);
    if(existing){
      if(ids.has(note.id))throw Error('请重新打开这篇笔记。');
      ids.add(note.id);
    }
    if(!isDeepStrictEqual(existing,note.agentFollows)){
      if(existing)note.agentFollows=existing;
      else delete note.agentFollows;
      changed=true;
    }
    if(existing&&sync(note,now))changed=true;
  }
  return changed;
}

const unavailable='原 Agent 连接已变化，请恢复原连接，或结束后重新设置跟进。';
const interrupted='上次执行中断，未自动重复派单。请先核对 Agent 的执行情况，再决定是否重试。';
const failed='Agent 未返回有效的核对结果，原文已保留。请检查连接和授权后重试。';

// All windows feed this single main-process queue. The durable claim is saved
// before assist. A crash leaves an explicit decision rather than a silent replay.
export function createNoteFollower({domain,read,compare,connection,project,assist,enabled,notify,onError,
  now=Date.now,debounce=6000,setTimer=setTimeout,clearTimer=clearTimeout}){
  let timer,stopped=false,working,active,again=false,nextWake=Infinity;
  const available=()=>!stopped&&enabled();
  const find=(library,noteId)=>library.notes.find(n=>n.id===noteId);
  function assigned(agent){
    const row=connection(agent.agentId);
    if(!row||row.connectionId!==agent.connectionId||agent.binding&&agent.binding!==profileKey(row))throw Error(unavailable);
    return row;
  }
  function snapshot(n,f){
    const owner=n.studio?.work?.owner;
    if(owner&&f?.trigger.kind==='weekly'&&f.trigger.project)return project(owner.project);
  }
  function schedule(delay){
    clearTimer(timer);
    if(!available()||!Number.isFinite(delay))return;
    timer=setTimer(()=>void tick().catch(onError),Math.max(0,Math.min(delay,2147483000)));
    timer?.unref?.();
  }
  function changed(){
    if(!available())return;
    if(active){
      const current=find(JSON.parse(read()),active.noteId)?.agentFollows?.find(f=>f.id===active.rule);
      if(current?.running?.id!==active.id)active.controller.abort();
    }
    if(working)again=true;
    else schedule(Math.min(debounce,nextWake-now()));
  }
  async function mutate(operation){
    for(let i=0;i<6;i++){
      if(!available())return;
      const before=read();
      if(!before)return;
      const library=JSON.parse(before);
      const result=operation(library);
      if(!result||result.readOnly)return result;
      if(await compare(before,JSON.stringify(library)))return result;
    }
    throw Error('笔记刚刚更新，请重试。');
  }
  async function command(input){
    const result=await mutate(library=>{
      const note=find(library,input.noteId);
      if(!note)throw Error('笔记已移除。');
      const original=note.agentFollows?.find(f=>f.id===input.id);
      const f=domain.changeFollow(note,input,now(),input.action==='accept'?snapshot(note,original):undefined);
      if(input.action==='create'||input.action==='edit'){
        f.agent.binding=profileKey(assigned(f.agent));
        if(f.trigger.kind==='weekly'&&f.trigger.project&&!snapshot(note,f))throw Error('所属项目已不可用。');
      }
      return {id:f.id};
    });
    if(!result)throw Error('跟进暂不可用，请重新打开客户端。');
    changed();
    if(['check','resume','refresh','retry'].includes(input.action)&&!working)schedule(0);
    return result.id;
  }
  function prepare(library){
    const time=now();
    let wake=Infinity;
    for(const note of library.notes){
      if(!note.agentFollows?.length)continue;
      if(domain.syncFollowScope(note,time))return {more:true};
      for(const f of note.agentFollows){
        if(f.ended)continue;
        wake=Math.min(wake,domain.followLimit(f.until)+1);
        if(f.paused||f.review||f.error)continue;
        if(f.running){
          domain.failFollow(f,time,interrupted);
          return {more:true};
        }
        if(!f.manual&&f.trigger.kind==='weekly'&&f.next>time){wake=Math.min(wake,f.next);continue}
        let plan;
        try{
          plan=domain.followPlan(note,f,time,snapshot(note,f));
          if(!plan)continue;
          if(!f.agent.binding)throw Error(unavailable);
          if(!plan.empty)assigned(f.agent);
        }catch(error){
          domain.failFollow(f,time,error.message);
          return {more:true};
        }
        const id=randomUUID();
        domain.claimFollow(f,plan,time,id);
        if(plan.empty)return {more:true};
        return {noteId:note.id,rule:f.id,agent:f.agent,id,plan};
      }
    }
    return {readOnly:true,wake};
  }
  async function run(job){
    const {id,noteId,agent,rule,plan}=job;
    const controller=new AbortController();
    active={id,noteId,rule,controller};
    let answer,error;
    try{
      // Re-read after the asynchronous commit; a pause, archive or removal
      // can win the race between reservation and the actual provider call.
      const current=find(JSON.parse(read()),noteId)?.agentFollows?.find(f=>f.id===rule);
      if(current?.running?.id!==id||!available())return;
      const request=questionRequest({kind:'note-question',requestId:id,projectId:'personal-knowledge',
        connection:assigned(agent),agentRelay:true,noteThread:{noteId,selectionSession:true,scopedWriting:true,inApp:true},prompt:plan.prompt});
      const receipt=await assist({...request,reportSentPrompt:true},controller.signal);
      if(receipt?.noteConversation==='resumed')throw Error(failed);
      answer=questionAnswer(request,receipt);
      assigned(agent);
    }catch(e){error=e?.message===unavailable?unavailable:failed}
    finally{active=undefined}
    if(!available()||controller.signal.aborted)return;
    const result=await mutate(library=>{
      const note=find(library,noteId);
      if(!note)return;
      const changed=domain.syncFollowScope(note,now());
      const f=note.agentFollows?.find(f=>f.id===rule);
      if(f?.running?.id!==id)return changed?{more:true}:undefined;
      try{
        if(error)throw Error(error);
        domain.finishFollow(note,f,plan,now(),id,answer,snapshot(note,f));
      }catch(e){domain.failFollow(f,now(),e.message)}
      return {review:!!f.review};
    });
    if(result?.review)notify?.(noteId);
  }
  async function drain(){
    while(available()){
      again=false;
      const job=await mutate(prepare);
      if(!job)return;
      if(job.readOnly){
        if(again)continue;
        nextWake=job.wake;
        schedule(nextWake-now());
        return;
      }
      if(job.plan)await run(job);
    }
  }
  function tick(){
    if(working){again=true;return working}
    clearTimer(timer);
    working=drain().finally(()=>{working=undefined;if(again)schedule(Math.min(debounce,nextWake-now()))});
    return working;
  }
  function stop(){stopped=true;clearTimer(timer);active?.controller.abort()}
  return {command,changed,tick,stop};
}
