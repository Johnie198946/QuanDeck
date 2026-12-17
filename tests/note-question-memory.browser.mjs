import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import {relayNoteQuestion} from '../desktop/app/knowledge-source.mjs';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const origin = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4319';
const output = process.env.QUANDECK_UI_OUTPUT || 'output/latency';
await mkdir(output, {recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
const page=await browser.newPage({viewport:{width:1280,height:900}});
const first='现场如何候车？', at='2026-11-27T00:01:00Z';
const note=(id,title,body)=>({id,title,body,createdAt:at,updatedAt:at,revision:1,attachments:[],history:[],expansions:[]});
const library={schema:1,decisions:[],notes:[note('home','排练安排','集合点是西门。\n'+first+'\n排练只有五分钟。'),note('whole','入场安排','蓝色通道已开。'),note('memo','预算提醒','隐私。预算150元。无需分享。')],
  inspirationCanvas:{nodes:[{noteId:'choice',x:1,y:1,idea:{origin:'manual',title:'先排除超预算项',detail:'再比较时间'}}],links:[]}};
const sent=[],prompts=[],errors=[];
page.on('pageerror',e=>errors.push(e.message));
await page.route('**/*', route=>new URL(route.request().url()).origin===origin ? route.continue() : route.abort());
try {
  await page.exposeFunction('askTestAgent',async(input,db)=>{
    sent.push(input);
    return relayNoteQuestion(input,{selectionOnly:true,agentRelay:true,projectId:'personal-knowledge',connection:{connectionId:'synthetic',tool:'codex'},readLibrary:()=>db,
      assist:async request=>{prompts.push(request);return {...request,sourceSessionId:'verified-stub',contextPolicy:'new-agent-session',toolPolicy:'agent-defaults',noteConversation:'new',output:{answer:input.parentAnswerId?'先集合，再确认时间。':'先按预算筛选，再核对时间。'}}}});
  });
  await page.goto(origin);
  await page.getByRole('navigation',{name:'主导航'}).waitFor();
  await page.evaluate(data=>{
    const k='quandeck.personal-knowledge.v1';localStorage.setItem(k,JSON.stringify(data));
    window.quandeckDesktop={platform:'darwin',readKnowledge:async()=>localStorage.getItem(k),
      compareKnowledge:async(old,v)=>{if(localStorage.getItem(k)!==old)return false;localStorage.setItem(k,v);return true},
      expandKnowledge:input=>window.askTestAgent(input,JSON.parse(localStorage.getItem(k)))};
    window.dispatchEvent(new Event('quandeck:personal-knowledge'));
  },library);
  await page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'帮你记',exact:true}).click();
  await page.getByRole('button',{name:'排练安排',exact:true}).click();
  const editor=page.getByRole('textbox',{name:'笔记正文'});await editor.filter({hasText:first}).waitFor();
  await editor.evaluate((el,text)=>{el.focus();const w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
    while(w.nextNode()){const n=w.currentNode,k=n.textContent.indexOf(text);if(k<0)continue;const r=document.createRange();r.setStart(n,k);r.setEnd(n,k+text.length);
    const s=window.getSelection();s.removeAllRanges();s.addRange(r);return;}throw Error('synthetic selection missing');
  },first);
  await page.getByRole('button',{name:'就这段提问'}).click();
  await page.getByRole('textbox',{name:'补充问题'}).fill('同行两人，按资料选择一种走法');

  await page.getByRole('form',{name:'就这段提问'}).getByRole('button',{name:'发送问题'}).click();
  const chat=page.getByRole('dialog',{name:'选段回答'});
  await chat.getByText('先按预算筛选，再核对时间。',{exact:true}).first().waitFor();
  assert.equal(sent.length,1);
  assert.equal(sent[0].selection.quote,first);
  assert.match(sent[0].noteContext.before,/集合点是西门/);
  assert.match(sent[0].noteContext.after,/五分钟/);
  assert.match(prompts[0].prompt,/同行两人/);
  assert.doesNotMatch(prompts[0].prompt,/预算150元|隐私|无需分享|蓝色通道已开|先排除超预算项/);
  await page.screenshot({path:path.join(output,'question-materials.png')});
  await chat.getByRole('button',{name:'在批注中继续'}).click();
  await chat.waitFor({state:'hidden'});
  await page.locator('.qn-comment-card[data-active=true]').getByRole('button',{name:'继续对话'}).click();
  const thread=page.getByRole('region',{name:'笔记对话'});
  const follow=thread.getByRole('textbox',{name:'追问'});
  await follow.fill('下一步呢？');
  await follow.press('Enter');
  await thread.getByText('先集合，再确认时间。',{exact:true}).waitFor();
  assert.equal(sent.length,2);
  assert.deepEqual(sent[1].noteContext,sent[0].noteContext);
  const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes.find(n=>n.id==='home').expansions);
  assert.equal(saved.find(item=>item.id===sent[1].parentAnswerId)?.questionRequestId,sent[0].requestId);
  assert.match(prompts[1].prompt,/先按预算筛选/);
  assert.match(prompts[0].prompt,/集合点是西门/);
  assert.match(prompts[0].prompt,/五分钟/);
  assert.doesNotMatch(prompts[1].prompt,/预算150元|隐私|无需分享|蓝色通道已开|先排除超预算项/);

  // Explicit references remain supported by the relay. The selection composer
  // does not add these private notes and ideas to the user's request.
  const [,whole,memo]=library.notes;
  const start=memo.body.indexOf('预算150元');
  const memoryRefs=[{kind:'passage',noteId:whole.id,revision:1,start:0,end:whole.body.length},
    {kind:'passage',noteId:memo.id,revision:1,start,end:start+'预算150元'.length},
    {kind:'idea',nodeId:'choice',title:'先排除超预算项',detail:'再比较时间'}];
  let explicit;
  await relayNoteQuestion({...sent[0],question:'按资料选一种走法',background:'同行两人',surrounding:sent[0].noteContext,memoryRefs},
    {projectId:'personal-knowledge',connection:{connectionId:'synthetic',tool:'codex'},readLibrary:()=>library,
      assist:async request=>{
        explicit=request;
        return {...request,sourceSessionId:'selected-stub',contextPolicy:'new-isolated-session',
          toolPolicy:'read-only-isolated',noteConversation:'new',output:{answer:'先从西门集合。'}};
      }});
  for(const phrase of ['蓝色通道已开','集合点是西门','五分钟','预算150元','先排除超预算项','同行两人'])
    assert.ok(explicit.prompt.includes(phrase),phrase);
  assert.doesNotMatch(explicit.prompt,/隐私|无需分享/);
  assert.deepEqual(errors,[]);
  console.log('PASS selected text and linked follow-up, unselected memory stays private, explicit relay references are scoped. Inference stubbed.');
} finally {await browser.close()}
