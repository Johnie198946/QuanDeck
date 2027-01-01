// Share only a private stdio transport across overlapping lookups. Requests,
// answers, deadlines and cancellations stay scoped to the calling turn.
import {spawn} from 'node:child_process';
import {dirname} from 'node:path';
import {openPlaceCommand} from './travel-open-config.mjs';

const version='2025-06-18';
const failed=()=>Error('本机 OpenStreetMap 暂不可用。');
// Connection setup is shared. A slow launch may outlive the first caller's
// 1.85 or 2.2 second deadline. Let another in-budget caller use it without
// extending either search or starting a query for a cancelled caller.
export async function negotiateOpenPlaces(request,send){
  const signal=AbortSignal.timeout(4000);
  const result=await request('initialize',{protocolVersion:version,capabilities:{},
    clientInfo:{name:'quandeck',version:'1'}},signal);
  if(result.protocolVersion!==version||result.serverInfo?.name!=='quandeck-open-places'||!result.capabilities?.tools)throw failed();
  send('notifications/initialized',{});
  const listing=await request('tools/list',{},signal);
  for(const [name,field] of [['search_open_places','topic'],['find_open_place','name'],['lookup_open_place','id']]){
    if(!listing.tools?.some(t=>t.name===name&&t.annotations?.readOnlyHint&&
      t.inputSchema?.properties?.[field]&&t.inputSchema.properties.area))throw failed();
  }
}

function launch(config,disconnected){
  const {command,args}=config;
  const cwd=dirname(command);
  const child=spawn(command,args,{cwd,windowsHide:true,stdio:['pipe','pipe','ignore'],
    env:{HOME:cwd,PATH:dirname(command),LANG:'en_US.UTF-8',DO_NOT_TRACK:'1',
      ...process.platform==='win32'&&{SystemRoot:process.env.SystemRoot}}});
  let id=0,buffer='',closed=false;
  const waiting=new Map();
  function close(){
    if(closed)return;
    closed=true;
    disconnected();
    for(const job of [...waiting.values()])job.reject(failed());
    child.stdin.destroy();
    if(child.exitCode===null&&!child.killed)child.kill();
  }
  child.once('error',close);
  child.once('exit',close);
  child.stdin.on('error',close);
  child.stdout.on('error',close);
  child.stdout.setEncoding('utf8');
  child.stdout.on('data',chunk=>{
    buffer+=chunk;
    if(buffer.length>1024*1024)return close();
    for(let at;(at=buffer.indexOf('\n'))>=0;){
      const line=buffer.slice(0,at);
      buffer=buffer.slice(at+1);
      if(!line.trim())continue;
      let response;
      try{response=JSON.parse(line)}catch{return close()}
      const job=waiting.get(response?.id);
      if(!job)continue;
      if(response.jsonrpc!=='2.0'||response.error||!response.result||response.result.isError)job.reject(failed());
      else job.resolve(response.result);
    }
  });
  const send=(method,params,id)=>child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');
  function request(method,params,signal){
    return new Promise((resolve,reject)=>{
      signal.throwIfAborted();
      if(closed||waiting.size>=24)throw failed();
      const key=++id;
      function abort(){
        finish(reject,signal.reason);
        if(!closed)send('notifications/cancelled',{requestId:key});
      }
      function finish(done,value){
        signal.removeEventListener('abort',abort);
        waiting.delete(key);
        done(value);
      }
      waiting.set(key,{resolve:r=>finish(resolve,r),reject:e=>finish(reject,e)});
      signal.addEventListener('abort',abort,{once:true});
      send(method,params,key);
    });
  }
  const ready=negotiateOpenPlaces(request,send).catch(e=>{close();throw e});
  return {close,ready,async call(name,args,signal){
    signal.throwIfAborted();
    // Cancelling one waiter must not kill another turn's handshake.
    let abort;
    const cancelled=new Promise((_,reject)=>{
      abort=()=>reject(signal.reason);
      signal.addEventListener('abort',abort,{once:true});
    });
    try{await Promise.race([ready,cancelled])}
    finally{signal.removeEventListener('abort',abort)}
    const result=await request('tools/call',{name,arguments:args},signal);
    return result.structuredContent;
  }};
}

export function createOpenPlaces(){
  let session,idle,active=0;
  function close(){clearTimeout(idle);session?.close();session=undefined}
  function connect(){
    const config=openPlaceCommand();
    if(!config)return;
    clearTimeout(idle);
    if(!session||session.command!==config.command){
      close();
      const connected=launch(config,()=>{if(session===connected)session=undefined});
      session=Object.assign(connected,{command:config.command});
    }
    return session;
  }
  function release(){if(!--active)idle=setTimeout(close,30000).unref()}
  async function call(name,args,signal){
    signal.throwIfAborted();
    const connection=connect();
    if(!connection)return {status:'unconfigured',items:[]};
    active++;
    try{return await connection.call(name,args,signal)}finally{release()}
  }
  return {close,
    // Negotiation only. No location, user input or tools/call before a decision.
    async prepare(){
      const connection=connect();
      if(!connection)return;
      active++;
      try{await connection.ready}finally{release()}
    },
    search:(args,signal)=>call('search_open_places',args,signal),
    lookup:(args,signal)=>call('lookup_open_place',args,signal),
    find:(args,signal)=>call('find_open_place',args,signal)
  };
}
