import {createHash} from 'node:crypto';
import {stat,rm} from 'node:fs/promises';
import {homedir} from 'node:os';
import path from 'node:path';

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

async function account(rpc){
  try{
    const {account:a}=await rpc.call('account/read',{refreshToken:false},3000);
    if(!['chatgpt','chatgptAuthTokens'].includes(a?.type)||!(a.accountId||a.email))return;
    return digest([a.type,a.accountId,a.email,a.workspaceId,a.organizationId]);
  }catch{/* Without a confirmed identity never retain a live process. */}
}

// Only idle, acknowledged conversations are pooled. Each claim removes its
// entry before any asynchronous work, so an overlapping request cannot take it.
export function createCodexConversations({idleMs=90000,capacity=3}={}){
  const idle=new Map(),closing=new Map();
  function discard(entry){
    if(idle.get(entry.key)!==entry)return;
    idle.delete(entry.key);
    clearTimeout(entry.timer);
    const pending=entry.rpc.close()
      .finally(()=>rm(entry.cwd,{recursive:true,force:true,maxRetries:5,retryDelay:100}));
    closing.set(entry.key,pending);
    pending.finally(()=>{if(closing.get(entry.key)===pending)closing.delete(entry.key)}).catch(()=>{});
    return pending;
  }
  async function acquire({key,original,scope,projectId,cwd,resumeId,handlers,connect,signal}){
    const cached=idle.get(key);
    let version;
    if(cached){
      clearTimeout(cached.timer);
      if(cached.original===original && cached.threadId===resumeId && cached.cwd===cwd && !cached.rpc.closed){
        version=await revision(original,scope).catch(()=>undefined);
        const current=version===cached.version&&await account(cached.rpc);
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
    const entry={key,original,projectId,cwd,handlers};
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
          if(entry.accountScope)entry.invalid=true;
        }
        if(!entry.handlers&&method==='turn/started'){discard(entry);return}
        entry.handlers?.onNotification(method,params);
      },
    });
    if(rpc.child)entry.accountScope=await account(rpc);
    return entry;
  }
  function park(entry){
    if(!entry?.accountScope||!entry.version||!entry.session||entry.invalid||entry.rpc.closed||idle.has(entry.key))return false;
    entry.handlers=undefined;
    idle.set(entry.key,entry);
    entry.timer=setTimeout(()=>discard(entry),idleMs);
    entry.timer.unref();
    if(idle.size>capacity)discard(idle.values().next().value);
    return true;
  }
  return {acquire,park,
    forget:key=>discard(idle.get(key)??{}),
    async close(projectId){
      for(const entry of idle.values())if(!projectId||entry.projectId===projectId)discard(entry);
      await Promise.allSettled([...closing.values()]);
    },
  };
}
