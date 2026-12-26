import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp,mkdir,readFile,readdir,realpath,rename,rm,symlink,writeFile} from 'node:fs/promises';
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
