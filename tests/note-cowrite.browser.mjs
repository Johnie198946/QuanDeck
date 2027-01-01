// Real note storage/editor and a deterministic, isolated desktop bridge.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';

const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const out=process.env.QUANDECK_UI_OUTPUT;
const key='quandeck.personal-knowledge.v1',title='展台评审样例',project='温室展览';
const browser=await chromium.launch(process.platform==='darwin'
 ?{executablePath:join(homedir(),'.codex/browser-tests/chromium')}:{headless:true});
let context;
try{
 context=await browser.newContext({viewport:{width:1440,height:877},locale:'zh-CN',reducedMotion:'reduce',serviceWorkers:'block'});
 await context.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort());
 const page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.setDefaultTimeout(12000);
 const button=(name,root=page)=>root.getByRole('button',{name,exact:typeof name==='string'});
 const read=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)).notes[0],key);
 const field=page.locator('#work-prompt');
 const shot=async name=>{if(out){await mkdir(out,{recursive:true});await page.screenshot({path:join(out,name+'.png'),animations:'disabled'})}};
 async function open(){
   await page.reload();
   await button('帮你记').first().click({timeout:60000});
   await button(title).first().click();
   await page.getByRole('tab',{name:'对话',exact:true}).click();
   await field.waitFor();
   await page.evaluate(k=>{
     window.calls=[];
     window.quandeckDesktop={
       readKnowledge:async()=>localStorage.getItem(k),
       compareKnowledge:async(a,b)=>{if(localStorage.getItem(k)!==a)return false;localStorage.setItem(k,b);return true},
       prepareAssistant:async()=>{},onNoteAnswerProgress:()=>()=>{},
       askWorkspaceChat:async()=>{window.calls.push('workspace');throw Error('unexpected workbench lookup')},
       composeStudio:async r=>{
         window.calls.push(structuredClone(r));
         const {mode,noteId,revision,requestId}=r,answer='需核实灯具报价范围。';
         const shape={answer,title:'',area:'',document:'',assumptions:[],check:[],sources:[],places:[],profiles:[],start:'',days:[],legs:[],flights:[],tables:[]};
         const blocks=[{id:'test-'+requestId,type:'matrix',text:'评审要点',cells:[['事项','原意','待确认'],['灯具','单独报价','是否独立立项']]}];
         const notePoints=[{quote:'灯具单独报价',question:'灯具应包含安装费吗？'},{quote:'没有这句话',question:'错误证据？'}];
         return {noteId,revision,requestId,mode,sourceIds:[noteId+'@'+revision],stats:[],at:new Date().toISOString(),raw:answer,
           shape,work:{answer,blocks,notePoints,links:[],used:[],updates:[]}};
       }
     };
   },key);
 }
 const paragraph=page.getByLabel('正文段落 3',{exact:true});
 const insert=button('插入正文');
 const prepare=button('准备核对任务');
 const calls=()=>page.evaluate(()=>window.calls);
 try{
   await page.goto(url);
   await button('帮你记').first().waitFor({timeout:60000});
   await page.evaluate(async({key,title,project})=>{
     const {localDataSource}=await import('/src/data/repository.ts');
     const {projectId}=await localDataSource.createProject({name:project});
     const at=new Date().toISOString(),body='标准展品和定制展品都登记。\n\n春季和秋季均布展。\n\n灯具单独报价。';
     const note={id:'test-greenhouse',title,body,createdAt:at,updatedAt:at,revision:1,attachments:[],history:[],expansions:[],
       studio:{kind:'note',seed:title,manual:true,fromExisting:true,clips:[],turns:[],favorites:[],work:{owner:{project:projectId},refs:[]}}};
     localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[note]}));
   },{key,title,project});
   await open();
   assert.equal(await page.locator('.composer .noteReading,.composer .readingButton,.readingDetails').count(),0);
   assert.doesNotMatch(await page.locator('.composer').innerText(),/项目背景|发送前保存|本篇 3 段|找出疑问|梳理本篇/);
   await shot('01-start');
   assert.equal(await button('找出疑问').count(),0);
   await button('更多操作').click();
   await button('找出疑问').click();
   assert.match(await field.inputValue(),/追问/);
   await field.fill('这篇笔记有哪些问题？请做成表格');
   await paragraph.fill('灯具单独报价。另加样机。');
   assert.deepEqual(await calls(),[]);
   await button('发送').click();
   await prepare.waitFor();
   assert.equal(await page.locator('.noteChatIntro,.noteHalo').count(),0);
   const sent=await calls();
   assert.equal(sent.length,1);
   assert.equal(sent[0].work.noteAction,'questions');
   assert.equal(sent[0].work.action,'talk');
   assert.match(sent[0].context,/另加样机/);
   assert.equal((await read()).studio.turns[0].result.work.notePoints.length,1);
   assert.equal(await insert.count(),0);
   await button(/定位原文.*第 3 段/).click();
   await shot('02-questions');
   await prepare.click();
   const goal=page.locator('#qprep-goal');
   assert.match(await goal.inputValue(),/灯具应包含安装费吗/);
   assert.equal((await read()).taskPreparation,undefined);
   await goal.fill('保存这条原目标');
   await button('保存草稿').click();
   await goal.waitFor({state:'hidden'});
   await prepare.click();
   await button('追加到草稿').click();
   assert.match(await goal.inputValue(),/保存这条原目标\n灯具应包含安装费吗/);
   await shot('03-task');
   await button('保存草稿').click();
   await goal.waitFor({state:'hidden'});
   const draft=(await read()).taskPreparation;
   assert.equal(draft.excerpts.length,1);
   assert.match(draft.excerpts[0].text,/灯具单独报价/);
   assert.equal((await calls()).length,1);
   console.log('questions, anchors, draft/merge passed');
   await button('更多操作').click();
   await button('梳理本篇').click();
   await button('发送').click();
   await insert.waitFor();
   assert.equal((await calls())[1].work.noteAction,'organize');
   assert.doesNotMatch((await read()).body,/独立立项/);
   await shot('04-preview');
   await paragraph.fill('灯具单独报价。另加样机和吊顶。');
   await button('按最新正文重问').last().waitFor();
   assert.equal(await insert.isDisabled(),true);
   await shot('05-stale');
   await button('按最新正文重问').last().click();
   assert.equal((await calls()).length,2);
   await button('发送').click();
   await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes[0].studio.turns[2]?.result,key);
   if(!await insert.isVisible())await page.locator('.answer .artifact').last().click();
   assert.match((await calls())[2].context,/吊顶/);
   await insert.click();
   await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).notes[0].body.includes('独立立项'),key);
   await open();
   assert.equal((await read()).body.split('独立立项').length,2);
   await shot('06-saved');
   assert.deepEqual(errors,[]);
   console.log('organize, stale guard, refresh, confirmed write and reopen passed');
 }catch(e){
   console.error((await page.locator('body').innerText()).slice(0,800),errors);
   await shot('failed');throw e;
 }
}finally{try{await context?.close()}finally{await browser.close()}}
