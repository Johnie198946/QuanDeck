import test from 'node:test';
import assert from 'node:assert/strict';
import {utimes,lstat,mkdtemp,mkdir,readFile,readdir,realpath,writeFile,symlink,rm,rename} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createMarkdownVault} from './app/markdown-vault.mjs';
import {planNoteSubprojects} from './app/note-task-intake.mjs';
import {createRuntimeDriver} from '../scripts/runtime/driver.mjs';
import {commandInvocation} from '../scripts/agent-bridge.mjs';

async function fixture(t){
  const base=await realpath(await mkdtemp(path.join(tmpdir(),'qdeck-md-')));
  t.after(()=>rm(base,{recursive:true,force:true}));
  const root=path.join(base,'Vault');
  await mkdir(root);
  const data=[];
  let config;
  let date=Date.parse('2026-09-10T10:10:00Z');
  const options={read:()=>config,write:value=>config=value,clock:()=>date,readResults:async(project,task)=>data.filter(item=>!task||item.taskId===task&&item.projectId===project)};
  const vault=createMarkdownVault(options);
  return {vault,options,base,root,data};
}
test('shared reference index reads nested Markdown only, skips hidden folders and links, and forgets stale content',async t=>{
  const {base,root,vault,options}=await fixture(t);
  await mkdir(path.join(root,'分析'));
  await mkdir(path.join(root,'.obsidian'));
  await writeFile(path.join(root,'.obsidian','private.md'),'Orchid PRIVATE');
  await writeFile(path.join(base,'secret.md'),'Orchid SECRET');
  await writeFile(path.join(root,'memo.txt'),'Orchid TXT');
  await writeFile(path.join(root,'旅行.md'),'海湾花园');
  const source=path.join(root,'分析','产品策略.md');
  await writeFile(source,'Orchid 外部洞察的依据，试验 78 次。');
  if(process.platform!=='win32')await symlink(path.join(base,'secret.md'),path.join(root,'linked.md'));
  assert.equal(await vault.context('Orchid'),'');
  assert.equal((await vault.connect(root,true)).count,2);
  const found=await vault.context('请帮我梳理 Orchid 竞争格局');
  assert.match(found,/试验 78 次/u);
  assert.match(found,/分析\/产品策略.md/u);
  assert.doesNotMatch(found,/PRIVATE|SECRET|TXT|海湾花园|\/Vault\//u);
  assert.equal(await vault.context('无关天气预报'),'');
  const reopened=createMarkdownVault(options);
  assert.match(await reopened.context('外部洞察'),/试验 78 次/);
  await writeFile(source,'Orchid 外部洞察的依据，试验 107 次。');
  await reopened.refresh();
  assert.match(await reopened.context('Orchid'),/试验 107/);
  await rename(root,path.join(base,'moved'));
  await mkdir(root);
  assert.equal(await reopened.context('Orchid'),'');
  reopened.disconnect();
  assert.equal(await reopened.context('Orchid'),'');
});

test('all projects export once, manually save older answers, keep edited files, block symlink escapes',async t=>{
  const {base,root,vault,data}=await fixture(t);
  const record={projectId:'1',taskId:'2',task:'../价格/调研',title:'报价',project:'供应商',group:'洞察',status:'已提交',at:'2026-09-10T10:11:00Z',body:'# OrchidREPORT\n 123 调研结果'};
  data.push(record,{...record,projectId:'other',taskId:'3',body:'其他项目调研'},
    {...record,taskId:'4',at:'2026-08-10T10:00:00Z',body:'旧答案'});
  await vault.connect(root,true);
  const location=path.join(root,'QuanDeck','任务成果');
  await vault.flush();
  const files=await readdir(location);
  assert.equal(files.length,2);
  assert.match(await vault.context('OrchidREPORT'),/123 调研结果/);
  await writeFile(path.join(location,files[0]),'个人补充');
  await vault.flush();
  assert.deepEqual(await vault.saveTask('1','2'),{saved:0,existing:1});
  assert.equal(await readFile(path.join(location,files[0]),'utf8'),'个人补充');
  assert.deepEqual(await vault.saveTask('1','4'),{saved:1,existing:0});
  vault.setAutomatic(false);
  data.push({...record,taskId:'5'});
  await vault.flush();
  assert.equal((await readdir(location)).length,3);
  vault.disconnect();
  await assert.rejects(vault.saveTask('1','5'),/连接知识库/u);
  if(process.platform!=='win32'){
    const second=path.join(base,'second'),outside=path.join(base,'outside');
    await mkdir(second);await mkdir(outside);
    await symlink(outside,path.join(second,'QuanDeck'));
    await vault.connect(second,true);
    await assert.rejects(vault.saveTask('1','5'),/未能写入/u);
    assert.deepEqual(await readdir(outside),[]);
  }
});

async function restartFixture(t){
  const {base,root,data,options}=await fixture(t);
  const info=await lstat(root);
  const since=Math.ceil(info.birthtimeMs)+1000;
  const prior={root,pin:(info.dev+1)+'/'+info.ino,automatic:true,since};
  const result={projectId:'p',taskId:'t',task:'春季展览',at:new Date(since+1).toISOString(),body:'OrchidREPORT 展品清单'};
  data.push(result,{...result,taskId:'old',at:new Date(since-1).toISOString()});
  const writes=[],notices=[];
  const open=(config,home=base)=>createMarkdownVault({...options,home,read:()=>structuredClone(config),
    write:value=>writes.push(structuredClone(value)),notify:value=>notices.push(value)});
  return {root,base,prior,open,writes,notices,info,folder:path.join(root,'QuanDeck','任务成果')};
}

test('macOS restores the original home vault after device renumbering and keeps the export cutoff', {skip:process.platform!=='darwin'},async t=>{
  const {prior,info,folder,open,writes,notices}=await restartFixture(t);
  const vault=open(prior);
  // Startup indexing and the first automatic export may overlap.
  const [,result]=await Promise.all([vault.refresh(),vault.flush()]);
  assert.deepEqual(result,{saved:1,existing:0});
  assert.equal(vault.status().issue,undefined);
  assert.match(await vault.context('OrchidREPORT'),/展品清单/u);
  assert.equal(writes.length,1);
  const fixed=writes[0];
  assert.deepEqual({...fixed,local:undefined},{...prior,pin:info.dev+'/'+info.ino,local:undefined});
  assert.ok(fixed.local.born);
  const [name]=await readdir(folder);
  await writeFile(path.join(folder,name),'个人补充');
  const again=open({...fixed,pin:prior.pin});
  assert.deepEqual(await again.flush(),{saved:0,existing:1});
  assert.equal(writes.length,2);
  assert.deepEqual(writes[1],fixed);
  const stable=open(fixed);
  assert.equal((await stable.refresh()).issue,undefined);
  assert.deepEqual(await stable.flush(),{saved:0,existing:1});
  assert.equal(writes.length,2);
  assert.deepEqual(await readdir(folder),[name]);
  assert.equal(await readFile(path.join(folder,name),'utf8'),'个人补充');
  assert.deepEqual(notices,[]);
});

test('a vault outside the home, an unknown pin or a changed identity cannot be adopted on startup',async t=>{
  const {root,prior,open,writes,notices,info,base}=await restartFixture(t);
  await writeFile(path.join(root,'private.md'),'PrivateOrchid');
  for(const [config,home] of [
    [prior,path.join(base,'different-home')],
    [{...prior,pin:(info.dev+1)+'/'+(info.ino+1)}],
    [{...prior,pin:undefined}],
    [{...prior,since:Math.floor(info.birthtimeMs)-1}],
    [{...prior,local:{born:'1',owner:'other'}}],
    [{...prior,pin:info.dev+'/'+info.ino,local:{born:'1',owner:'other'}}],
    ...(process.platform==='darwin'?[]:[[prior]])
  ]){
    const vault=open(config,home);
    assert.match((await vault.refresh()).issue,/原知识库/u);
    assert.deepEqual(await vault.preview('PrivateOrchid'),[]);
    const before=notices.length;
    await vault.flush();
    await vault.flush();
    await assert.rejects(vault.saveTask('p','t'),/重新选择原文件夹/u);
    assert.equal(notices.length,before+1);
    assert.doesNotMatch(notices.at(-1),/写入权限/u);
    assert.deepEqual(await readdir(root),['private.md']);
  }
  assert.deepEqual(writes,[]);
});

test('a path replaced by a link or another directory stays blocked, even with a matching old device',async t=>{
  const {root,base,prior,open,writes,info}=await restartFixture(t);
  const moved=path.join(base,'original');
  await rename(root,moved);
  await symlink(moved,root,'junction');
  const saved={...prior,pin:info.dev+'/'+info.ino};
  const linked=open(saved);
  await linked.flush();
  assert.match((await linked.refresh()).issue,/原知识库/u);
  assert.deepEqual(await readdir(moved),[]);
  await rename(root,path.join(base,'link'));
  await mkdir(root);
  const replaced=open(saved);
  await replaced.flush();
  assert.match((await replaced.refresh()).issue,/原知识库/u);
  assert.deepEqual(await readdir(root),[]);
  assert.deepEqual(writes,[]);
});

test('disconnect wins over startup recovery and disabled automatic export stays disabled',async t=>{
  const {root,open,prior,writes,notices}=await restartFixture(t);
  const pending=open(prior);
  const scan=pending.refresh(),save=pending.flush();
  pending.disconnect();
  await Promise.all([scan,save]);
  assert.deepEqual(writes,[null]);
  const disabled=open({...prior,automatic:false});
  await disabled.refresh();
  await disabled.flush();
  assert.equal(disabled.status().automatic,false);
  assert.deepEqual(await readdir(root),[]);
  assert.deepEqual(notices,[]);
});

test('isolated Agent receives relevant Markdown plus parent ledger and board, and replies with a typed plan',async t=>{
  const {root,vault}=await fixture(t);
  await writeFile(path.join(root,'洞察.md'),'Orchid VAULT_CHECK_357');
  await vault.connect(root,false);
  const agent={connectionId:'first',tool:'codex',binary:fileURLToPath(new URL('../scripts/runtime/fixtures/system-peer.mjs',import.meta.url)),nodePath:process.execPath};
  const driver=createRuntimeDriver({getConnection:()=>agent,commandInvocation,markdownContext:vault.context});
  t.after(()=>driver.close());
  const plan=await planNoteSubprojects({snapshot:{project:{id:'project-b',name:'Orchid'}},agent,files:[],
    source:'Orchid 竞争分析',instruction:'TEST_PROJECT_PLAN 拆成子项目',memory:{ledger:'LEDGER_CHECK',blackboard:'BOARD_CHECK'},
    assist:req=>driver.assist(req),readPlan:raw=>raw});
  assert.equal(plan.groups[0].name,'竞争分析');
  assert.equal(plan.groups[0].tasks[1].owner,'agent');
});

test('vault previews recheck a changed stamp without dropping a valid first match',async t=>{
  const {root,vault}=await fixture(t);
  const file=path.join(root,'first.md');
  await writeFile(file,'Orchid 2.0');
  await vault.connect(root,true);
  await utimes(file,12340,12340);
  assert.equal((await vault.preview('Orchid'))[0].text,'Orchid 2.0');
  await writeFile(file,'Archived 2.0');
  assert.deepEqual(await vault.preview('Orchid'),[]);
});

test('manual vault preview finds short literal queries without widening Agent retrieval',async t=>{
  const {root,vault}=await fixture(t);
  await writeFile(path.join(root,'行程.md'),'在山脚集合，带齐装备。编号 307。任务。');
  await writeFile(path.join(root,'.hidden.md'),'山脚集合的隐藏资料');
  await vault.connect(root,false);
  for(const key of ['山脚','脚',' 307 ','任务','行程']){
    const result=await vault.preview(key);
    assert.deepEqual(result.map(r=>r.file),['行程.md']);
    assert.match(result[0].text,/带齐装备/);
  }
  assert.deepEqual(await vault.preview('  '),[]);
  assert.deepEqual(await vault.preview('山顶'),[]);
  assert.equal(await vault.context('山脚'),'');
  assert.match(await vault.context('山脚集合'),/带齐装备/);
  await vault.disconnect();
  assert.deepEqual(await vault.preview('山脚'),[]);
});
