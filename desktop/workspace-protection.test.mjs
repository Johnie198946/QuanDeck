import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,writeFileSync,readFileSync,readdirSync,rmSync,existsSync,statSync,mkdirSync,symlinkSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createLocalStore} from './app/local-store.mjs';
import {openProtectedStore} from './app/workspace-protection.mjs';
import {createDeviceKeys} from './app/device-keys.mjs';
import {preparedProjectionAdapter} from './app/storage-maintenance.mjs';
import {seal,unseal,keyId} from './app/secure-envelope.mjs';

const projects = 'quandeck.projects.v1';
const secret = 'QD fixture: 仅供本地测试 private-marker-76390';
const snapshot = id => ({project:{id,name:secret},tasks:{},sessions:{},collaboration:{
  specs:[],decisions:[],artifacts:[{id:id+'-artifact',body:secret}],submissions:[],reviews:[],checkpoints:[],events:[],contextPackages:[],receipts:{},
}});
const library = () => ({schema:1,agents:[],activeProjectId:'first',projects:{first:snapshot('first'),second:snapshot('second')}});
function fixture(t) {
  const root = mkdtempSync(path.join(tmpdir(),'qd-protect-'));
  const profile=path.join(root,'user'), directory=path.join(profile,'workspace'), backup=path.join(root,'backup');
  const wrapping = randomBytes(32);
  const vault = {
    isAsyncEncryptionAvailable:async()=>true,
    encryptStringAsync:async value=>seal(wrapping,['fixture'],Buffer.from(value)),
    decryptStringAsync:async bytes=>({result:unseal(wrapping,['fixture'],bytes).toString()}),
  };
  const dialogs={showMessageBox:async()=>({response:0})};
  const devices=createDeviceKeys(profile,vault,dialogs);
  const stores=[];
  async function open(options) {
    const state=await openProtectedStore(directory,devices,options);
    stores.push(state.store);
    return state;
  }
  t.after(()=>{
    for (const store of stores) { try {store.close();} catch {} }
    rmSync(root,{force:true,recursive:true,maxRetries:5,retryDelay:100});
  });
  return {directory,profile,root,backup,open,vault,devices,dialogs};
}
function noPlaintext(dir,needle=secret) {
  for(const file of readdirSync(dir,{withFileTypes:true})) {
    const name=path.join(dir,file.name);
    if(file.isDirectory()) noPlaintext(name,needle);
    else assert.equal(readFileSync(name).includes(needle),false,'plaintext in '+file.name);
  }
}

test('migration authenticates all document copies, history, outbox, attachments and projected handoffs',async t=>{
  const {directory,profile,backup,open}=fixture(t);
  const old=createLocalStore(directory);
  old.write(projects,library());
  old.write('runtime.connections',[{name:secret}]);
  old.setDiscussionSourceDirectory('first',secret);
  const attachment=await old.saveAttachment('first',{name:'test',type:'text/plain',bytes:Buffer.from(secret)});
  old.close();
  const {store,keys,id}=await open();
  assert.equal(store.projectFolderOwner('first').name,secret);
  assert.equal(store.discussionSourceDirectory('first'),secret);
  assert.equal(store.read('runtime.connections')[0].name,secret);
  assert.equal((await store.attachment('first',attachment.id)).toString(),secret);
  assert.deepEqual(store.read(projects),library());
  const changed=library();changed.projects.first.collaboration.artifacts[0].body='modified';
  assert.throws(()=>store.write(projects,changed),/历史协作记录/);
  store.write('test',[secret]);
  store.outbox.enqueue({id:'msg',projectId:'first',kind:'test',payload:{secret}});
  const sent=await store.outbox.deliver('msg',{execute:async()=>({secret}),query:async()=>({state:'not_found'})});
  assert.equal(sent.receipt.secret,secret);
  const item=store.outbox.pending('project.projection')[0];
  const prepared={revision:store.projectRevision(item.project),hash:item.payload.hash,prepared:{files:{
    'blackboard.md':secret,'ledger.md':secret,'project-memory.md':secret,'project-memory.json':JSON.stringify({secret}),
  },contentHash:'a'.repeat(64)}};
  const adapter=preparedProjectionAdapter(store,item,prepared);
  assert.equal((await store.outbox.deliver(item.id,adapter)).state,'done');
  assert.equal((await adapter.query(item,{fence(){}})).state,'done');
  assert.equal(keyId(keys.get(id)),id);
  noPlaintext(path.join(directory,'projections'),directory);
  assert.equal(readFileSync(path.join(directory,'projections',item.project,'current.json')).subarray(0,4).toString(),'QDL1');
  store.backup(backup);
  noPlaintext(profile);noPlaintext(backup);
  assert.equal(readFileSync(path.join(backup,'workspace.sqlite')).includes(keys.get(id)),false);
  if(process.platform!=='win32')assert.equal(statSync(store.file).mode & 0o777,0o600);
  store.close();
  assert.throws(()=>createLocalStore(directory),/无法读取/);
  const next=await open();
  assert.equal(next.store.read('test')[0],secret);
  assert.equal(next.store.outbox.read('msg').receipt.secret,secret);
  await next.prepareRestore(backup);
  next.store.close();
  assert.equal((await open()).store.readProject('second').project.name,secret);
});

test('a failed unlock, missing key or modified sealed record cannot initialize over existing data',async t=>{
  const {directory,profile,vault,open}=fixture(t);
  const old=createLocalStore(directory);
  old.write('test',secret);
  old.close();
  vault.isAsyncEncryptionAvailable=async()=>false;
  await assert.rejects(open(),/密钥存储/);
  assert.equal(readFileSync(old.file).includes(secret),true);
  vault.isAsyncEncryptionAvailable=async()=>true;
  const {store}=await open();
  store.write('other','2');
  const db = new DatabaseSync(store.file);
  try {
    assert.throws(()=>db.prepare("UPDATE documents SET value='plain' WHERE key='test'").run(),/protected/);
    db.exec("UPDATE documents SET value=(SELECT value FROM documents WHERE key='other') WHERE key='test'");
    assert.throws(()=>store.read('test'),/完整性/);
  } finally { db.close();store.close(); }
  const before=readFileSync(store.file);
  const folder=path.join(profile,'protected-keys');
  const wrapped=path.join(folder,readdirSync(folder)[0]);
  writeFileSync(wrapped,'broken');
  await assert.rejects(open(),/密钥存储/);
  assert.equal(readFileSync(wrapped,'utf8'),'broken');
  rmSync(wrapped);
  await assert.rejects(open(),/密钥存储/);
  assert.deepEqual(readFileSync(store.file),before);
  assert.deepEqual(readdirSync(folder),[]);
});

test('a simulated power loss after the first rename resumes without double encrypting any file',async t=>{
  const {directory,open}=fixture(t);
  const old=createLocalStore(directory);
  old.write(projects,library());
  const item=await old.saveAttachment('first',{name:'test',bytes:Buffer.from(secret)});
  old.close();
  await assert.rejects(open({afterReplace:()=>{throw Error('interrupted')}}),/interrupted/);
  assert.equal(existsSync(directory+'.sealing-v4'),true);
  const {store}=await open();
  assert.equal((await store.attachment('first',item.id)).toString(),secret);
  assert.equal(store.readProject('second').project.id,'second');
  assert.equal(existsSync(directory+'.sealing-v4'),false);
  noPlaintext(directory);
});

test('authenticated attachment streaming validates large originals, duplicate dispatch, empty files and tamper before delivery',async t=>{
  const {root,open}=fixture(t);
  const {store}=await open();
  const input=path.join(root,'sample');
  const bytes=Buffer.concat([Buffer.from(secret),randomBytes(1024*1024+7)]);
  writeFileSync(input,bytes);
  const original=await store.importNoteFile(input,bytes.length);
  const copy=await store.importDispatchFile('first',input,original);
  assert.deepEqual(await store.importDispatchFile('first',input,original),copy);
  assert.equal((await store.inspectAttachment('first',copy)).sha256,original.sha256);
  const empty=await store.saveAttachment('first',{name:'empty',bytes:Buffer.alloc(0)});
  assert.equal((await store.inspectAttachment('first',empty)).size,0);
  const exported=path.join(root,'exported');
  await store.exportAttachment('first',copy.id,exported);
  assert.deepEqual(readFileSync(exported),bytes);
  const file=store.attachmentFilePath('first',copy.id),bad=readFileSync(file);
  bad[32]^=1;writeFileSync(file,bad);
  await assert.rejects(store.attachment('first',copy.id),/完整性/);
  await assert.rejects(store.exportAttachment('first',copy.id,exported),/密钥/);
  assert.deepEqual(readFileSync(exported),bytes);
  assert.equal(readdirSync(store.directory).some(name=>name.startsWith('.unlocked-')),false);
  noPlaintext(store.directory);
});

test('recovery file requires a native confirmation and works independently of OS key wrapping',async t=>{
  const {root,profile,dialogs,open}=fixture(t);
  const state=await open();
  state.store.write('test',secret);
  assert.equal(await state.backupKey(),false);
  const file=path.join(root,'recovery.qdkey');
  dialogs.showMessageBox=async()=>({response:1});
  dialogs.showSaveDialog=async()=>({filePath:file});
  assert.equal(await state.backupKey(),true);
  await assert.rejects(state.backupKey(),/无法另存/);
  state.store.close();
  rmSync(path.join(profile,'protected-keys'),{recursive:true});
  mkdirSync(path.join(profile,'protected-keys'));
  dialogs.showOpenDialog=async()=>({filePaths:[file]});
  assert.equal((await open()).store.read('test'),secret);
});

test('signed backup manifests cannot silently shed attachments, even when the checksums are rewritten',async t=>{
  const {backup,open}=fixture(t);
  const state=await open();
  await state.store.saveAttachment('first',{name:'test',bytes:Buffer.from(secret)});
  state.store.backup(backup);
  const file=path.join(backup,'manifest.json');
  const manifest=JSON.parse(readFileSync(file));
  manifest.files=manifest.files.filter(entry=>entry.path==='workspace.sqlite');
  writeFileSync(file,JSON.stringify(manifest));
  await assert.rejects(state.prepareRestore(backup),/清单/);
  assert.equal(existsSync(state.store.directory+'.restore.json'),false);
});

test('deleting one project scrubs encrypted legacy copies and registered backups without losing another project',async t=>{
  const {directory,open,backup}=fixture(t);
  mkdirSync(directory);
  writeFileSync(path.join(directory,'workspace.json'),JSON.stringify({[projects]:JSON.stringify(library())}));
  const state=await open();
  const {store}=state;
  store.backup(backup);
  const {token}=store.previewEraseProject('first',{scope:'project'});
  store.eraseProject({token,confirmation:'first'});
  assert.equal(store.readProject('first'),undefined);
  assert.equal(store.readProject('second').project.name,secret);
  await state.prepareRestore(backup);
  store.close();
  const next=await open();
  assert.equal(next.store.readProject('first'),undefined);
  assert.equal(next.store.readProject('second').project.name,secret);
  noPlaintext(directory);noPlaintext(backup);
});

test('migration refuses linked attachment trees and leaves original files untouched',{skip:process.platform==='win32'},async t=>{
  const {directory,open,root}=fixture(t);
  const old=createLocalStore(directory);
  old.write('test',secret);
  old.close();
  symlinkSync(root,path.join(directory,'attachments'));
  await assert.rejects(open(),/升级/);
  assert.equal(readFileSync(old.file).includes(secret),true);
});

test('foreign directories and missing workspaces are preserved without adopting unowned content',async t=>{
  const {directory,open}=fixture(t);
  const old=createLocalStore(directory); old.close();
  const stage=directory+'.sealing-v4';
  mkdirSync(stage);
  const unexpected=path.join(stage,'keep');
  writeFileSync(unexpected,'preserve');
  await assert.rejects(open(),/升级/);
  assert.equal(readFileSync(unexpected,'utf8'),'preserve');
  rmSync(stage,{recursive:true});
  const state=await open();
  await state.store.saveAttachment('first',{name:'test',bytes:Buffer.from(secret)});
  state.store.close();
  rmSync(path.join(directory,'workspace.sqlite'));
  await assert.rejects(open(),/升级/);
  assert.ok(!existsSync(path.join(directory,'workspace.sqlite')));
});

test('desktop draft values are authenticated per editor and preserve partial input',async t=>{
  const {open}=fixture(t), state=await open();
  const {protectDraft}=await import('./app/secure-envelope.mjs');
  const name='quandeck.task-input.x';
  const input=secret+'\udfed';
  const encrypted=protectDraft(state,'seal',name,input);
  assert.ok(!encrypted.includes(secret));
  assert.equal(protectDraft(state,'open',name,encrypted),input);
  assert.throws(()=>protectDraft(state,'open',name+'x',encrypted));
  assert.throws(()=>protectDraft(state,'open',name,encrypted.slice(0,-3)));
  assert.throws(()=>protectDraft(state,'open','other',encrypted));
  assert.throws(()=>protectDraft(state,'another',name,encrypted));
  assert.throws(()=>protectDraft({...state,keys:new Map()},'open',name,encrypted));
});

test('native agent gateway forwards only the existing routes without a bearer',async ()=>{
  const {gatewayCall}=await import('../scripts/agent-bridge.mjs');
  const service={tools:async()=>({tools:[]}),health:async input=>({id:input.connectionId})};
  assert.deepEqual(await gatewayCall(service,'/v1/tools'),{tools:[]});
  assert.deepEqual(await gatewayCall(service,'/v1/connections/health',{connectionId:'example'}),{id:'example'});
  await assert.rejects(gatewayCall(service,'/v1/runtime/run',{}));
  await assert.rejects(gatewayCall(service,'/v1/connections/health',{data:'x'.repeat(16385)}));
  await assert.rejects(gatewayCall(service,'/v1/tools',{}));
});

test('installation-specific folder registry migrates locally and never grants paths to a different profile', async t=>{
  const {devices,root,profile}=fixture(t);
  const {createProjectFolders}=await import('./app/project-folders.mjs');
  const config={userData:profile,downloads:path.join(root,'downloads'),home:root,readProject:()=>({id:'p',name:'Confidential sample'})};
  mkdirSync(config.downloads);
  const original=await createProjectFolders(config).directory('p');
  const file=path.join(profile,'project-folders-v1.json');
  assert.equal(readFileSync(file).includes('Confidential sample'),true);
  const protectedFolders=createProjectFolders({...config,devices});
  assert.equal(await protectedFolders.directory('p'),original);
  assert.equal(readFileSync(file).includes('Confidential sample'),false);
  assert.equal(await createProjectFolders({...config,devices}).directory('p'),original);
  const before=readFileSync(file);
  await assert.rejects(createProjectFolders({...config,devices:{readFolders:async()=>{throw Error();}}}).directory('p'));
  assert.deepEqual(readFileSync(file),before);
});

test('a large workspace verifies every database field including the final record',async t=>{
  const {directory,open}=fixture(t);
  const old=createLocalStore(directory);
  const file=old.file;
  old.close();
  const raw=new DatabaseSync(file);
  try {
    raw.exec('BEGIN');
    const insert=raw.prepare('INSERT INTO documents(key,value) VALUES(?,?)');
    for (let i=0;i<2048;i++) insert.run('test.'+i,JSON.stringify([i,secret.repeat(12)]));
    raw.exec('COMMIT');
  } finally { raw.close(); }
  const state=await open();
  assert.deepEqual(state.store.read('test.2047'),[2047,secret.repeat(12)]);
  state.store.close();
  const {openWorkspace,verifyDatabase}=await import('./app/workspace-database.mjs');
  const db=openWorkspace(file,state.keys);
  try {
    verifyDatabase(db);
    db.exec("UPDATE documents SET value=(SELECT value FROM documents WHERE key='test.0') WHERE key='test.2047'");
    assert.throws(()=>verifyDatabase(db));
  } finally { db.close(); }
});

test('staged encrypted restore can be discarded before interrupting the live workspace',async t=>{
  const {directory,open,backup}=fixture(t);
  const state=await open();
  state.store.write('draft',secret);
  state.store.backup(backup);
  state.store.write('draft','new draft');
  const staged=await state.stageRestore(backup);
  assert.equal(existsSync(directory+'.restore.json'),false);
  staged.discard();
  assert.throws(()=>staged.commit(),/已结束/);
  assert.equal(state.store.read('draft'),'new draft');
  assert.equal(existsSync(directory+'.restore.json'),false);
  assert.equal(existsSync(directory+'.before-restore'),false);
  state.store.close();
  assert.equal((await open()).store.read('draft'),'new draft');
});
