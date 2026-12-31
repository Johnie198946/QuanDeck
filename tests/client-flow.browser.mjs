import assert from 'node:assert/strict';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {photoWorkNote} from './fixtures/photo-work-note.mjs';

const origin = new URL(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173').origin;
const key = 'quandeck.personal-knowledge.v1';
const sections = 96;
const now = Date.now();
const notes = Array.from({length:360}, (_,i) => {
  const at = new Date(now - (i+1)*60000).toISOString();
  const title = '展览记录 '+i;
  const body = i>1 ? title : Array.from({length:sections},(_,j)=>[
    '## 展厅 '+j, '灯光、座位与**入口**的安排。'.repeat(6), '开场时间和人员安排。'.repeat(5),
  ].join('\n\n')).join('\n\n');
  const note = {id:'record-'+i,title,body,revision:1,createdAt:at,updatedAt:at,attachments:[],history:[],expansions:[]};
  if (i===1) note.studio = {...photoWorkNote().studio,turns:[],seed:title};
  if (i===230) note.studio = {kind:'travel',seed:title,favorites:[],clips:[],
    turns:[{mode:'consult',at,question:'行程选择',id:'trip-check',updateView:'schedule',error:'路线待确认'}]};
  return note;
});

// Count the elements restyled by each operation. Wall time varies by machine.
async function restyles(page,action) {
  const session = await page.context().newCDPSession(page);
  const counts = [];
  session.on('Tracing.dataCollected',({value})=>{
    for (const e of value) if (e.name==='UpdateLayoutTree' && Number.isFinite(e.args.elementCount))
      counts.push(e.args.elementCount);
  });
  await session.send('Tracing.start',{categories:'devtools.timeline',transferMode:'ReportEvents'});
  try {
    await action();
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  } finally {
    const end = new Promise(done=>session.once('Tracing.tracingComplete',done));
    await session.send('Tracing.end');
    await end;
    await session.detach();
  }
  assert.ok(counts.length);
  return counts.sort((a,b)=>b-a);
}

async function checkContents(page,visible) {
  const rail = page.locator('.railToc');
  await rail.waitFor({state:visible?'visible':'hidden'});
  const samples = await rail.evaluate(async nav=>{
    const box = nav.parentElement;
    const headings = [...box.querySelectorAll('.paragraph[data-type=h]')];
    const buttons = [...nav.querySelectorAll('button[title]')];
    const rect = Element.prototype.getBoundingClientRect;
    // Scroll anchoring may dispatch extra scroll events while offscreen
    // paragraphs get their real heights. Bound each event independently.
    let reads = 0, peak = 0, scrolls = 0;
    const reset = ()=>{reads = 0;scrolls++};
    box.addEventListener('scroll',reset,true);
    const frame = ()=>new Promise(done=>requestAnimationFrame(done));
    const samples = [];
    for (const h of headings) h.getBoundingClientRect = function(){peak=Math.max(peak,++reads);return rect.call(this)};
    try {
      await frame();await frame();
      for (const fraction of [0.33,0.77,0.18,1]) {
        peak = 0;scrolls = 0;
        box.scrollTo({top:fraction*(box.scrollHeight-box.clientHeight),behavior:'instant'});
        for (let i=0;i<12;i++) {
          const before = box.scrollTop;
          await frame();await frame();
          if (box.scrollTop===before) break;
        }
        const top = rect.call(box).top+110;
        const expected = fraction===1 ? headings.length-1 : headings.findLastIndex(h=>rect.call(h).top<top);
        samples.push({expected,active:buttons.findIndex(b=>b.getAttribute('aria-current')==='location'),reads:peak,scrolls});
      }
    } finally {
      box.removeEventListener('scroll',reset,true);
      for (const h of headings) delete h.getBoundingClientRect;
    }
    return {samples,count:headings.length};
  });
  assert.equal(samples.count,sections);
  for (const {expected,active,reads,scrolls} of samples.samples) {
    assert.ok(scrolls>0);
    if (visible) assert.equal(active,expected,'section tracks scrolling in both directions');
    assert.ok(reads <= (visible ? Math.ceil(Math.log2(sections))+1 : 0),'heading measurements: '+reads);
  }
  return samples.samples.map(s=>s.reads);
}

await withIsolatedPage({viewport:{width:1440,height:920},locale:'zh-CN'},async page=>{
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await page.routeWebSocket(/.*/,()=>{});
  await page.addInitScript(({key,notes})=>localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes})),{key,notes});
  await page.goto(origin);
  await page.getByRole('button',{name:'打开帮你记',exact:true}).first().waitFor();
  // Start a desktop subscription on the first visit, after the fixture has booted.
  await page.evaluate(key=>{
    window.reads = 0;
    window.quandeckDesktop = {
      platform:'darwin',
      readKnowledge:async()=>{window.reads++;return localStorage.getItem(key)},
      onKnowledgeChange:listener=>{window.signal=listener;return ()=>{delete window.signal}},
      onNoteAnswerProgress:()=>()=>{},
    };
  },key);
  const nav = name=>page.locator('nav[aria-label="主导航"]').getByRole('button',{name,exact:true});
  const start = page.locator('.qr-record-page');
  const first = start.locator('[data-library-id="record-0"]');
  const desk = async()=>{await nav('帮你记').click();await first.waitFor()};
  const home = async()=>{await nav('首页').click();await page.locator('.qds-start.compact').waitFor()};
  await desk();
  await page.waitForFunction(()=>!!window.signal);
  const reads = await page.evaluate(()=>window.reads);
  await nav('帮你管').click();
  await page.locator('[data-project-surface="hub"]').waitFor();
  await home();
  await desk();
  assert.equal(await page.evaluate(()=>window.reads),reads,'a live library is handed off between pages');

  const open = await restyles(page,async()=>{
    await first.click();
    const editor = page.getByRole('textbox',{name:'笔记正文'});
    await editor.waitFor();
    assert.equal(await editor.locator('h2').count(),sections,'the entire manuscript is in the editor');
  });
  // Blink may account for the initial styles inside Layout instead of
  // UpdateLayoutTree. Neither path needs a second full document pass.
  assert.ok(open.filter(count=>count>1000).length<=1,'repeated document-wide style passes: '+open.slice(0,4));
  await home();
  const returning = await restyles(page,desk);
  assert.ok(returning[0]<1000,'the previous editor should not be revealed before the start page');

  await page.getByRole('button',{name:'笔记库',exact:true}).first().click();
  const list = page.locator('.qr-library-list');
  await list.locator('li').nth(14).locator('.qr-mark').waitFor();
  await page.mouse.move(600,460);
  const moving = await restyles(page,()=>list.evaluate(async ul=>{
    const step = (ul.scrollHeight-innerHeight)/60;
    for (let i=1;i<=30;i++) {
      window.scrollTo({top:step*i,behavior:'instant'});
      await new Promise(done=>requestAnimationFrame(done));
    }
  }));
  assert.ok(moving[0]<notes.length,'scrolling under a stationary pointer restyled '+moving[0]+' elements');
  // Only one distant card has a receipt. Showing its count must not change
  // the other rows' heights, even when the window has changed width.
  const unread = list.locator('[data-library-id="record-230"]');
  for (const width of [1280,740,375]) {
    await page.setViewportSize({width,height:920});
    await list.locator('li').first().scrollIntoViewIfNeeded();
    await unread.locator('.qnr-badge').waitFor({state:'detached'});
    const before = await list.evaluate(el=>el.scrollHeight);
    await unread.scrollIntoViewIfNeeded();
    await unread.locator('.qnr-badge').waitFor();
    assert.equal(await list.evaluate(el=>el.scrollHeight),before,'unread count changed scroll range at '+width);
  }
  await page.setViewportSize({width:1440,height:920});
  await home();
  await page.evaluate(key=>{
    const library = JSON.parse(localStorage.getItem(key));
    library.notes[0].title='从另一个窗口改过的标题';
    localStorage.setItem(key,JSON.stringify(library));
    window.signal();
  },key);
  await desk();
  await start.getByRole('button',{name:'从另一个窗口改过的标题',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.reads),reads+1,'one new read after a change');

  await page.setViewportSize({width:2220,height:920});
  await start.locator('[data-library-id="record-1"]').click();
  const wide = await checkContents(page,true);
  await page.setViewportSize({width:1120,height:920});
  const narrow = await checkContents(page,false);
  assert.deepEqual(errors,[]);
  console.log({open:open.slice(0,3),returning:returning[0],moving:moving[0],wide,narrow});
});
