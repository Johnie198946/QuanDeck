import assert from 'node:assert/strict';
import {withBrowser} from './fixtures/isolated-chromium.mjs';
await withBrowser(async newPage=>{
 const page=await newPage({viewport:{width:1500,height:1000}});
 page.setDefaultTimeout(8500);
 await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173');
 await page.getByRole('button',{name:'帮你记',exact:true}).waitFor();
 await page.evaluate(()=>{
   const at=new Date().toISOString();
   const body='第一段用于观察拖动时的浮动工具栏。这里连续选几个词观察变化。\n\n第二段用于观察跨段选中文字时的界面。记录浮层出现和消失的次数。\n\n第三段是一条独立笔记，鼠标反向移动可以缩回第一段。';
   localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,decisions:[],notes:[
    {id:'selection-stability',title:'选区稳定性验证',body,createdAt:at,updatedAt:at,revision:1,attachments:[],expansions:[],history:[]}
   ]}));
 });
 await page.reload();
 await page.getByRole('button',{name:'帮你记',exact:true}).click();
 await page.getByRole('button',{name:'选区稳定性验证',exact:true}).click();
 const editor=page.getByRole('textbox',{name:'笔记正文'});
 const [start,one,two,three]=await editor.evaluate(root=>{
  const paras=[...root.querySelectorAll('p')];
  const r=document.createRange();return [[0,0],[0,13],[1,17],[2,16]].map(([row,col])=>{
    r.setStart(paras[row].firstChild,col);r.setEnd(paras[row].firstChild,col+1);const b=r.getBoundingClientRect();return [b.x+1,b.y+b.height/2];
  });
 });
 await page.evaluate(()=>{
   window.stats={mounts:0,unmounts:0,samples:[]};
   const match='[data-note-prompt]';
   const observer=new MutationObserver(records=>{
    for(const record of records)for(const [key,nodes] of [['mounts',record.addedNodes],['unmounts',record.removedNodes]])
      for(const n of nodes)if(n instanceof Element && n.matches(match))window.stats[key]++;
   });
   observer.observe(document.querySelector('.qd-note-edit'),{subtree:true,childList:true});
 });
 async function sample(){
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
     window.stats.samples.push({selected:getSelection().toString().length,actions:!!document.querySelector('[data-note-prompt]'),
      format:!!document.querySelector('.qd-writer-bar[data-floating]')});resolve();
   }))));
 }
 await page.mouse.move(...start);await page.mouse.down();
 for(const point of [one,two,three,one]){await page.mouse.move(...point,{steps:4});await sample();}
 const during=await page.evaluate(()=>window.stats);
 assert.ok(during.samples.every(sample=>sample.selected>0 && !sample.actions && !sample.format),JSON.stringify(during));
 assert.equal(during.mounts,0,'dragging should not repeatedly create the floating actions');
 await page.mouse.up();
 const ask=page.getByRole('button',{name:'就这段提问',exact:true});
 await ask.waitFor();
 await page.getByRole('toolbar',{name:'笔记格式'}).waitFor();
 assert.equal(await page.locator('.qd-writer-bar[data-floating]').count(),0,'studio keeps formatting docked');
 const after=await page.evaluate(()=>({stats:window.stats,quote:getSelection().toString()}));
 assert.equal(after.stats.mounts,1);
 assert.equal(after.stats.unmounts,0);
 assert.equal(after.quote,'第一段用于观察拖动时的浮动');
 // A repeated document selection notification must not remount the action.
 for(let i=0;i<3;i++) {
   await page.evaluate(()=>document.dispatchEvent(new Event('selectionchange')));
   await sample();
 }
 assert.equal(await page.evaluate(()=>window.stats.mounts),1);
 await ask.click();
 await page.getByRole('region',{name:'就这段提问'}).waitFor();
 await page.keyboard.press('Escape');
 await ask.waitFor({state:'hidden'});
 await editor.evaluate(root=>{
   root.focus();
   getSelection().collapse(root.querySelector('p').firstChild,13);
 });
 await editor.press('Shift+ArrowLeft');
 await ask.waitFor();
 assert.equal(await page.evaluate(()=>getSelection().toString().length),1);
 console.log('PASS: native drag stays stable; one action bar after release, and keyboard selection still works.');
});
