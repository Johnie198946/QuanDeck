// Reproduce input in a photo-heavy note, including first character, Chinese
// composition and a late save receipt. No real project or Agent is involved.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {photoWorkNote} from './fixtures/photo-work-note.mjs';
import {readTravelReceipt} from '../desktop/app/travel-receipt.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const key='quandeck.personal-knowledge.v1';
const note=photoWorkNote();
const scratch='work.draft.'+note.id;
const other={...photoWorkNote(),title:'另一份课程笔记',body:'这一篇单独保存。',attachments:[],
  studio:{kind:'note',seed:'另一份课程笔记',manual:true,clips:[],favorites:[],turns:[],work:{refs:[]}}};
for(let i=1;i<5;i++){
  const id=randomUUID(),answer=note.studio.turns[0].result.shape.answer.slice(0,3100);
  note.studio.turns.push({id,mode:'note',question:'核对第 '+i+' 组',at:note.updatedAt,
    result:{mode:'note',requestId:id,noteId:note.id,revision:2,sourceIds:[note.id+'@2'],
      at:note.updatedAt,raw:answer,shape:readTravelReceipt({answer}),stats:[]}});
}

for(const reducedMotion of ['no-preference','reduce']) await withIsolatedPage({viewport:{width:1440,height:920},locale:'zh-CN',reducedMotion},async page=>{
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(15000);
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await page.addInitScript(({key,notes})=>{
    localStorage.setItem(key,JSON.stringify({schema:1,notes,decisions:[]}));
  },{key,notes:[note,other]});
  await page.goto(origin);
  const button=name=>page.getByRole('button',{name,exact:true});
  await button('打开帮你记').first().waitFor({timeout:60000});
  await page.evaluate(({key,shape})=>{
    const entries=new Map();
    window.sent=[];
    window.writes=window.seals=0;
    window.quandeckDesktop={
      platform:'darwin',
      readKnowledge:async()=>localStorage.getItem(key),
      compareKnowledge:async(before,after)=>{
        if(window.deferSave){
          window.deferSave=false;
          await new Promise(resolve=>{window.acknowledge=resolve});
        }
        if(localStorage.getItem(key)!==before)return false;
        localStorage.setItem(key,after);window.writes++;return true;
      },
      // Store opaque test handles so a plaintext fallback fails the check.
      protectDraft:(op,name,value)=>{
        if(op==='open')return entries.get(value);
        const handle='qdv1:fixture-'+(++window.seals);
        entries.set(handle,value);
        return handle;
      },
      onNoteAnswerProgress:()=>()=>{},
      composeStudio:async input=>{
        const {noteId,revision,requestId,mode}=input;
        window.sent.push(input.question);
        return {noteId,revision,requestId,mode,sourceIds:[noteId+'@'+revision],
          at:new Date().toISOString(),raw:shape.answer,stats:[],shape};
      },
    };
  },{key,shape:readTravelReceipt({answer:'已核对。'})});
  const field=page.locator('#work-prompt'),back=page.locator('.qd-writing .crumb');
  const open=async title=>{
    await button(title).first().click();
    await page.getByRole('tab',{name:'对话',exact:true}).click();
    await field.click();
  };
  await button('打开帮你记').first().click();
  await open(note.title);
  assert.equal(await page.locator('.chatHistory article.answer').count(),5);
  assert.equal(await page.locator('.bodyContent img').count(),12);
  const elements=await page.locator('.paperArea *').count();
  assert.ok(elements>500);
  const trace=[],cdp=await page.context().newCDPSession(page);
  cdp.on('Tracing.dataCollected',({value})=>{
    for(const e of value)if(e.name==='UpdateLayoutTree'||e.name.startsWith('draft-'))trace.push(e);
  });
  const phrase='请帮我核对培训日程和每份材料';
  await field.evaluate(el=>{
    window.frames=[];
    el.addEventListener('beforeinput',()=>{
      const start=performance.now();
      requestAnimationFrame(()=>window.frames.push(performance.now()-start));
    });
  });
  await cdp.send('Tracing.start',{categories:'devtools.timeline,blink.user_timing',transferMode:'ReportEvents'});
  try{
    await page.evaluate(()=>performance.mark('draft-start'));
    let i=0;
    for(const char of phrase){
      await page.keyboard.insertText(char);
      await page.waitForFunction(n=>window.frames.length>=n,++i);
    }
    await page.evaluate(()=>performance.mark('draft-end'));
  }finally{
    const complete=new Promise(resolve=>cdp.once('Tracing.tracingComplete',resolve));
    await cdp.send('Tracing.end');await complete;
  }
  const start=trace.find(e=>e.name==='draft-start'),end=trace.find(e=>e.name==='draft-end');
  assert.ok(start&&end);
  const counts=trace.filter(e=>e.name==='UpdateLayoutTree'&&e.tid===start.tid&&e.ts>=start.ts&&e.ts<=end.ts)
    .map(e=>e.args.elementCount).filter(Number.isFinite);
  const frames=await page.evaluate(()=>window.frames);
  // Bound work, not machine-specific frame timing. A regression restyles
  // tens of thousands of elements per character in this fixture.
  console.log(JSON.stringify({reducedMotion,length:note.body.length,elements,largestRestyle:Math.max(...counts),frames}));
  assert.ok(counts.length&&Math.max(...counts)<elements/2,'typing must not restyle the paper or thread');
  assert.equal(await field.inputValue(),phrase);
  await page.waitForFunction(k=>sessionStorage.getItem(k)?.startsWith('qdv1:'),scratch);
  assert.ok(await page.evaluate(()=>window.seals)<phrase.length);
  assert.equal(await page.evaluate(()=>window.writes),0);
  // Editing inside the sentence must preserve the caret through a draft save.
  const protectedValue=()=>page.evaluate(k=>sessionStorage.getItem(k),scratch);
  const before=await protectedValue();
  await field.evaluate(el=>el.setSelectionRange(1,3));
  await page.keyboard.insertText('协助我');
  await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide')));
  assert.notEqual(await protectedValue(),before);
  assert.equal(await field.evaluate(el=>el.selectionStart),4);
  assert.equal(await field.inputValue(),'请协助我'+phrase.slice(3));
  await field.fill(phrase);
  const second=await protectedValue();
  await field.blur();
  assert.notEqual(await protectedValue(),second);
  await field.focus();
  const height=await field.evaluate(el=>el.offsetHeight);
  await field.press('Shift+Enter');
  await cdp.send('Input.imeSetComposition',{text:'riqi',selectionStart:4,selectionEnd:4});
  await field.evaluate(el=>el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',keyCode:229,isComposing:true,bubbles:true})));
  await cdp.send('Input.insertText',{text:'日期'});
  await cdp.detach();
  assert.equal(await field.inputValue(),phrase+'\n日期');
  assert.deepEqual(await page.evaluate(()=>window.sent),[]);
  await page.keyboard.insertText('，每一天都需要确认。'.repeat(12));
  assert.ok(await field.evaluate(el=>el.offsetHeight)>height);
  const retained=await field.inputValue();
  await back.evaluate(el=>el.click());
  await open(other.title);
  assert.equal(await field.inputValue(),'');
  await back.click();
  await open(note.title);
  assert.equal(await field.inputValue(),retained);
  const picker=page.getByRole('combobox',{name:'本轮频道'});
  await picker.selectOption('direct');
  await field.fill('只发这一句');
  await page.evaluate(()=>{window.deferSave=true});
  await field.press('Enter');
  await page.waitForFunction(()=>!!window.acknowledge);
  await field.fill('下一条草稿');
  await page.evaluate(()=>window.acknowledge());
  await page.waitForFunction(()=>window.sent.length===1);
  await button('发送').waitFor();
  assert.deepEqual(await page.evaluate(()=>window.sent),['只发这一句']);
  assert.equal(await field.inputValue(),'下一条草稿');
  await picker.selectOption('direct');
  await field.fill('再核对一次');
  await button('发送').click();
  await page.waitForFunction(()=>window.sent.length===2);
  await button('发送').waitFor();
  assert.equal(await field.inputValue(),'');
  assert.deepEqual(await page.evaluate(()=>window.sent),['只发这一句','再核对一次']);
  await back.click();await open(note.title);
  assert.equal(await field.inputValue(),'');
  assert.equal(await page.evaluate(k=>sessionStorage.getItem(k),scratch),null);
  const saved=await page.evaluate(({key,id})=>JSON.parse(localStorage.getItem(key)).notes.find(n=>n.id===id),{key,id:note.id});
  assert.equal(saved.body,note.body);
  assert.deepEqual(saved.attachments,note.attachments);
  assert.deepEqual(errors,[]);
  console.log('Chat input, IME, draft protection, isolated restore, immediate submit and late acknowledgement passed');
});
