import { spawn } from 'node:child_process';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { createBridgeService } from '../../scripts/agent-bridge.mjs';
import { createAgentToolkit } from '../../desktop/app/agent-toolkit.mjs';
import { locateTool, tools, verifyTool } from '../../desktop/app/agent-tool-library.mjs';

// Disposable ACP endpoint. It installs an isolated link to an existing jq executable,
// only after receiving an actual one-time permission reply from the test window.
const fixture = String.raw`
const fs=require('node:fs'), {execFileSync}=require('node:child_process');
let input='',current;
function send(row){process.stdout.write(JSON.stringify({jsonrpc:'2.0',...row})+'\n');}
function answer(text){
  send({method:'session/update',params:{sessionId:current.sessionId,update:{sessionUpdate:'agent_message_chunk',content:{type:'text',text}}}});
  send({id:current.id,result:{stopReason:'end_turn'}});
}
function check(){answer(current.token+' OK '+execFileSync(process.env.TOOLKIT_TEST_LINK,['--version'],{encoding:'utf8'}).trim().replace(/^jq-/,''));}
process.stdin.on('data',data=>{
  input+=data;
  while(input.includes('\n')) {
    const split=input.indexOf('\n');
    const {id,method,params,result}=JSON.parse(input.slice(0,split));
    input=input.slice(split+1);
    if(!method && id==='permission'){
      if(result?.outcome?.optionId!=='allow_once'){answer(current.token+' DENIED');continue;}
      fs.symlinkSync(process.env.TOOLKIT_TEST_JQ,process.env.TOOLKIT_TEST_LINK,'file');
      check();
    }
    if(method==='initialize')send({id,result:{protocolVersion:1,agentInfo:{name:'hermes-agent'},agentCapabilities:{loadSession:true,mcpCapabilities:{http:true}}}});
    if(method==='session/new'){
      const servers=params.mcpServers;
      if(!servers?.some(s=>s.type==='http'&&s.url==='https://www.t-react.com/quandeck/v1/travel/mcp')||
        servers.some(s=>s.name==='quandeck_open_places'&&(!s.command||s.url)))throw Error('travel defaults missing');
      send({id,result:{sessionId:require('node:crypto').randomUUID()}});
    }
    if(method==='session/prompt') {
      const text=params.prompt[0].text;
      current={id,sessionId:params.sessionId,token:text.match(/QD_TOOL_[a-f\d-]{36}/)?.[0]};
      if(text==='trip-missing'){answer('当前 Agent 未配置 Trip.com MCP。');continue;}
      if(text==='trip-paused'){answer('Trip.com MCP 暂未开放航班查询。');continue;}
      if(!current.token){answer(text==='missing'?'zsh: command not found: jq':'web_extract failed: HTTP 403');continue;}
      if(text.includes('https://www.t-react.com/quandeck/v1/travel/mcp')&&text.includes('read_place_page')){
        answer(current.token+' OK PLACES');continue;
      }
      if(text.includes('https://mapstools.googleapis.com/mcp')&&text.includes('text_query')){
        answer(current.token+' OK GOOGLEMAPS');continue;
      }
      if(text.includes('quandeck_open_places')&&text.includes('find_open_place')&&text.includes('lookup_open_place')){
        answer(current.token+' OK OPENPLACES');continue;
      }
      if(text.includes('https://ext-agent-api.trip.com/mcp') && text.includes('tools/list')){
        answer(current.token+(text.includes('用户仅请求测试')?' OK HOTELS+FLIGHTS':' PAUSED'));continue;
      }
      if(!text.includes('https://jqlang.org/download/')){answer(current.token+' MISSING');continue;}
      if(fs.existsSync(process.env.TOOLKIT_TEST_LINK)){check();continue;}
      if(!text.includes('用户已确认')){answer(current.token+' MISSING');continue;}
      send({id:'permission',method:'session/request_permission',params:{sessionId:current.sessionId,
        toolCall:{title:'在临时目录安装 jq',rawInput:{command:'install jq in temporary test directory'}},options:[
        {optionId:'allow_once',kind:'allow_once'},{optionId:'deny',kind:'reject_once'}]}});
    }
  }
});`;

export async function withToolkitAgent(test) {
  const jq=tools.find(tool=>tool.id==='jq');
  const binary=await locateTool(jq);
  if(!binary) throw Error('This integration test needs a local copy of jq.');
  const directory=await mkdtemp(path.join(tmpdir(),'toolkit-'));
  const link=path.join(directory,process.platform==='win32'?'jq.exe':'jq');
  const events=new Set(),store=new Map(),profiles=[];
  const service=createBridgeService({spawnProcess(_binary,_args,opts){
    return spawn(process.execPath,['-e',fixture],{...opts,env:{...opts.env,TOOLKIT_TEST_LINK:link,TOOLKIT_TEST_JQ:binary.files[0]}});
  }});
  const {runtime}=service;
  let kit;
  try {
    for(const [agentId,displayName] of [['local-a','旅行助手'],['hermes','Hermes']]) {
      const result=await service.test({tool:'hermes',agentId,displayName,binary:process.execPath,projectPath:directory});
      profiles.push({agentId,displayName,connectionId:result.connectionId,projectPath:result.projectPath,tool:'hermes',capabilities:result.capabilities});
    }
    kit=createAgentToolkit({runtime,connections:()=>service.exportConnections(),profiles:()=>profiles,
      store:{read:(k,f)=>store.get(k)??f,write:(k,v)=>store.set(k,structuredClone(v))},
      locate:async tool=>{
        if(tool.id!=='jq')return locateTool(tool);
        const info=await stat(link).catch(()=>null);
        return info && {files:[link],stamp:String(info.ino)};
      },verify:verifyTool,
      notify:event=>{for(const fn of events)fn(event);}
    });
    async function report(prompt) {
      const target=profiles[1];
      const run=await runtime.run({connectionId:target.connectionId,agentId:target.agentId,dispatchId:randomUUID(),relay:true,prompt});
      for(let i=0;i<150 && !runtime.read(run.runId).lastReply;i++)await new Promise(resolve=>setTimeout(resolve,20));
      await runtime.control(run.runId,'stop');
    }
    await test({profiles,events,kit,runtime,report,link,version:await verifyTool(jq,binary)});
  } finally {
    kit?.dispose();
    await runtime.close();
    await rm(directory,{force:true,recursive:true});
  }
}
