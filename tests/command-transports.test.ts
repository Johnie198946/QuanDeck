import assert from 'node:assert/strict';
import {BUSINESS_COMMANDS, HTTP_COMMANDS} from '../src/data/commands';
import {createDesktopDataSource} from '../src/data/desktopRepository';
import {createHttpDataSource} from '../src/data/httpRepository';
import {createEmptySnapshot} from '../src/data/projectStorage';
import {readProjectById} from '../src/data/projectUpdates';
import type {DesktopHost} from '../src/integration/desktop';

// These operations must stay on their original transport even when the business interface grows.
const desktopOnly=[
  'bindRuntimeConnection','controlSession','correctResultReferences','dispatchProjectTask',
  'listProjects','load','prepareSourceSession','readProjectUpdates','resolveProjectAgentConnection',
  'restartBlockedTask','runParallelTask','sendDirectionMessage','setTaskSourceDirectory','startDiscussion','syncRuntime',
];
const ipc=new Set<string>(BUSINESS_COMMANDS);
const post=new Set<string>(HTTP_COMMANDS);
assert.equal(ipc.size,BUSINESS_COMMANDS.length);
assert.equal(post.size,HTTP_COMMANDS.length);
assert.deepEqual([...ipc].filter(name=>!post.has(name)).sort(),desktopOnly);
assert.deepEqual([...post].filter(name=>!ipc.has(name)),['applyExecutionEvent']);

async function verify() {
  const nativeCalls:{name:string;args:unknown[]}[]=[];
  const desktop=createDesktopDataSource({
    command:async(name:string,args:unknown[])=>{nativeCalls.push({name,args});return name;},
  } as DesktopHost);
  for(const name of ipc) {
    assert.equal(await Reflect.apply(Reflect.get(desktop,name),desktop,['fixture']),name);
    assert.deepEqual(nativeCalls.at(-1),{name,args:['fixture']});
  }
  assert.equal('applyExecutionEvent' in desktop,false);
  assert.equal('navigateToDate' in desktop,false);

  const snapshot=createEmptySnapshot({id:'test-project',name:'测试'});
  const targeted=createDesktopDataSource({
    command:async(name:string,args:unknown[])=>{
      assert.equal(name,'listProjects');
      assert.deepEqual(args,[snapshot.project.id]);
      return [snapshot];
    },
  } as DesktopHost);
  assert.equal(await readProjectById(targeted,snapshot.project.id),snapshot);
  const base='https://workbench.example';
  const root=base+'/v1/';
  const paths:string[]=[];
  let revision=0;
  globalThis.fetch=async(input,init)=>{
    assert.ok(String(input).startsWith(root));
    const path=String(input).slice(root.length);
    paths.push(path);
    assert.equal(init?.credentials,'include');
    if (path==='snapshot' || path==='projects') {
      assert.equal(init?.method??'GET','GET');
      return Response.json(path==='snapshot'?{revision,snapshot}:{projects:[snapshot]});
    }
    const name=path.slice('commands/'.length);
    assert.equal(path,'commands/'+name);
    assert.equal(init?.method,'POST');
    assert.ok(new Headers(init?.headers).get('Idempotency-Key'));
    assert.deepEqual(JSON.parse(String(init?.body)),{
      args:[name==='navigateToDate'?'2026-12-11':'fixture'],expectedRevision:revision,projectId:'test-project',
    });
    return Response.json({result:name,snapshot,revision:++revision});
  };
  const http=createHttpDataSource(base);
  await http.load();await http.listProjects();
  assert.deepEqual(paths,['snapshot','projects']);
  assert.deepEqual(await http.listProjects('elsewhere'),[]);
  assert.deepEqual(await readProjectById(http,snapshot.project.id),snapshot);
  assert.deepEqual(paths.slice(-2),['projects','projects'],'legacy HTTP servers keep their existing GET route');
  for (const name of post) assert.equal(await Reflect.apply(Reflect.get(http,name),http,['fixture']),name);
  await assert.rejects(http.navigateToDate('bad'));
  await http.navigateToDate('2026-12-11');
  assert.equal(paths.at(-1),'commands/navigateToDate');
  for (const name of desktopOnly.filter(name=>name!=='load' && name!=='listProjects')) assert.equal(name in http,false,name);
  for (const name of ['mutateRuntimeProject','recordSpecAttachmentImport']) {
    assert.equal(name in desktop,false);
    assert.equal(name in http,false);
  }
}
void verify().catch(error=>{console.error(error);process.exitCode=1;});
