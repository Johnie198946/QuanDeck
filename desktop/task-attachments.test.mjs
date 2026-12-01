import test from 'node:test';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { open, mkdtemp, readFile, writeFile, mkdir, rm, symlink, realpath } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createLocalStore } from './app/local-store.mjs';
import { prepareTaskFiles, prepareContextFiles } from './app/task-attachments.mjs';

async function fixture(run) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'quandeck-task-files-'));
  const store = createLocalStore(path.join(root, 'store'));
  const projectPath = path.join(root, 'project'); await mkdir(projectPath);
  const binding = { connectionId: 'connection-a', projectPath };
  try { await run({ root, store, binding, projectPath }); }
  finally { store.close(); await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
}
function scoped(file, binding) {
  const snapshot = { project: { id: 'project-a' }, tasks: { task: { attachments: [file] } }, runtimeConnections: { codex: binding } };
  const input = { projectId: 'project-a', taskId: 'task', connectionId: binding.connectionId, ids: [file.id] };
  return { snapshot, input };
}

test('persisted bytes export under the bound project, safely renamed, without overwriting different bytes', () => fixture(async ({ store, binding, projectPath }) => {
  const file = await store.saveAttachment('project-a', { name: '../../需求:稿.txt', type: 'text/plain', bytes: Buffer.from('actual task material') });
  const { snapshot, input } = scoped(file, binding);
  const reopened = createLocalStore(store.directory);
  try { assert.equal((await reopened.attachment('project-a', file.id)).toString(), 'actual task material'); }
  finally { reopened.close(); }
  const paths = await prepareTaskFiles(store, snapshot, binding, input);
  assert.equal(path.basename(paths[0].path), '需求_稿.txt');
  assert.equal(path.dirname(paths[0].path), path.join(await realpath(projectPath), '.quandeck', 'attachments', 'project-a', file.id));
  assert.equal(await readFile(paths[0].path, 'utf8'), 'actual task material');
  assert.deepEqual(await prepareTaskFiles(store, snapshot, binding, input), paths, 'unchanged copy can be reused after restart');
  await rm(paths[0].path);
  await writeFile(path.join(path.dirname(paths[0].path), '.upload-interrupted.tmp'), 'partial previous write');
  assert.deepEqual(await prepareTaskFiles(store, snapshot, binding, input), paths, 'interrupted temporary writes never block the next delivery');
  assert.equal(await readFile(paths[0].path, 'utf8'), 'actual task material');
  await writeFile(paths[0].path, 'user edited content');
  await assert.rejects(prepareTaskFiles(store, snapshot, binding, input), /未覆盖/);
  assert.equal(await readFile(paths[0].path, 'utf8'), 'user edited content');
}));

test('foreign project/task files and mismatched byte sizes are rejected before export', () => fixture(async ({ store, binding }) => {
  const file = await store.saveAttachment('project-a', { name: '资料.txt', bytes: Buffer.from('safe') });
  const foreign = await store.saveAttachment('project-b', { name: 'private.txt', bytes: Buffer.from('private') });
  const { snapshot, input } = scoped(file, binding);
  await assert.rejects(store.attachment('project-b', file.id), /ENOENT/);
  await assert.rejects(prepareTaskFiles(store, snapshot, binding, { ...input, projectId: 'project-b' }), /无效/);
  await assert.rejects(prepareTaskFiles(store, snapshot, binding, { ...input, taskId: 'other-task' }), /无效/);
  await assert.rejects(prepareTaskFiles(store, snapshot, binding, { ...input, connectionId: 'other-connection' }), /无效/);
  await assert.rejects(prepareTaskFiles(store, snapshot, binding, { ...input, ids: [foreign.id] }), /不属于/);
  await assert.rejects(prepareTaskFiles(store, snapshot, binding, { ...input, ids: [file.id, file.id] }), /无效/);
  await assert.rejects(prepareTaskFiles(store, snapshot, binding, { ...input, workItemId: 'unknown-child' }), /不存在/);
  snapshot.tasks.task.attachments[0] = { ...file, size: file.size + 1 };
  await assert.rejects(prepareTaskFiles(store, snapshot, binding, input), /不一致/);
}));

test('export and stored byte reads refuse symbolic links', { skip: process.platform === 'win32' ? 'Windows symlink privilege is not guaranteed in CI' : false }, () => fixture(async ({ root, store, binding, projectPath }) => {
  const file = await store.saveAttachment('project-a', { name: '资料.txt', bytes: Buffer.from('safe') });
  const { snapshot, input } = scoped(file, binding);
  const outside = path.join(root, 'outside'); await mkdir(outside);
  const linkedProject = path.join(root, 'linked-project'); await symlink(projectPath, linkedProject);
  const linkedBinding = { ...binding, projectPath: linkedProject };
  await assert.rejects(prepareTaskFiles(store, scoped(file, linkedBinding).snapshot, linkedBinding, input), /不安全/);
  await symlink(outside, path.join(projectPath, '.quandeck'));
  await assert.rejects(prepareTaskFiles(store, snapshot, binding, input), /不安全/);
  await rm(path.join(projectPath, '.quandeck'));
  const paths = await prepareTaskFiles(store, snapshot, binding, input);
  const sensitive = path.join(outside, 'sensitive.txt'); await writeFile(sensitive, 'never overwrite');
  await rm(paths[0].path); await symlink(sensitive, paths[0].path);
  await assert.rejects(prepareTaskFiles(store, snapshot, binding, input), /未覆盖/);
  assert.equal(await readFile(sensitive, 'utf8'), 'never overwrite');
  const stored = path.join(store.directory, 'attachments', 'project-a', file.id);
  await rm(stored); await symlink(sensitive, stored);
  await assert.rejects(store.attachment('project-a', file.id), /符号链接/);
  await rm(path.dirname(stored), { recursive: true }); await symlink(outside, path.dirname(stored));
  await assert.rejects(store.saveAttachment('project-a', { name: '资料.txt', bytes: Buffer.from('unsafe write') }), /符号链接/);
  await assert.rejects(store.removeAttachment('project-a', file.id), /符号链接/);
  assert.equal(await readFile(sensitive, 'utf8'), 'never overwrite');
}));

test('cleanup cannot delete files after metadata is saved, including subtask attachments', () => fixture(async ({ store }) => {
  const file = await store.saveAttachment('project-a', { name: '资料.txt', bytes: Buffer.from('safe') });
  const data = { schema: 1, projects: { 'project-a': { tasks: { task: { attachments: [file] } }, orchestrations: { task: { items: { child: { attachments: [] } } } } } }, agents: [] };
  store.write('quandeck.projects.v1', data);
  await assert.rejects(store.removeAttachment('project-a', file.id), /任务/);
  data.projects['project-a'].tasks.task.attachments = [];
  data.projects['project-a'].orchestrations.task.items.child.attachments = [file];
  store.write('quandeck.projects.v1', data);
  await assert.rejects(store.removeAttachment('project-a', file.id), /任务/);
  data.projects['project-a'].orchestrations.task.items.child.attachments = [];
  store.write('quandeck.projects.v1', data);
  assert.equal((await store.attachment('project-a', file.id)).toString(), 'safe', 'detaching metadata preserves bytes for existing sessions');
}));


test('frozen delivery files use ledger context and reject wrong pins or modified bytes', () => fixture(async ({store,binding})=>{
  const file=await store.saveAttachment('project-a',{name:'original.md',bytes:Buffer.from('frozen result'),contentAddressed:true});
  const {snapshot,input}=scoped(file,binding);snapshot.tasks.task.attachments=[];
  const receipt={slotId:'source-slot',kind:'file',attachmentId:file.id,bytes:file.size,contentHash:file.sha256};
  snapshot.collaboration={artifacts:[{id:'source-artifact',hash:'artifact-hash',attachments:[file],deliveryReceipts:[receipt]}]};
  const context={key:'task',sources:[{id:'source-artifact',hash:'artifact-hash',deliveryReceipts:[receipt]}]};
  const request={...input,sources:[{id:'source-artifact',hash:'artifact-hash'}]};
  const [prepared]=await prepareContextFiles(store,snapshot,binding,request,context);
  assert.equal(await readFile(prepared.path,'utf8'),'frozen result');assert.equal(prepared.sha256,file.sha256);
  await assert.rejects(prepareContextFiles(store,snapshot,binding,{...request,sources:[]},context),/版本已变化/);
  await assert.rejects(prepareTaskFiles(store,snapshot,binding,input),/不属于/,'ordinary task attachment access cannot read dependency files');
  await writeFile(path.join(store.directory,'attachments','project-a',file.id),'other result!');
  await assert.rejects(prepareContextFiles(store,snapshot,binding,request,context),/不一致/);
}));

test('only the pinned review can deliver the returned version’s screenshot to its task', () => fixture(async ({store,binding}) => {
  const bytes = Buffer.from('89504e470d0a1a0a','hex');
  const screenshot = await store.saveAttachment('project-a',{name:'revision.png',type:'image/png',bytes});
  const {snapshot,input} = scoped(screenshot,binding);
  snapshot.tasks.task.attachments = [];
  snapshot.collaboration = {artifacts:[{id:'returned',key:'task',hash:'body-hash',attachments:[screenshot]}]};
  const context = {key:'task',sources:[],reworkReview:{reviewId:'review-1',artifactId:'returned',artifactHash:'body-hash'},reworkEvidence:{attachments:[screenshot]}};
  const request = {...input,sources:[],reworkReviewId:'review-1'};
  const [prepared] = await prepareContextFiles(store,snapshot,binding,request,context);
  assert.deepEqual(await readFile(prepared.path),bytes);
  assert.equal(prepared.sha256,screenshot.sha256);
  // Screenshots supplied with a change request belong to that review, not the candidate.
  const feedback = await store.saveAttachment('project-a',{name:'feedback.png',type:'image/png',bytes});
  snapshot.collaboration.reviews = [{id:'review-1',submissionId:'sub',key:'task',verdict:'needs_changes',attachments:[feedback]}];
  const reviewContext = {...context, reworkReview:{...context.reworkReview,submissionId:'sub'},reworkEvidence:{attachments:[feedback]}};
  const [exported] = await prepareContextFiles(store,snapshot,binding,request,reviewContext);
  assert.deepEqual(await readFile(exported.path),bytes);
  await assert.rejects(prepareContextFiles(store,snapshot,binding,request,{...reviewContext,reworkReview:{...reviewContext.reworkReview,submissionId:'other'}}),/附件记录不一致/);
  await assert.rejects(prepareContextFiles(store,snapshot,binding,{...request,reworkReviewId:'old'},context),/意见已变化/);
  await assert.rejects(prepareContextFiles(store,snapshot,binding,request,{...context,discussionTarget:{key:'another'}}),/版本不一致/);
  await assert.rejects(prepareContextFiles(store,snapshot,binding,request,{...context,reworkEvidence:{attachments:[{...screenshot,sha256:'f'.repeat(64)}]}}),/附件记录不一致/);
}));

test('content-addressed delivery freeze is stable across reopen and never overwrites changed bytes', () => fixture(async ({store})=>{
  const input={name:'guide.md',type:'text/markdown',bytes:Buffer.from('same bytes'),contentAddressed:true};
  const first=await store.saveAttachment('project-a',input),reopened=createLocalStore(store.directory);
  try {assert.equal((await reopened.saveAttachment('project-a',input)).id,first.id);}finally{reopened.close();}
  assert.notEqual((await store.saveAttachment('project-a',{...input,bytes:Buffer.from('new bytes')})).id,first.id);
  await writeFile(path.join(store.directory,'attachments','project-a',first.id),'tampered');
  await assert.rejects(store.saveAttachment('project-a',input),/未覆盖/);
}));

test('a file read that completes after project erasure cannot recreate managed copies', () => fixture(async ({store,binding,projectPath}) => {
  const file=await store.saveAttachment('project-a',{name:'late.txt',bytes:Buffer.from('late private material')});
  const {snapshot,input}=scoped(file,binding);snapshot.project.workspacePath=projectPath;snapshot.sessions={};
  store.write('quandeck.projects.v1',{schema:1,agents:[],activeProjectId:'project-a',projects:{'project-a':snapshot}});
  let release,entered;const started=new Promise(resolve=>entered=resolve),gate=new Promise(resolve=>release=resolve);
  const deferred=Object.assign(Object.create(store),{attachment:async(...args)=>{const bytes=await store.attachment(...args);entered();await gate;return bytes;}});
  const preparing=prepareTaskFiles(deferred,snapshot,binding,input);await started;
  const plan=store.previewEraseProject('project-a',{scope:'project'});store.eraseProject({token:plan.token,confirmation:'project-a'});release();
  await assert.rejects(preparing,/永久清除/);
  await assert.rejects(readFile(path.join(projectPath,'.quandeck','attachments','project-a',file.id,'late.txt')),/ENOENT/);
}));

test('only selected stored task images become verified first-turn image inputs', () => fixture(async ({store,binding}) => {
  const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64');
  const file=await store.saveAttachment('project-a',{name:'selected.png',type:'image/png',bytes,contentAddressed:true});
  const {snapshot,input}=scoped(file,binding);
  const [ordinary]=await prepareTaskFiles(store,snapshot,binding,input);
  assert.equal(ordinary.imageUrl,undefined);
  const [picture]=await prepareTaskFiles(store,snapshot,binding,{...input,imageIds:[file.id]});
  assert.ok(byteEqual(picture.imageUrl,bytes));
  assert.equal(picture.sha256,file.sha256);
  await assert.rejects(prepareTaskFiles(store,snapshot,binding,{...input,imageIds:['neighbor']}),/不属于/);
  const fake=await store.saveAttachment('project-a',{name:'broken.png',type:'image/png',bytes:Buffer.from('not an image')});
  const renamed=scoped(fake,binding);
  await assert.rejects(prepareTaskFiles(store,renamed.snapshot,binding,{...renamed.input,imageIds:[fake.id]}),/格式与实际文件不符/);
  function byteEqual(url,data){return url==='data:image/png;base64,'+data.toString('base64');}
}));

test('continuation freezes the chosen version’s linked prototype, image, ZIP, patches and registered material into actual task inputs', async()=>fixture(async({store,binding,projectPath})=>{
  const { createResultContinuationFiles } = await import('./app/result-continuation-files.mjs');
  const { zipSync } = createRequire(new URL('./app/package.json', import.meta.url))('fflate');
  const png=Buffer.from([137,80,78,71,13,10,26,10,0]);
  await mkdir(path.join(projectPath,'design'));
  const body='<html><body>prototype</body></html>';
  const zip=zipSync({'prototype.html':Buffer.from(body)});
  const patch = Buffer.from('--- a/guide.md\n+++ b/guide.md\n@@ -1 +1 @@\n-old\n+新版\n');
  for (const [name,data] of [['prototype.html',body],['screen.png',png],['handoff.zip',zip],['guide.patch',patch],['guide.diff',patch]])
    await writeFile(path.join(projectPath,'design',name),data);
  const original = await store.saveAttachment('project-a',{name:'handoff.txt',type:'text/plain',bytes:Buffer.from('requirements'),contentAddressed:true});
  const artifact={id:'v2',hash:'d'.repeat(64),key:'source',runId:'managed',createdAt:new Date(Date.now()+2000).toISOString(),
    body:'[Prototype](design/prototype.html) ![Preview](design/screen.png) [Download](design/handoff.zip) [Patch](design/guide.patch) [Diff](design/guide.diff) [Notes](attachment:'+original.id+') [Remote](https://example.org)',
    attachments:[original]};
  const project={project:{id:'project-a'},runtimeConnections:{agent:binding},tasks:{target:{id:'target'}},sessions:{session:{runtime:{runId:'runtime',collaboration:{runId:'managed'}}}},
    collaboration:{tasks:{source:{taskId:'source'}},artifacts:[artifact]}};
  const run={runId:'runtime',collaboration:{runId:'managed'},projectId:'project-a',taskId:'source',projectPath};
  let historical=false;
  const adapter=createResultContinuationFiles({snapshot:()=>project,findSource:()=>({historical}),readRun:()=>run,store});
  const args=['project-a','v2',artifact.hash];
  const preview=await adapter.preview(...args);
  assert.deepEqual(preview.files.map(f=>f.name),['handoff.txt','prototype.html','screen.png','handoff.zip','guide.patch','guide.diff']);
  const locked=await adapter.freeze(...args,preview.fingerprint);
  assert.deepEqual(locked,await adapter.freeze(...args,preview.fingerprint));
  project.tasks.target.attachments=locked;
  const inputs=await prepareTaskFiles(store,project,binding,{projectId:'project-a',connectionId:binding.connectionId,taskId:'target',ids:locked.map(f=>f.id)});
  assert.equal(await readFile(inputs[1].path,'utf8'),body);
  assert.deepEqual(await readFile(inputs[3].path),Buffer.from(zip));
  for (const name of ['guide.patch','guide.diff']) {
    const prepared = inputs.find(file => file.name === name);
    assert.deepEqual(await readFile(prepared.path), patch);
    assert.equal(prepared.sha256, preview.files.find(file => file.name === name).sha256);
  }
  // Persisted task metadata from older clients can omit sha256; the content-addressed ID still pins every byte.
  const html = locked[1];
  project.tasks.target.attachments = [{id:html.id,name:html.name,type:html.type,size:html.size}];
  await writeFile(path.join(store.directory,'attachments','project-a',html.id),body.replace('prototype','tampered!'));
  await assert.rejects(prepareTaskFiles(store,project,binding,{projectId:'project-a',connectionId:binding.connectionId,taskId:'target',ids:[html.id]}),/已变化/);
  await writeFile(path.join(projectPath,'design/prototype.html'),body.replace('prototype','different'));
  await assert.rejects(adapter.freeze(...args,preview.fingerprint),/变化/);
  await assert.rejects(adapter.preview('wrong-project',...args.slice(1)),/变化/);
  await assert.rejects(adapter.preview(...args.slice(0,2),'f'.repeat(64)),/变化/);
  historical=true;
  await assert.rejects(adapter.preview(...args),/旧版/);
  artifact.body='[Notes](handoff.txt)';
  assert.deepEqual((await adapter.preview(...args)).files.map(f=>f.name),['handoff.txt']);
  historical=false;
  artifact.body='[File](../another/file.txt)';
  await assert.rejects(adapter.preview(...args),/相对链接/);
  const elsewhere=path.join(path.dirname(projectPath),'elsewhere.txt');await writeFile(elsewhere,'outside');await symlink(elsewhere,path.join(projectPath,'jump.txt'));
  artifact.body='[file](jump.txt)';
  await assert.rejects(adapter.preview(...args),/不在当前项目/);
  run.taskId='unrelated';
  await assert.rejects(adapter.preview(...args),/与来源任务不一致/);
}));

test('large note originals transfer to a project and reach the executor byte-for-byte on retry', () => fixture(async ({root, store, binding}) => {
  const source = path.join(root, 'large.xlsx');
  const size = 113 * 1024 * 1024;
  const fd = await open(source, 'wx');
  try { await fd.truncate(size); await fd.write(Buffer.from('workbook'), 0, 8, size - 8); }
  finally { await fd.close(); }
  const original = await store.importNoteFile(source, size, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  const storedPath = store.attachmentFilePath('personal-knowledge', original.id);
  const file = await store.importDispatchFile('project-a', storedPath, original);
  assert.equal(file.size, size);
  assert.equal(file.sha256, original.sha256);
  assert.deepEqual(await store.importDispatchFile('project-a', storedPath, original), file);
  const {snapshot, input} = scoped(file, binding);
  const [copy] = await prepareTaskFiles(store, snapshot, binding, input);
  assert.equal(copy.sha256, file.sha256);
  assert.deepEqual(await prepareTaskFiles(store, snapshot, binding, input), [copy]);
  await assert.rejects(store.importDispatchFile('project-a', storedPath, {...original, sha256:'f'.repeat(64)}), /不一致/);
  assert.deepEqual(await store.importDispatchFile('project-a', source, {size, name:original.name, type:original.type}), file);
}));
