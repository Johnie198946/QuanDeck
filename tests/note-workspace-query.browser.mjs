import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import path from 'node:path';
import {relayNoteQuestion} from '../desktop/app/knowledge-source.mjs';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4319';
const output=process.env.QUANDECK_UI_OUTPUT||'output/note-agent';
await mkdir(output,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({viewport:{width:1240,height:880}});
const errors=[],requests=[],prompts=[];page.on('pageerror',e=>errors.push(e.message));
const ask='我还有多少任务没有画删除线？',other='下一场在哪里碰头？',translation='翻译成英语';
const at='2026-11-27T00:00:00Z';
const note=(id,title,body)=>({id,title,body,createdAt:at,updatedAt:at,revision:1,attachments:[],history:[],expansions:[]});
const db={schema:1,decisions:[],notes:[note('inbox','工作随记',[ask,other,translation].join('\n')),
  note('fixes','帮你记问题记录','1. 统一分享按钮\n2. ~~调大标题~~\n3. ~~更新工具栏~~ 修正图片复制\n4. 调整表格行高\n\n集合安排在东门。'),
  note('plan','出发准备','- 对照路线图\n- ~~确认入住时间~~\n\n无关的私密背景不该传递。')],
  inspirationCanvas:{nodes:[{noteId:'card',x:0,y:0,idea:{title:'集合顺序',detail:'先到东门集合。',origin:'manual'}}],links:[]}};
const select=async text=>{
 const editor=page.getByRole('textbox',{name:'笔记正文'});
 await editor.evaluate((el,s)=>{el.focus();const w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
 while(w.nextNode()){const n=w.currentNode,i=n.textContent.indexOf(s);if(i===-1) continue;const r=document.createRange();r.setStart(n,i);r.setEnd(n,i+s.length);const box=r.getBoundingClientRect();if(box.bottom>innerHeight-20 || box.top<220)window.scrollBy(0,box.top-innerHeight*.52);
 const sel=window.getSelection();sel.removeAllRanges();sel.addRange(r);el.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}));return;}
 throw Error('missing selection');},text);
 await page.getByRole('button',{name:'将选段带到对话'}).click();
 const field=page.getByRole('textbox',{name:/继续梳理|向 Agent 提问/});
 await field.fill(text);await field.press('Enter');
};
try{
 await page.exposeFunction('testWorkspaceAgent',async(input,library)=>{
   requests.push(input);
   return relayNoteQuestion(input,{projectId:'personal-knowledge',connection:{connectionId:'test-1',tool:'codex'},readLibrary:()=>library,
     assist:async req=>{
       prompts.push(req.prompt);
       const data=input.workspaceEvidence;
       const answer=input.question===ask?'共有四项。':input.question===translation?'Translate into English.':data?.canLookup?
         JSON.stringify({quandeck_lookup:[{area:'search',search:'集合'},{area:'ideas',search:'集合'}]}):'在东门集合。';
       return {...req,sourceSessionId:'qa-run',contextPolicy:'new-isolated-session',toolPolicy:'read-only-isolated',noteConversation:'new',output:{answer}};
     }});
 });
 await page.goto(origin);const nav=page.getByRole('navigation',{name:'主导航'});await nav.waitFor();
 // Saved cross-note reports still have interactive sources. Build those
 // snapshots with the original projection and relay. A fresh question
 // below must follow today's selected-passage context policy.
 await page.evaluate(async({db,ask,other,at})=>{
   const {queryWorkspace,workspaceEvidence,readWorkspaceLookup}=await import('/src/data/workspaceQuestion.ts');
   const {makeSelection}=await import('/src/data/knowledgeNotes.ts');
   const note=db.notes[0];
   const selection=q=>makeSelection(note.body,note.body.indexOf(q),note.body.indexOf(q)+q.length);
   const query=(q,forced)=>queryWorkspace({library:db,projects:[],noteId:note.id,selection:selection(q)},q,q,Date.parse(at),forced);
   const relay=async(q,reads,lookup)=>window.testWorkspaceAgent({noteId:note.id,requestId:crypto.randomUUID(),question:q,
     selection:selection(q),workspaceEvidence:workspaceEvidence(reads,lookup)},db);
   const workspace=query(ask);
   const one=await relay(ask,[workspace],true);
   const lookup=await relay(other,[],true);
   const additionalReads=readWorkspaceLookup(lookup.answer).map(forced=>query(other,forced));
   const two=await relay(other,additionalReads,false);
   note.expansions=[
     {...one,id:'one',question:ask,at,selection:selection(ask),workspace},
     {...two,id:'two',question:other,at,selection:selection(other),additionalReads}
   ];
   const k='quandeck.personal-knowledge.v1';localStorage.setItem(k,JSON.stringify(db));
 },{db,ask,other,at});
 await page.reload();await nav.getByRole('button',{name:'帮你记',exact:true}).click();
 page.setDefaultTimeout(8000);
 const pick=async name=>{
   if(!await page.locator('.qr-library-page:visible').count())await nav.getByRole('button',{name:'帮你记',exact:true}).click();
   await page.getByRole('button',{name,exact:true}).click();
 };
 const work=page.getByRole('tabpanel',{name:'批注与任务',exact:true});
 await pick('工作随记');
 await work.getByRole('button',{name:'查看回答 · '+ask}).click();
 const card=page.getByRole('region',{name:'工作台查询结果'});await card.getByText('4 条任务还没画删除线',{exact:true}).waitFor();
 assert.equal(await card.locator('li').count(),4);assert.equal(await card.getByRole('heading',{level:4}).count(),2);
 const editorBox=page.getByRole('textbox',{name:'笔记正文'});
 const resultBox=await card.boundingBox();
 const editorFrame=await editorBox.boundingBox();

 assert.ok(resultBox.x+resultBox.width<=editorFrame.x,'the result stays alongside the source');
 assert.equal(await work.getByRole('region',{name:'笔记回答'}).count(),1);
 assert.equal(await editorBox.getByRole('region',{name:'工作台查询结果'}).count(),0);
 await page.screenshot({path:path.join(output,'workspace-query.png')});
 await card.getByRole('button',{name:/调整表格行高/u}).click();
 await page.waitForFunction(()=>document.querySelector('[aria-label="笔记标题"]')?.value==='帮你记问题记录' && !!CSS.highlights.get('qd-recalled-passage')?.size);
 assert.match(await page.evaluate(()=>[...CSS.highlights.get('qd-recalled-passage')][0].toString()),/调整表格行高/);
 assert.match(prompts[0],/"全部条目数":6,"未完全划线项数":4/u);assert.doesNotMatch(prompts[0],/无关的私密背景/);assert.match(prompts[0],/确认入住时间/);
 await pick('工作随记');await work.getByRole('button',{name:'查看回答 · '+other}).click();
 const second=work.getByRole('region',{name:'笔记回答'});
 await second.getByText('在东门集合。',{exact:true}).waitFor();
 assert.equal(requests[1].workspaceEvidence.reads.length,0);
 assert.deepEqual(requests[2].workspaceEvidence.reads.map(r=>r.area),['search','ideas']);
 assert.equal(await second.getByRole('region',{name:'工作台查询结果'}).count(),2);
 await second.getByRole('button',{name:'集合顺序'}).click();
 await page.getByRole('heading',{name:'节点设置',exact:true}).waitFor();
 assert.match(await page.locator('body').innerText(),/集合顺序/);
 await nav.getByRole('button',{name:'帮你记',exact:true}).click();await pick('工作随记');
 await page.evaluate(()=>{
   const k='quandeck.personal-knowledge.v1';
   window.quandeckDesktop={platform:'darwin',readKnowledge:async()=>localStorage.getItem(k),compareKnowledge:async(old,data)=>{if(localStorage.getItem(k)!==old)return false;localStorage.setItem(k,data);return true;},
     composeStudio:async input=>{
       window.sent=input;
       const {mode,noteId,revision,requestId}=input,answer='Translate into English.';
       return {mode,noteId,revision,requestId,sourceIds:[noteId+'@'+revision],at:new Date().toISOString(),raw:answer,stats:[],
         shape:{answer,title:'',area:'',document:'',assumptions:[],check:[],sources:[],places:[],profiles:[],start:'',days:[],legs:[],flights:[],tables:[]}};
     }};
 });
 await select(translation);await page.getByText('Translate into English.',{exact:true}).waitFor();
 const sent=await page.evaluate(()=>window.sent);
 assert.equal(sent.question,translation);
 assert.equal(sent.workspaceEvidence,undefined);
 assert.match(sent.context,/用户本轮选中的引用材料/);
 assert.doesNotMatch(JSON.stringify(sent),/无关的私密背景|对照路线图|调整表格行高|确认入住时间/);assert.deepEqual(errors,[]);
 console.log('PASS 全笔记精确计数、历史回复中的来源分组、点原句高亮、保留两组补查记录、灵感卡定位、翻译零工作台数据。真实中转与浏览器，模型回执使用固定样例。');
} finally{await browser.close();}
