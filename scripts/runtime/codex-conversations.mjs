import {createHash} from 'node:crypto';
import {stat} from 'node:fs/promises';
import {homedir} from 'node:os';
import path from 'node:path';
import {classifyIncident} from './health.mjs';
import {idleConnectionMs} from './session-memory.mjs';

const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
async function stamp(file){
  try{
    const {dev,ino,size,mtimeMs}=await stat(file);
    return [dev,ino,size,mtimeMs];
  }catch(e){if(e.code==='ENOENT')return null;throw e}
}

async function revision(connection,scope){
  const home=process.env.CODEX_HOME||path.join(homedir(),'.codex');
  // Only filesystem metadata, never the contents of the credentials file.
  return digest([scope,await Promise.all([connection.binary,path.join(home,'config.toml'),path.join(home,'auth.json')].map(stamp))]);
}

function accountScope(a){
  if(['chatgpt','chatgptAuthTokens'].includes(a?.type)&&
    [a.accountId,a.email].some(value=>typeof value==='string'&&value.trim()))
    return digest([a.type,a.accountId,a.email,a.workspaceId,a.organizationId]);
}

// An idle miss already gets a new process. On a cold connection give workspace
// discovery one more read, on this same client, before opening any thread.
async function account(rpc,signal,{required=false,retry=false}={}){
  let login=false,slow=false;
  for(const timeout of retry?[8500,3500]:[3000]){
    signal.throwIfAborted();
    if(rpc.closed)break;
    try{
      const result=await rpc.call('account/read',{refreshToken:false},timeout);
      const a=result?.account;
      if(!a && result?.requiresOpenaiAuth===true){login=true;break}
      if(a?.type && !['chatgpt','chatgptAuthTokens'].includes(a.type))break;
      const scope=accountScope(a);
      if(scope)return scope;
      if(!required)break;
    }catch(error){
      const issue=classifyIncident(error).code;
      login=issue==='login';
      slow=issue==='connection_timeout'||/超时|timed? ?out|ETIMEDOUT/i.test(error.message);
      if(login || !(slow||issue==='network'||/workspace routing discovery failed/i.test(error.message)))break;
    }
  }
  signal.throwIfAborted();
  if(!required)return;
  const message=login?'Codex 需要重新登录。请登录原账户后重试。':
    slow?'读取 Codex 账户信息超时。请检查网络后重试。':'未能确认原对话的 Codex 账户。请确认已登录原账户后重试。';
  throw Object.assign(Error(message+'本次消息未发送，原文已保留。'),{
    code:login?'CODEX_LOGIN_REQUIRED':'CODEX_ACCOUNT_UNVERIFIED',codexPreflight:true,
    incident:login?'login':slow?'connection_timeout':'unknown',
  });
}

// A cold server can emit account/updated just after its first response.
// The event is not proof of a switch, nor is the previous digest sufficient.
export async function confirmCodexAccount(entry,signal){
  if(entry.accountUpdated && entry.accountScope && !entry.invalid){
    entry.accountUpdated=false;
    const current=await account(entry.rpc,signal,{required:true});
    if(current!==entry.accountScope || entry.accountUpdated)entry.invalid=true;
  }
  signal.throwIfAborted();
  if(entry.invalid)throw Object.assign(Error('Codex 账户或配置已变化。本次消息未发送，请确认后重试。'),{
    code:'CODEX_ACCOUNT_CHANGED',codexPreflight:true,
  });
}

// Only idle, acknowledged conversations are pooled. Each claim removes its
// entry before any asynchronous work, so an overlapping request cannot take it.
export function createCodexConversations({idleMs=idleConnectionMs,capacity=3,prepareMs=45000}={}){
  const idle=new Map(),closing=new Map();
  // An unbound process is not a conversation. It never opens a thread, loads
  // project material, receives a draft or makes an authorization decision.
  let spare;
  const retiring=new Set();
  async function signature(original,cwd){
    const [directory,config]=await Promise.all([stat(cwd),stamp(path.join(cwd,'.codex','config.toml'))]);
    if(!directory.isDirectory())throw Error('工作目录不可用');
    return revision(original,[cwd,directory.dev,directory.ino,config]);
  }
  function retire(item){
    if(!item||item!==spare)return;
    spare=undefined;
    clearTimeout(item.timer);
    const done=Promise.allSettled([item.ready,item.rpc?.close()]);
    retiring.add(done);
    done.then(()=>retiring.delete(done));
  }
  function prepare({original,cwd,projectId,connect}){
    if(!original?.binary||original.tool!=='codex'||!cwd)return;
    if(spare?.original===original&&spare.cwd===cwd&&spare.projectId===projectId)return spare.ready;
    retire(spare);
    const item=spare={original,cwd,projectId};
    item.timer=setTimeout(()=>retire(item),prepareMs);
    item.timer.unref();
    item.ready=(async()=>{
      item.version=await signature(original,cwd);
      if(item!==spare)return;
      const rpc=await connect({
        onClient:client=>{
          item.rpc=client;
          if(item!==spare)item.lateClose=client.close().catch(()=>{});
        },
        onRequest:message=>item.owner?item.owner.onRequest(message):retire(item),
        onExit:error=>item.owner?item.owner.onExit(error):retire(item),
        onNotification:(method,params)=>{
          if(item.owner)return item.owner.onNotification(method,params);
          if(method==='account/login/completed'||method==='config/changed'||method==='turn/started')retire(item);
          else if(method==='account/updated'&&item.available)item.accountUpdated=true;
        },
      });
      if(item!==spare)return item.lateClose;
      // A startup update may arrive on either side of this response. Keep
      // only a transient digest to recheck a late update, never as a binding.
      const result=await rpc.call('account/read',{refreshToken:false},8500);
      item.accountScope=accountScope(result?.account);
      if(item===spare&&!rpc.closed)item.available=true;
    })().catch(()=>{retire(item);return item.lateClose});
    return item.ready;
  }
  async function takePrepared(original,cwd,projectId,handlers,signal){
    const item=spare;
    if(!item||item.projectId!==projectId||item.claiming)return;
    // A paste followed by immediate submission must never queue behind a
    // speculative request or leave an extra process running afterwards.
    if(item.original!==original||item.cwd!==cwd||!item.available){retire(item);return}
    item.claiming=true;
    try{
      const version=await signature(original,cwd);
      if(spare!==item)return;
      if(version!==item.version||item.rpc.closed||item.accountUpdated&&!item.accountScope){retire(item);return}
      await confirmCodexAccount(item,signal);
    }catch{
      retire(item);
      signal.throwIfAborted();
      return;
    }
    if(spare!==item)return;
    if(item.rpc.closed||item.accountUpdated){retire(item);return}
    spare=undefined;
    clearTimeout(item.timer);
    item.owner=handlers;
    handlers.onClient(item.rpc);
    return item.rpc;
  }
  function discard(entry){
    if(idle.get(entry.key)!==entry)return;
    idle.delete(entry.key);
    clearTimeout(entry.timer);
    const pending=entry.rpc.close()
      .finally(entry.cleanup);
    closing.set(entry.key,pending);
    pending.finally(()=>{if(closing.get(entry.key)===pending)closing.delete(entry.key)}).catch(()=>{});
    return pending;
  }
  async function acquire({key,original,scope,projectId,cwd,cleanup,resumeId,requireAccount,handlers,connect,signal}){
    const cached=idle.get(key);
    let version;
    if(cached){
      clearTimeout(cached.timer);
      if(cached.original===original && cached.threadId===resumeId && cached.cwd===cwd && !cached.rpc.closed){
        version=await revision(original,scope).catch(()=>undefined);
        let current;
        try{current=version===cached.version&&await account(cached.rpc,signal)}
        catch(error){await discard(cached);throw error}
        if(idle.get(key)===cached && !cached.rpc.closed && current && current===cached.accountScope){
          idle.delete(key);
          cached.handlers=handlers;
          handlers.onClient(cached.rpc);
          return cached;
        }
      }
      await discard(cached);
    }
    await closing.get(key);
    signal.throwIfAborted();
    const entry={key,original,projectId,cwd,cleanup,handlers};
    entry.version=version??await revision(original,scope).catch(()=>undefined);
    signal.throwIfAborted();
    const rpc=entry.rpc=await connect({
      ...handlers,
      onClient:client=>entry.handlers?.onClient(client),
      onRequest:message=>entry.handlers?entry.handlers.onRequest(message):discard(entry),
      onExit:error=>entry.handlers?entry.handlers.onExit(error):discard(entry),
      onNotification:(method,params)=>{
        if(method==='account/login/completed'||method==='account/updated'||method==='config/changed'){
          if(!entry.handlers){discard(entry);return}
          if(method==='account/updated')entry.accountUpdated=true;
          else if(entry.rpc)entry.invalid=true;
        }
        if(!entry.handlers&&method==='turn/started'){discard(entry);return}
        entry.handlers?.onNotification(method,params);
      },
    });
    if(rpc.child||requireAccount){
      entry.accountUpdated=false;
      entry.accountScope=await account(rpc,signal,{required:requireAccount,retry:true});
      await confirmCodexAccount(entry,signal);
    }
    return entry;
  }
  function park(entry){
    if(!entry?.accountScope||!entry.version||!entry.session||entry.invalid||entry.accountUpdated||entry.rpc.closed||idle.has(entry.key))return false;
    entry.handlers=undefined;
    idle.set(entry.key,entry);
    entry.timer=setTimeout(()=>discard(entry),idleMs);
    entry.timer.unref();
    if(idle.size>capacity)discard(idle.values().next().value);
    return true;
  }
  return {acquire,park,prepare,takePrepared,
    hasIdle(key,original,cwd){
      const entry=idle.get(key);
      return !!entry&&entry.original===original&&entry.cwd===cwd&&!entry.rpc.closed;
    },
    forget:key=>discard(idle.get(key)??{}),
    async close(projectId){
      if(!projectId||spare?.projectId===projectId)retire(spare);
      for(const entry of idle.values())if(!projectId||entry.projectId===projectId)discard(entry);
      await Promise.allSettled([...closing.values(),...retiring]);
    },
  };
}
