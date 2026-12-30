import assert from 'node:assert/strict';
import {seedReplyThreads} from './note-reply-fixture.mjs';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4173';
assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
await withIsolatedPage({viewport:{width:1440,height:880},timezoneId:'Asia/Shanghai'},async page=>{
  await page.route('**/*',route=>new URL(route.request().url()).origin===url?route.continue():route.abort());
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(6800);
  await page.goto(url,{timeout:60000});
  const library=page.getByRole('button',{name:'帮你记',exact:true});
  await library.waitFor();
  const title='未读定位测试';
  await seedReplyThreads(page,title);
  const inbox=page.locator('.qr-reply-inbox');
  const more=page.locator('.qds-header').getByRole('button',{name:'更多',exact:true});
  const button=page.locator('.qr-note-options .qr-reply-trigger');
  async function tools(){
    await more.click();
    await button.waitFor();
  }
  async function openNote(){
    await page.reload();
    await library.click();
    await page.getByRole('button',{name:title,exact:true}).click();
    await more.waitFor();
    assert.equal(await page.locator('.qr-reading-page-head .qr-reply-trigger').count(),0);
  }
  const waitForCount=async count=>{
    await tools();
    await button.locator('span[data-new=true]').filter({hasText:new RegExp('^'+count+'$')}).waitFor();
    assert.match(await button.getAttribute('aria-label'),new RegExp(count+'条未读'));
  };
  async function screenshot(name){
    if(process.env.QUANDECK_UI_OUTPUT)await page.screenshot({path:process.env.QUANDECK_UI_OUTPUT+'/'+name+'.png'});
  }
  await openNote();
  await waitForCount(3);
  await screenshot('note-tools-with-replies');
  await button.click();
  await inbox.getByText('未读动态',{exact:true}).waitFor();
  assert.equal(await inbox.locator('li').count(),3);
  await screenshot('note-replies-inbox');
  await page.keyboard.press('Escape');
  await waitForCount(3);
  await button.click();
  await inbox.getByText('上一轮回复。',{exact:true}).click();
  await waitForCount(2);
  await page.keyboard.press('Escape');
  const reading=page.locator('.qr-reading-main');
  const result=page.getByRole('region',{name:'任务结果'});
  await result.locator('.qn-work-text').getByText('上一轮回复。',{exact:true}).waitFor();
  await result.getByRole('button',{name:'回到最新'}).waitFor();
  assert.equal(await result.getByRole('button',{name:'确认这次回复'}).count(),0);
  await page.waitForFunction(()=>document.querySelector('.qr-reading-main').scrollTop>0);
  assert.equal(await reading.locator('.qnr-record').count(),0);
  await screenshot('note-replies-located');
  await openNote();
  await waitForCount(2);
  await button.click();
  assert.equal(await inbox.locator('li').count(),2);
  await inbox.getByText(/第二次查询/).click();
  await waitForCount(1);
  await page.keyboard.press('Escape');
  await result.locator('.qn-work-text').filter({hasText:'甲城出发有直飞方案'}).waitFor();
  await page.evaluate(()=>{
    const key='quandeck.personal-knowledge.v1',data=JSON.parse(localStorage.getItem(key));
    data.notes[0].body='原文已被重新整理';
    data.notes[0].revision+=1;
    localStorage.setItem(key,JSON.stringify(data));
  });
  await openNote();
  await waitForCount(1);
  await button.click();
  await inbox.getByText(/原文位置已变化/).click();
  await result.locator('.qn-work-text').filter({hasText:'只查到返程'}).waitFor();
  assert.equal(await result.getByText('原文与反馈',{exact:true}).count(),0);
  const row=page.locator('.qn-work-row').filter({hasText:'只查到返程'});
  await row.getByRole('button',{name:'收起结果',exact:true}).click();
  await row.getByRole('button',{name:/更多操作/}).click();
  await row.getByText('原文已变',{exact:true}).waitFor();
  assert.equal(await row.getByRole('button',{name:/定位原文/}).count(),0);
  await tools();
  await button.locator('span[data-new=false]').waitFor();
  await openNote();
  await tools();
  await button.locator('span[data-new=false]').waitFor();
  await button.click();
  await inbox.getByRole('button',{name:/全部记录/}).click();
  await page.locator('.qr-message-list').waitFor();
  assert.equal(await page.locator('.qr-message-list .qnr-record').count(),3);
  assert.deepEqual(errors,[]);
  console.log('PASS per-note unread inbox, exact older turn, duplicate quotes, restart, detached reply and read persistence');
});
