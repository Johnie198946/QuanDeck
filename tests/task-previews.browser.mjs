import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {examples,installPreviewFiles,setupPreviewNote} from './fixtures/task-previews.mjs';

const out=process.env.QUANDECK_UI_OUTPUT||'output/task-previews';
await mkdir(out,{recursive:true});
const options={viewport:{width:1340,height:890},locale:'zh-CN',serviceWorkers:'block',reducedMotion:'no-preference'};
const kinds=['seats','checks','route','edits','gallery','chart','compare','sources'];
const middle=async locator=>{
  const b=await locator.boundingBox();
  return [b.x+b.width/2,b.y+b.height/2];
};
await withIsolatedPage(options,async page=>{
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const jobs=examples.map(([title,reply],i)=>({title,rows:i===6?[{reply:examples[1][1]},{reply}]:[{reply}]}));
  const {trigger,menu,reader,choice,button,read,draft}=await setupPreviewNote(page,jobs);
  await installPreviewFiles(page);
  const preview=menu.getByRole('article');
  const current=kind=>preview.locator('.qtf[data-kind='+kind+']');
  const shot=async (root,label)=>root.screenshot({path:join(out,label+'.png'),animations:'disabled'});
  const close=async()=>{
    await page.keyboard.press('Escape');await reader.waitFor({state:'detached'});
    await page.waitForFunction(()=>document.activeElement?.classList.contains('qd-task-trigger'));
  };
  try{
    const original=await read();
    await draft.fill('只保留在输入框里的文字');
    await trigger.click();
    await current('seats').waitFor();
    const height=await menu.evaluate(n=>n.offsetHeight);
    for(const [i,kind] of kinds.entries()){
      await choice(i).hover();
      await current(kind).waitFor();
      if(kind==='gallery')await current(kind).locator('img').nth(2).waitFor();
      assert.ok(Math.abs((await menu.evaluate(n=>n.offsetHeight))-height)<3,'stable menu height '+kind);
      assert.ok(await menu.evaluate(n=>n.scrollWidth<=n.clientWidth+1&&n.scrollHeight<=n.clientHeight+1),'fits '+kind);
      await shot(menu,'menu-'+kind);
    }
    assert.deepEqual((await read()).readReceiptIds,original.readReceiptIds);
    assert.deepEqual(await page.evaluate(()=>window.fileReads.map(r=>r.id)),['run-4','run-4','run-4']);
    await page.keyboard.press('Escape');
    await menu.waitFor({state:'detached'});
    // A continuous stroke previews each entry. Exiting the menu cancels it.
    const [x,y]=await middle(trigger);
    const stroke=async()=>{
      await page.mouse.move(x,y);await page.mouse.down();
      await page.mouse.move(x,y+35,{steps:4});await menu.waitFor();
      await page.mouse.move(...await middle(choice(2)),{steps:8});
      await current('route').waitFor();
    };
    await stroke();await page.mouse.move(10,560);await page.mouse.up();
    await menu.waitFor({state:'detached'});
    assert.equal(await reader.count(),0);
    assert.deepEqual((await read()).readReceiptIds,original.readReceiptIds);
    await stroke();await page.keyboard.press('Escape');await page.mouse.up();
    await menu.waitFor({state:'detached'});assert.equal(await reader.count(),0);
    await stroke();
    const list=menu.locator('.qd-task-choices'),bounds=await list.boundingBox();
    await page.mouse.move(bounds.x+bounds.width/2,bounds.y+bounds.height-9,{steps:5});
    await page.waitForFunction(()=>{
      const list=document.querySelector('.qd-task-choices');
      return list.scrollTop>0&&list.scrollTop+list.clientHeight>=list.scrollHeight-1;
    });
    await preview.getByText(examples.at(-1)[1]).waitFor();
    await page.mouse.move(bounds.x+bounds.width/2,bounds.y+8,{steps:5});
    await page.waitForFunction(()=>document.querySelector('.qd-task-choices').scrollTop===0);
    await current('seats').waitFor();
    await page.mouse.move(10,530);await page.mouse.up();
    await menu.waitFor({state:'detached'});
    assert.deepEqual((await read()).readReceiptIds,original.readReceiptIds);
    await stroke();await page.mouse.up();
    await reader.locator('.qtf[data-kind=route]').waitFor();
    assert.equal(await menu.count(),0);
    await button(/展廊/,reader).click();
    await reader.locator('.qtf-stop').filter({hasText:'10:50'}).waitFor();
    await shot(reader,'reader-route');
    await close();
    assert.equal((await read()).readReceiptIds?.length,1);
    console.log('PASS stable preview, authorized images, drag, pointer and Escape cancellation, route and read timing');
    for(const [i,kind] of kinds.entries()){
      await trigger.click();
      await choice(i).focus();
      await current(kind).waitFor();
      if(i%2)await choice(i).press('Enter');
      else await button(/^放大阅读 · /,menu).click();
      const view=reader.locator('.qtf[data-kind='+kind+']');
      await view.waitFor();
      if(kind==='seats'){
        const range=view.getByRole('slider',{name:'试排人数'});
        assert.equal(await range.inputValue(),'72');
        await range.fill('85');
        assert.match(await view.innerText(),/差 5 席/);
        await button('恢复 72 人',view).click();
        assert.equal(await range.inputValue(),'72');
        assert.match(await view.innerText(),/余 8 席/);
      }else if(kind==='checks'){
        assert.equal(await view.locator('li').count(),2);
        const reminder=view.getByRole('textbox',{name:'提醒草稿'});
        assert.equal(await reminder.count(),0);
        await view.getByText('起草提醒').click();
        assert.match(await reminder.inputValue(),/补齐东门引导员/);
        assert.doesNotMatch(await reminder.inputValue(),/核对报名名单/);
        await reminder.fill('提醒交接，不发送');
        await view.getByText('查看提醒草稿').click();
        await button('查看全部 5 项',view).click();
        assert.equal(await view.locator('li').count(),5);
      }else if(kind==='edits'){
        assert.deepEqual(await view.locator('del').allTextContents(),['10:00','西']);
        assert.deepEqual(await view.locator('ins').allTextContents(),['09:45','东']);
        for(const [label,present,absent] of [['原稿','10:00','09:45'],['新稿','09:45','10:00']]){
          await button(label,view).click();
          const text=await view.locator('.qtf-diff').innerText();
          assert.ok(text.includes(present)&&!text.includes(absent));
        }
        await button('对照',view).click();
      }else if(kind==='gallery'){
        await button('查看图片 · 日光山影',view).click();
        await view.getByRole('img',{name:'日光山影'}).waitFor();
        await button('上一张',view).click();
        await view.getByRole('img',{name:'春日新叶'}).waitFor();
        assert.ok(await view.getByRole('img').evaluate(async img=>{
          await img.decode();
          const picture=img.getBoundingClientRect(),area=img.closest('.qtf-gallery').getBoundingClientRect();
          return img.naturalWidth===360&&picture.left>=area.left-1&&picture.right<=area.right+1&&
            picture.top>=area.top-1&&picture.bottom<=area.bottom+1&&Math.abs(picture.left+picture.right-area.left-area.right)<2;
        }),'large image remains centred and unclipped');
        assert.equal(await reader.locator('.qn-work-files').count(),0);
        await button('预览附件：春日新叶',view).click();
        const original=page.getByRole('dialog',{name:'附件：春日新叶'});
        await original.locator('img').waitFor();
        await button('关闭预览',original).click();
        await original.waitFor({state:'detached'});
      }else if(kind==='chart'){
        const range=view.getByRole('slider');
        await range.press('ArrowLeft');
        assert.equal(await range.getAttribute('aria-valuetext'),'4/16 · 64人');
        await range.press('Home');
        assert.equal(await range.getAttribute('aria-valuetext'),'4/11 · 32人');
        await button('定位最大增量',view).click();
        assert.equal(await range.getAttribute('aria-valuetext'),'4/16 · 64人');
        assert.match(await view.innerText(),/较上一项 \+16人/);
      }else if(kind==='compare'){
        await button('下一项',view).click();
        assert.match(await view.innerText(),/分桌摆放/);
      }else if(kind==='sources')assert.equal(await view.locator('.qtf-sources span').count(),2);
      await shot(reader,kind+'-detail');
      const source=reader.locator('.qn-work-text');
      await button('查看原文',reader).click();
      await source.waitFor();
      assert.ok(await view.evaluate(node=>Array.from(node.children).every(el=>
        el.classList.contains('qtf-kicker')||el.getClientRects().length===0)),kind+' must hide the entire figure');
      await button('返回图解',reader).click();
      await source.waitFor({state:'hidden'});
      if(kind==='gallery')await view.getByRole('img',{name:'春日新叶'}).waitFor();
      if(kind==='compare'){
        const rounds=reader.getByLabel('选择历史回复');
        await rounds.selectOption({index:1});
        await reader.getByText('起草提醒').click();
        const previous=reader.getByRole('textbox',{name:'提醒草稿'});
        await previous.fill('仅留在这一轮的提醒');
        await button('回到最新',reader).click();
        await view.waitFor();
        assert.equal(await view.locator('.qtf-pager output').innerText(),'2 / 2');
        await rounds.selectOption({index:1});
        await reader.getByText('查看提醒草稿').click();
        assert.equal(await previous.inputValue(),'仅留在这一轮的提醒');
        await button('回到最新',reader).click();
      }
      if(kind==='checks'){
        await view.getByText('查看提醒草稿').click();
        assert.equal(await view.getByRole('textbox',{name:'提醒草稿'}).inputValue(),'提醒交接，不发送');
      }
      await close();
      assert.equal(await draft.inputValue(),'只保留在输入框里的文字');
      assert.equal((await read()).body,original.body);
    }
    assert.equal((await read()).readReceiptIds?.length,kinds.length+1);
    assert.ok(!JSON.stringify(await read()).includes('仅留在这一轮的提醒'));
    await trigger.press('ArrowDown');await page.keyboard.press('End');
    await choice(examples.length-1).focus();
    await preview.getByText(examples.at(-1)[1]).waitFor();
    assert.equal(await preview.locator('.qtf').count(),0);
    await page.keyboard.press('Escape');
    await page.emulateMedia({reducedMotion:'reduce'});
    for(const width of [815,682,460,390,320]){
      await page.setViewportSize({width,height:650});
      await trigger.click();
      for(const [i,kind] of kinds.entries()){
        await choice(i).focus();await current(kind).waitFor();
        const overflow=await menu.evaluate(n=>n.scrollWidth-n.clientWidth);
        assert.ok(overflow<=1,width+'px '+kind+' overflow '+overflow);
        assert.equal(await menu.evaluate(n=>n.getAnimations({subtree:true}).filter(a=>a.animationName?.startsWith('qtf')).length),0);
        if(width===390&&kind==='route')await shot(menu,'narrow');
      }
      await page.keyboard.press('Escape');
    }
    assert.deepEqual(errors,[]);
    console.log('PASS 8 visual types, reader interactions, plain fallback, preserved drafts, narrow screens and reduced motion');
  }catch(e){
    await page.screenshot({path:join(out,'failure.png'),animations:'disabled'});
    console.error(errors);
    throw e;
  }
});

await withIsolatedPage({...options,viewport:{width:390,height:780},hasTouch:true},async page=>{
  const {trigger,menu,reader,choice,read}=await setupPreviewNote(page);
  await trigger.tap();
  await choice(2).tap();
  await menu.locator('.qtf[data-kind=route]').waitFor();
  assert.equal(await reader.count(),0);
  assert.equal((await read()).readReceiptIds?.length??0,0);
  await choice(2).tap();
  await reader.locator('.qtf[data-kind=route]').waitFor();
  assert.ok(await reader.evaluate(n=>n.scrollWidth<=n.clientWidth+1));
  console.log('PASS touch preview and explicit opening');
});
