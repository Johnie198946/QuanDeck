import assert from 'node:assert/strict';
const {chromium} = await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({channel:'chrome',headless:true});
try {
  const page = await browser.newPage({viewport:{width:1120,height:760}});
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on('pageerror',e => errors.push(e.message));
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4378');
  const name = '行程准备测试';
  const text = ['## 项目背景','第一版材料已整理。',...Array.from({length:70},(_,i)=>'第 '+i+' 段，记录行程细节。')].join('\n\n');
  await page.evaluate(async ({name,text}) => {
    const {mutateKnowledge} = await import('/src/data/knowledgeStore.ts');
    const at = new Date().toISOString();
    await mutateKnowledge(lib => lib.notes.push({id:'editor-regression',title:name,body:text,revision:2,createdAt:at,updatedAt:at,attachments:[],expansions:[],history:[],
      changes:[{field:'正文',before:'旧行程',after:'项目背景',offset:3,at}]}));
  },{name,text});
  const nav = name => page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name,exact:true});
  const editor = page.getByRole('textbox',{name:'笔记正文'});
  await nav('帮你记').click();
  await page.locator('.qr-library-page').getByRole('button',{name,exact:true}).click();
  await page.locator('[data-reading-pin="edit-0"]').waitFor();
  assert.equal(await editor.locator('h2 [data-reading-emphasis]').count(),0,'History stays outside the editable heading');
  await editor.focus();
  await page.keyboard.press('ControlOrMeta+a');
  await page.getByRole('button',{name:/^to do · 设为待办/}).click();
  await page.getByRole('checkbox',{name:/完成待办.*项目背景/}).waitFor();
  const stable = await editor.evaluate(async el => {
    const heading = el.querySelector('h2');
    let writes=0;
    const observer=new MutationObserver(records=>{writes+=records.length;});
    await new Promise(resolve=>setTimeout(resolve,350));
    observer.observe(heading,{subtree:true,childList:true});
    const x = el.parentElement.querySelector('.qd-note-line-check').getBoundingClientRect().x;
    await new Promise(resolve=>setTimeout(resolve,500));
    observer.disconnect();
    return {writes,dx:el.parentElement.querySelector('.qd-note-line-check').getBoundingClientRect().x-x,markers:heading.querySelectorAll('[data-todo-indent]').length};
  });
  assert.deepEqual(stable,{writes:0,dx:0,markers:1});
  await editor.locator('h2').evaluate(h=>{
    const s=getSelection();const r=document.createRange();r.selectNodeContents(h);s.removeAllRanges();s.addRange(r);
  });
  await page.getByRole('button',{name:/^取消待办 · 第/}).click();
  await page.getByRole('checkbox',{name:/完成待办.*项目背景/}).waitFor({state:'detached'});
  assert.equal(await editor.locator('h2').textContent(),'项目背景');

  const line = editor.locator('p').nth(53);
  await line.scrollIntoViewIfNeeded();
  await line.evaluate(p=>{p.closest('[contenteditable=true]').focus({preventScroll:true});getSelection().collapse(p.firstChild,2);});
  await page.keyboard.insertText('临时记录');
  await line.evaluate(p=>{const t=p.firstChild;getSelection().setBaseAndExtent(t,6,t,2);});
  const position = () => line.evaluate(p=>({text:getSelection().toString(),top:p.getBoundingClientRect().top,scroll:window.scrollY,
    offset:getSelection().focusOffset,focus:p.closest('[contenteditable=true]')===document.activeElement}));
  const before = await position();
  assert.equal(before.text,'临时记录');
  await nav('首页').click();
  // Simulate the editor rebuilding a paragraph while the note Activity is hidden.
  await page.locator('.qd-writer-content p').nth(53).evaluate(p=>p.replaceWith(p.cloneNode(true)));
  await nav('帮你记').click();
  await line.waitFor();
  await page.waitForTimeout(150);
  const after=await position();
  assert(Math.abs(after.top-before.top)<8,JSON.stringify({before,after}));
  assert.deepEqual({...after,top:0},{...before,top:0});
  await page.keyboard.insertText('继续编辑');
  assert((await line.innerText()).includes('继续编辑'));
  await page.getByRole('button',{name:'返回笔记库'}).click();
  await page.locator('.qr-library-page').waitFor();
  await nav('首页').click();await nav('帮你记').click();
  await page.locator('.qr-library-page').waitFor();
  assert.deepEqual(errors,[]);
  console.log('Note editor verified: stable updated heading + todo, selection toggle, unchanged source, restored note, unsaved body, scroll, backward selection, continued typing, explicit return to library.');
} finally {await browser.close();}
