import {spawn} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {mkdtemp} from 'node:fs/promises';
import {once} from 'node:events';
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || "playwright");
const folder=await mkdtemp(join(tmpdir(),'quandeck-growth-'));
const executable=process.argv[2];
const project='海岸路线验证';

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
 const done=once(child,'exit'); child.kill('SIGTERM'); await done;
 browser=page=undefined;
}
const btn=(name,where=page)=>where.getByRole('button',{name,exact:typeof name==='string'}).first();
async function openProject(){
 await btn('项目管理',page.getByRole('navigation',{name:'主导航'})).click();
 await btn('打开项目：'+project).click();
}
async function collect(){
 const d=page.getByRole('dialog',{name:'收藏到项目'});
 await d.getByRole('combobox',{name:'搜索项目名'}).fill(project);
 await d.getByRole('option',{name:project,exact:true}).click();
 await btn('收藏到 1 个项目',d).click();await d.waitFor({state:'detached'});
}
try{
 await launch();
 await page.evaluate(async name=>{
   const h=window.quandeckDesktop;
   const old=await h.readKnowledge(),lib=old?JSON.parse(old):{schema:1,notes:[],decisions:[]};
   if(lib.notes.length)throw Error('expected empty test profile');
   const {projectId}=await h.command('createProject',[{name}]);
   if(!projectId)throw Error('fixture project');
   const body='从海湾如何去展馆？',at=new Date().toISOString();
   const answer='## 海湾接驳\n\n| 出发时段 | 发车时间 |\n| --- | --- |\n| 早间 | 07:15、08:00 |\n| 午后 | 13:20、15:10 |\n\n**东门** 进站。';
   const route={kind:'route',title:'海湾至展馆',provider:'google',stops:[{id:'a',label:'海湾',lat:35,lon:135},{id:'b',label:'展馆',lat:35.01,lon:135.01}],legs:[{from:'a',to:'b',mode:'walking',minutes:16}]};
   lib.notes.push({id:'fixture',title:'接驳测试笔记',body,revision:1,createdAt:at,updatedAt:at,attachments:[],history:[],expansions:[{id:'sample',at,selection:{quote:body,offset:0,before:'',after:''},question:body,answer,sourceIds:[],travelCards:[route]}]});
   if(!await h.compareKnowledge(old,JSON.stringify(lib)))throw Error('save');
 },project);
 await page.reload();
 await btn('帮你记').click();await btn('接驳测试笔记').click();
 await page.getByRole('textbox',{name:'笔记正文'}).waitFor();
 if(!await btn('收藏回答').isVisible())await page.locator('.qn-comment-pin').first().click();
 for(let i=0;i<2;i++){await btn('收藏回答').click();await collect()}
 console.log('bookmarked twice');
 const read=()=>page.evaluate(async()=>JSON.parse(await window.quandeckDesktop.readKnowledge()).notes.find(n=>n.id==='fixture').records);
 let rows=await read();
 assert.equal(rows.length,1);assert.equal(rows[0].answerSnapshot.cards[0].legs[0].minutes,16);
 await openProject();
 await btn(/资料收藏/).click();
 await btn('笔记预览').click();
 const reader=page.locator('.qsc-reader');
 await btn('午后',reader).click();
 assert.match(await reader.locator('.qcr-times ul').innerText(),/15:10/);
 await reader.locator('.qr-directions').waitFor();
 await page.screenshot({path:folder+'/reader.png'});
 await btn('成果笔记').click();
 const g=page.locator('.qgrowth');
 await btn('采用到笔记',g).click();await btn('撤销采用',g).waitFor();
 await btn('写备注',g).click();await g.locator('textarea').fill('保留个人选择');await btn('保存备注',g).click();
 await g.getByText('保留个人选择',{exact:true}).waitFor();
 console.log('timetable route adopt memo');
 await close();await launch();
 rows=await read();assert.equal(rows[0].answerSnapshot.cards[0].legs[0].minutes,16);
 await openProject();await btn('成果笔记').click();
 const again=page.locator('.qgrowth');
 await again.getByText('保留个人选择',{exact:true}).waitFor();
 await btn('撤销采用',again).click();await btn('采用到笔记',again).waitFor();
 await again.getByText('保留个人选择',{exact:true}).waitFor();
 await again.locator('article summary').first().press('Enter');
 await again.locator('.qr-directions').waitFor();
 console.log('PASS SQLite restart, route, keyboard expand, undo, preserved edits',folder);

 const original='听涛旅馆：海湾温泉附近，客房露天浴池需确认。\n溪岸旅店：小河老街附近，步行 8 分钟。';
 await page.evaluate(async body=>{
   const h=window.quandeckDesktop;
   const old=await h.readKnowledge(),library=JSON.parse(old);
   const note=library.notes.find(n=>n.id==='fixture');
   note.records.push({id:'stays',createdAt:new Date().toISOString(),project:note.records[0].project,body,title:body.split('\n')[0]});
   if(!await h.compareKnowledge(old,JSON.stringify(library)))throw Error('fixture conflict');
 },original);
 await page.reload();
 await openProject();await btn(/资料收藏/).click();await btn('笔记预览').click();
 await btn(/2 家住宿备选/).click();
 await btn('小河老街').click();
 assert.equal(await page.locator('.qcr-shortlist li h4').innerText(),'溪岸旅店');
 await page.locator('.qcr-prose summary').press('Enter');
 assert.equal(await page.locator('.qcr-prose blockquote').textContent(),original);
 await btn('帮你记').click();await btn('接驳测试笔记').click();
 await btn('配置地点 · 未记录地点').click();
 const picker=page.locator('dialog.qr-place-picker[open]');
 const search=picker.getByRole('combobox',{name:'搜索地点或地址'});
 await search.click();await search.press('ArrowDown');
 assert.equal(await picker.getByRole('listbox').count(),0);
 await search.fill('35, 135');
 await picker.getByRole('option').first().click();
 await btn('保存',picker).click();await picker.waitFor({state:'detached'});
 await btn(/查看地点或路线 · 35, 135/).waitFor();
 await close();await launch();
 const restored=await read();
 assert.equal(restored.find(r=>r.id==='stays').body,original);
 await btn('帮你记').click();await btn('接驳测试笔记').click();
 await btn(/查看地点或路线 · 35, 135/).waitFor();
 await openProject();await btn(/资料收藏/).click();await btn('笔记预览').click();
 await btn(/2 家住宿备选/).click();
 assert.equal(await page.locator('.qcr-shortlist li').count(),2);
 console.log('PASS native shortlist, original text, typed place, save, reopen, unchanged SQLite source');
} catch(e){console.error(e);console.error((await page?.locator('body').innerText())?.slice(-700));process.exitCode=1}finally{if(child?.exitCode===null)await close()}
