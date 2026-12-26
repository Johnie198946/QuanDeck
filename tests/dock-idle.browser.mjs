import assert from 'node:assert/strict';
const { chromium } = await import(process.env.QUANDECK_PLAYWRIGHT_MODULE || 'playwright');
const origin = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
const browser = await chromium.launch({ headless: true, channel: 'chrome' });
try {
  const page = await browser.newPage({viewport:{width:1280,height:760}, reducedMotion:'no-preference'});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await page.routeWebSocket(/.*/, () => {});
  await page.goto(origin);
  const rail = page.locator('.qr-library-rail');
  const button = name => rail.getByRole('button',{name,exact:true});
  const notes = button('帮你记');
  await notes.waitFor();
  await notes.press('Enter');
  await page.getByRole('textbox',{name:'写下想法'}).waitFor();
  await page.mouse.move(280,300);
  const settle = () => rail.evaluate(async el => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await Promise.allSettled(el.getAnimations({subtree:true}).filter(a => a.transitionProperty === 'transform').map(a => a.finished));
  });
  await settle();
  const positions = () => rail.evaluate(el =>
    [...el.querySelectorAll('[data-dock],.qr-rail-line,.qd-rail-activity')].filter(n => n.offsetHeight).map(n => {
      const rect = n.getBoundingClientRect();
      const x = rect.x+rect.width/2, y = rect.y+rect.height/2;
      return {name:n.getAttribute('aria-label'),top:rect.top,bottom:rect.bottom,width:rect.width,x,y,
        hit:!n.matches('[data-dock]') || n.contains(document.elementFromPoint(x,y))};
    }).sort((a,b) => a.top-b.top));
  const rest = await positions();
  const centre = name => rest.find(p => p.name === name);
  const move = ({x,y}) => page.mouse.move(x,y);
  const check = async name => {
    const current = await positions();
    assert.equal(current.length,rest.length);
    assert.ok(current.every((p,i) => p.hit && p.top>=0 && p.bottom<=760 && (!i || p.top>current[i-1].bottom)),
      'painted hit targets remain distinct and inside the window');
    assert.ok(current.find(p => p.name === name).width > centre(name).width, 'hover still magnifies '+name);
    assert.equal(await notes.getAttribute('aria-current'),'page');
  };
  // One input can write targets for adjacent buttons. A stationary pointer or
  // spring animation must not keep feeding the renderer style mutations.
  await rail.evaluate(el => {
    window.dockWrites=0;
    new MutationObserver(entries => { window.dockWrites+=entries.length; })
      .observe(el,{attributes:true,attributeFilter:['style'],subtree:true});
  });
  const writes = () => page.evaluate(() => window.dockWrites);
  await move(centre('帮你记'));
  await settle();
  await check('帮你记');
  const entered = await writes();
  assert.ok(entered>0 && entered<=2*rest.length+1,'bounded style mutations on entry: '+entered);
  await page.waitForTimeout(450);
  assert.equal(await writes(),entered,'no periodic writes while stationary');
  await move(centre('帮你记'));
  await settle();
  assert.equal(await writes(),entered,'same coordinates do no work');
  await page.mouse.move(280,300);
  await settle();
  assert.deepEqual(await positions(),rest);
  const roundTrip = await writes();
  assert.ok(roundTrip<=4*rest.length+2,'bounded style mutations on exit: '+roundTrip);
  for (const name of ['展开导航','设置','新建','帮你管','帮你记']) {
    await move(centre(name));
    await settle();
    await check(name);
  }
  // Rapid reversal, blur while transitioning, then focus without a new input.
  await move(centre('展开导航'));
  await move(centre('设置'));
  await move(centre('帮你管'));
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await settle();
  assert.deepEqual(await positions(),rest);
  const cleared = await writes();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.waitForTimeout(450);
  assert.equal(await writes(),cleared,'no replay on return');
  await move(centre('帮你记'));
  await page.mouse.move(280,300);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await settle();
  assert.deepEqual(await positions(),rest);
  await button('展开导航').click();
  await rail.locator('.qr-desk-drawer[open]').hover();
  await settle();
  assert.equal(await rail.locator('[data-dock]').evaluateAll(nodes => nodes.some(n => n.style.transform)),false);
  await page.keyboard.press('Escape');
  await button('设置').click();
  await rail.locator('.qd-account-menu:popover-open').hover();
  await settle();
  assert.equal(await rail.locator('[data-dock]').evaluateAll(nodes => nodes.some(n => n.style.transform)),false);
  await page.keyboard.press('Escape');
  await page.mouse.move(280,300);
  await page.emulateMedia({reducedMotion:'reduce'});
  await settle();
  await move(centre('设置'));
  await settle();
  assert.deepEqual(await positions(),rest);
  await page.emulateMedia({reducedMotion:'no-preference'});
  for (const viewport of [{width:960,height:510},{width:390,height:720}]) {
    await page.setViewportSize(viewport);
    await notes.hover();
    await settle();
    assert.equal(await rail.locator('[data-dock]').evaluateAll(nodes => nodes.some(n => n.style.transform)),false);
  }
  await button('首页').press('Enter');
  await page.locator('main.qd-product-home:visible').waitFor();
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({entered,roundTrip,buttons:rest.length}));
} finally {
  await browser.close();
}
