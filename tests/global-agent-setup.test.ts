import assert from 'node:assert/strict';
import { LocalWorkdeckDataSource } from '../src/data/repository';
import { reusableAgentProfiles, projectDiscussionConnections, canAttemptAgentDispatch, applicationAgentProfiles } from '../src/integration/agentProfiles';
import type { RuntimeConnectionBinding } from '../src/data/runtimeContracts';
const records=[{tool:'codex' as const,projectPath:'/old-a',binary:'/bin/codex',model:'a'},{tool:'codex' as const,projectPath:'/old-b',binary:'/bin/codex',model:'a'}];
assert.equal(reusableAgentProfiles(records).profiles.length,1);
assert.deepEqual(reusableAgentProfiles([...records,{...records[0],model:'b'}]).conflicts,['codex']);
assert.equal(reusableAgentProfiles([...records,{...records[0],model:'b',scope:'application'}]).profiles[0].model,'b');
assert.equal(reusableAgentProfiles([{...records[0],agentId:'team-a'},{...records[0],agentId:'team-b'}]).profiles.length,2);
assert.deepEqual(reusableAgentProfiles(null),{profiles:[],conflicts:[]});
assert.deepEqual(reusableAgentProfiles([null,{tool:'invalid'},{}]),{profiles:[],conflicts:[]});
const scoped={agentId:'codex',tool:'codex' as const,workspacePath:'/new',native:true,configured:[{...records[0],scope:'application' as const,connectionId:'setup'}],tested:[{...records[0],connectionId:'setup',discussionOpen:true,capabilities:{dispatch:true}}] as any[]};
assert.deepEqual(projectDiscussionConnections(scoped),[],'validation receipt must never become a discussion target');
const pinned={connectionId:'project',tool:'codex' as const,projectPath:'/new',capabilities:{dispatch:true}} as RuntimeConnectionBinding;
assert.deepEqual(projectDiscussionConnections({...scoped,binding:pinned}),[pinned]);
assert.deepEqual(projectDiscussionConnections({...scoped,tested:[{...scoped.tested[0],connectionId:'other-project',projectPath:'/other'}]}),[]);
assert(canAttemptAgentDispatch({...records[0],scope:'application',connectionId:'app-validation'}), 'an existing verified global profile is usable in a new project before any project transport exists');
assert.equal(canAttemptAgentDispatch({...records[0],connectionId:'manual',capabilities:{dispatch:false}}),false);
assert.equal(canAttemptAgentDispatch({...records[0],tool:'workbuddy',connectionId:'client'}),false);
const legacyWorkBuddy = {tool:'workbuddy' as const,projectPath:'/work',connectionId:'client',capabilities:{dispatch:false}};
const verifiedWorkBuddy = {...scoped.tested[0],tool:'workbuddy',status:'ready',connectionId:'client',capabilities:{dispatch:true}};
assert.equal(canAttemptAgentDispatch(legacyWorkBuddy,undefined,verifiedWorkBuddy),true,'a fresh CLI handshake supersedes the old desktop-only capability');
assert.equal(canAttemptAgentDispatch({...legacyWorkBuddy,capabilities:{dispatch:true}}),true,'verified WorkBuddy can start tasks in a new project');
assert.equal(canAttemptAgentDispatch({...legacyWorkBuddy,capabilities:{dispatch:true}},undefined,{...verifiedWorkBuddy,status:'needs_login'}),false,'a signed-out WorkBuddy cannot accept tasks');
const legacyHermes={tool:'hermes' as const,projectPath:'/old-project',connectionId:'verified',binary:'/bin/hermes'};
assert.equal(applicationAgentProfiles([legacyHermes]).labelFor('hermes'),'所有项目共享 · 已兼容旧配置','one verified legacy Hermes record already works app-wide without another save');
assert.equal(applicationAgentProfiles([legacyHermes,{...legacyHermes,projectPath:'/another-project'}]).labelFor('hermes'),'所有项目共享 · 已兼容旧配置','different historical project folders do not make otherwise identical application settings conflict');
const conflictingHermes=[legacyHermes,{...legacyHermes,model:'another-model'}];
assert.equal(applicationAgentProfiles(conflictingHermes).labelFor('hermes'),'配置冲突 · 需选择一次应用配置');
assert.equal(reusableAgentProfiles(conflictingHermes).profiles.length,0,'conflict label agrees with backend refusal to guess');
assert.equal(applicationAgentProfiles([...conflictingHermes,{...legacyHermes,scope:'application'}]).labelFor('hermes'),'所有项目共享 · 新执行使用','one explicit application choice resolves conflicting legacy history');
assert.equal(applicationAgentProfiles([...conflictingHermes,...records]).labelFor('codex'),'所有项目共享 · 已兼容旧配置','a conflict on another Agent does not mark the current identity conflicted');
assert.equal(applicationAgentProfiles(records).labelFor('missing'),'尚未配置应用 Agent');
const ambiguousApps=applicationAgentProfiles([
  legacyHermes, records[0],
  {...legacyHermes,scope:'application',model:'a'},
  {...legacyHermes,scope:'application',model:'b'},
  {...records[0],agentId:'second-codex'},
]);
assert.deepEqual(ambiguousApps.profiles.map(profile=>profile.agentId||profile.tool),['codex','second-codex']);
assert.equal(ambiguousApps.labelFor('hermes'),'配置冲突 · 需选择一次应用配置');
const memory=new Map<string,string>();Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:(key:string)=>memory.get(key)??null,setItem:(key:string,value:string)=>memory.set(key,value),removeItem:(key:string)=>memory.delete(key)}});
(async()=>{
 let failure=false,prepareCalls=0;
 const prepare=async(path:string,existing={})=>{prepareCalls++;return{workspacePath:path,bindings:failure?existing:{codex:{connectionId:`conn:${path}`,tool:'codex',projectPath:path,capabilities:{dispatch:true,observe:true,resume:true,usage:true,subAgents:false,sourceOpen:true,permissions:true}} as RuntimeConnectionBinding,...existing},issues:failure?['codex：请重新登录']:[]};};
 const source=new LocalWorkdeckDataSource({prepareProjectWorkspace:prepare});
 await source.registerAgent({id:'codex',name:'Codex',short:'Codex',color:'#556677'});
 const first=await source.createProject({name:'A',workspacePath:'/project-a'});assert(first.ok);const a=await source.load();
 assert.equal(a.project.workspacePath,'/project-a');assert.equal(a.runtimeConnections?.codex.connectionId,'conn:/project-a');assert.equal(a.agents[0].connection,'healthy');
 assert.deepEqual(a.tasks,{});assert.deepEqual(a.sessions,{});
 failure=true;const second=await source.createProject({name:'B',workspacePath:'/project-b'});assert(second.ok);assert.match(second.message!,/已建立/);const b=await source.load();assert.equal(b.project.workspaceIssues?.length,1);assert.equal((await source.listProjects()).length,2);
 failure=false;assert((await source.updateProject(second.projectId!,{workspacePath:'/project-b'})).ok);const repaired=await source.load();assert.deepEqual(repaired.project.workspaceIssues,[]);assert.equal(repaired.runtimeConnections?.codex.connectionId,'conn:/project-b');assert.equal((await source.listProjects()).length,2,'retry does not create a project');
 const beforeCalls=prepareCalls;assert.equal((await source.updateProject(second.projectId!,{workspacePath:'/other'})).ok,false);assert.equal(prepareCalls,beforeCalls);
 assert.equal((await source.createProject({name:'duplicate',workspacePath:'/project-a'})).ok,false);
 const oldVersion=(await source.listProjects()).find(p=>p.project.id===first.projectId)!.version;
 await source.setDefaultAgent('codex');await source.registerAgent({id:'new',name:'New',short:'New',color:'#123456'});
 assert((await source.listProjects()).find(p=>p.project.id===first.projectId)!.version>oldVersion,'configuration changes advance project versions for incremental readers');
 const duplicateResults=await Promise.all([source.createProject({name:'Concurrent A',workspacePath:'/concurrent'}),source.createProject({name:'Concurrent B',workspacePath:'/concurrent'})]);
 assert.equal(duplicateResults.filter(result=>result.ok).length,1,'concurrent creation never assigns one folder to two projects');
 const legacy=(await source.createProject({name:'Legacy without folder'})).projectId!;
 const directoryResults=await Promise.all([source.updateProject(legacy,{workspacePath:'/one'}),source.updateProject(legacy,{workspacePath:'/two'})]);
 assert.equal(directoryResults.filter(result=>result.ok).length,1,'concurrent directory selection cannot mix bindings from two folders');
 await source.switchProject(second.projectId!);
 const reload=await new LocalWorkdeckDataSource().load();assert.equal(reload.runtimeConnections?.codex.connectionId,'conn:/project-b');assert.deepEqual(reload.tasks,{});
 console.log('global-agent-setup: unambiguous reuse, explicit defaults, independent project bindings, durable failure/retry, no execution, version propagation');
})().catch(error=>{console.error(error);process.exitCode=1;});
