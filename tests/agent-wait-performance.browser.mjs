import assert from 'node:assert/strict';

const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const origin=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const browser=await chromium.launch({headless:true,channel:'chrome'});
try {
  const page=await browser.newPage({viewport:{width:1340,height:840},reducedMotion:'no-preference'});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await page.routeWebSocket(/.*/,()=>{});
  const key='quandeck.personal-knowledge.v1';
  const body='排练前核对演讲稿。';
  await page.addInitScript(({key,body})=>{
    const at=new Date().toISOString();
    localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[{
      id:'wait',title:'整理演讲稿',body,revision:1,createdAt:at,updatedAt:at,attachments:[],history:[],expansions:[],
    }]}));
  },{key,body});
  await page.goto(origin);
  const button=name=>page.getByRole('button',{name,exact:true}).first();
  await button('帮你记').click();
  await button('整理演讲稿').click();
  await page.getByRole('textbox',{name:'笔记正文'}).waitFor();
  await page.evaluate(key=>{
    const jobs=new Map();
    window.calls=[];
    const hold=({requestId})=>new Promise((_,reject)=>{
      window.calls.push(requestId);
      jobs.set(requestId,reject);
    });
    window.quandeckDesktop={
      readKnowledge:async()=>localStorage.getItem(key),
      compareKnowledge:async(before,after)=>{
        if(localStorage.getItem(key)!==before)return false;
        localStorage.setItem(key,after);
        return true;
      },
      onNoteAnswerProgress:()=>()=>{},
      composeStudio:hold,askWorkspaceChat:hold,expandKnowledge:hold,
      stopAssistant:async requestId=>{
        window.stopped=requestId;
        jobs.get(requestId)?.(new Error('已停止'));
        return {requestId,stopped:jobs.delete(requestId)};
      },
    };
  },key);
  page.setDefaultTimeout(7000);
  const field=page.getByRole('textbox',{name:/继续梳理|向 Agent 提问/}).first();
  await field.fill('请给这句话加个更简洁的小标题。');
  await field.press('Enter');
  const active=page.locator('.qd-ai-status[data-active]:visible').first();
  await active.waitFor();
  await page.waitForFunction(()=>window.calls.length>0);
  const clock=page.locator('.qd-lattice-clock:visible').first();
  await clock.waitFor();
  const seconds=async()=>{
    const [minutes,seconds]=(await clock.innerText()).split(':').map(Number);
    return minutes*60+seconds;
  };
  const start=await seconds();
  await page.waitForTimeout(6800);
  assert.ok(await seconds()>=start+5,'elapsed display keeps advancing');
  const grid=active.locator('.qd-lattice');
  const dots=await grid.elementHandle();
  const expectOrbits=count=>page.waitForFunction(({dots,count})=>
    dots.getAnimations({subtree:true}).filter(a=>a.animationName==='qd-orbit'&&a.playState==='running').length===count,
    {dots,count},{timeout:2000});
  await expectOrbits(8);
  assert.ok(await grid.evaluate(el=>el.getAnimations({subtree:true})
    .every(a=>a.effect.getTiming().iterations===Infinity)),'long waits have no cycle limit');
  const frame=await grid.evaluate(el=>Array.from(el.children,dot=>getComputedStyle(dot).opacity));
  await page.waitForFunction(({dots,frame})=>
    Array.from(dots.children).some((dot,i)=>getComputedStyle(dot).opacity!==frame[i]),{dots,frame});
  assert.equal(await active.evaluate(el=>el.getAnimations({subtree:true})
    .filter(a=>a.playState==='running'&&a.animationName!=='qd-orbit').length),0,'label effects settle');
  assert.ok(await active.isVisible(),'the pending state remains after the intro');
  await grid.evaluate(el=>el.style.transform='translateY(-200vh)');
  await expectOrbits(0);
  await grid.evaluate(el=>el.style.removeProperty('transform'));
  await expectOrbits(8);
  await page.emulateMedia({reducedMotion:'reduce'});
  await expectOrbits(0);
  await page.evaluate(()=>document.documentElement.dataset.motion='reduced');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await expectOrbits(0);
  await page.evaluate(()=>delete document.documentElement.dataset.motion);
  await expectOrbits(8);
  await button('停止生成').click();
  await active.waitFor({state:'hidden'});
  assert.equal(await dots.evaluate(el=>el.getAnimations({subtree:true}).length),0);
  assert.deepEqual(await page.evaluate(()=>window.calls),[await page.evaluate(()=>window.stopped)]);
  assert.equal(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)).notes[0].body,key),body);
  assert.deepEqual(errors,[]);
  console.log('Agent wait passed · visible orbits, finite shimmer, reduced motion, elapsed time, cancellation and unchanged note');
} finally {
  await browser.close();
}
