import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createDeliveryFileVerifier, createManualDeliveryFileVerifier, validateDeliveryBytes } from './app/delivery-file-verifier.mjs';

async function setup(t, format='md', decodeImageSize) {
  const directory=await mkdtemp(path.join(tmpdir(),'qd-delivery-file-')),root=path.join(directory,'project');
  const {mkdir}=await import('node:fs/promises');await mkdir(root);t.after(()=>rm(directory,{recursive:true,force:true}));
  const files=new Map(),project={project:{id:'p'},tasks:{t:{attachments:[]}},collaboration:{artifacts:[],goalPlans:{plan:[{slots:[{id:'s',title:'说明文档',taskId:'t',taskKey:'t',contract:{revision:1,kind:'file',format}}]}]}}};
  const verify=createDeliveryFileVerifier({decodeImageSize,snapshot:async()=>project,readRun:async()=>({projectPath:root,projectId:'p',taskId:'t'}),store:{saveAttachment:async(_id,file)=>{const id=String(files.size+1);files.set(id,Buffer.from(file.bytes));return {id,name:file.name};},attachment:async(_id,id)=>files.get(id)}});
  return {root,directory,files,project,verify,input:{runId:'run',projectId:'p',taskId:'t',items:[{slotId:'s',contractRevision:1,path:`result.${format}`}]}};
}
test('freezes actual bytes, hash and text; later source edits do not modify frozen copy',async t=>{
  const s=await setup(t);await writeFile(path.join(s.root,'result.md'),'# 已核对规范\n内容 A');
  const [receipt]=await s.verify(s.input);assert.equal(receipt.name,'result.md');assert.match(receipt.sha256,/^[a-f0-9]{64}$/);assert.equal(receipt.bytes,Buffer.byteLength('# 已核对规范\n内容 A'));assert.equal(receipt.textBody,'# 已核对规范\n内容 A');
  await writeFile(path.join(s.root,'result.md'),'内容 B');assert.equal(s.files.get(receipt.attachmentId).toString(),'# 已核对规范\n内容 A');
});
test('rejects missing, empty, mismatched extension and fake binary files',async t=>{
  const s=await setup(t,'pdf');await assert.rejects(s.verify(s.input),/ENOENT/);
  await writeFile(path.join(s.root,'result.pdf'),'');await assert.rejects(s.verify(s.input),/普通文件/);
  await writeFile(path.join(s.root,'result.pdf'),'not a pdf');await assert.rejects(s.verify(s.input),/不是 PDF/);
  await writeFile(path.join(s.root,'wrong.txt'),'%PDF-1.7');await assert.rejects(s.verify({...s.input,items:[{slotId:'s',contractRevision:1,path:'wrong.txt'}]}),/要求 pdf/);assert.equal(s.files.size,0);
});
test('rejects path and symlink escape, wrong owner and old revision',async t=>{
  const s=await setup(t);await writeFile(path.join(s.directory,'outside.md'),'secret');await symlink(path.join(s.directory,'outside.md'),path.join(s.root,'escape.md'));
  for(const value of ['../outside.md','escape.md'])await assert.rejects(s.verify({...s.input,items:[{slotId:'s',contractRevision:1,path:value}]}),/不在当前项目/);
  await assert.rejects(s.verify({...s.input,taskId:'another'}),/绑定不一致/);
  await assert.rejects(s.verify({...s.input,items:[{slotId:'s',contractRevision:2,path:'result.md'}]}),/旧版清单/);assert.equal(s.files.size,0);
});
test('attachment IDs must be bound to this task, never arbitrary library IDs',async t=>{
  const s=await setup(t);s.files.set('unrelated',Buffer.from('secret'));
  await assert.rejects(s.verify({...s.input,items:[{slotId:'s',contractRevision:1,attachmentId:'unrelated'}]}),/未登记/);
  s.project.tasks.t.attachments.push({id:'allowed',name:'result.md'});s.files.set('allowed',Buffer.from('valid'));
  const [receipt]=await s.verify({...s.input,items:[{slotId:'s',contractRevision:1,attachmentId:'allowed'}]});assert.equal(receipt.attachmentId,'allowed');
});
test('text validation rejects invalid UTF8 and malformed JSON',()=>{
  assert.throws(()=>validateDeliveryBytes(Buffer.from([255,254]),'md'),/UTF-8/);
  assert.throws(()=>validateDeliveryBytes(Buffer.from('{oops'),'json'),/JSON/);
  assert.equal(validateDeliveryBytes(Buffer.from('{"ok":true}'),'json'),'application/json');
});

test('patch and diff references use the bounded UTF-8 text validator', () => {
  for (const ext of ['.patch', 'DIFF']) {
    assert.equal(validateDeliveryBytes(Buffer.from('diff --git a/a b/a\n'), ext), 'text/plain');
    assert.throws(() => validateDeliveryBytes(Buffer.from([0xff]), ext), /UTF-8/);
    assert.throws(() => validateDeliveryBytes(Buffer.from('text\0binary'), ext), /不是文本/);
    assert.throws(() => validateDeliveryBytes(Buffer.alloc(0), ext), /25 MB/);
  }
});

test('any contract accepts actual supported format; source code requires real UTF8',async t=>{
 const s=await setup(t,'any');await writeFile(path.join(s.root,'code.ts'),'export const result = 1;');
 const [file]=await s.verify({...s.input,items:[{slotId:'s',contractRevision:1,path:'code.ts'}]});assert.equal(file.name,'code.ts');
 s.project.collaboration.goalPlans.plan[0].slots[0].contract.format='ts';
 const verify=createManualDeliveryFileVerifier({attachment:async()=>Buffer.from('export const result = 1;')});
 const [manual]=await verify(s.project,{taskId:'t',attachments:[{id:'code',name:'code.ts',size:Buffer.byteLength('export const result = 1;')}],deliveryItems:[{slotId:'s',contractRevision:1,attachmentId:'code'}]});assert.equal(manual.attachmentId,'code');
 assert.throws(()=>validateDeliveryBytes(Buffer.from([255]),'ts'),/UTF-8/);
});

test('criterion images require decoded pixels under the owned run, and freeze once per distinct path', async t => {
  // A valid 1x1 PNG plus an injected native-codec boundary; the decode failure below must stay a rejection.
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jW14AAAAASUVORK5CYII=', 'base64');
  let readable = true, calls = 0;
  const s = await setup(t, 'md', bytes => { calls++; assert.deepEqual(bytes,png); return readable ? {width:1,height:1} : {width:0,height:0}; });
  await writeFile(path.join(s.root,'result.png'),png);
  const request = {...s.input,items:[],evidencePaths:['result.png','result.png']};
  const [file] = await s.verify(request);
  assert.equal(calls,1); assert.equal(s.files.size,1); assert.deepEqual(file.imageSize,{width:1,height:1}); assert.equal(file.mimeType,'image/png');
  readable = false; await assert.rejects(s.verify(request),/无法解码/); assert.equal(s.files.size,1);
  await assert.rejects(s.verify({...request,evidencePaths:['../result.png']}),/相对路径/);
  const huge = Buffer.from(png); huge.writeUInt32BE(10000,16); huge.writeUInt32BE(10000,20);
  await writeFile(path.join(s.root,'oversize.png'),huge);
  await assert.rejects(s.verify({...request,evidencePaths:['oversize.png']}),/像素/); assert.equal(calls,2);
});

test('freezes an ordinary task’s prototype and checklist without a goal-plan slot', async t => {
  const s = await setup(t);
  s.project.collaboration.goalPlans = {};
  await writeFile(path.join(s.root,'preview.html'),'<!doctype html><html><body>Prototype</body></html>');
  await writeFile(path.join(s.root,'checklist.md'),'# 核对记录');
  const input = {...s.input,items:[],prototypePaths:['preview.html','checklist.md']};
  const files = await s.verify(input);
  assert.deepEqual(files.map(file=>[file.path,file.mimeType,file.prototypeFile]),[
    ['preview.html','text/html',true], ['checklist.md','text/markdown',true],
  ]);
  await assert.rejects(s.verify({...input,prototypePaths:['missing.html']}),/ENOENT/);
  await assert.rejects(s.verify({...input,prototypePaths:['../outside.html']}),/相对路径/);
});
