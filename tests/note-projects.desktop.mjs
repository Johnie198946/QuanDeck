import {spawn} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {mkdtemp} from 'node:fs/promises';
import {once} from 'node:events';
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || "playwright");
const folder=await mkdtemp(join(tmpdir(),'quandeck-vault-'));
const executable=process.argv[2];
if(!executable)throw Error('Provide the path of a packaged QuanDeck executable.');

let page,child,browser;
async function launch(){
 child=spawn(executable,['--remote-debugging-address=127.0.0.1','--remote-debugging-port=0'],{env:{...process.env,QUANDECK_TEST_DATA:folder},stdio:['ignore','ignore','pipe']});
 let stderr='';
 child.stderr.on('data',s=>stderr+=s);
 for(let i=0;i<180;i++){
   const address=stderr.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:\d+\/\S+)/)?.[1];
   if(address){browser=await chromium.connectOverCDP(address);break;}
   await new Promise(resolve=>setTimeout(resolve,150));
 }
 if(!browser)throw Error(stderr.slice(-400));
 for(let i=0;i<150;i++){
  page=browser.contexts()[0].pages().find(p=>p.url().startsWith('quandeck://app/'));
  if(page)break;
  await new Promise(resolve=>setTimeout(resolve,150));
 }
 page.setDefaultTimeout(6000);
 page.on('pageerror',e=>console.error('error',e.message));
 await page.locator('main').first().waitFor();
}
async function close(){
 if(child.exitCode===null && !child.signalCode){ const done=once(child,'exit'); child.kill('SIGTERM'); await done; }
 browser=page=undefined;
}
const btn=(name,where=page)=>where.getByRole('button',{name,exact:typeof name==='string'}).first();

import {readFile,writeFile,readdir,realpath,stat,rm} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';

const code='qdcheck'+randomUUID().replaceAll('-','');
const token=code+'plan';
const root=await realpath(await mkdtemp(join(tmpdir(),'quandeck-notes-')));
const dest=join(root,'QuanDeck','任务成果');
const original=join(root,'QuanDeck 连接测试 '+code+'.md');
const text='# '+code+'\n\n'+code+' 只用于本机双向连接测试。';
async function matches(){
 return (await readdir(dest).catch(()=>[])).filter(name=>name.includes(code)&&name.endsWith('.md'));
}
try {
 // The real folder confirmation is outside the web page. Start with the exact
 // local opt-in a confirmed connection persists, using two disposable folders.
 const info=await stat(root);
 await writeFile(join(folder,'local-markdown-v1.json'),JSON.stringify({
   root,pin:String(info.dev)+'/'+String(info.ino),automatic:true,since:Date.now()-5000,
 }),{mode:0o600,flag:'wx'});
 await writeFile(original,text,{flag:'wx',mode:0o600});
 await launch();
 await btn('设置').click();await btn(/本地知识库|数据管理/,page.locator('#qd-account-menu')).click();
 const tab=page.getByRole('tab',{name:'本地知识库'});await tab.click();
 await page.getByText(/已读取 .* 篇笔记/).first().waitFor({timeout:30000});
 const status=await page.evaluate(()=>window.quandeckDesktop.markdownVault('status'));
 assert.ok(status.connected&&status.automatic&&status.count>0&&!status.issue);
 assert.equal(status.folder,root);
 assert.equal(status.count,1);
 await page.getByLabel('试搜本地笔记').fill(code);await btn('查看摘录').click();
 const excerpt=page.locator('.qd-vault-matches details').filter({hasText:code}).first();
 await excerpt.locator('p').waitFor({state:'visible'});
 assert.ok((await excerpt.innerText()).includes('只用于本机双向连接测试'));
 await excerpt.locator('summary').click();
 await excerpt.locator('p').waitFor({state:'hidden'});
 await excerpt.locator('summary').click();
 await excerpt.locator('p').waitFor({state:'visible'});
 console.log('verified local retrieval without Agent or network');
 const refs=await page.evaluate(async({code,token})=>{
  const h=window.quandeckDesktop;
  const refs=[];
  for(const label of ['甲','乙']){
    const result=await h.command('createProject',[{name:'连接测试项目'+label}]);
    if(!result.ok)throw Error(result.message);
    const projectId=result.projectId;
    const task=await h.command('createTaskWithAttachments',[code+' '+label,[],projectId]);
    if(!task.ok)throw Error(task.message);
    const saved=await h.command('saveTaskOutput',[{projectId,taskId:task.taskId,title:code+' '+label,body:token+' 仅供测试 '+label,status:'published'}]);
    if(!saved.ok)throw Error(saved.message);
    refs.push([projectId,task.taskId]);
  }
  return refs;
 },{code,token});
 for(let i=0;i<80&&(await matches()).length<2;i++)await page.waitForTimeout(250);
 const names=await matches();
 console.log('auto persisted',names.length);
 assert.equal(names.length,2);
 for(const file of names)assert.ok((await readFile(join(dest,file),'utf8')).includes(token));
 const repeated=await page.evaluate(async r=>await window.quandeckDesktop.saveMarkdownTask(...r),refs[0]);
 assert.equal(repeated.existing,1);assert.equal(repeated.saved,0);
 await close();await launch();
 await page.waitForFunction(async()=>!(await window.quandeckDesktop.markdownVault('status')).scanning,undefined,{timeout:30000});
 const result=await page.evaluate(async token=>{
   const h=window.quandeckDesktop,resp=await h.markdownVault('preview',token);
   const hidden=await h.markdownVault('disconnect');
   return [resp.matches.filter(r=>r.text.includes(token)).length,hidden.connected,(await h.markdownVault('preview',token)).matches.length];
 },token);
 assert.deepEqual(result,[2,false,0]);
 console.log('PASS active local Obsidian two project writes, restart lookup, manual deduplication and disconnect');
} finally {
 if(child?.exitCode===null)await close();
 for(const temp of [root,folder])await rm(temp,{recursive:true,force:true,maxRetries:3});
}
