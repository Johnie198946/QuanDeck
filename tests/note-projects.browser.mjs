import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {installNoteBridge} from './note-dispatch-fixture.mjs';

import {withBrowser} from './fixtures/isolated-chromium.mjs';
const origin=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4441';
const out=process.env.QUANDECK_UI_OUTPUT || 'output/note-projects';
await mkdir(out,{recursive:true});
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
await withBrowser(async openPage=>{
  async function newPage(options){
    const tab=await openPage(options);
    await tab.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    return tab;
  }
const page=await newPage({viewport:{width:1440,height:885}});
page.setDefaultTimeout(7000);
const errors=[];
page.on('pageerror',error=>errors.push(error.message));
const projectName='产品发布';
const paragraph='产品发布计划（定位、竞争分析、首批客户验证、演示视频）';
const order='把定位、竞争分析、首批客户验证、演示视频拆解成对应的任务结构，然后在帮你管中管理起来。竞争分析分为内部洞察和外部洞察。';
const personal='补一份客户访谈纪要';
const screenshot=async name=>page.screenshot({path:join(out,'note-project-'+name+'.png')});
const button=(name,root=page)=>root.getByRole('button',{name,exact:typeof name==='string'}).first();
const editor=page.getByRole('textbox',{name:'笔记正文'});
const dialog=page.getByRole('dialog',{name:'发送到项目'});
const current=page.getByRole('list',{name:'竞争分析的任务'});
const group=page.getByRole('group',{name:'选择子项目'});
async function openNotes(){
  await button('帮你记').waitFor({timeout:60000});
  await button('帮你记').click();
  if(!await editor.isVisible())await button(/产品探索笔记/).click();
  await editor.getByText(paragraph,{exact:true}).waitFor();
}
async function send(text){
  const line=editor.getByText(text,{exact:true}).first();
  await line.scrollIntoViewIfNeeded();
  const box=await line.evaluate(el=>{
    const range=new Range();range.selectNodeContents(el);
    const rect=range.getBoundingClientRect();return {left:rect.left+1,right:rect.right-1,y:rect.top+rect.height/2};
  });
  await page.mouse.move(box.left,box.y);await page.mouse.down();
  await page.mouse.move(box.right,box.y,{steps:14});await page.mouse.up();
  await button('发送选段到项目').click();
  await dialog.waitFor();
}
async function sharePost(url,title,cover=false){
  await editor.evaluate((el,{url,title,cover})=>{
    const end=new Range();end.selectNodeContents(el);end.collapse(false);
    el.focus();window.getSelection().removeAllRanges();window.getSelection().addRange(end);
    const data=new DataTransfer();data.setData('text/plain',title+' '+url+' ');
    if(cover)data.items.add(new File([Uint8Array.from(atob(window.testNotePng),c=>c.charCodeAt(0))],'cover.png',{type:'image/png'}));
    el.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
  },{url,title,cover});
}
try{
 await installNoteBridge(page,{projectName,profileKind:'application'});
 await page.addInitScript(({paragraph,personal})=>{
   const at=new Date().toISOString();
   const key='quandeck.personal-knowledge.v1';
   if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[{
     id:'planning',title:'产品探索笔记',body:[paragraph,personal,'独立笔记，请勿派发这句。','分享资料'].join('\n\n'),
     createdAt:at,updatedAt:at,revision:1,attachments:[],expansions:[],history:[],
   }]}));
   window.testNotePng='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==';
   window.publishedPlans=[];
   window.previewCalls=[];
   window.fixtureHost={
     planNoteSubprojects:async input=>{
       window.publishedPlans.push(input);
       return {groups:[
         {name:'定位',tasks:[{title:'梳理需求',goal:'列出首要需求',owner:'me'}]},
         {name:'竞争分析',tasks:[{title:'内部洞察',goal:'访谈内部团队',owner:'me'},{title:'外部洞察',goal:'整理公开资料',owner:'agent'}]},
         {name:'首批客户验证',tasks:[{title:'验证原型',goal:'核实客户反馈',owner:'me'}]},
         {name:'演示视频',tasks:[{title:'分镜',goal:'形成分镜脚本',owner:'me'}]},
       ]};
     },
     sharedPreview:async(url,hint)=>{
       const platform=url.includes('weixin')?'微信':url.includes('xhslink')?'小红书':'抖音';
       window.previewCalls.push([platform,!!hint?.cover]);
       return {platform,title:platform+'产品观察',description:'公开资料摘录',image:hint?.cover||'data:image/png;base64,'+window.testNotePng};
     },
     openTaskWebPreview:async(...args)=>{window.openedPreview=args;},
   };
   // Playwright does not guarantee ordering between init scripts.
   document.addEventListener('DOMContentLoaded',()=>Object.assign(window.quandeckDesktop,window.fixtureHost));
 },{paragraph,personal});
 await page.goto(origin,{timeout:45000});
 await button('帮你记').waitFor({timeout:45000});
 await openNotes();
 await send(paragraph);
 await screenshot('plane');
 await dialog.getByLabel('给 AI 的消息').fill(order);
 assert.equal(await dialog.getByRole('button',{name:/^(派发任务|拆子项目)$/}).count(),0);
 await screenshot('plan');
 await button('生成拆分草案',dialog).click();
 const review=page.getByRole('dialog',{name:'确认拆分方案'});
 await review.waitFor();
 assert.equal(await review.getByLabel(/^任务名称 /).count(),5);
 assert.equal(await page.evaluate(()=>window.noteDispatchCalls.length),0);
 await screenshot('review');
 await button('确认创建 5 项任务',review).click();
 await button('查看子项目').click();
 await group.waitFor();
 await button(/全部任务/,group).waitFor();
 assert.equal(await group.getByRole('button',{name:/定位|竞争分析|首批客户验证|演示视频/}).count(),4);
 const plans=await page.evaluate(()=>window.publishedPlans);
 assert.equal(plans.length,1);assert.equal(plans[0].instruction.split('\n\n')[0],order);
 assert.match(plans[0].instruction,/参考资料仅供核对[\s\S]*项目 · \d{4}-\d{2}-\d{2} · 产品发布/);assert.equal(plans[0].source,paragraph);
 await button(/竞争分析/,group).click();await current.waitFor();
 assert.equal(await current.getByRole('listitem').count(),2);
 assert.equal(await page.evaluate(()=>window.noteDispatchCalls.length),0);
 await button('开始',current).click();await button('暂停',current).waitFor();
 await button('暂停',current).click();await button('继续',current).waitFor();
 const mark=current.getByRole('checkbox',{name:'内部洞察'});
 await mark.click();await button(/竞争分析.*1 \/ 2/,group).waitFor();
 assert.equal(await mark.isChecked(),true);
 await mark.click();await button(/竞争分析.*0 \/ 2/,group).waitFor();
 await mark.click();await button(/竞争分析.*1 \/ 2/,group).waitFor();
 await screenshot('group');
 await button('回到笔记',current).click();await editor.getByText(paragraph,{exact:true}).waitFor();
 await send(personal);
 await button('我 · 个人待办',dialog).click();
 assert.equal(await dialog.getByLabel('目标项目',{exact:true}).locator('option:checked').innerText(),projectName);
 assert.equal(await dialog.getByLabel('所属子项目').locator('option:checked').innerText(),'请选择子项目');
 await dialog.getByLabel('所属子项目').selectOption({label:'竞争分析'});
 await screenshot('personal');
 await button('加入个人待办',dialog).click();
 await button(/^本篇任务 · /).click();
 const summary=page.getByRole('dialog',{name:'任务与结果'}).getByRole('region',{name:'本篇任务'});
 await summary.locator('.qd-task-chip').filter({hasText:personal}).focus();
 await summary.getByRole('article').getByText(personal,{exact:true}).waitFor();
 await button(/查看子项目 · 产品发布 \/ 竞争分析/,summary).click();await current.waitFor();
 assert.equal(await current.getByRole('listitem').count(),3);
 assert.equal(await page.evaluate(()=>window.noteDispatchCalls.length),0);
 await page.reload();
 await button('帮你管').click();
 await page.locator('.qdesk-groups').filter({hasText:'竞争分析'}).locator('summary').click();
 await button(/打开子项目 竞争分析，已完成 1 \/ 3/).waitFor();
 await screenshot('directory');
 await button(/打开子项目 竞争分析/).click();await current.waitFor();
 await button('回到笔记',current).last().click();
 await editor.getByText(personal,{exact:true}).waitFor();
 const urls=['https://mp.weixin.qq.com/s/test-fixture','https://xhslink.com/a/fixture','https://v.douyin.com/post-fixture/'];
 for(const [i,platform] of ['微信','小红书','抖音'].entries()){
   await sharePost(urls[i],platform+'选段',i===1);
   await button('预览原文 '+platform+'产品观察').waitFor();
 }
 assert.equal(await page.evaluate(()=>window.previewCalls.some(([p,cover])=>p==='小红书' && cover)),true);
 await screenshot('cards');
 await button('预览原文 微信产品观察').click();
 assert.deepEqual(await page.evaluate(()=>window.openedPreview),[urls[0],true]);
 const xhs=page.getByRole('group',{name:'小红书分享卡片'});
 await button('选中卡片',xhs).click();
 await button('已选中',xhs).waitFor();
 await button('发给 Agent 分析',xhs).click();
 await dialog.waitFor();
 assert.match(await dialog.innerText(),/小红书产品观察/);
 assert.doesNotMatch(await dialog.innerText(),/独立笔记|抖音选段/);
 assert.equal(await button('发送任务',dialog).isDisabled(),true);
 await dialog.getByLabel('所属子项目').selectOption({label:'直接放入项目'});
 await screenshot('share');
 await button('发送任务',dialog).click();
 await dialog.waitFor({state:'detached'});
 await page.waitForFunction(()=>window.noteDispatchCalls.length===1);
 const tasks=await page.evaluate(async()=>Object.values((await window.noteDispatchStore.listProjects())[0].tasks));
 const sent=tasks.find(t=>JSON.stringify(t.inputs).includes('xhslink.com'));
 assert.ok(sent);
 assert.equal(sent.subprojectId,undefined);
 assert.match(JSON.stringify(sent),/公开资料摘录/);
 assert.doesNotMatch(sent.inputs[0].text,/独立笔记|douyin\.com/);
 assert.equal(sent.inputs[0].noteSource.selection.quote,'[小红书选段](<'+urls[1]+'> "预览卡片")');
 assert.equal(sent.attachments?.length,1);
 await page.reload();await openNotes();
 await page.getByRole('group',{name:'小红书分享卡片'}).waitFor();
 assert.equal(await editor.locator('.qn-share').count(),3);
 assert.deepEqual(errors,[]);
 console.log('PASS dispatch, plan, personal progress, project library, source note, share preview, selection, analysis and reload');
}catch(error){
 console.error('Console errors',errors,(await page.locator('body').innerText().catch(()=>'')).slice(-900));
 await screenshot('failure');throw error;
}
});
