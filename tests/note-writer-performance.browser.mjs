import assert from 'node:assert/strict';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const origin=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const browser=await chromium.launch({headless:true,channel:'chrome'});
try {
  const page=await browser.newPage({viewport:{width:1280,height:840}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
  await page.routeWebSocket(/.*/,()=>{});
  const key='quandeck.personal-knowledge.v1';
  await page.addInitScript(key=>{
    if(localStorage.getItem(key))return;
    const at=new Date().toISOString();
    const body=Array.from({length:480},(_,i)=>'展览记录 '+i+'。**开场准备**和*活动说明*。'+'核对灯光与座位。'.repeat(7)).join('\n\n');
    localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[{
      id:'writer',title:'运行手册',body,revision:1,createdAt:at,updatedAt:at,attachments:[],history:[],expansions:[],
    }]}));
  },key);
  await page.goto(origin);
  const nav=name=>page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name,exact:true});
  await nav('帮你记').click();
  await page.getByRole('button',{name:'运行手册',exact:true}).click();
  const editor=page.getByRole('textbox',{name:'笔记正文'});
  await editor.getByText('开场准备',{exact:true}).last().waitFor({state:'attached'});
  const comparisons=await editor.evaluate(async node=>{
    const {observeWriterBody,writerBody}=await import('/src/components/knowledge/NoteWriter.tsx');
    const copy=node.cloneNode(true);
    const cache=observeWriterBody(copy);
    let checked=0;
    function check(){
      const next=cache.read();
      if(next!==writerBody(copy))throw Error('Different Markdown at change '+checked);
      checked++;
    }
    try {
      check();
      const first=copy.querySelector('p');
      const middle=copy.querySelectorAll('p')[230];
      const strong=middle.querySelector('strong');
      strong.firstChild.appendData('**');
      check();
      strong.replaceWith(...strong.childNodes);
      check();
      const part=middle.firstChild.splitText(3);
      const mark=document.createElement('em');
      part.replaceWith(mark);mark.append(part);
      check();
      first.remove();
      await Promise.resolve();
      first.textContent='脱离文档后修改';
      copy.append(first);
      check();
      copy.insertBefore(first,middle);
      check();
      first.innerHTML='<input type="checkbox">已确认 <img data-note-image="pending-1" alt="图片">';
      check();
      first.firstChild.checked=true;
      check();
      first.lastChild.dataset.noteImage='uploaded-1';
      check();
      middle.innerHTML='<a href="https://example.org/a">链接</a>与<span data-note-result-tray>忽略</span>';
      check();
      middle.firstChild.href='https://example.org/b';
      check();
      middle.lastChild.removeAttribute('data-note-result-tray');
      check();
      const range=document.createRange();
      range.setStart(middle.firstChild.firstChild,0);
      range.setEnd(middle.nextElementSibling.firstChild,3);
      range.deleteContents();
      check();
      const pasted=document.createElement('div');
      pasted.innerHTML='<h2>标题</h2><p><b>强调</b><b>紧邻</b></p><ul><li>一</li></ul><p>\u200b</p>';
      copy.prepend(...pasted.childNodes);
      check();
      for(let i=0;i<72;i++){
        const target=copy.children[(i*37)%copy.childElementCount];
        target.append('修改 '+i);
        if(i%2===0)await Promise.resolve();
        check();
      }
      copy.innerHTML='<p>整篇替换</p>';
      check();
      return checked;
    } finally { cache.disconnect(); }
  });
  await editor.evaluate(el=>{
    el.focus();
    const last=el.lastElementChild;
    last.scrollIntoView({block:'center'});
    const range=document.createRange();
    range.selectNodeContents(last);
    range.collapse(false);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  });
  const edit='补充收场后的检查清单。';
  for(const text of edit)await page.keyboard.insertText(text);
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('最后检查');
  const shortcut=await page.evaluate(()=>navigator.platform.includes('Mac')?'Meta':'Control');
  await page.keyboard.press(shortcut+'+z');
  assert.ok(!(await editor.innerText()).includes('最后检查'));
  await page.keyboard.press(shortcut+'+Shift+z');
  assert.ok((await editor.innerText()).includes('最后检查'));
  const expected=await editor.evaluate(async node=>(await import('/src/components/knowledge/NoteWriter.tsx')).writerBody(node));
  assert.ok(expected.includes(edit));
  await nav('首页').click();
  await page.waitForFunction(({key,expected})=>JSON.parse(localStorage.getItem(key)).notes[0].body===expected,{key,expected});
  await page.reload();
  await nav('帮你记').click();
  if(!await editor.isVisible())await page.getByRole('button',{name:'运行手册',exact:true}).click();
  await editor.getByText('最后检查',{exact:false}).last().waitFor({state:'attached'});
  assert.ok((await editor.innerText()).includes(edit));
  assert.deepEqual(errors,[]);
  console.log('Writer passed ·',comparisons,'Markdown comparisons, 480 paragraphs, native undo/redo, save and reopen');
} finally {
  await browser.close();
}
