import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';

export async function verifyIdeaSend(page,origin) {
  const key='quandeck.personal-knowledge.v1';
  const editor='.qd-writer-content';
  const renderErrors=[];
  const onConsole=message=>{
    if(message.type()==='error'&&/flushSync|maximum update depth/i.test(message.text()))renderErrors.push(message.text());
  };
  page.on('console',onConsole);
  const noteTitle='想法发送回填测试';
  async function openNote() {
    await page.reload();
    await page.waitForSelector('[aria-label="帮你记"]');
    await page.click('[aria-label="帮你记"]');
    await page.waitForSelector('[aria-label="'+noteTitle+'"]');
    await page.click('[aria-label="'+noteTitle+'"]');
    await page.waitForSelector(editor+' .qnb-idea');
  }
  await page.goto(origin);
  await page.waitForSelector('[aria-label="帮你记"]');
  await page.evaluate(({key,noteTitle})=>{
    const at=new Date().toISOString();
    const other={id:'other',kind:'idea',fields:{text:'这条路线怎么走？'},steps:[]};
    const body='请看：**这条路线怎么走？**\n\n'+String.fromCharCode(96)+'quandeck-idea:'+JSON.stringify(other)+String.fromCharCode(96);
    const note={id:'idea-send',title:noteTitle,body,createdAt:at,updatedAt:at,revision:1,attachments:[],expansions:[],history:[]};
    localStorage.setItem(key,JSON.stringify({schema:1,decisions:[],notes:[note]}));
  },{key,noteTitle});
  await openNote();
  await page.evaluate(key=>{
    window.ideaRequests=[];
    window.quandeckDesktop={
      platform:'darwin', readKnowledge:async()=>localStorage.getItem(key),
      compareKnowledge:async(before,after)=>{
        if(window.failAnswerSave && JSON.parse(after).notes[0].expansions.length){
          window.failAnswerSave=false;
          throw new Error('模拟保存失败');
        }
        if(before!==localStorage.getItem(key)) return false;
        localStorage.setItem(key,after);
        return true;
      },
      onNoteAnswerProgress:receive=>{window.ideaProgress=stage=>receive({stage,requestId:window.ideaRequests.at(-1).requestId,noteId:'idea-send'});return ()=>{};},
      expandKnowledge:input=>new Promise((resolve,reject)=>{
        window.ideaRequests.push(input);
        window.failIdea=()=>reject(new Error('模拟连接断开'));
        window.returnIdea=answer=>resolve({answer,sourceIds:[]});
      })
    };
    const writer=document.querySelector('.qd-writer-content');
    writer.focus();
    const range=new Range();
    range.selectNodeContents(writer.querySelector('strong'));
    getSelection().removeAllRanges(); getSelection().addRange(range);
  },key);
  await page.waitForSelector('[aria-label="选段添加组件"]');
  await page.click('[aria-label="选段添加组件"]');
  await page.click(':popover-open .qnb-menu button:first-child');
  const source='[data-qd-block]:not([data-qd-block*="other"])';
  const other='[data-qd-block*="other"]';
  const send=source+' [aria-label="发送问题"]';
  await page.waitForSelector(send);
  assert.equal(await page.evaluate(source=>document.querySelector(source+' textarea').value,source),'这条路线怎么走？');
  await page.click(send);
  async function waitForProgress(part) {
    await page.waitForFunction(({source,part})=>document.querySelector(source+' .qnb-send-status')?.textContent.includes(part),{source,part});
  }
  await waitForProgress('正在发送');
  const sent=await page.evaluate(({source,other,send})=>{
    document.querySelector(send).click();
    return {count:window.ideaRequests.length,question:window.ideaRequests[0].question,idea:window.ideaRequests[0].selection.quote,
      disabled:document.querySelector(send).disabled, source:JSON.parse(document.querySelector(source).dataset.qdBlock).id,
      otherHasStatus:!!document.querySelector(other+' .qnb-send-status')};
  },{source,other,send});
  assert.equal(sent.count,1);
  assert.equal(sent.question,'这条路线怎么走？');
  assert.equal(sent.idea,sent.question);
  assert.ok(sent.disabled);
  assert.equal(sent.otherHasStatus,false);
  await page.evaluate(()=>window.ideaProgress('accepted'));
  await waitForProgress('等待回答');
  await page.evaluate(()=>window.ideaProgress('responding'));
  await waitForProgress('正在生成回答');
  await page.evaluate(()=>window.failIdea());
  await waitForProgress('模拟连接断开');
  await page.click(source+' [role="alert"] button');
  await page.waitForFunction(()=>window.ideaRequests.length===2);
  const answer='## 步行路线\n\n先走到**南出口**，然后沿人行道向东。';
  await page.evaluate(answer=>{window.failAnswerSave=true;window.returnIdea(answer);},answer);
  await waitForProgress('模拟保存失败');
  await page.click(source+' [role="alert"] button');
  await waitForProgress('回答已保存');
  const saved=await page.evaluate(key=>({requests:window.ideaRequests.length,note:JSON.parse(localStorage.getItem(key)).notes[0]}),key);
  assert.equal(saved.requests,2,'retrying storage must keep the returned answer without resending');
  assert.equal(saved.note.expansions.length,1);
  assert.equal(saved.note.expansions[0].answer,answer);
  assert.equal(saved.note.expansions[0].sourceIdeaId,sent.source);
  assert.ok(saved.note.body.includes(sent.source));
  await openNote();
  assert.equal(await page.locator(source+' .qnr-tray').count(),0);
  await page.locator(source).getByRole('button',{name:'想法',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('[data-work-current] .qn-work-text')?.textContent.includes('南出口'));
  page.off('console',onConsole);
  assert.deepEqual(renderErrors,[],'opening a saved idea answer must leave React free to finish rendering');
  return {descriptionOnly:true,progress:true,retryRequest:true,retryStorage:true,identicalIdeasIsolated:true,reopenAndExpand:true};
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
  const browser=await chromium.launch({headless:true,channel:'chrome'});
  try {
    console.log(await verifyIdeaSend(await browser.newPage(),process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173'));
  } finally {await browser.close();}
}
