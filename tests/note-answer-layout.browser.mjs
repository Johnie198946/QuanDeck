import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import path from 'node:path';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const base=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4479';
const out=process.env.QUANDECK_UI_OUTPUT||'output/note-answers';

await withIsolatedPage({viewport:{width:1320,height:840}},async page=>{
const errors=[];
page.on('pageerror',e=>errors.push(e.message));
 await mkdir(out,{recursive:true});await page.goto(base);
 const phrase='雷雨预报出来时怎么调整？';
 await page.evaluate(phrase=>{
   const now=new Date().toISOString();
   localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,decisions:[],notes:[{id:'rain',title:'周末行程研讨',body:'1. 周六上午去公园。\n2. '+phrase+'\n3. 傍晚按原计划集合。',revision:1,updatedAt:now,createdAt:now,attachments:[],history:[],expansions:[]}]}));
 },phrase);
 await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'帮你记',exact:true}).click();
 await page.getByText('周末行程研讨',{exact:true}).first().click();
 const editor=page.getByRole('textbox',{name:'笔记正文'});
 await editor.waitFor(); await page.waitForFunction(()=>document.querySelector('.qd-note-title')?.value==='周末行程研讨');
 const answer='**先换室内活动，接驳车前十分钟再确认。 **\n\n## 备选安排\n\n| 情况 | 去哪里 | 怎么走 | 最晚出发 |\n| --- | --- | --- | --- |\n| 下小雨 | 植物温室 | 东门步行 | 10:30 |\n| 有雷雨 | 市立博物馆 | 免费接驳 | 11:00 |\n\n1. 出发前看一次天气。\n2. 在接驳车站确认等候人数。';
 await page.evaluate(({phrase,answer})=>{
   let progress;
   window.quandeckDesktop={platform:'darwin',readKnowledge:async()=>localStorage.getItem('quandeck.personal-knowledge.v1'),
     compareKnowledge:async(expected,v)=>{if(expected!==localStorage.getItem('quandeck.personal-knowledge.v1'))return false;localStorage.setItem('quandeck.personal-knowledge.v1',v);return true;},
     onNoteAnswerProgress:cb=>{progress=cb;return ()=>{};},
     expandKnowledge:async input=>{progress({requestId:input.requestId,noteId:input.noteId,stage:'responding',text:answer});
       await new Promise(done=>window.finishSyntheticAnswer=done); return {answer,sourceIds:[input.noteId]};}};
   const element=document.querySelector('[aria-label="笔记正文"]');element.focus();
   const walker=document.createTreeWalker(element,NodeFilter.SHOW_TEXT);
   while(walker.nextNode()){const n=walker.currentNode,at=n.textContent.indexOf(phrase);if(at<0)continue;
     const r=document.createRange();r.setStart(n,at);r.setEnd(n,at+phrase.length);const sel=getSelection();sel.removeAllRanges();sel.addRange(r);break;}
 },{phrase,answer});
 await page.getByRole('button',{name:'就这段提问',exact:true}).click();
 const form=page.getByRole('region',{name:'就这段提问'});
 await form.getByRole('textbox',{name:'补充问题'}).fill('给我两种走法');
 await form.getByRole('button',{name:'发送问题'}).click();
 const work=page.getByRole('tabpanel',{name:'批注与任务',exact:true});
 const live=work.locator('[data-stream-snapshot]');
 await live.getByRole('table').first().waitFor();
 assert.ok(!(await page.locator('.qr-reading-page-head').innerText()).includes('室内活动'));
 assert.equal(await live.locator('strong').filter({hasText:'先换室内活动'}).count(),1);
 await page.evaluate(()=>window.finishSyntheticAnswer());await page.waitForFunction(()=>JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes.some(n=>n.expansions?.some(e=>e.answer.includes('室内活动'))));
 const card=work.getByRole('region',{name:'笔记回答'});
 await card.getByRole('table').waitFor();
 await live.waitFor({state:'detached'});
 for(const width of [1320,390,320]){
   await page.setViewportSize({width,height:840});if(width<800){const toggle=page.getByRole('button',{name:'批注与对话',exact:true});await toggle.waitFor(); if(!await card.isVisible())await toggle.click();} await card.scrollIntoViewIfNeeded();
   assert.ok(await card.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   const box=await card.boundingBox(),table=await card.getByRole('region',{name:'回答表格'}).boundingBox();
   assert.ok(await page.locator('.qd-writer-content').evaluate((el,phrase)=>el.textContent.includes(phrase),phrase));
   assert.ok(table.x>=box.x && table.x+table.width<=box.x+box.width+1);
   assert.ok(box.x>=0 && box.x+box.width<=width+1);
   await page.screenshot({path:path.join(out,'answer-'+width+'.png')});
 }
 await card.getByRole('textbox',{name:'追问'}).press('Escape');
 await card.waitFor({state:'hidden'});
 // Closing a selection answer on a compact screen returns to the original editor.
 await editor.waitFor();
 assert.ok(await editor.evaluate(node=>node===document.activeElement),'Escape must restore focus to the quoted editor');
 assert.ok(!await work.isVisible(),'the compact panel must yield to the editor');
 const entry=await page.evaluate(()=>JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes[0].expansions.at(-1));
 assert.equal(entry.selection.quote,phrase);
 assert.deepEqual(errors,[]);console.log('Passed: streaming and final answers stay with the quote, formatted Markdown and table containment on wide and narrow screens.');

});
