import assert from 'node:assert/strict';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {seedManagePrototype} from './fixtures/manage-prototype.mjs';
import {conversation} from './fixtures/existing-conversation.mjs';

const origin=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
const key='quandeck.personal-knowledge.v1';
assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/);
await withIsolatedPage({viewport:{width:1440,height:900},locale:'zh-CN'},async page=>{
  const errors=[];
  page.setDefaultTimeout(9500);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  const button=name=>page.getByRole('button',{name,exact:true});
  const rail=button('打开对话');
  const temporary=page.locator('aside.qd-product-navigation').getByRole('button',{name:'临时问问',exact:true});
  const ask=page.getByRole('dialog',{name:'临时问问',exact:true});
  const start=page.getByRole('textbox',{name:'写下想法',exact:true});
  const read=()=>page.evaluate(k=>JSON.parse(localStorage.getItem(k))?.notes??[],key);
  const focused=async node=>{
    await node.waitFor();
    await page.waitForFunction(el=>document.activeElement===el,await node.elementHandle(),{timeout:3500});
  };
  const navigate=async name=>{
    await button('展开导航').click();
    await page.locator('.qr-desk-drawer').getByRole('button',{name,exact:true}).click();
  };
  try{
    await seedManagePrototype(page,origin);
    // The seed fixture reloads the page. Wait for the lazy workbench entry
    // before applying the normal interaction timeout to its composer.
    const nav=page.getByRole('navigation',{name:'主导航',exact:true});
    await nav.waitFor({timeout:60000});
    await start.waitFor();
    await rail.click();await focused(start);
    await start.fill('未发送的首页输入');
    await page.keyboard.press('Control+j');await focused(start);
    assert.equal(await start.inputValue(),'未发送的首页输入');
    assert.equal((await read()).length,0);
    for(const name of ['帮你找','帮你盯','帮你想','帮你管']){
      await navigate(name);
      await start.waitFor({state:'hidden'});
      await temporary.click();await focused(ask.getByLabel('临时提问',{exact:true}));
      assert.equal(await ask.getByRole('checkbox').count(),0);
      await page.keyboard.press('Escape');await ask.waitFor({state:'hidden'});
      await rail.click();await focused(start);
      assert.equal(await start.inputValue(),'');
      assert.equal((await read()).length,0);
    }
    await nav.getByRole('button',{name:'首页'}).click();
    assert.equal(await start.inputValue(),'未发送的首页输入');

    const {open,field}=conversation(page);
    await open(true);
    await field.fill('不自动发送的笔记草稿');
    const before=await read();
    await page.keyboard.press('Meta+Shift+j');await focused(ask.getByLabel('临时提问',{exact:true}));
    assert.equal(await ask.getByRole('checkbox',{name:/参考笔记正文/}).isChecked(),false);
    assert.equal(await ask.getByLabel('临时提问',{exact:true}).inputValue(),'');
    await page.keyboard.press('Escape');await ask.waitFor({state:'hidden'});
    assert.equal(await field.inputValue(),'不自动发送的笔记草稿');
    await button('收起侧栏').first().click();
    await rail.click();await focused(field);
    assert.equal(await field.inputValue(),'不自动发送的笔记草稿');
    await page.getByRole('tab',{name:/^批注/}).first().click();
    await page.keyboard.press('Meta+j');await focused(field);
    assert.equal(await field.inputValue(),'不自动发送的笔记草稿');
    assert.deepEqual((await read())[0].studio.turns,before[0].studio.turns);

    await nav.getByRole('button',{name:'帮你管'}).click();
    await button('打开项目：TokenOps 海外演讲 PPT').click();
    const scope=page.locator('main.qspace:visible');
    const chat=scope.getByRole('textbox',{name:'项目消息'});
    await scope.waitFor();await rail.click();await focused(chat);
    assert.equal(await chat.inputValue(),'');
    await chat.fill('保留在这个项目');
    await scope.getByRole('button',{name:'收起对话',exact:true}).click();
    await rail.click();await focused(chat);
    assert.equal(await chat.inputValue(),'保留在这个项目');
    const retained = await page.evaluate(async () =>
      (await import('/tests/conversation-access.fixture.tsx')).checkRegistration());
    assert.equal(retained,true,'reconnecting an entry between frames must preserve the focus request');
    assert.deepEqual(errors,[]);
    console.log('PASS shell entry, home drafts, 4 non-chat pages, collapsed sidebar, annotations, project continuity, no implicit submit');
  }catch(e){console.error((await page.locator('body').innerText()).slice(0,460));throw e}
});
