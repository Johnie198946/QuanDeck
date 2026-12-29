// Run in a fresh profile against the dev server. Use a private in-page clipboard,
// a synthetic cover and a fake desktop bridge. Never read the OS clipboard.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const out=process.env.QUANDECK_UI_OUTPUT||'output/note-paste';
await mkdir(out,{recursive:true});
assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
await withIsolatedPage({viewport:{width:1440,height:910},locale:'zh-CN',timezoneId:'Asia/Shanghai',reducedMotion:'reduce'},async page=>{
const key='quandeck.personal-knowledge.v1',errors=[];
const wx='https://mp.weixin.qq.com/s/field-report';
const article='https://example.org/read/market?year=2030#chart';
const title='冬日观鸟笔记';
const answer='收到这张图和文章了。';
page.setDefaultTimeout(20000);
page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
await page.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort());
const shot=async(name,area=page)=>area.screenshot({path:out+'/'+name+'.png',animations:'disabled'});
const button=(name,area=page)=>area.getByRole('button',{name,exact:typeof name==='string'});
const notes=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k))?.notes||[],key);
const home=page.locator('.qds-start.compact'),input=home.getByLabel('写下想法',{exact:true});
const primary=home.locator('.qds-capture-action button');
const tab=page.getByRole('tablist',{name:'笔记侧栏'}).getByRole('tab',{name:'对话'});
const field=page.getByRole('textbox',{name:/继续梳理|向 Agent 提问/});
const paper=page.locator('.bodyContent');
const editor=page.getByRole('textbox',{name:'笔记正文'});
const tray=page.getByRole('group',{name:'待发送的图片和链接'});
const sent=page.locator('.qn-message-media');
const select=(target,needle='')=>target.evaluate((el,needle)=>{
  el.focus();
  const r=new Range();
  if(needle){
    const w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
    while(w.nextNode()){
      const text=w.currentNode,i=text.nodeValue.indexOf(needle);
      if(i<0)continue;
      r.setStart(text,i);r.setEnd(text,i+needle.length);break;
    }
    if(!r.toString())throw Error('Missing selection '+needle);
  }else{r.selectNodeContents(el);r.collapse(false)}
  getSelection().removeAllRanges();getSelection().addRange(r);
},needle);
const paste=(target,payload)=>target.evaluate((el,{text,html,uri,count,copy})=>{
  el.focus();
  const data=new DataTransfer();
  if(text)data.setData('text/plain',text);
  if(html)data.setData('text/html',html);
  if(uri)data.setData('text/uri-list',uri);
  for(let i=0;i<count;i++)data.items.add(new File([copy?window.png:window.fixture],'照片'+i+'.png',{type:'image/png'}));
  const e=new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true});
  el.dispatchEvent(e);
  return e.defaultPrevented;
},payload);
const install=()=>page.evaluate(({key,shape})=>{
  if(window.quandeckDesktop)throw Error('Use a clean profile');
  const canvas=document.createElement('canvas');
  canvas.width=480;canvas.height=600;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#f4f0e5';ctx.fillRect(0,0,480,600);
  ctx.fillStyle='#174441';ctx.font='bold 26px sans-serif';ctx.fillText('候鸟迁徙观察',30,56);
  ctx.font='16px sans-serif';ctx.fillText('沿海湿地   /   逐月记录',30,86);
  ctx.fillStyle='#d5e5dd';ctx.fillRect(30,115,420,255);
  ctx.fillStyle='#d0974c';ctx.beginPath();ctx.arc(335,206,53,0,Math.PI*2);ctx.fill();
  for(const [x,y] of [[96,209],[174,193],[233,243],[135,282],[302,185]]){
    ctx.strokeStyle='#224a4a';ctx.lineWidth=5;ctx.beginPath();ctx.moveTo(x-25,y);ctx.quadraticCurveTo(x-12,y-2,x,y+12);ctx.quadraticCurveTo(x+12,y-3,x+25,y);ctx.stroke();
  }
  ctx.fillStyle='#407976';ctx.fillRect(30,330,420,40);
  for(const [i,v] of [100,180,260,350].entries()){
    ctx.fillStyle='#1f504c';ctx.fillText((i+9)+' 月',31,418+i*40);
    ctx.fillStyle=i===3?'#d0974c':'#407976';ctx.fillRect(100,404+i*40,v,17);
  }
  const image=canvas.toDataURL(),bytes=Uint8Array.from(atob(image.split(',')[1]),v=>v.charCodeAt(0));
  window.fixture=bytes;window.asked=[];window.opened=[];window.previewInputs=[];
  Object.defineProperty(navigator,'clipboard',{value:{writeText:async url=>{window.copyLink=url}}});
  window.quandeckDesktop={
    readKnowledge:async()=>localStorage.getItem(key),
    compareKnowledge:async(before,payload)=>{
      if(localStorage.getItem(key)!==before)return false;
      localStorage.setItem(key,payload);return true;
    },
    sharedPreview:async(href,hint)=>{
      window.previewInputs.push({href,hint});
      if(href.includes('blocked'))throw Error('Unavailable');
      if(href.includes('xhslink')||href.includes('douyin'))return {platform:href.includes('xhslink')?'小红书':'抖音',image};
      if(href.endsWith('/extended'))return {platform:'example.org',image,title:'季节变化',source:'海岸站每月观察专题报告（冬季篇） · 研究记录与公众服务'};
      const social=href.includes('weixin');
      return {platform:social?'微信':'example.org',image,source:social?'海岸观察站':'自然笔记',
        title:social?'冬日观鸟指南：沿海湿地里，哪些候鸟会留下来过冬？':'每月观察报告 · 冬季篇'};
    },
    openTaskWebPreview:async url=>{window.opened.push(url)},
    copyKnowledgeImage:async png=>{window.png=png},
    readPastedPictures:async()=>[{name:'剪贴板.png',type:'image/png',bytes:bytes.buffer}],
    saveAttachment:async(project,{bytes,name,type})=>{
      if(window.failSave)throw Error('测试保存失败');
      const id=crypto.randomUUID();
      sessionStorage.setItem('picture-'+id,btoa(String.fromCharCode(...new Uint8Array(bytes))));
      return {id,name,type,size:bytes.byteLength};
    },
    removeAttachment:async(project,id)=>{sessionStorage.removeItem('picture-'+id)},
    readKnowledgeImage:async(noteId,id)=>Uint8Array.from(atob(sessionStorage.getItem('picture-'+id)),v=>v.charCodeAt(0)),
    onNoteAnswerProgress:()=>()=>{},
    composeStudio:async request=>{
      window.asked.push(request);
      const {mode,noteId,revision,requestId}=request;
      return {mode,noteId,revision,requestId,sourceIds:[noteId+'@'+revision],at:new Date().toISOString(),raw:shape.answer,stats:[],shape};
    }
  };
},{key,shape:readTravelReceipt({answer})});
const again=async name=>{
  await page.reload();await input.waitFor();await install();
  await button('帮你记').click();await button(name).click();
};
const seed=async(kind,name)=>{
  await page.evaluate(({key,kind,title})=>{
    const at=new Date().toISOString(),body='第一段，中间与结尾。';
    const note={id:crypto.randomUUID(),title,body,revision:1,createdAt:at,updatedAt:at,attachments:[],expansions:[],history:[]};
    if(kind==='travel')note.studio={kind:'travel',seed:body,fromExisting:true,manual:true,generated:{body,title},clips:[],turns:[],favorites:[]};
    localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[note]}));
  },{key,kind,title:name});
  await again(name);
};
const imageReady=async target=>{
  const img=target.first();
  await img.scrollIntoViewIfNeeded();
  await page.waitForFunction(el=>el?.complete&&el.naturalWidth>0,await img.elementHandle());
  assert.ok(await img.evaluate(el=>el.naturalWidth>0));
};
const checkLayout=async()=>{
  const bad=await page.locator('.qn-share,.qn-media-image,.qn-message-media,.qn-paste-tray,.qds-compose,.qd-writing .composer,.qds-prompt').evaluateAll(all=>
    all.filter(el=>el.clientWidth&&el.scrollWidth>el.clientWidth+2).map(el=>[el.className,el.scrollWidth,el.clientWidth]));
  assert.deepEqual(bad,[]);
};
try{
  await page.goto(url);await input.waitFor();await install();
  assert.equal(await paste(input,{text:'一段普通文字 https://example.org/x 还有注释'}),false);
  assert.equal(await paste(input,{text:'https://example.org/one\nhttps://example.org/two'}),false);
  assert.equal(await paste(input,{text:'https://127.0.0.1/internal'}),false);
  assert.equal(await paste(input,{text:'['+wx+']('+wx+')'}),true);
  await imageReady(tray.locator('img'));
  await paste(input,{text:wx});
  assert.equal(await tray.locator('.qn-share').count(),1);
  await paste(input,{count:1});
  await imageReady(tray.locator('.qn-paste-thumb img'));
  assert.equal((await primary.innerText()).trim(),'记下');
  await checkLayout();await shot('paste-home',home);
  await button('移除图片 1',tray).click();
  await button('移除链接',tray).click();
  await tray.waitFor({state:'hidden'});assert.equal((await notes()).length,0);
  assert.equal(await page.evaluate(()=>Object.keys(sessionStorage).filter(k=>k.startsWith('picture-')).length),0);
  const sample='https://xhslink.cn/o/synthetic';
  await paste(input,{text:'17 【湿地的鸟 - 水岸日记 | 小红书 - 你的生活兴趣社区】 😆 abc12345 😆 '+sample});
  await paste(input,{text:'2.14 复制打开抖音，看看【自然观察员的作品】迁徙时节 https://v.douyin.com/clip/ :8pm AB:/ 03/12'});
  await paste(input,{text:'http://example.org/extended'});
  await tray.getByText('湿地的鸟',{exact:true}).waitFor();
  await tray.getByText('水岸日记 · 小红书',{exact:true}).waitFor();
  await tray.getByText('自然观察员 · 抖音',{exact:true}).waitFor();
  await tray.getByText('迁徙时节',{exact:true}).waitFor();
  await tray.getByText('季节变化',{exact:true}).waitFor();
  assert.equal(await tray.locator('.qn-share img').count(),3);
  assert.ok(await page.evaluate(()=>window.previewInputs.some(entry=>entry.href==='https://example.org/extended')));
  await checkLayout();
  for(let i=0;i<3;i++)await button('移除链接',tray).first().click();
  console.log('PASS native share text, public HTTP upgrade, Markdown and compact poster dimensions');
  await paste(input,{uri:'file:///clipboard.png'});await imageReady(tray.locator('.qn-paste-thumb img'));
  await button('移除图片 1',tray).click();
  await paste(input,{html:'<a href="https://example.org/blocked"><b>只复制了标题</b></a>'});
  await tray.getByText('只复制了标题').waitFor();await button('移除链接',tray).click();
  await paste(input,{text:'保留图注',count:1});await imageReady(tray.locator('.qn-paste-thumb img'));
  assert.equal(await input.inputValue(),'保留图注');await button('移除图片 1',tray).click();
  await input.fill(title);await paste(input,{count:1});await paste(input,{text:wx});
  await home.getByLabel('更改本次操作').selectOption('record');await input.press('Enter');
  await imageReady(paper.locator('.qn-media-image img'));
  await imageReady(paper.locator('.qn-share img'));
  const first=(await notes())[0];assert.equal(first.attachments.length,1);
  assert.equal(first.studio.turns.length,0);
  assert.ok(first.body.includes('attachment:'+first.attachments[0].id));
  assert.ok(first.body.includes(wx));assert.ok(!first.body.includes('base64'));
  console.log('PASS home, isolated draft, deduplication, saved originals');
  const tail=paper.getByRole('textbox').last();
  await tail.fill('前半段选中后半段');await select(tail,'选中');
  await paste(tail,{text:article});
  await paper.locator('.qn-share').nth(1).waitFor();
  const inserted=(await notes())[0];
  assert.match(inserted.body,/前半段\n\n.*example\.org.*\n\n后半段/u);assert.ok(!inserted.body.includes('选中'));
  await button('更多操作').click();await button('撤销').click();await paper.getByText('前半段选中后半段',{exact:true}).waitFor();
  await button('更多操作').click();await button('重做').click();await paper.getByText('后半段',{exact:true}).waitFor();
  await select(tail);await paste(tail,{count:1});
  await paper.locator('.qn-media-image').nth(1).waitFor();
  await imageReady(paper.locator('.qn-media-image').last().locator('img'));
  await button('复制图片',paper).last().click();
  await page.waitForFunction(()=>window.png?.byteLength>100);
  await tab.click();await field.waitFor();
  await paste(field,{count:1,copy:true});await paste(field,{text:wx});
  await field.fill('这张图片和文章有什么关联？');
  await shot('paste-draft');await checkLayout();
  await field.press('Enter');
  await page.getByText(answer,{exact:true}).first().waitFor();
  await imageReady(sent.locator('.qn-share img'));await imageReady(sent.locator('.qn-media-image img'));
  await tray.waitFor({state:'hidden'});assert.equal(await field.inputValue(),'');
  const stored=(await notes())[0],turn=stored.studio.turns.at(-1);
  assert.equal(turn.question,'这张图片和文章有什么关联？\n'+wx);
  assert.equal(stored.attachments.length,3);
  assert.deepEqual(turn.media.imageIds,[stored.attachments[2].id]);
  const requests=await page.evaluate(()=>window.asked);
  assert.equal(requests.length,1);assert.deepEqual(requests[0].imageIds,turn.media.imageIds);
  assert.ok(!JSON.stringify(requests).includes('base64'));
  await page.mouse.move(0,0);await shot('paste-chat-card',sent.locator('.qn-share'));
  await button(/预览原文/,sent).click();assert.deepEqual(await page.evaluate(()=>window.opened),[wx]);
  await button('复制链接',sent).click();assert.equal(await page.evaluate(()=>window.copyLink),wx);
  await checkLayout();
  await shot('paste-work');
  console.log('PASS block insertion, undo/redo, copy to chat, agent payload and saved media');
  await again(title);await tab.click();
  await imageReady(sent.locator('.qn-media-image img'));await imageReady(sent.locator('.qn-share img'));
  await imageReady(paper.locator('.qn-share img'));
  await checkLayout();await shot('paste-reopen');
  await page.evaluate(()=>{window.failSave=true});await paste(field,{count:1});await field.press('Enter');
  await page.getByText('测试保存失败',{exact:false}).first().waitFor();await tray.waitFor();
  assert.equal((await notes())[0].studio.turns.length,1);
  await page.evaluate(()=>{window.failSave=false});await field.press('Enter');
  await sent.nth(1).waitFor();
  await page.waitForFunction(()=>window.asked.length===1);
  const savedBeforeRetry=(await notes())[0];
  await button('重新生成').last().click();await sent.nth(2).waitFor();
  await page.waitForFunction(()=>window.asked.length===2);
  const repeated=(await notes())[0];
  assert.equal(repeated.attachments.length,savedBeforeRetry.attachments.length);
  assert.deepEqual(repeated.studio.turns.at(-1).media,savedBeforeRetry.studio.turns.at(-1).media);
  console.log('PASS reload, failed send keeps draft, retry reuses image ids');
  await seed('personal','旧笔记');
  await editor.waitFor();await select(editor,'中间');
  await paste(editor,{text:article});
  await editor.locator('.qn-share').first().waitFor();
  await select(editor);await paste(editor,{count:1});
  await imageReady(editor.locator('img[data-note-image]'));
  await tab.click();await field.waitFor();
  await paste(field,{text:wx,html:'<a href="'+wx+'"><img alt="剪贴板标题"/>冬日观鸟</a>',count:1});
  assert.equal(await tray.locator('.qn-share').count(),1);
  assert.equal(await tray.locator('.qn-paste-thumb').count(),0);
  await field.press('Enter');await page.getByText(answer,{exact:true}).first().waitFor();
  const personal=(await notes())[0];
  assert.match(personal.body,/第一段，.*example\.org.*与结尾。/su);
  assert.ok(!personal.body.includes('中间'));assert.equal(personal.attachments.length,1);
  assert.equal(personal.studio.turns.at(-1).question,wx);
  assert.equal(await sent.locator('.qn-share').count(),1);
  await imageReady(sent.locator('img'));await shot('paste-personal');await checkLayout();
  // Ordinary chat still enforces the 4-image rule when a travel request
  // opts out of multi-image note analysis.
  await field.fill('规划金泽一日旅行攻略');await paste(field,{count:5});await field.press('Enter');
  await page.getByText(/每轮对话最多发送 4 张图片/).first().waitFor();
  assert.equal(await tray.locator('.qn-paste-thumb').count(),5);
  assert.equal((await notes())[0].attachments.length,1);
  for(let i=0;i<4;i++)await button('移除图片 1',tray).click();
  await field.fill('');await field.press('Enter');await sent.nth(1).waitFor();
  await imageReady(sent.nth(1).locator('.qn-media-image img'));
  await page.waitForFunction(()=>window.asked.length===2);
  const after=(await notes())[0];
  assert.equal(after.attachments.length,2);
  assert.equal(after.studio.turns.at(-1).media.imageIds.length,1);
  await page.setViewportSize({width:1000,height:720});await checkLayout();
  await shot('paste-compact');
  await page.setViewportSize({width:390,height:740});await checkLayout();
  await page.setViewportSize({width:1440,height:910});
  await again('旧笔记');
  await editor.waitFor();await imageReady(editor.locator('img[data-note-image]'));
  await imageReady(editor.locator('.qn-share img'));await tab.click();
  await sent.nth(1).waitFor();
  await paste(field,{uri:'https://example.org/blocked'});
  await tray.getByText('example.org/blocked',{exact:true}).waitFor();
  await checkLayout();
  console.log('PASS legacy rich editor, standalone link, image-only chat, limits, fallback, reload');

  await seed('travel','旅行观察记录');
  const pen=button('编辑正文');
  if(!await pen.isVisible())await button('更多',page.locator('.qds-header')).click();
  await pen.first().click();
  const dialog=page.getByRole('dialog',{name:'编辑正文'}),area=dialog.getByLabel('正文内容',{exact:true});
  await area.focus();await area.evaluate(el=>el.setSelectionRange(4,6));
  await paste(area,{count:1});await imageReady(dialog.locator('.qn-media-image img'));
  assert.equal((await notes())[0].attachments.length,0);
  await button('撤销格式或卡片修改',dialog).click();
  assert.equal(await area.inputValue(),'第一段，中间与结尾。');
  await area.focus();await area.evaluate(el=>el.setSelectionRange(4,6));
  await paste(area,{count:1});await imageReady(dialog.locator('.qn-media-image img'));
  await paste(dialog.getByLabel('正文内容 · 2'),{text:wx});
  await imageReady(dialog.locator('.qn-share img'));
  await button('预览',dialog).click();await imageReady(dialog.locator('.qn-media-image img'));
  await shot('paste-guide',dialog);
  await button('保存',dialog).click();await dialog.waitFor({state:'hidden'});
  const guide=(await notes())[0];
  assert.equal(guide.attachments.length,1);
  assert.ok(!guide.body.includes('draft-'));assert.ok(!guide.body.includes('中间'));
  assert.ok(guide.body.includes('attachment:'+guide.attachments[0].id));assert.ok(guide.body.includes(wx));
  await imageReady(page.locator('.qn-media-image img'));await imageReady(page.locator('.qn-share img'));
  console.log('PASS travel editor paste, undo, draft retention, preview, atomic save');

  await page.reload();await input.waitFor();await install();
  await button('帮你记').click();
  const box=page.locator('.qds-start:not(.compact)'),start=box.getByLabel('写下想法',{exact:true});
  await start.waitFor();await start.fill('能看清图里的数字吗？');await paste(start,{count:1});
  await box.getByLabel('更改本次操作').selectOption('ask');await start.press('Enter');
  await page.waitForFunction(()=>window.asked.length===1);
  await sent.waitFor();await imageReady(sent.locator('img'));await page.getByText(answer,{exact:true}).first().waitFor();
  const firstChat=(await notes())[0];
  assert.equal(firstChat.attachments.length,1);
  assert.deepEqual(firstChat.studio.turns[0].media.imageIds,[firstChat.attachments[0].id]);
  await checkLayout();await shot('paste-first-turn');
  console.log('PASS first conversation from notes landing');
  assert.deepEqual(errors,[]);
}catch(error){
  console.error((await page.locator('body').innerText()).slice(-640));
  await shot('paste-failure');throw error;
}
});
