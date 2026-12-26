import assert from 'node:assert/strict';
import {join} from 'node:path';

const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const browser=await chromium.launch({channel:'chrome',headless:true});
try {
  const page=await browser.newPage({viewport:{width:1440,height:940}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(8500);
  await page.goto(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173');
  const notes=page.getByRole('button',{name:'帮你记',exact:true});
  await notes.waitFor();
  const title='沿海小城的周末';
  const body=[
    '## 住宿与交通',
    '建议第一晚在车站附近休息，第二天沿海岸线慢慢走。把**行李寄存**和**取车时间**提前确认，给沿途拍照多留些时间。',
    '- **山间小屋**，离步道入口近，方便清晨出发。\n- **海岸旅舍**，傍晚可以在露台上看日落。\n- **旧港客栈**，离早市和车站都很近。',
    '## 第二天的安排',
    '1. **清晨**，从早市步行到灯塔。\n2. **午后**，去看老街上的手工作坊。\n3. **傍晚**，到码头等日落，再坐车回城。',
    '如果赶上下雨，换成室内展览。'
  ].join('\n\n');
  await page.evaluate(async ({title,body})=>{
    const {makeSelection}=await import('/src/data/knowledgeNotes.ts');
    const at=new Date().toISOString();
    const select=quote=>makeSelection(body,body.indexOf(quote),body.indexOf(quote)+quote.length);
    const expansions=[
      {id:'adopted',at,question:'有哪些落脚的地方？',answer:body,selection:select('山间小屋'),sourceIds:[]},
      {id:'inserted',at,question:'雨天呢？',answer:body.split('\n\n').at(-1),insertedIntoBodyAt:at,selection:select('到码头等日落'),sourceIds:[]},
      {id:'short',at,question:'行李可以放在哪里？',answer:'优先问住宿前台能否寄存，再考虑车站的自助柜。',selection:select('行李寄存'),sourceIds:[]}
    ];
    const note={id:'weekend',title,body,revision:2,createdAt:at,updatedAt:at,attachments:[],history:[],expansions,
      commentEdits:{'answer:adopted':select(body)},changes:[{field:'正文',offset:0,before:'随手写下的安排',after:body,at}]};
    localStorage.setItem('quandeck.personal-knowledge.v1',JSON.stringify({schema:1,decisions:[],notes:[note]}));
  },{title,body});
  const open=async()=>{
    await page.reload();
    await notes.click();
    await page.getByRole('button',{name:title,exact:true}).click();
    await page.getByRole('tab',{name:'批注与任务',exact:true}).click();
  };
  await open();
  const editor=page.getByRole('textbox',{name:'笔记正文'});
  const adopted=page.locator('.qn-comment-pin[data-comment-id="answer:adopted"]');
  const question=page.locator('.qn-comment-pin[data-comment-id="answer:short"]');
  await question.waitFor();
  await adopted.waitFor();
  const history=page.locator('[data-reading-pin^="edit-"]');
  await history.waitFor();
  assert.equal(await history.count(),1);
  assert.equal(await editor.locator('[data-reading-fragment]').count(),0);
  assert.equal(await editor.locator('.qnr-inline-answers').count(),0,'work results leave the editor clear');
  await page.locator('.qn-work').getByRole('button',{name:/查看全部 · 3/}).click();
  const preview=page.locator('.qn-work-row[data-comment-kind=question] .qn-work-open').filter({hasText:'行李可以放在哪里？'});
  await preview.press('Enter');
  assert.equal(await preview.getAttribute('aria-expanded'),'true');
  await preview.press('Enter');
  assert.equal(await preview.getAttribute('aria-expanded'),'false');
  const emphasis=editor.locator('ul > li strong').filter({hasText:'旧港客栈'});
  assert.equal(await emphasis.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
  assert.equal(await page.evaluate(()=>[...CSS.highlights].flatMap(([name,h])=>/^(qn-|qd-returned)/.test(name)?[...h].map(String):[]).some(text=>text.includes('旧港客栈'))),false);
  await adopted.click();
  await page.locator('.qn-work-result').getByText('已采纳',{exact:true}).waitFor();
  await question.press('Enter');
  await page.waitForFunction(()=>document.querySelector('[data-comment-id="answer:short"]')?.getAttribute('aria-expanded')==='true');
  await emphasis.click();
  assert.equal(await editor.evaluate(el=>document.activeElement===el),true);
  assert.equal(await question.getAttribute('aria-expanded'),'true','Clicking adopted prose must not reopen its source');
  if(process.env.QUANDECK_UI_OUTPUT)await page.screenshot({path:join(process.env.QUANDECK_UI_OUTPUT,'editor-margin.png')});

  const box=await editor.locator(':scope > p').last().boundingBox();
  const blank=async y=>{
    await page.mouse.click(box.x+64,y);
    const top=await editor.evaluate(el=>{
      if(document.activeElement!==el || !getSelection().isCollapsed)return -1;
      const range=getSelection().getRangeAt(0).cloneRange();
      if(!el.contains(range.startContainer))return -1;
      range.selectNodeContents(range.startContainer);
      const rect=range.getBoundingClientRect();
      return rect.top+rect.height/2;
    });
    assert.ok(Math.abs(y-top)<5,JSON.stringify({y,top}));
  };
  await blank(box.y+box.height+130);
  await blank(box.y+box.height+85);
  assert.equal(await editor.locator(':scope > [data-writing-line]').count(),1);
  const savedBody=()=>JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes[0].body;
  assert.equal(await page.evaluate(savedBody),body);
  await page.keyboard.insertText('补充留白测试');
  await question.focus();
  await editor.focus();
  assert.equal(await editor.evaluate(el=>el.style.getPropertyValue('--qd-writing-offset')),'');
  await page.getByRole('button',{name:'首页',exact:true}).click();
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('quandeck.personal-knowledge.v1')).notes[0].body.endsWith('补充留白测试'));
  const updated=await page.evaluate(savedBody);
  assert.ok(updated.endsWith('如果赶上下雨，换成室内展览。\n\n补充留白测试'),updated);
  assert.ok(!updated.includes('优先问住宿前台') && updated.includes('**山间小屋**'));
  await open();
  await editor.getByText('补充留白测试',{exact:true}).waitFor();
  assert.equal(await page.evaluate(savedBody),updated);
  assert.equal(await editor.locator(':scope > [data-writing-line]').count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS quiet adopted text, margin history and source links, click-to-write, serialization and reopen.');
} finally {
  await browser.close();
}
