import { randomUUID } from 'node:crypto';
import { mkdir, rm, stat } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { acpAgent, openAcpSession } from './acp.mjs';
import { idleConnectionMs } from './session-memory.mjs';

const personal='personal-knowledge';
const stop=entry=>entry.rpc?.close(entry.original.tool==='dsh'?'shutdown':undefined);
const scratch=directory=>rm(directory,{recursive:true,force:true,maxRetries:5,retryDelay:100});

// Filesystem metadata only. Never import provider settings or credentials.
// If these can't be checked, fall back to a fresh process.
async function stamp(file) {
  try {
    const {dev,ino,size,mtimeMs}=await stat(file);
    return [dev,ino,size,mtimeMs];
  } catch(failure) { if(failure.code!=='ENOENT')throw failure; }
}
async function revision(original,cwd,mode) {
  if(!original.binary)return;
  const home=homedir();
  const hermesHome=process.env.HERMES_HOME||path.join(home,'.hermes');
  const settings=original.tool==='hermes'
    ? ['config.yaml','.env'].map(name=>path.join(hermesHome,name))
    : original.tool==='dsh'
      ? ['config.yaml','sdk.config.yaml'].map(name=>path.join(process.env.DSH_HOME||path.join(home,'.dsh'),name))
      : original.tool==='antigravity'
        ? ['settings.json','oauth_creds.json'].map(name=>path.join(home,'.gemini',name))
        : [];
  try {
    const {dev,ino}=await stat(cwd);
    const files=await Promise.all([original.binary,...settings].map(stamp));
    // Hermes refreshes its credential pool during initialize, session/new
    // and normal turns. A rewrite is not an account switch. Detect removal
    // without retaining the pool or invalidating the process on every turn.
    const authPresent=original.tool==='hermes'&&!!await stamp(path.join(hermesHome,'auth.json'));
    if(files[0])return JSON.stringify([dev,ino,mode,files,authPresent]);
  } catch { /* Unavailable metadata disables reuse. */ }
}

// Own just one empty input connection and a small number of idle, completed
// ACP sessions. No prompt, business task, retry or permission decision here.
export function createNativeConversations({initializeRuntime,commandInvocation,spawnProcess,modelConfigDirectory,
    getConnection,getAgentApprovalMode,idleMs=idleConnectionMs,prepareMs=45000,capacity=2}) {
  const idle=new Map(),closing=new Set();
  const modeFor=original=>getAgentApprovalMode?.(original.tool,'conversation');
  let spare;
  function retire(entry) {
    if(!entry || entry.retired)return;
    if(spare===entry)spare=undefined;
    else if(idle.get(entry.key)===entry)idle.delete(entry.key);
    else return;
    clearTimeout(entry.timer);
    entry.retired=true;
    const done=(async()=>{
      try {
        await Promise.allSettled([entry.ready,stop(entry)]);
        await stop(entry);
      } finally {await entry.cleanup()}
    })();
    const pending={key:entry.key,projectId:entry.projectId,done};
    closing.add(pending);
    done.finally(()=>closing.delete(pending)).catch(()=>{});
    return done;
  }
  function expire(entry,ms) {
    entry.timer=setTimeout(()=>retire(entry),ms);
    entry.timer.unref();
  }
  function options(entry) {
    return {commandInvocation,spawnProcess,modelConfigDirectory,approvalMode:entry.mode,
      onClient:rpc=>{
        entry.rpc=rpc;
        if(entry.retired)void stop(entry).catch(()=>{});
        else entry.handlers?.onClient?.(rpc);
      },
      onRequest:request=>{
        if(entry.handlers)return entry.handlers.onRequest(request);
        // There is no user turn to authorize. The owner may have just
        // reserved the preparation while session/new was still in flight.
        entry.invalid=true;
        if(entry.claimed)void stop(entry)?.catch(()=>{});
        else void retire(entry)?.catch(()=>{});
      },
      onNotification:(method,params)=>entry.handlers?.onNotification(method,params),
      onExit:failure=>{
        entry.invalid=true;
        if(entry.handlers)return entry.handlers.onExit?.(failure);
        void retire(entry)?.catch(()=>{});
      },
    };
  }
  async function openSession(entry,connection,resumeId) {
    entry.opening=true;
    try {
      entry.onOpening?.();
      entry.session=await openAcpSession(entry.rpc,connection,resumeId,entry.mode);
    } finally {entry.opening=false}
  }
  async function start(entry) {
    const {original,cwd}=entry;
    await mkdir(cwd,{recursive:true,mode:0o700});
    entry.version=await revision(original,cwd,entry.mode);
    if(entry.retired||!entry.version||original!==getConnection(entry.id))return;
    const connection={...original,projectPath:cwd};
    const rpc=entry.rpc=await initializeRuntime(connection,options(entry));
    if(entry.retired||rpc.closed)return;
    if(acpAgent(original.tool))await openSession(entry,connection);
    if(original.tool==='workbuddy'){
      const result=await rpc.call('thread/start',{});
      entry.session={id:result.thread?.id};
      if(!entry.session.id)return;
      rpc.prepareInput?.();
    }
    return !entry.retired&&!entry.invalid&&!rpc.closed;
  }
  function prepare(id) {
    const original=getConnection(id);
    if(!original?.binary||!(acpAgent(original.tool)||original.tool==='dsh'||
        original.tool==='workbuddy'&&original.protocol==='workbuddy-stream'))return;
    const mode=modeFor(original);
    if(spare?.original===original&&mode===spare.mode)return spare.done;
    retire(spare);
    // Never start a privileged provider or grant a session mode on idle focus.
    if(mode==='full'||mode==='ai')return;
    const workspaceId=randomUUID();
    const cwd=path.join(modelConfigDirectory?path.dirname(modelConfigDirectory):tmpdir(),'quandeck-note-selection-'+workspaceId);
    const entry=spare={id,original,projectId:personal,workspaceId,cwd,mode,cleanup:()=>scratch(cwd)};
    expire(entry,prepareMs);
    entry.ready=start(entry).catch(failure=>{entry.failure=failure;return false});
    entry.done=entry.ready.then(ok=>{if(!ok)retire(entry)});
    return entry.done;
  }
  function reserve(original) {
    if(!spare||original!==spare.original)return;
    const entry=spare;
    spare=undefined;
    entry.claimed=true;
    clearTimeout(entry.timer);
    return entry;
  }
  async function acquire({original,connection,id,key,projectId,resumeId,prepared,handlers,signal,cleanup}) {
    const cwd=connection.projectPath;
    const cached=key&&idle.get(key);
    if(cached){
      clearTimeout(cached.timer);
      if(cached.original===original&&cached.cwd===cwd&&cached.mode===modeFor(original)&&cached.session?.id===resumeId&&!cached.rpc.closed&&
          cached.version===await revision(original,cwd,cached.mode)&&idle.get(key)===cached&&!cached.invalid&&
          !signal.aborted&&getConnection(id)===original){
        idle.delete(key);
        cached.handlers=handlers;
        cached.sourceSetup='reused';
        handlers.onClient(cached.rpc);
        return cached;
      }
      await retire(cached);
    }
    if(key)await Promise.all([...closing].filter(row=>row.key===key).map(row=>row.done));
    if(prepared){
      // Ownership transfers even if initialization is still in flight.
      const cancel=()=>{prepared.retired=true;void stop(prepared)?.catch(()=>{})};
      signal.addEventListener('abort',cancel,{once:true});
      if(signal.aborted)cancel();
      let valid;
      try {
        prepared.onOpening=handlers.onOpening;
        if(prepared.opening)prepared.onOpening?.();
        valid=await prepared.ready && prepared.cwd===cwd && !resumeId && prepared.rpc.inputPrepared!==false &&
          prepared.mode===modeFor(original) && prepared.version===await revision(original,cwd,prepared.mode);
      } finally {
        prepared.onOpening=undefined;
        signal.removeEventListener('abort',cancel);
      }
      signal.throwIfAborted();
      // A request that joined a slow initialization must not silently endure
      // another full timeout or login failure on a second identical process.
      if(prepared.failure)throw prepared.failure;
      if(valid&&!prepared.invalid&&!prepared.rpc.closed&&getConnection(id)===original){
        prepared.claimed=false;
        prepared.handlers=handlers;
        prepared.sourceSetup='prepared';
        prepared.key=key;
        handlers.onClient(prepared.rpc);
        return prepared;
      }
      const interrupted=prepared.invalid;
      await stop(prepared);
      if(interrupted)throw Error('准备中的 Agent 会话已中断，消息尚未发送。');
      // Nothing was submitted. Re-open with the source's current configuration.
      await prepared.cleanup();
    }
    signal.throwIfAborted();
    if(getConnection(id)!==original)throw Error('Agent 连接已变化，消息未发送。');
    if(cleanup)await mkdir(cwd,{recursive:true,mode:0o700});
    const entry={original,key,cwd,projectId,cleanup:cleanup||(()=>{}),handlers,mode:modeFor(original),sourceSetup:'opened'};
    entry.version=key&&acpAgent(original.tool)?await revision(original,cwd,entry.mode):undefined;
    signal.throwIfAborted();
    const rpc=await initializeRuntime(connection,options(entry));
    if(!entry.rpc){entry.rpc=rpc;handlers.onClient(rpc)}
    signal.throwIfAborted();
    if(acpAgent(original.tool)){
      entry.onOpening=handlers.onOpening;
      try {await openSession(entry,connection,resumeId)} finally {entry.onOpening=undefined}
    }
    return entry;
  }
  function park(entry){
    if(!entry?.key||!entry.version||!entry.session?.id||!acpAgent(entry.original.tool)||
       entry.rpc.closed||entry.invalid||idle.has(entry.key))return false;
    entry.handlers=undefined;
    idle.set(entry.key,entry);
    expire(entry,idleMs);
    while(idle.size>capacity)retire(idle.values().next().value);
    return true;
  }
  async function close(projectId){
    if(!projectId||projectId===personal)retire(spare);
    for(const entry of idle.values())if(!projectId||entry.projectId===projectId)retire(entry);
    await Promise.allSettled([...closing].filter(row=>!projectId||row.projectId===projectId).map(row=>row.done));
  }
  async function cancel(entry){
    entry.retired=true;
    await Promise.allSettled([entry.ready,stop(entry)]);
    await stop(entry);
  }
  return {prepare,reserve,acquire,park,cancel,forget:key=>retire(idle.get(key)),close};
}
