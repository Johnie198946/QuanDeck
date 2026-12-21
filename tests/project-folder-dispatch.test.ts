import assert from 'node:assert/strict';
import {LocalWorkdeckDataSource} from '../src/data/repository';
import type {RuntimeConnectionBinding} from '../src/data/runtimeContracts';

const data=new Map<string,string>();
Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
  getItem:(key:string)=>data.get(key)??null,setItem:(key:string,value:string)=>data.set(key,value),
  removeItem:(key:string)=>data.delete(key),
}});
const binding=(path:string):RuntimeConnectionBinding=>({
  tool:'codex',connectionId:'test:'+path,projectPath:path,
  capabilities:{observe:true,dispatch:true,resume:true,usage:true,subAgents:false,sourceOpen:true,permissions:true},
});
async function testProjectFolders(){
  let folder='/files/春季',failure=false,changeDuringHandshake=false;
  const managed=new Set(['/old/automatic',folder]);
  const calls:string[]=[];
  const source=new LocalWorkdeckDataSource({
    managedWorkspace:async()=>{managed.add(folder);return folder;},
    isManagedWorkspace:async(_id,path)=>managed.has(path),
    prepareProjectWorkspace:async(path,existing={},_id,agentId)=>{
      if(!agentId)return {workspacePath:path,bindings:existing,issues:[]};
      calls.push(path);
      for(const item of Object.values(existing))assert.equal(item.projectPath,path);
      if(changeDuringHandshake)folder='/other/夏季';
      if(failure)return {workspacePath:path,bindings:existing,issues:['连接中断']};
      return {workspacePath:path,bindings:{...existing,codex:binding(path)},issues:[]};
    },
  });
  await source.registerAgent({id:'codex',name:'Codex',short:'Codex',color:'#123456'});
  const create=async(name:string,workspacePath?:string)=>{
    const result=await source.createProject({name,workspacePath});
    assert.ok(result.projectId,result.message);
    return result.projectId;
  };
  const a=await create('春季');
  const custom=await create('源项目','/chosen/source');
  const old=await create('旧项目','/old/automatic');
  const resolve=(id:string)=>source.resolveProjectAgentConnection(id,'codex');
  const read=async(id:string)=>(await source.getProjectSnapshot(id))!;
  assert.equal((await resolve(a)).binding?.projectPath,folder);
  assert.equal((await resolve(custom)).binding?.projectPath,'/chosen/source');
  await source.updateProject(a,{name:'夏季'});
  folder='/files/夏季';
  failure=true;
  assert.equal((await resolve(a)).ok,false);
  assert.equal((await read(a)).runtimeConnections?.codex.projectPath,'/files/春季');
  failure=false;
  changeDuringHandshake=true;
  const stale=await resolve(a);
  assert.equal(stale.ok,false);
  assert.match(stale.message!,/目录已变化/);
  assert.equal((await read(a)).project.workspacePath,'/files/春季');
  changeDuringHandshake=false;
  assert.equal((await resolve(a)).binding?.projectPath,'/other/夏季');
  assert.equal((await read(a)).project.workspacePath,'/other/夏季');
  folder='/other/旧项目';
  assert.equal((await resolve(old)).binding?.projectPath,folder);
  assert.equal((await resolve(custom)).binding?.projectPath,'/chosen/source');
  assert.deepEqual(calls,['/files/春季','/chosen/source','/files/夏季','/files/夏季','/other/夏季','/other/旧项目','/chosen/source']);
  console.log('Managed project folders passed first use, rename, interrupted and stale receipt, legacy rotation and explicit source retention.');
}
testProjectFolders().catch(error=>{console.error(error);process.exitCode=1;});
