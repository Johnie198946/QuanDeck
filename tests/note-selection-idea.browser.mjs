import assert from 'node:assert/strict';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const origin=process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const browser=await chromium.launch({headless:true,channel:'chrome'});
try {
  const page=await browser.newPage({viewport:{width:1366,height:920}});
  const key='quandeck.personal-knowledge.v1';
  const body='重复词。左侧**重点重复词保留**右侧。\n\n第二段开头。';
  await page.addInitScript(({key,body})=>{
    if (localStorage.getItem(key)) return;
    const at=new Date().toISOString();
    localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[
      {id:'idea-regression',title:'选词撤销测试',body,createdAt:at,updatedAt:at,revision:1,attachments:[],expansions:[],history:[]}
    ]}));
  },{key,body});
  const editor=page.getByRole('textbox',{name:'笔记正文'});
  const description=editor.getByRole('textbox',{name:'想法内容'});
  async function openNote() {
    await page.goto(origin);
    await page.getByRole('button',{name:'帮你记',exact:true}).click();
    await page.getByRole('button',{name:'选词撤销测试',exact:true}).click();
    await editor.waitFor();
  }
  await openNote();
  await editor.evaluate(node=>{
    node.focus();
    const text=node.querySelector('strong').firstChild, range=document.createRange();
    range.setStart(text,2); range.setEnd(text,5);
    getSelection().removeAllRanges(); getSelection().addRange(range);
  });
  await page.getByRole('button',{name:'选段添加组件'}).click();
  await page.locator(':popover-open').getByRole('button',{name:'想法',exact:true}).click();
  await description.waitFor();
  assert.equal(await description.inputValue(),'重复词');
  const after=await editor.evaluate(node=>{
    const copy=node.cloneNode(true);
    copy.querySelector('[data-qd-block]').replaceWith('[组件]');
    return copy.querySelector('p').textContent;
  });
  assert.equal(after,'重复词。左侧重点[组件]保留右侧。');
  const modifier=process.platform==='darwin'?'Meta':'Control';
  await page.keyboard.press(modifier+'+z');
  await description.waitFor({state:'detached'});
  assert.equal(await editor.locator('strong').textContent(),'重点重复词保留');
  await page.keyboard.press(modifier+'+Shift+z');
  await description.waitFor();
  // Leaving the editor flushes the draft independently of the 30-second idle autosave.
  await page.getByRole('button',{name:'首页',exact:true}).click();
  await page.waitForFunction(key=>JSON.parse(localStorage.getItem(key)).notes
    .find(note=>note.id==='idea-regression')?.body.includes('quandeck-idea:'),key);
  await openNote();
  await description.waitFor();
  assert.equal(await description.inputValue(),'重复词');
  assert.equal(await editor.locator('strong > [data-qd-block]').count(),1);
} finally {
  await browser.close();
}
