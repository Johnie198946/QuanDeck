import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {codexTaskModel,confirmCodexModel} from './codex-model.mjs';

// A turn's effort can carry over to later turns on the same Codex thread.
// Both a prepared recommendation and an immediate send get a one-use thread.
export async function startTravelIdeas(rpc,cwd,{model,config,catalogEntry}){
  const options=catalogEntry?.supportedReasoningEfforts;
  const supportsLow=Array.isArray(options)&&options.some(option=>option?.reasoningEffort==='low');
  const canLower=value=>supportsLow&&['medium','high','xhigh','max','ultra'].includes(value);
  // Prepare the thread at the intended effort, leaving the connection, tools,
  // model and approval settings alone. No config/write or preliminary turn.
  const prepareLow=canLower(config?.model_reasoning_effort??catalogEntry?.defaultReasoningEffort);
  const session=await rpc.call('thread/start',{
    cwd,ephemeral:true,...(model&&{model}),
    ...(prepareLow&&{config:{model_reasoning_effort:'low'}}),
  });
  confirmCodexModel(model,session.model);
  if(!session.thread?.id)throw Object.assign(Error('未能建立地点推荐会话。'),{code:'SYSTEM_RECEIPT_INVALID'});
  // Some clients report their effective effort only when opening the thread.
  const ideaEffort=canLower(session.reasoningEffort)?'low':undefined;
  return {threadId:session.thread.id,effectiveModel:session.model||model,ideaEffort};
}

// One empty, short-lived Codex thread per desktop client. There is deliberately
// no prompt, note, turn/start, tool policy or approval decision in this API.
export function createTravelPreparation({initializeRuntime,commandInvocation,spawnProcess,getConnection}){
  let idle;
  const closing=new Set();
  function discard(entry){
    if(!entry||entry!==idle)return;
    idle=undefined;
    clearTimeout(entry.timer);
    entry.disposed=true;
    void entry.rpc?.close().catch(()=>{});
    const cleanup=entry.ready.finally(async()=>{
      try{await entry.rpc?.close()}
      finally{if(entry.cwd)await rm(entry.cwd,{recursive:true,force:true,maxRetries:5,retryDelay:100})}
    });
    closing.add(cleanup);
    cleanup.finally(()=>closing.delete(cleanup)).catch(()=>{});
  }
  async function start(entry){
    const {original}=entry;
    const cwd=entry.cwd=await mkdtemp(path.join(tmpdir(),'quandeck-system-ai-'));
    if(entry.disposed)return;
    const rpc=await initializeRuntime({...original,projectPath:cwd},{
      commandInvocation,spawnProcess,
      onClient:client=>{
        entry.rpc=client;
        if(entry.disposed)void client.close().catch(()=>{});
        else entry.owner?.onClient(client);
      },
      onRequest:request=>{
        if(entry.owner)entry.owner.onRequest(request);
        else discard(entry);
      },
      onExit:()=>entry.active?entry.owner.onExit():discard(entry),
      onNotification:(method,params)=>{
        if(entry.active)entry.owner.onNotification(method,params);
        // account/read itself emits account/updated before its reply. Only
        // later changes can invalidate an already selected account/model.
        else if(method==='account/login/completed'||(method==='account/updated'&&entry.discovered))discard(entry);
      },
    });
    if(entry.disposed)return;
    const selection=await codexTaskModel(rpc,cwd,entry.model);
    entry.discovered=true;
    if(entry.disposed||rpc.closed)return;
    const session=await startTravelIdeas(rpc,cwd,selection);
    if(!rpc.closed&&!entry.disposed)return session;
  }
  // The connection registry replaces its record on every reconfiguration.
  const matches=original=>idle&&original===idle.original&&original.model===idle.model&&!idle.rpc?.closed;
  return {
    prepare(id){
      const original=getConnection(id);
      if(matches(original))return idle.done;
      discard(idle);
      if(original?.tool!=='codex')return;
      const entry=idle={original,model:original.model};
      entry.timer=setTimeout(()=>discard(entry),45000);
      entry.timer.unref();
      entry.ready=start(entry).catch(()=>undefined);
      entry.done=entry.ready.then(session=>{if(!session)discard(entry)});
      return entry.done;
    },
    take(original){
      const entry=idle;
      if(!matches(original)||!entry.cwd){discard(entry);return}
      // Transfer the directory and process together, even while initializing.
      // The normal request now owns cancellation, callbacks and cleanup.
      idle=undefined;
      clearTimeout(entry.timer);
      return {cwd:entry.cwd,async connect(owner){
        entry.owner=owner;
        if(entry.rpc)owner.onClient(entry.rpc);
        const session=await entry.ready;
        if(!session||entry.rpc.closed){
          await entry.rpc?.close().catch(()=>{});
          return;
        }
        entry.active=true;
        return session;
      }};
    },
    async close(){discard(idle);await Promise.allSettled([...closing])},
  };
}
