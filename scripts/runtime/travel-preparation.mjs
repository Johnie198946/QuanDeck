import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {codexSessionModel} from './codex-model.mjs';
import {openCodexThread} from './codex-approval-mode.mjs';

async function openThread(rpc,cwd,mode){
  const session=await openCodexThread(rpc,'thread/start',{cwd,ephemeral:true},mode);
  if(!session.thread?.id)throw Object.assign(Error('未能建立旅行会话。'),{code:'SYSTEM_RECEIPT_INVALID'});
  return session;
}

async function checkedSession(rpc,cwd,session){
  return {threadId:session.thread.id,...await codexSessionModel(rpc,cwd,session)};
}

export async function startTravelSession(rpc,cwd,mode){
  return checkedSession(rpc,cwd,await openThread(rpc,cwd,mode));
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
        // Ignore startup notifications. A later account switch invalidates the unused thread.
        else if(method==='account/login/completed'||(entry.opened&&(method==='account/updated'||method==='config/changed')))discard(entry);
      },
    });
    if(entry.disposed)return;
    // Defer model/account verification until claim. No cached choice can
    // authorize a later turn, and a failed preflight cannot trigger a resend.
    const session=await openThread(rpc,cwd);
    entry.opened=true;
    if(!rpc.closed&&!entry.disposed)return session;
  }
  // The connection registry replaces its record on every reconfiguration.
  const matches=original=>idle&&original===idle.original&&!idle.rpc?.closed;
  return {
    prepare(id,purpose='travel'){
      const original=getConnection(id);
      if(matches(original)&&idle.purpose===purpose)return idle.done;
      discard(idle);
      if(original?.tool!=='codex')return;
      const entry=idle={original,purpose};
      entry.timer=setTimeout(()=>discard(entry),45000);
      entry.timer.unref();
      entry.ready=start(entry).catch(()=>undefined);
      entry.done=entry.ready.then(session=>{if(!session)discard(entry)});
      return entry.done;
    },
    take(original,purpose='travel'){
      const entry=idle;
      // Home classification and the next travel segment both use an empty
      // ephemeral session. Never let one consume the other's preparation.
      if(entry&&entry.purpose!==purpose)return;
      if(!matches(original)||!entry.cwd){discard(entry);return}
      // Transfer the directory and process together, even while initializing.
      // The normal request now owns cancellation, callbacks and cleanup.
      idle=undefined;
      clearTimeout(entry.timer);
      return {cwd:entry.cwd,async connect(owner,mode){
        entry.owner=owner;
        if(entry.rpc)owner.onClient(entry.rpc);
        const session=await entry.ready;
        if(!session||entry.rpc.closed){
          await entry.rpc?.close().catch(()=>{});
          return;
        }
        entry.active=true;
        // The idle thread was created without a grant. Keep its ready process
        // but open a verified session only after the user sends a request.
        if(mode !== undefined)return startTravelSession(entry.rpc,entry.cwd,mode);
        return checkedSession(entry.rpc,entry.cwd,session);
      }};
    },
    async close(){discard(idle);await Promise.allSettled([...closing])},
  };
}
