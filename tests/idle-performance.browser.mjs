import assert from 'node:assert/strict';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4321';

// Measure the affected elements, not wall time. Changing one busy button
// previously made Chromium recalculate styles throughout the entire library.
async function checkLocalButtonStyles(page,button,cardCount) {
  const session=await page.context().newCDPSession(page);
  const trace=[];
  session.on('Tracing.dataCollected',({value})=>{
    for(const e of value)if(['UpdateLayoutTree','before-toggle','after-toggle'].includes(e.name))trace.push(e);
  });
  await session.send('Tracing.start',{categories:'devtools.timeline,blink.user_timing',transferMode:'ReportEvents'});
  try {
    await button.evaluate(el=>{
      const pressed=el.getAttribute('aria-pressed');
      void el.offsetWidth;
      performance.mark('before-toggle');
      el.disabled=true;
      void el.offsetWidth;
      el.disabled=false;
      el.setAttribute('aria-pressed',String(pressed!=='true'));
      void el.offsetWidth;
      el.setAttribute('aria-pressed',pressed);
      void el.offsetWidth;
      performance.mark('after-toggle');
    });
  } finally {
    const complete=new Promise(resolve=>session.once('Tracing.tracingComplete',resolve));
    await session.send('Tracing.end');
    await complete;
    await session.detach();
  }
  const start=trace.find(e=>e.name==='before-toggle'),end=trace.find(e=>e.name==='after-toggle');
  assert.ok(start&&end);
  const counts=trace.filter(e=>e.name==='UpdateLayoutTree'&&e.tid===start.tid&&e.ts>=start.ts&&e.ts<=end.ts)
    .map(e=>e.args?.elementCount).filter(Number.isFinite);
  assert.ok(counts.length&&Math.max(...counts)<cardCount,'style changes should stay local: '+counts);
}

const browser=await chromium.launch({headless:true,channel:'chrome'});
try {
  const page=await browser.newPage({viewport:{width:1280,height:760}});
  const errors=[];
  const editors=[];
  page.on('request',req=>{
    if(/\/StudioWorkspace(?:-[^/]+\.js|\.tsx)$/.test(new URL(req.url()).pathname))editors.push(req.url());
  });
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  await page.routeWebSocket(/.*/,()=>{});
  const count=360;
  await page.addInitScript(count=>{
    const notes=Array.from({length:count},(_,i)=>{
      const at=new Date(Date.now()-i*60_000).toISOString();
      return {id:'item-'+i,title:'记录 '+i,body:'会议记录。'.repeat(80)+(i===310?'测试检索词':''),
        revision:1,createdAt:at,updatedAt:at,attachments:[],history:[],expansions:[]};
    });
    localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,decisions:[],notes}));
  },count);
  await page.goto(origin);
  const button=name=>page.getByRole('button',{name,exact:true}).first();
  await button('帮你记').click();
  const prompt=page.locator('textarea[data-slot="prompt-box-input"]:visible').first();
  await prompt.waitFor();
  const hint=page.locator('.qd-prompt-hint:visible');
  await hint.first().waitFor({timeout:6500});
  await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
  await hint.first().waitFor({state:'hidden',timeout:1200});
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await page.waitForTimeout(3500);
  assert.equal(await hint.count(),0,'window focus does not replay interrupted suggestions');
  await prompt.focus();
  await hint.first().waitFor({state:'hidden'});
  if(await page.evaluate(()=>CSS.supports('caret-animation:manual'))){
    const blink=()=>prompt.evaluate(el=>getComputedStyle(el).getPropertyValue('caret-animation'));
    assert.equal(await blink(),'auto');
    await prompt.fill('保留草稿');
    await page.waitForFunction(()=>document.activeElement?.matches('textarea[data-steady-caret]'),null,{timeout:13000});
    assert.equal(await blink(),'manual');
    assert.ok(await prompt.evaluate(el=>getComputedStyle(el).caretColor!=='rgba(0, 0, 0, 0)'&&el===document.activeElement));
    await prompt.press('ArrowLeft');
    assert.equal(await blink(),'auto','editing resumes with a blinking native caret');
    assert.equal(await prompt.inputValue(),'保留草稿');
    assert.equal(await prompt.evaluate(el=>el.selectionStart),3);
    await prompt.fill('');
  }
  await prompt.evaluate(el=>el.blur());
  await hint.first().waitFor({timeout:6500});
  await hint.first().waitFor({state:'hidden',timeout:14000});
  await page.waitForTimeout(3500);
  assert.equal(await hint.count(),0,'suggestions stop after one round');
  assert.ok(await prompt.evaluate(el=>el.placeholder&&!el.hasAttribute('data-hint')));
  await button('笔记库').click();
  const list=page.locator('.qr-book-index .qr-library-list');
  const cards=list.locator('[data-library-id]');
  const last=cards.last();
  await last.waitFor();
  assert.equal(await cards.count(),count);
  const controls=list.locator('.qr-mark');
  assert.ok(await controls.count()<count/3,'distant previews are deferred');
  await checkLocalButtonStyles(page,controls.first(),count);
  const search=page.getByRole('searchbox',{name:'搜索笔记'});
  await search.fill('测试检索词');
  await page.waitForFunction(()=>document.querySelectorAll('[data-library-id]').length===1);
  assert.equal(await cards.first().getAttribute('data-library-id'),'item-310');
  await search.fill('');
  await page.waitForFunction(n=>document.querySelectorAll('[data-library-id]').length===n,count);
  // Passing rows should not mount and immediately discard complete control
  // sets. Count DOM changes rather than depending on a particular frame rate.
  await cards.nth(14).locator('..').locator('.qr-mark').waitFor();
  const movement=await list.evaluate(async ul=>{
    const frames=()=>new Promise(resolve=>requestAnimationFrame(resolve));
    const height=ul.scrollHeight;
    let inserted=0;
    const observer=new MutationObserver(changes=>{
      for(const change of changes)for(const node of change.addedNodes)
        if(node.nodeType===1&&node.matches('button.qr-mark'))inserted++;
    });
    observer.observe(ul,{subtree:true,childList:true});
    const step=Math.floor((height-innerHeight)/64);
    for(let n=1;n<=48;n++){
      window.scrollTo({top:step*n,behavior:'instant'});
      await frames();
    }
    observer.disconnect();
    const card=[...ul.querySelectorAll('[data-library-id]')].find(el=>{
      const box=el.getBoundingClientRect();
      return box.top>=0&&box.bottom<=innerHeight;
    });
    const cover=card?.querySelector('.qdir-picture');
    return {inserted,top:scrollY,id:card?.dataset.libraryId,painted:!!cover&&cover.offsetHeight>0&&
      (!!cover.querySelector('.qd-note-thumbnail')||getComputedStyle(cover,'::before').backgroundImage!=='none')};
  });
  assert.ok(movement.top>2000&&movement.id&&movement.painted,'cards keep their cover and position in motion');
  assert.ok(movement.inserted<count/4,'avoid mounting controls on every passing row: '+movement.inserted);
  await list.locator('[data-library-id="'+movement.id+'"]').locator('..').locator('.qr-mark').waitFor();
  for(const width of [1280,740,485]){
    await page.setViewportSize({width,height:760});
    await cards.first().scrollIntoViewIfNeeded();
    await page.waitForTimeout(180);
    const height=await list.evaluate(el=>el.scrollHeight);
    await last.scrollIntoViewIfNeeded();
    const lastRow=list.locator('li').last();
    await lastRow.locator('.qr-mark').waitFor();
    await page.waitForTimeout(180);
    assert.ok(Math.abs(await list.evaluate(el=>el.scrollHeight)-height)<2,'scroll range must stay stable at '+width);
    assert.ok(await controls.count()<count/3);
  }
  await page.setViewportSize({width:1280,height:760});
  const distant=cards.nth(190);
  await distant.evaluate(el=>el.focus({preventScroll:true}));
  await page.keyboard.press('Tab');
  await page.waitForFunction(()=>document.activeElement?.classList.contains('qr-mark'));
  await page.keyboard.press('Enter');
  await button('取消收藏「记录 190」').waitFor();
  await button('更换「记录 190」的封面').click();
  const dialog=page.getByRole('dialog');
  await dialog.waitFor();
  await cards.first().evaluate(el=>el.scrollIntoView());
  await page.waitForTimeout(200);
  assert.ok(await dialog.isVisible(),'an open picker must survive an offscreen row');
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  await button('收藏').click();
  assert.equal(await cards.count(),1);
  assert.equal(await cards.first().getAttribute('data-library-id'),'item-190');
  await button('全部').click();
  assert.equal(editors.length,0,'the notes start page, library and search do not need the editor bundle');
  await last.click();
  await page.getByRole('textbox',{name:'笔记正文'}).waitFor();
  assert.equal(editors.length,1,'opening the first note loads one editor');
  await page.getByRole('region',{name:'一起梳理与笔记'}).getByRole('button',{name:'帮你记',exact:true}).click();
  await page.waitForFunction(id=>document.activeElement?.getAttribute('data-library-id')===id,'item-'+(count-1));
  assert.ok(await last.evaluate(el=>el.getBoundingClientRect().top<innerHeight&&el.getBoundingClientRect().bottom>0));
  assert.deepEqual(errors,[]);
  console.log('idle suggestions, full search, keyboard, dialog and restored position passed',count);
} finally {
  await browser.close();
}
