import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {codexTaskModel,confirmCodexModel} from './codex-model.mjs';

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
    const {model}=await codexTaskModel(rpc,cwd,entry.model);
    entry.discovered=true;
    if(entry.disposed||rpc.closed)return;
    const session=await rpc.call('thread/start',{cwd,ephemeral:true,...(model&&{model})});
    confirmCodexModel(model,session.model);
    if(!session.thread?.id||rpc.closed||entry.disposed)return;
    return {threadId:session.thread.id,effectiveModel:session.model||model};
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
