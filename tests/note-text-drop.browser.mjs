import assert from 'node:assert/strict';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const api=await chromium.launch({channel:'chrome',headless:true});
try{
  const page=await api.newPage({viewport:{width:1560,height:950}});
  page.setDefaultTimeout(6000);
  const text='京都：首选车站。\n\n备选为公交。';
  const url=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
  await page.goto(url);
  await page.getByRole('button',{name:'帮你记',exact:true}).waitFor();
  await page.evaluate(body=>{
    const at=new Date().toISOString();
    localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,decisions:[],notes:[{id:'drag-check',title:'拖拽回填检验',body,
      createdAt:at,updatedAt:at,revision:1,attachments:[],history:[],expansions:[{id:'answer-drop',at,question:'怎么换乘',answer:'请走 **东口** 然后换乘。',sourceIds:[],selection:{offset:3,quote:'首选车站',before:'京都：',after:'。'}}]}]}));
  },text);
  await page.reload();await page.getByRole('button',{name:'帮你记',exact:true}).click();
  await page.getByRole('button',{name:'拖拽回填检验',exact:true}).click();
  await page.getByRole('tab',{name:'消息',exact:true}).click();await page.locator('.qr-reading-aside .qnr-record-head').first().click();
  const editor=page.getByRole('textbox',{name:'笔记正文'});
  const messageText=page.locator('.qr-reading-aside .qd-answer-content strong').filter({hasText:'东口'});
  let src=messageText;
  const para=editor.locator('p').filter({hasText:'京都：首选车站。'}).first();
  async function coordinate(node,offset){
    return node.evaluate((el,n)=>{
      const t=document.createTreeWalker(el,NodeFilter.SHOW_TEXT).nextNode(),r=document.createRange();
      r.setStart(t,n);r.collapse(true);const b=r.getBoundingClientRect();return{x:b.x+0.15,y:b.y+b.height/2};
    },offset);
  }
  async function select(node,first,last){
    const s=await coordinate(node,first),e=await coordinate(node,last);
    await page.mouse.move(s.x,s.y);await page.mouse.down();await page.mouse.move(e.x,e.y,{steps:8});await page.mouse.up();
  }
  async function start(){
    await src.scrollIntoViewIfNeeded();
    const s=await coordinate(src,0),e=await coordinate(src,2),x=(s.x+e.x)/2;
    // A previous drag can leave the native source selection active; start
    // the next gesture with a fresh selection, as a user would.
    // Keep the user's previous editor selection intact until the first drawer press.
    if(await page.evaluate(()=>!document.querySelector('.qd-writer-content')?.contains(getSelection().anchorNode)))
      await page.evaluate(()=>getSelection().removeAllRanges());
    await select(src,0,2);
    assert.equal(await page.evaluate(()=>getSelection().toString()),'东口');
    await page.mouse.move(x,s.y);await page.mouse.down();await page.mouse.move(x-12,s.y,{steps:4});
    await page.locator('.qn-drop-orb').waitFor();
  }
  async function dropAt(end){await page.mouse.move(end.x,end.y,{steps:16});await page.mouse.up();}
  async function body(expected){await page.waitForFunction(v=>JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes[0].body===v,expected);}
  async function selectedAt(prefix) {
    await page.waitForFunction(prefix=>{
      const editor=document.querySelector('.qd-writer-content'),s=getSelection();
      if(document.activeElement!==editor || !editor?.hasAttribute('data-drop-selection') || s.toString()!=='东口')return false;
      const lead=s.getRangeAt(0).cloneRange();
      lead.selectNodeContents(editor);lead.setEnd(s.anchorNode,s.anchorOffset);
      return lead.toString().endsWith(prefix);
    },prefix);
  }
  await page.evaluate(()=>{
    window.dropEffects=new Set();
    new MutationObserver(rows=>rows.forEach(r=>r.addedNodes.forEach(n=>{
      if(n instanceof HTMLElement && n.className.startsWith('qn-drop-'))window.dropEffects.add(n.className);
    }))).observe(document.body,{childList:true});
  });
  const insert=await coordinate(para,3);
  await start();await dropAt(insert);await body(text.replace('京都：','京都：**东口**'));
  await selectedAt('京都：');
  await page.getByRole('button',{name:'撤销',exact:true}).click();await body(text);
  await page.getByRole('button',{name:'重做插入'}).click();await body(text.replace('京都：','京都：**东口**'));
  await page.getByRole('button',{name:'撤销插入'}).click();await body(text);
  await page.getByRole('tab',{name:'批注',exact:true}).click();
  src=page.locator('.qn-comments-scroll .qd-answer-content strong').filter({hasText:'东口'});
  await src.waitFor();
  await select(para,3,7);
  const middle=await coordinate(para,5);
  await start();await dropAt(middle);await body(text.replace('首选车站','**东口**'));
  await selectedAt('京都：');
  await page.getByRole('button',{name:'撤销替换'}).click();await body(text);
  const left=await coordinate(para,3),right=await coordinate(para,7);
  await start();await page.mouse.move(left.x,left.y,{steps:14});
  await page.getByText('拖过要替换的原文',{exact:true}).waitFor();
  await dropAt(right);await body(text.replace('首选车站','**东口**'));
  await selectedAt('京都：');
  await page.waitForFunction(()=>!document.querySelector('.qn-drop-ripple,.qn-drop-rewrite'));
  await selectedAt('京都：');
  await editor.focus();await page.keyboard.press('Control+z');await body(text);
  await start();await page.mouse.move(insert.x,insert.y);await page.keyboard.press('Escape');await page.mouse.up();await body(text);
  assert.equal(await page.locator('.qn-drop-orb').count(),0);
  const effects=await page.evaluate(()=>[...window.dropEffects]);
  for(const effect of ['fold','orb','letter','landing','ripple','rewrite'])assert.ok(effects.includes('qn-drop-'+effect),JSON.stringify(effects));
  await page.emulateMedia({reducedMotion:'reduce'});
  await start();await dropAt(insert);await body(text.replace('京都：','京都：**东口**'));
  await page.reload();await body(text.replace('京都：','京都：**东口**'));
  src=messageText;
  await page.setViewportSize({width:720,height:950});
  await page.getByRole('button',{name:'帮你记',exact:true}).click();
  await page.getByRole('button',{name:'拖拽回填检验',exact:true}).click();
  await page.locator('.qr-reading-toggle').click();
  await page.getByRole('tab',{name:'消息',exact:true}).click();
  await page.locator('.qr-reading-aside .qnr-record-head').first().click();
  await start();
  const narrow=await coordinate(editor.locator('p').filter({hasText:'备选为公交。'}),2);
  await dropAt(narrow);
  await body('京都：**东口**首选车站。\n\n备选**东口**为公交。');
  await page.waitForFunction(()=>!document.querySelector('.qr-reading-main').inert);
  await selectedAt('备选');
  await page.setViewportSize({width:390,height:800});
  const context=page.getByRole('complementary',{name:'笔记地图与批注'});
  await context.getByRole('tab',{name:'批注'}).click();
  await context.locator('.qn-comment-card').waitFor();
  const bounds=await page.evaluate(()=>{
    const main=document.querySelector('.qr-reading-main').getBoundingClientRect();
    const right=document.querySelector('.qr-note-context').getBoundingClientRect();
    return {width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth,mainBottom:main.bottom,contextTop:right.top,
      mainHeight:main.height,contextHeight:right.height};
  });
  assert.ok(bounds.scroll<=bounds.width+1 && bounds.contextTop-bounds.mainBottom>=12 && bounds.contextTop-bounds.mainBottom<=20 && bounds.mainHeight>120 && bounds.contextHeight>120,JSON.stringify(bounds));
  console.log('PASS dragging from the contextual comment panel, scrolling editor alongside details and stacked phone layout');
  console.log('PASS yellow light drag, insertion, preselected and dwell-sweep replacement, lasting native selection after the ripple and in the narrow layout, undo, Escape, reduced motion and persisted reload.');
}finally{await api.close();}
