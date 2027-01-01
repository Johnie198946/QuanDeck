// Fresh local data only. A normal locator.click() would wait for the receipt
// to disappear, making a blocked send button look as though it worked.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {openWorkspace} from './fixtures/workspace-ready.mjs';
import {conversation} from './fixtures/existing-conversation.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const out=process.env.QUANDECK_UI_OUTPUT||'output/chat-notices';
await mkdir(out,{recursive:true});
const options={locale:'zh-CN',reducedMotion:'reduce',viewport:{width:1440,height:900}};
const longDraft='分开核对场地与设备的价格，注明单位、来源和使用时间。'.repeat(16);
const button=(root,name)=>root.getByRole('button',{name,exact:typeof name==='string'});

async function fresh(test) {
  await withIsolatedPage(options,async page=>{
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',event=>{if(event.type()==='error'&&event.text().includes('same key'))errors.push(event.text())});
    page.setDefaultTimeout(15000);
    await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    await openWorkspace(page,origin);
    try {
      await test(page);
      assert.deepEqual(errors,[]);
    } catch (error) {
      await page.screenshot({path:join(out,'failed.png')});
      throw error;
    }
  });
}

async function notify(page,count=1) {
  await page.evaluate(n=>{
    for (let i=1;i<=n;i++) window.dispatchEvent(new CustomEvent('quandeck:storage-error',{
      detail:'检查提示 '+i+' · 请核对材料和报价清单，保留当前草稿。'
    }));
  },count);
  await page.locator('.qd-toast').filter({hasText:'检查提示 '+count}).last().waitFor();
}

async function assertClear(page,field,label) {
  const result=await field.evaluate(async input=>{
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const editor=input.closest('[data-slot="prompt-box"]');
    const send=editor.querySelector('[data-slot="prompt-box-button"]');
    const stack=document.querySelector('.qd-toasts');
    const nav=document.querySelector('.qr-library-rail')?.getBoundingClientRect();
    const r=send.getBoundingClientRect(), b=editor.getBoundingClientRect(), t=stack.getBoundingClientRect();
    const x=r.x+r.width/2,y=r.y+r.height/2;
    return {
      x,y,hit:send.contains(document.elementFromPoint(x,y)),
      showing:stack.childElementCount>0&&t.width>0&&t.height>0,
      clear:t.right<=b.left||t.left>=b.right||t.bottom<=b.top||t.top>=b.bottom,
      inView:t.left>=0&&t.top>=0&&t.right<=innerWidth+1&&t.bottom<=(nav?.top>innerHeight/2?nav.top:innerHeight)+1,
      scrollable:stack.hasAttribute('data-scrollable'),
      latestVisible:stack.lastElementChild?.getBoundingClientRect().top>=t.top-1,
      left:t.left,top:t.top,bottom:t.bottom,inputTop:b.top
    };
  });
  const details=label+' '+JSON.stringify(result);
  assert(result.showing&&result.hit&&result.clear&&result.inView&&result.latestVisible,details);
  await page.screenshot({path:join(out,label+'.png'),animations:'disabled'});
  return result;
}

await fresh(async page=>{
  await button(page,'新建').click();
  await button(page.getByRole('dialog',{name:'新建',exact:true}),'新建项目').click();
  const setup=page.getByRole('main',{name:'新建项目'});
  await setup.getByRole('textbox',{name:'项目名称',exact:true}).fill('投影设备清单');
  await button(setup,'创建项目').click();
  await setup.waitFor({state:'hidden'});
  await openWorkspace(page);
  await button(page,'帮你管').click();
  await button(page,'打开项目：投影设备清单').click();
  const space=page.locator('main.qspace:visible');
  const chat=space.getByRole('region',{name:'项目对话消息'});
  const input=chat.getByRole('textbox',{name:'项目消息'});
  await button(space.getByRole('navigation',{name:'项目空间页面'}),'任务').click();
  await button(space,'新建任务').click();
  const wizard=page.getByRole('dialog',{name:'新建任务'});
  await wizard.getByLabel('任务名称').fill('核对租赁报价和服务费');
  await page.setViewportSize({width:768,height:600});
  await button(wizard,/^(创建任务|仅创建)$/).click();
  const created=page.locator('.qd-toast').filter({hasText:'任务已创建'});
  await created.waitFor();
  await button(page.locator('dialog.qps-task-drawer:visible'),'问这项任务').click();
  await input.fill('这项任务的目标是什么？');
  const target=await assertClear(page,input,'01-immediate');
  assert(await created.isVisible(),'must still show the real task receipt at pointer down');
  await page.mouse.click(target.x,target.y);
  await button(chat,/^查看依据/).first().waitFor();
  assert.equal(await chat.locator('[data-turn-id]').count(),1);
  assert.equal(await input.inputValue(),'');
  await input.fill(longDraft);
  await notify(page);
  await assertClear(page,input,'02-growing');
  await page.setViewportSize({width:1440,height:900});
  const wide=await assertClear(page,input,'03-split');
  assert.equal(Math.round(wide.bottom),884,'preserve the wide corner position');
  await page.setViewportSize({width:320,height:568});
  await notify(page,3);
  await assertClear(page,input,'04-stacked');
  await button(page.locator('.qd-toast').last(),'关闭提示').press('Enter');
  await page.locator('.qd-toast').filter({hasText:'检查提示 3'}).waitFor({state:'detached'});
  assert.equal(await input.inputValue(),longDraft);
  await input.fill('这项任务用了哪些资料？');
  await input.press('Enter');
  await chat.locator('[data-turn-id]').nth(1).waitFor();
  assert.equal(await chat.locator('[data-turn-id]').count(),2);
  console.log('PASS real receipt and immediate pointer send, narrow, split, growing draft, dismiss and keyboard');
});

await fresh(async page=>{
  const nav=page.getByRole('navigation',{name:'主导航',exact:true});
  const home=page.locator('.qds-start.compact textarea:visible').first();
  await page.setViewportSize({width:390,height:630});
  await home.fill('核对原文');
  await notify(page,3);
  // Inspect the first frame after a paste, before a delayed second frame
  // could repair the layout. Reduced motion makes the resize instantaneous.
  await home.fill(longDraft);
  const firstFrameClear=await home.evaluate(async input=>{
    await new Promise(requestAnimationFrame);
    const editor=input.closest('[data-slot="prompt-box"]').getBoundingClientRect();
    const stack=document.querySelector('.qd-toasts').getBoundingClientRect();
    return stack.height>0 && (stack.top>=editor.bottom || stack.bottom<=editor.top);
  });
  assert(firstFrameClear,'a growing draft must not spend a frame under the notifications');
  await assertClear(page,home,'05-home');
  await home.fill('');
  await button(nav,'帮你记').click();
  const capture=page.locator('.qds-start:not(.compact) textarea:visible').first();
  await page.setViewportSize({width:320,height:568});
  await capture.fill(longDraft);
  await notify(page,3);
  await notify(page);
  await notify(page);
  const messages=page.locator('.qd-toast:not([aria-hidden=true])').filter({hasText:'检查提示'});
  assert.equal(await messages.filter({hasText:'检查提示 1'}).count(),1);
  assert.equal(await messages.filter({hasText:'检查提示 2'}).count(),1,'a repeat must not evict a different receipt');
  assert.equal(await messages.filter({hasText:'检查提示 3'}).count(),1);
  const library=await assertClear(page,capture,'06-library');
  if(library.scrollable){
    const stack=page.locator('.qd-toasts');
    await stack.evaluate(el=>el.scrollTop=0);
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    assert.equal(await stack.evaluate(el=>el.scrollTop),0,'earlier receipts remain readable');
  }
  await capture.fill('');
  await page.setViewportSize(options.viewport);
  await button(nav,'首页').click();
  const {field,open}=conversation(page);
  await open(true);
  await field.fill(longDraft);
  await page.setViewportSize({width:930,height:720});
  await notify(page,3);
  await assertClear(page,field,'07-note');
  await page.setViewportSize({width:680,height:560});
  await button(page,'展开批注与对话').click();
  await field.waitFor();
  await notify(page,3);
  await assertClear(page,field,'08-note-compact');
  assert.equal(await field.inputValue(),longDraft);
  await page.locator('.qd-toast').first().waitFor({state:'detached',timeout:6500});
  assert.equal(await page.locator('.qd-toast').count(),0);
  console.log('PASS home capture, note library, conversation, compact sidebar and grouped notices');
});
