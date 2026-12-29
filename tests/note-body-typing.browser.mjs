import assert from 'node:assert/strict';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {photoWorkNote} from './fixtures/photo-work-note.mjs';

const origin=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const key='quandeck.personal-knowledge.v1';
const phrase='核对本周的会场、材料与参会人员。';
const shortcut=process.platform==='darwin'?'Meta':'Control';
const frame=page=>page.evaluate(()=>new Promise(requestAnimationFrame));

// Count work during real native text input, without imposing a millisecond
// threshold on a busy laptop or on CI.
async function type(page,field,cdp){
  const trace=[];
  cdp.on('Tracing.dataCollected',({value})=>{
    for(const e of value)if(e.name==='UpdateLayoutTree'||e.name.startsWith('body-typing-'))trace.push(e);
  });
  await field.evaluate(el=>{
    window.timings=[];
    el.addEventListener('beforeinput',()=>{
      const start=performance.now();
      requestAnimationFrame(()=>window.timings.push(performance.now()-start));
    },true);
  });
  await cdp.send('Tracing.start',{categories:'devtools.timeline,blink.user_timing',transferMode:'ReportEvents'});
  try{
    await page.evaluate(()=>performance.mark('body-typing-start'));
    for(const ch of phrase){
      await page.keyboard.insertText(ch);
      await frame(page);
    }
    await frame(page);
    await page.evaluate(()=>performance.mark('body-typing-end'));
  }finally{
    const finished=new Promise(resolve=>cdp.once('Tracing.tracingComplete',resolve));
    await cdp.send('Tracing.end');
    await finished;
  }
  const start=trace.find(e=>e.name==='body-typing-start'),end=trace.find(e=>e.name==='body-typing-end');
  assert.ok(start&&end);
  const counts=trace.filter(e=>e.name==='UpdateLayoutTree'&&e.tid===start.tid&&e.ts>=start.ts&&e.ts<=end.ts)
    .map(e=>e.args.elementCount).filter(Number.isFinite);
  const metrics=await page.evaluate(()=>({seals:window.seals,timings:window.timings,elements:document.querySelectorAll('*').length}));
  assert.equal(metrics.timings.length,phrase.length);
  assert.ok(counts.length,'expected trace events with element counts for native editing');
  const largest=Math.max(0,...counts);
  console.log({...metrics,largest});
  assert.ok(largest<metrics.elements/2,'normal typing must not restyle the whole document');
  assert.ok(metrics.seals<phrase.length,'the desktop must not encrypt the entire draft on every key');
  assert.ok((await field.innerText()).includes(phrase));
}

async function compose(page,cdp){
  for(const text of ['r','ri','riqi']){
    await cdp.send('Input.imeSetComposition',{text,selectionStart:text.length,selectionEnd:text.length});
  }
  await page.evaluate(()=>document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{
    key:'Enter',keyCode:229,isComposing:true,bubbles:true,cancelable:true,
  })));
  await cdp.send('Input.insertText',{text:'日期'});
}

for(const work of [false,true])await withIsolatedPage({viewport:{width:1440,height:920},locale:'zh-CN'},async page=>{
  const note=photoWorkNote(),errors=[];
  if(!work){
    delete note.studio;
    note.attachments=[];
    note.title='长文编辑检查';
    note.body=Array.from({length:280},(_,i)=>'第 '+i+' 项。**开场准备**和*活动说明*。'+'核对音响与座位。'.repeat(7)).join('\n\n');
  }
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await page.routeWebSocket(/.*/,()=>{});
  await page.addInitScript(({key,note})=>{
    if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify({schema:1,notes:[note],decisions:[]}));
  },{key,note});
  const button=name=>page.getByRole('button',{name,exact:true}).first();
  async function open(title){
    await button('打开帮你记').waitFor({timeout:60000});
    await page.evaluate(key=>{
      const safe=new Map();
      window.seals=0;
      window.quandeckDesktop={
        platform:'darwin',readKnowledge:async()=>localStorage.getItem(key),
        compareKnowledge:async(before,next)=>{
          if(localStorage.getItem(key)!==before)return false;
          localStorage.setItem(key,next);
          return true;
        },
        protectDraft:(op,k,v)=>{
          if(op==='open')return safe.get(k+v);
          const id='qdv1:fixture-'+ ++window.seals;
          safe.set(k+id,v);
          if(k.startsWith('quandeck.note-draft.v1.'))window.scratch=JSON.parse(v);
          return id;
        },
        onNoteAnswerProgress:()=>()=>{},
      };
    },key);
    await button('打开帮你记').click();
    await button(title).click();
  }
  await page.goto(origin);
  await open(note.title);
  const field=work?page.locator('.bodyContent p.editable').first():page.getByRole('textbox',{name:'笔记正文'});
  await field.waitFor();
  if(!work)await field.getByText('开场准备',{exact:true}).last().waitFor({state:'attached'});
  await field.evaluate((el,work)=>{
    el.focus({preventScroll:true});
    const node=work?el:el.lastElementChild;
    node.scrollIntoView({block:'center',behavior:'instant'});
    const range=new Range();
    range.selectNodeContents(node);
    range.collapse(false);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  },work);
  await page.evaluate(()=>Promise.all([document.fonts.ready,...document.getAnimations()
    .filter(a=>Number.isFinite(a.effect?.getTiming().iterations)).map(a=>a.finished.catch(()=>{}))]));
  const cdp=await page.context().newCDPSession(page);
  const rows=page.locator('.bodyContent .paragraph');
  const count=await rows.count();
  try{
    await type(page,field,cdp);
    if(!work){
      // The persistent inline shortcut and the main toolbar have distinct
      // accessible names even while the shortcut is hidden during typing.
      const pane=page.locator('.qds-format-pane');
      assert.equal(await pane.locator('button[aria-label="添加组件"]').count(),1);
      assert.ok(await pane.getByRole('button',{name:'添加组件',exact:true}).isVisible());
    }
    await compose(page,cdp);
  }finally{await cdp.detach()}
  assert.ok((await field.innerText()).includes(phrase+'日期'));
  let title=note.title;
  if(work){
    assert.equal(await rows.count(),count,'IME confirmation cannot split the paragraph');
    await page.keyboard.press('Enter');
    await page.waitForFunction(n=>document.querySelectorAll('.bodyContent .paragraph').length===n+1&&
      document.activeElement?.matches('.bodyContent .editable'),count);
    await page.keyboard.insertText('新段落');
    await page.keyboard.press(shortcut+'+z');
    await page.waitForFunction(()=>!document.querySelector('.bodyContent')?.innerText.includes('新段落'));
    await page.keyboard.press(shortcut+'+Shift+z');
    await page.waitForFunction(()=>document.querySelector('.bodyContent')?.innerText.includes('新段落'));
    const other=page.locator('.bodyContent p.editable').nth(3);
    await other.focus();
    await page.keyboard.insertText('切换段落');
    await page.locator('.qd-writing .crumb').click();
  }else{
    await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
    assert.ok(await page.evaluate(s=>window.scratch?.body.endsWith(s),phrase+'日期'));
    const input=page.locator('input[aria-label="笔记标题"]');
    await input.focus();
    await input.press('End');
    await page.keyboard.insertText('修订版');
    title+='修订版';
    await page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pagehide')));
    assert.equal(await page.evaluate(()=>window.scratch.title),title);
  }
  await page.waitForFunction(({key,title,phrase,work})=>{
    const saved=JSON.parse(localStorage.getItem(key)).notes[0];
    return saved.title===title&&saved.body.includes(phrase+'日期')&&(!work||saved.body.includes('切换段落')&&saved.body.includes('新段落'))&&
      !Object.keys(localStorage).some(k=>k.startsWith('quandeck.note-draft.v1.'));
  },{key,title,phrase,work});
  await page.reload();
  await open(title);
  await page.waitForFunction(s=>document.querySelector('.bodyContent,.qd-writer-content')?.innerText.includes(s),phrase+'日期');
  if(work){
    assert.equal(await rows.count(),count+1);
    assert.equal(await page.locator('.bodyContent img').count(),12);
    assert.ok((await page.locator('.bodyContent').innerText()).includes('切换段落'));
  }
  assert.deepEqual(errors,[]);
  console.log(work?'Photo work note':'Rich note','passed typing, IME, navigation and reopen');
});
