import assert from 'node:assert/strict';
import {withBrowser} from './fixtures/isolated-chromium.mjs';
await withBrowser(async newPage=>{
  const page = await newPage({viewport:{width:1120,height:760}});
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
  await page.getByRole('button',{name,exact:true}).click();
  await line.waitFor();
  await page.waitForFunction(()=>getSelection()?.toString()==='临时记录'&&document.activeElement?.isContentEditable);
  const after=await position();
  assert(Math.abs(after.top-before.top)<8,JSON.stringify({before,after}));
  assert.deepEqual({...after,top:0},{...before,top:0});
  await page.keyboard.insertText('继续编辑');
  assert((await line.innerText()).includes('继续编辑'));
  await page.getByRole('main').getByRole('button',{name:'返回笔记库 · 帮你记',exact:true}).click();
  await page.locator('.qr-library-page').waitFor();
  await nav('首页').click();await nav('帮你记').click();
  await page.locator('.qr-library-page').waitFor();
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes
    .find(n=>n.id==='editor-regression')?.body.includes('继续编辑'));
  // Select on mount, before the editor's queued restoration frame.
  await page.evaluate(()=>{
    const watch=new MutationObserver(()=>{
      const el=document.querySelector('.qd-writer-content');
      const text=el?.querySelector('p')?.firstChild;
      if(!text || !el.getClientRects().length)return;
      watch.disconnect();
      el.focus({preventScroll:true});
      getSelection().setBaseAndExtent(text,0,text,3);
      window.immediateSelection=getSelection().toString();
    });
    watch.observe(document.body,{childList:true,subtree:true});
  });
  await page.getByRole('button',{name,exact:true}).click();
  await page.waitForFunction(()=>!!window.immediateSelection);
  const selection=await page.evaluate(async()=>{
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    return [window.immediateSelection,getSelection().toString()];
  });
  assert.equal(selection[1],selection[0],'an immediate selection supersedes the saved caret');
  // Leave a nontrivial scroll offset and selection to detect stale restoration.
  await line.scrollIntoViewIfNeeded();
  await line.evaluate(p=>{
    p.closest('[contenteditable=true]').focus({preventScroll:true});
    getSelection().setBaseAndExtent(p.firstChild,6,p.firstChild,2);
  });
  const moved=await position();
  assert.equal(moved.text,'继续编辑');
  assert.ok(moved.top < 760);
  await page.getByRole('main').getByRole('button',{name:'返回笔记库 · 帮你记',exact:true}).click();
  await page.locator('.qr-library-page').waitFor();
  // Simulate another writer. Even identical text in a second note belongs to
  // its own editor, and a newer body in the first note has its own positions.
  await page.evaluate(async()=>{
    const {mutateKnowledge}=await import('/src/data/knowledgeStore.ts');
    await mutateKnowledge(library=>{
      const note=library.notes.find(n=>n.id==='editor-regression');
      library.notes.push({...note,id:'second-note',title:'同文另一篇'});
      note.revision++;
      note.body=note.body.replace('继续编辑','另一窗口已修改');
      note.updatedAt=new Date().toISOString();
    });
  });
  const reopenAtStart=async title=>{
    await page.getByRole('button',{name:title,exact:true}).click();
    await line.waitFor();
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.ok((await position()).top>760,'a stale selection must not jump to the old paragraph');
    assert.equal(await page.evaluate(()=>getSelection()?.toString()),'');
  };
  await reopenAtStart(name);
  assert.match(await line.innerText(),/另一窗口已修改/);
  await line.scrollIntoViewIfNeeded();
  await line.evaluate(p=>{
    p.closest('[contenteditable=true]').focus({preventScroll:true});
    getSelection().setBaseAndExtent(p.firstChild,6,p.firstChild,2);
  });
  await page.getByRole('main').getByRole('button',{name:'返回笔记库 · 帮你记',exact:true}).click();
  await reopenAtStart('同文另一篇');
  assert.match(await line.innerText(),/继续编辑/);
  assert.deepEqual(errors,[]);
  console.log('Note editor verified: stable updated heading + todo, selection toggle, unchanged source, restored note, unsaved body, scroll, backward selection, continued typing, explicit return to library.');
});
