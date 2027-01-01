import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {openWorkspace} from './fixtures/workspace-ready.mjs';

const origin = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
const output = process.env.QUANDECK_UI_OUTPUT;
const options = ['做研究报告', '规划旅行', '准备工作汇报', '起草项目计划'];
const widths = [1512, 1280, 1100, 960, 861, 768, 540, 390, 320];
const size = width => ({width, height:842});
if (output) await mkdir(output, {recursive:true});

await withIsolatedPage({viewport:size(1512), locale:'zh-CN', reducedMotion:'reduce'}, async page => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
  await page.routeWebSocket(/.*/, () => {});
  const shot = async name => {
    if (output) await page.screenshot({path:output+'/'+name+'.png', animations:'disabled'});
  };
  const resize = async width => {
    await page.setViewportSize(size(width));
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'window overflow at '+width);
  };
  await openWorkspace(page, origin);
  assert.equal(await page.evaluate(() => !!window.quandeckDesktop), false);
  const home = page.locator('.qd-product-home');
  const titles = home.locator('.qd-ink-label');
  assert.deepEqual(await titles.allTextContents(), ['帮你记','我的日程','项目任务']);
  assert.equal(await titles.evaluateAll(nodes => new Set(nodes.map(el => getComputedStyle(el,'::before').backgroundColor)).size), 3);
  await shot('home');
  for (const width of widths) {
    await resize(width);
    const fits = await home.locator('.qh-home-heading-row').evaluateAll(headers => headers.every(row => {
      const heading = row.querySelector('h2').getBoundingClientRect();
      return heading.width > 0 && [...row.querySelectorAll('.qh-home-controls,.qh-quick-state')].every(el => {
        const next = el.getBoundingClientRect();
        return !next.width || next.top >= heading.bottom || next.left >= heading.right;
      });
    }));
    assert(fits, 'dashboard controls overlap at '+width);
  }
  await resize(1512);
  await home.getByRole('button', {name:'项目任务',exact:true}).click();
  await home.getByRole('button', {name:'收起任务管理'}).waitFor();
  assert.equal(await home.locator('.qh-panel-projects .qd-ink-label').count(), 0);
  await page.keyboard.press('Escape');
  await home.getByRole('button', {name:'打开帮你记'}).press('Enter');
  const composer = page.locator('.qds-start:not(.compact)');
  const prompt = composer.getByRole('textbox', {name:'写下想法'});
  const cards = composer.getByRole('navigation', {name:'笔记类型'}).getByRole('button');
  await cards.first().waitFor();
  assert.equal(await composer.getByRole('heading').textContent(),'今天想记点什么？');
  assert.deepEqual(await cards.locator('b').allTextContents(), options);
  const illustrations = await cards.locator('.qds-option-art').evaluateAll(async artwork => {
    const positions = [];
    for (const el of artwork) {
      const style = getComputedStyle(el, '::before');
      const image = new Image();
      image.src = style.backgroundImage.slice(5,-2);
      await image.decode();
      positions.push(style.backgroundPosition);
    }
    return positions;
  });
  assert.equal(new Set(illustrations).size, 4);
  for (const width of widths) {
    await resize(width);
    const fits = await cards.evaluateAll(nodes => nodes.every(card => {
      const box = card.getBoundingClientRect();
      return [...card.querySelectorAll('b,small,svg')].every(el => {
        const r = el.getBoundingClientRect();
        return !r.width || r.left >= box.left && r.right <= box.right && r.bottom <= box.bottom;
      });
    }));
    assert(fits, 'shortcut clipped at '+width);
    if (width <= 390) {
      const fitsRow = await composer.locator('.qds-capture-action').evaluate(el => {
        const row = el.parentElement.getBoundingClientRect();
        const action = el.getBoundingClientRect();
        return Math.abs(action.left - row.left) < 2 && Math.abs(action.right - row.right) < 2;
      });
      assert(fitsRow, 'split save button should fill the narrow row at '+width);
    }
    const landscape = await composer.locator('[data-output=travel] .qds-option-art').evaluate(el => {
      const art = getComputedStyle(el,'::before');
      const height = parseFloat(art.height);
      const shift = parseFloat(art.translate.split(' ')[1] || '0') * height / 100;
      const top = parseFloat(art.top) + new DOMMatrix(art.transform).m42 + shift;
      return {top, bottom:top + height, frame:el.clientHeight};
    });
    assert(landscape.top <= 0 && landscape.top >= -landscape.frame * .1 && landscape.bottom >= landscape.frame - 1,
      'lighthouse cropped or illustration outside frame at '+width);
    await shot('notes-'+width);
  }
  const link=composer.locator('.qdw-setup .qd-link-name');
  for(const [width,height] of [[320,640],[375,667],[600,526]]){
    await page.setViewportSize({width,height});
    assert(await link.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'unassigned project label fits at '+width);
    await page.locator('#qd-page-content').focus();
    await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}));
    const seen=[];
    for(let i=0;i<30;i++){
      await page.keyboard.press('Tab');
      await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
      const item=await page.evaluate(()=>{
        const el=document.activeElement;
        const box=el.getBoundingClientRect();
        return {name:el.textContent?.trim(),hint:!!el.closest('.qds-inspire-prompt'),
          visible:el.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2))};
      });
      assert(item.visible,'keyboard target under the rail or offscreen at '+width+'px: '+item.name);
      if(item.hint)seen.push(item.name);
      if(item.name==='笔记库')break;
    }
    assert.deepEqual(seen,await composer.locator('.qds-inspire-prompt button').allTextContents());
  }
  await resize(1512);
  const initial = await prompt.getAttribute('placeholder');
  for (const [i, label] of options.entries()) {
    const card = cards.nth(i);
    await card.press('Enter');
    assert.equal(await card.getAttribute('aria-pressed'), 'true', label);
    assert(await prompt.evaluate(node => document.activeElement === node));
    assert.notEqual(await prompt.getAttribute('placeholder'), initial);
    await card.click();
    assert.equal(await card.getAttribute('aria-pressed'), 'false');
    assert.equal(await prompt.getAttribute('placeholder'), initial);
  }
  await composer.getByRole('button', {name:'整理成', exact:true}).click();
  assert.deepEqual(await composer.locator('.qds-output-picker:popover-open button').allTextContents(), options);
  await page.keyboard.press('Escape');
  assert.deepEqual(errors, []);
  console.log('PASS three home labels, expand and return, four local covers, keyboard and pointer selection, popover, widths '+widths.join('/'));
});
