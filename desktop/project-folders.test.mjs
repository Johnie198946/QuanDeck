import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {lstat,mkdtemp,mkdir,readFile,readdir,realpath,rename,rm,symlink,utimes,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createProjectFolders,fileStem} from './app/project-folders.mjs';
import {createProjectWorkspacePreparer} from './app/project-workspace.mjs';

async function fixture(t) {
  const home = await realpath(await mkdtemp(path.join(tmpdir(),'qd-folders-')));
  t.after(()=>rm(home,{recursive:true,force:true,maxRetries:5}));
  const [downloads,userData,base,other]=['Downloads','profile','我的工作','另一处'].map(name=>path.join(home,name));
  await Promise.all([downloads,userData,base,other].map(dir=>mkdir(dir)));
  const projects = {a:{id:'a',name:'年度汇报'},b:{id:'b',name:'年度汇报'},c:{id:'c',name:'../a:b'}};
  const open=()=>createProjectFolders({userData,home,downloads,readProject:id=>projects[id]});
  return {home,downloads,userData,base,other,projects,open,folders:open()};
}

test('an input hint only resolves an existing, verified folder and cannot allocate a new one',async t=>{
  const {folders,base,userData,projects}=await fixture(t);
  assert.equal(await folders.existing('personal-knowledge'),undefined);
  assert.deepEqual(await readdir(userData),[]);
  await folders.choose(base,['a']);
  const before=await readdir(base);
  assert.equal(await folders.existing('a'),await folders.directory('a'));
  assert.equal(await folders.existing('b'),undefined);
  await assert.rejects(folders.existing('unknown'),/移除/);
  projects.a.name='新名称';
  assert.equal(await folders.existing('a'),undefined);
  assert.deepEqual(await readdir(base),before);
});

// Simulate the macOS boot-time change of st_dev without touching the directories.
async function renumber(t,{legacy=false,custom=false}={}) {
  const setup=await fixture(t);
  const {userData,base,folders}=setup;
  const config=path.join(userData,'project-folders-v1.json');
  if(custom)await folders.choose(base,['a','b']);
  else await folders.prepare(['a','b']);
  const a=await folders.directory('a'), b=await folders.directory('b');
  const read=async()=>JSON.parse(await readFile(config,'utf8'));
  const write=state=>writeFile(config,JSON.stringify(state));
  const initial=await read();
  const previous=structuredClone(initial);
  const shift=value=>(BigInt(value.split(':')[0])+1n)+':'+value.split(':')[1];
  previous.identity=shift(previous.identity);
  if(legacy)delete previous.local;
  for(const entry of previous.entries){
    entry.parent=previous.identity;
    entry.identity=shift(entry.identity);
    if(legacy)delete entry.local;
  }
  await write(previous);
  return {...setup,config,a,b,initial,previous,read,write};
}

const mac={skip:process.platform!=='darwin'};
test('a legacy Mac registry survives a boot, project creation, export and a second launch without duplicate folders',mac,async t=>{
  const {a,b,open,folders,initial,previous,read,projects}=await renumber(t,{legacy:true});
  const root=initial.root;
  await writeFile(path.join(a,'保留'),'original');
  projects.c.name='工作汇报';
  assert.equal(await folders.existing('a'),a);
  assert.equal(await folders.existing('c'),undefined);
  assert.deepEqual(await read(),previous,'typing must not write the registry');
  const [created,retry]=await Promise.all([folders.directory('c'),folders.directory('c')]);
  assert.equal(created,path.join(root,projects.c.name));
  assert.equal(retry,created);
  const restart=open();
  await restart.prepare(['a','b','c']);
  assert.equal(await restart.directory('a'),a);
  assert.equal(await restart.directory('b'),b);
  assert.equal(await restart.save({projectId:'a',title:'进度',format:'html',text:'ok'}),path.join(a,'进度.html'));
  assert.equal(await readFile(path.join(a,'保留'),'utf8'),'original');
  assert.deepEqual((await readdir(root)).sort(),['年度汇报','年度汇报 (2)','工作汇报'].sort());
  const fixed=await read();
  assert.equal(fixed.identity,initial.identity);
  assert.ok(fixed.local?.born);
  assert.equal(fixed.entries.length,3);
  for(const entry of fixed.entries){
    assert.equal(entry.parent,fixed.identity);
    assert.ok(entry.local?.born);
    const info=await lstat(path.join(root,entry.name),{bigint:true});
    assert.equal(entry.identity,info.dev+':'+info.ino);
  }
  await open().prepare(['a','b','c']);
  assert.deepEqual(await read(),fixed);
});

test('a revalidated Mac root and previously selected project persist even when no project was added',mac,async t=>{
  const {folders,open,a,b,config,read,initial}=await renumber(t,{custom:true});
  assert.equal(await folders.root(),initial.root);
  assert.equal((await read()).identity,initial.identity);
  assert.equal(await open().directory('a'),a);
  assert.equal(await open().directory('b'),b);
  assert.deepEqual(await read(),initial);
  const before=await lstat(config,{bigint:true});
  await open().prepare(['a','b']);
  assert.equal((await lstat(config,{bigint:true})).ino,before.ino,'stable checks do not rewrite the registry');
});

test('a changed root, later creation date, or directory outside the home fails closed after device renumbering',async t=>{
  const {config,folders,previous,read,write,userData,base,projects,downloads}=await renumber(t,{legacy:true});
  const nonlocal=createProjectFolders({home:base,userData,downloads,readProject:id=>projects[id]});
  await assert.rejects(nonlocal.directory('c'),/不可用/);
  if(process.platform!=='darwin')await assert.rejects(folders.directory('a'),/不可用/);
  await utimes(config,1,1);
  await assert.rejects(folders.directory('a'),/不可用/);
  for(const change of [{identity:previous.identity+'1'}, {local:{owner:'another',born:'1'}}]){
    const state={...previous,...change};
    await write(state);
    await assert.rejects(folders.directory('c'),/不可用/);
    assert.deepEqual(await read(),state);
  }
  assert.equal((await readdir(previous.root)).length,2);
});

test('a verified Mac parent cannot authorize a changed project or redirect a sibling export',mac,async t=>{
  const {folders,open,other,a,b,initial,read}=await renumber(t);
  await rename(a,path.join(other,'原件'));
  await mkdir(a);
  await writeFile(path.join(a,'用户的文件'),'保留');
  await assert.rejects(folders.prepare(['a','b']),/不可用/);
  assert.equal((await read()).identity,initial.identity);
  assert.equal(await open().directory('b'),b);
  await assert.rejects(open().save({projectId:'a',title:'进度',format:'md',text:'内容'}),/不可用/);
  assert.deepEqual(await readdir(a),['用户的文件']);
  assert.equal((await readdir(initial.root)).length,2);
});

test('a dormant legacy project keeps its original time limit across two Mac device changes',mac,async t=>{
  const {folders,config,initial,open,a,b,read,write}=await renumber(t,{legacy:true});
  const cutoff=String((await lstat(config,{bigint:true})).mtimeNs);
  await folders.prepare(['b']);
  const state=await read();
  const dormant=state.entries.find(entry=>entry.name===path.basename(a));
  const active=state.entries.find(entry=>entry.name===path.basename(b));
  assert.equal(dormant.legacyBeforeNs,cutoff);
  assert.equal(dormant.local,undefined);
  const next=value=>(BigInt(value.split(':')[0])+2n)+':'+value.split(':')[1];
  state.identity=next(state.identity);
  active.identity=next(active.identity);
  for(const entry of state.entries)entry.parent=state.identity;
  await write(state);
  await open().prepare(['b']);
  assert.equal((await read()).entries.find(entry=>entry.name===dormant.name).legacyBeforeNs,cutoff);
  assert.equal(await open().directory('a'),a);
  assert.deepEqual(await read(),initial);
});

test('a birth stamp cannot be ignored even with identical device and inode numbers',mac,async t=>{
  const {folders,initial,read,write}=await renumber(t);
  for (const level of ['root','child']) {
    const state=structuredClone(initial);
    const record=level==='root' ? state : state.entries.find(entry=>entry.name==='年度汇报');
    record.local.born='1';
    await write(state);
    await assert.rejects(folders.directory('a'),/不可用/);
    assert.deepEqual(await read(),state);
  }
});

test('a missing system key is never mistaken for an absent folder registry',async t=>{
  const {home,base,userData,downloads,projects,folders}=await fixture(t);
  await folders.choose(base,['a']);
  const file=path.join(userData,'project-folders-v1.json');
  const bytes=Buffer.from('QDF1synthetic-unavailable');
  await writeFile(file,bytes);
  const devices={
    readFolders:async()=>{throw Object.assign(Error('unavailable'),{code:'ENOENT'});},
    protectFolders:async()=>{throw Error('unexpected write');},
  };
  const locked=createProjectFolders({home,userData,downloads,devices,readProject:id=>projects[id]});
  await assert.rejects(locked.directory('b'),/不可用/);
  assert.deepEqual(await readFile(file),bytes);
  assert.deepEqual(await readdir(userData),['project-folders-v1.json']);
  assert.deepEqual(await readdir(base),['年度汇报']);
});

test('one named folder per project, stable across restarts, including duplicate and unsafe titles',async t=>{
  const {base,folders,projects,other,open,downloads,userData}=await fixture(t);
  assert.deepEqual(await folders.status(),{root:path.join(userData,'项目文件'),custom:false});
  const first=await folders.directory('a');
  assert.equal(first,path.join(userData,'项目文件','年度汇报'));
  await folders.choose(base,['a','b','c']);
  const [a,retry,b,c]=await Promise.all(['a','a','b','c'].map(id=>folders.directory(id)));
  assert.equal(a,retry);
  assert.equal(a,path.join(base,projects.a.name));
  assert.equal(b,path.join(base,'年度汇报 (2)'));
  assert.equal(path.dirname(c),base);
  assert.equal(await open().directory('b'),b);
  assert.equal(await folders.automatic('a',first),true);
  assert.equal(await folders.automatic('a',b),false);
  const legacy=path.join(userData,'Agent Projects',createHash('sha256').update('a').digest('hex'));
  assert.equal(await folders.automatic('a',legacy),true);
  assert.equal(await folders.automatic('b',legacy),false);
  const existing=path.join(a,'保留.html');
  await writeFile(existing,'original');
  projects.a.name='复盘';
  assert.equal(await folders.directory('a'),path.join(base,'复盘'));
  await folders.choose(other,['a']);
  assert.equal(await folders.directory('a'),path.join(other,'复盘'));
  await folders.choose(base,['a']);
  projects.a.name='年度汇报';
  assert.equal(await folders.directory('a'),a);
  assert.equal(await readFile(existing,'utf8'),'original');
  assert.deepEqual(await readdir(downloads),[]);
  projects.a.deletedAt='removed';
  await assert.rejects(folders.directory('a'),/移除/);
  assert.equal(await readFile(existing,'utf8'),'original');
});

test('HTML exports preserve pre-existing user files and use the selected folder, including after reopening',async t=>{
  const {base,folders,projects,open,downloads}=await fixture(t);
  const taken=path.join(base,projects.a.name);
  await mkdir(taken);
  await writeFile(path.join(taken,'保留'),'untouched');
  await folders.choose(base,['a']);
  const folder=await folders.directory('a');
  assert.equal(folder,path.join(base,'年度汇报 (2)'));
  const save=(text,service=folders)=>service.save({projectId:'a',title:'本周进展',format:'html',text});
  const [one,two]=await Promise.all([save('<h1>原件</h1>'),save('<h1>新版</h1>')]);
  assert.equal(one,path.join(folder,'本周进展.html'));
  assert.equal(two,path.join(folder,'本周进展 (2).html'));
  assert.equal(await readFile(one,'utf8'),'<h1>原件</h1>');
  assert.equal(await readFile(two,'utf8'),'<h1>新版</h1>');
  assert.equal(await save('three',open()),path.join(folder,'本周进展 (3).html'));
  const neutral=await folders.save({title:'../test:../a',format:'md',text:'hello'});
  assert.equal(path.dirname(neutral),path.join(base,'个人笔记'));
  await assert.rejects(folders.save({title:'file',format:'../../bad',text:'x'}),/无效/);
  await assert.rejects(folders.save({projectId:'unknown',title:'file',format:'html',text:'x'}),/移除/);
  assert.deepEqual(await readdir(taken),['保留']);
  assert.deepEqual(await readdir(downloads),[]);
});

test('reject Downloads, nested locations, aliases and switched links without falling back',async t=>{
  const {base,other,home,downloads,folders}=await fixture(t);
  const child=path.join(downloads,'test'),alias=path.join(home,'alias');
  await mkdir(child);
  await symlink(downloads,alias,'junction');
  await folders.choose(base,['a']);
  const prepare=createProjectWorkspacePreparer({checkWorkspace:folders.checkWorkspace, projects:async()=>[]});
  for(const bad of [downloads,child,alias,path.join(alias,'test')]){
    await assert.rejects(folders.choose(bad,['a']),/下载/);
    await assert.rejects(prepare(bad),/下载/);
    assert.deepEqual(await folders.status(),{root:base,custom:true});
  }
  const a=await folders.directory('a');
  await rename(a,path.join(other,'moved'));
  await symlink(child,a,'junction');
  await assert.rejects(folders.directory('a'),/不可用|下载/);
  const doc={projectId:'a',title:'HTML 汇报',format:'html',text:'<p>年度</p>'};
  await assert.rejects(folders.save(doc),/不可用|下载/);
  await rename(base,path.join(other,'old'));
  await assert.rejects(folders.save(doc),/不可用/);
  await symlink(downloads,base,'junction');
  await assert.rejects(folders.save(doc),/不可用|下载/);
  assert.deepEqual(await readdir(child),[]);
  assert.deepEqual(await readdir(downloads),['test']);
  await folders.choose(other,['a']);
  assert.equal(path.dirname(await folders.save(doc)),path.join(other,'年度汇报'));
});

test('upgrades prepare existing projects once, recover only on selection and skip empty profiles',async t=>{
  const {userData,base,other,projects,open,folders}=await fixture(t);
  await folders.prepare([]);
  assert.deepEqual(await readdir(userData),[]);
  await folders.prepare(['a','b']);
  await open().prepare(['a','b']);
  assert.deepEqual((await readdir(path.join(userData,'项目文件'))).sort(),['年度汇报','年度汇报 (2)']);
  await folders.choose(base,['a','b']);
  const original=path.join(base,projects.a.name);
  await rename(original,path.join(other,'原件'));
  await mkdir(original);
  await writeFile(path.join(original,'用户的文件'),'保留');
  await assert.rejects(open().prepare(['a','b']),/不可用/);
  await assert.rejects(folders.directory('a'),/不可用/);
  await folders.choose(base,['a','b']);
  assert.equal(await open().directory('a'),original+' (3)');
  assert.deepEqual(await readdir(original),['用户的文件']);
  assert.equal(await folders.automatic('a',original),true);
  await rename(original+' (2)',path.join(other,'另一个项目'));
  await assert.rejects(folders.directory('b'),/不可用/);
  await folders.choose(base,['a','b']);
  assert.equal(await open().directory('b'),original+' (2)');
});

test('a default profile or child under a relocated downloads path cannot create a folder',async t=>{
  const {home,base,downloads,userData,projects}=await fixture(t);
  const create=(profile,location)=>createProjectFolders({userData:profile,home,downloads:location,readProject:id=>projects[id]});
  const alias=path.join(home,'redirect-profile');
  await symlink(downloads,alias,'junction');
  await assert.rejects(create(alias,downloads).directory('a'),/下载/);
  assert.deepEqual(await readdir(downloads),[]);
  await assert.rejects(create(userData,path.join(base,projects.a.name)).choose(base,['a']),/下载/);
  assert.deepEqual(await readdir(base),[]);
});

test('portable names retain ordinary project titles and never represent special files',()=>{
  assert.equal(fileStem(' 市场汇报 2026 '),'市场汇报 2026');
  for (const value of ['CON','nul.txt','..','LPT1','Aux. ','..\\..//x','..','a/b:c*?"<>|\x00','.'.repeat(300),'🌎'.repeat(110)]) {
    const stem=fileStem(value);
    assert.ok(stem && Buffer.byteLength(stem)<=220);
    assert.doesNotMatch(stem,/^[. ]|[. ]$|[<>:"/\\|?*\x00-\x1f]|^(CON|NUL|LPT1|AUX)(?:\.|$)/iu);
  }
});
