import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
const {chromium}=await import(process.env.QUANDECK_PLAYWRIGHT_MODULE||'playwright');
const url=process.env.QUANDECK_UI_URL||'http://127.0.0.1:4349', output=process.env.QUANDECK_UI_OUTPUT||'/private/tmp/quandeck-single-delivery-review-ui';
await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,channel:'chrome'}), errors=[];
try {
  for(const mode of ['review','manual']) for(const count of [1,2]) {
    const context=await browser.newContext(), page=await context.newPage({viewport:{width:1440,height:1000}});
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('**/*',route=>new URL(route.request().url()).origin===new URL(url).origin?route.continue():route.abort());
    await page.goto(url);
    await page.getByRole('navigation',{name:'主导航'}).waitFor();
    await page.evaluate(async ({mode,count})=>{
      // The fixture owns its own React root. Keep the product sidebar outside its focus and pointer targets.
      document.getElementById('root').hidden=true;
      const {mountSingleDeliveryReviewFixture}=await import('/tests/single-delivery-review.fixture.tsx');
      await mountSingleDeliveryReviewFixture(mode,count);
    },{mode,count});
    if(mode==='review')await page.getByRole('button',{name:'去验收',exact:true}).click();
    const form=mode==='review'?page.getByRole('dialog',{name:'验收成果'}):page.getByRole('dialog');
    await form.waitFor();
    const boxes=form.getByRole('checkbox');
    const complete=form.getByRole('button',{name:mode==='review'?'验收通过':'提交待验收',exact:true});
    if(mode==='review') {
      assert.equal(await boxes.count(),0, 'review covers this submission in one action');
      assert(await complete.isEnabled());
      assert.equal(await form.getByRole('textbox').inputValue(),'','optional feedback starts empty');
      if(count===2) {
        await form.getByRole('button',{name:'附件预览',exact:true}).click();
        const choices=form.getByLabel('选择附件');
        for (const file of ['guide-1.html','guide-2.html']) assert((await choices.innerText()).includes(file));
        assert.equal(await boxes.count(),0);
      }
    } else {
      assert.equal(await boxes.count(),0,'manual submissions have no acceptance controls');
      assert.equal(await form.getByRole('button',{name:'提交并完成任务',exact:true}).count(),0);
      assert(await complete.isEnabled());
    }
    if(count===1)for(const width of [320,768,1024,1440]) {
      await page.setViewportSize({width,height:1000});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`${mode} overflow ${width}`);
      assert.equal(await form.evaluate(el=>el.scrollWidth>el.clientWidth),false,`${mode} form overflow ${width}`);
      await page.screenshot({path:path.join(output,`${mode}-${width}.png`),fullPage:true});
    }
    const storeSeparateDraft = mode === 'manual' && count === 2;
    if (storeSeparateDraft) await form.getByRole('button',{name:'存草稿',exact:true}).click();
    else if (mode==='review' && count===1) { await complete.focus(); await page.keyboard.press('Space'); }
    else await complete.click();
    await page.waitForFunction(()=>window.singleDeliveryReviewFixture.captured.length===1);
    const state=await page.evaluate(()=>window.singleDeliveryReviewFixture), saved=state.captured[0];
    const payload=mode==='review'?saved.payload:saved;
    if(mode==='review') {
      assert.equal(payload.approvalScope,'submission');assert.equal(payload.note,'');
      assert.deepEqual(payload.checks,[true,true,true,true,true]);
      for(const slot of state.slots)assert.deepEqual(payload.deliveryChecks[slot.id],[true,true,true,true]);
    } else {
      assert.equal(payload.status,storeSeparateDraft?'draft':'published');assert.equal(payload.id,undefined,'editing a submitted version keeps the original intact');assert.equal(payload.complete,undefined);
      assert.equal(payload.deliveryChecks,undefined);assert.equal(payload.taskChecks,undefined);
    }
    await context.close();
  }
  assert.deepEqual(errors,[]);
  await writeFile(path.join(output,'checks.json'),JSON.stringify({singleClickPerSubmission:true,multipleFilesIndependent:true,taskAndItemPayloads:true,keyboard:true,widths:[320,768,1024,1440],errors},null,2));
  console.log('Single delivery review UI: single-click review and manual output, multi-file isolation, scoped checks, original payload arrays, keyboard and four widths passed');
} finally {await browser.close();}
