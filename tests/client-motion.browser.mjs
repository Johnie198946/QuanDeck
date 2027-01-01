import assert from 'node:assert/strict';

// Exercise only the local browser profile. No native bridge, real projects or connected tools.
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
const url = process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173';
assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
await withIsolatedPage({viewport:{width:1440, height:900}, reducedMotion:'no-preference', locale:'zh-CN'}, async page => {
const context = page.context();
await context.route('**/*', route => new URL(route.request().url()).origin === url ? route.continue() : route.abort());
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', message => {
  if (message.text().includes('Invalid keyframe value for property filter')) errors.push(message.text());
});
context.on('page', page => page.on('pageerror', e => errors.push(e.message)));
await context.addInitScript(() => {
  // Observe rendered frames instead of calling the production motion helpers.
  const seen = new WeakSet();
  window.framesSeen = [];
  window.resetFrameLog = () => {
    // A navigation can already be animating before the next sampling frame.
    // Only count effects started after this interaction boundary.
    for (const a of document.getAnimations()) seen.add(a);
    window.framesSeen = [];
  };
  function sample() {
    for (const a of document.getAnimations()) {
      if (seen.has(a) || !(a.effect?.getTiming().duration > 1)) continue;
      seen.add(a);
      const target = a.effect.target;
      window.framesSeen.push({
        name:a.id || a.animationName || a.transitionProperty || 'motion',
        target:target?.getAttribute('class') || target?.id || '',
        shift:a.effect.getKeyframes()[0]?.['--qd-date-pan'],
      });
    }
    requestAnimationFrame(sample);
  }
  requestAnimationFrame(sample);
});
page.setDefaultTimeout(10000);
const button = name => page.getByRole('button', {name, exact:true}).first();
const tab = name => page.getByRole('tab', {name, exact:true});
const click = name => button(name).click();
const press = key => page.keyboard.press(key);
const focused = locator => locator.evaluate(node => node === document.activeElement);
const clear = () => page.evaluate(() => window.resetFrameLog());
const frames = () => page.evaluate(() => window.framesSeen);
async function saw(name, target = '') {
  await page.waitForFunction(([name, target]) => window.framesSeen.some(
    f => f.name === name && f.target.includes(target)), [name, target], {timeout:3200});
}
const preference = page.getByRole('switch', {name:'减弱动态效果'});
async function settings() {
  await click('设置');
  await click('个人资料');
  await preference.waitFor();
}
async function reducedChecks() {
  await clear();
  await click('下一周');
  await click('日程日历');
  await click('周视图');
  await press('Escape');
  await click('帮你记');
  await page.locator('.qds-start-options button').first().hover();
  await click('工作汇报');
  await tab('周报').click();
  await page.waitForTimeout(280);
  const running = (await frames()).filter(f => /^(qd-(change|segment|button)|qds-|qi-flow-|translate|scale|rotate)/.test(f.name));
  assert.deepEqual(running, []);
}

try {
  await page.goto(url);
  await button('下一周').waitFor();
  assert.equal(await page.evaluate(() => !!window.quandeckDesktop), false);
  const day = page.locator('.qh-week-day').first();
  const rect = await day.boundingBox();
  await button('下一周').press('Enter');
  await saw('qd-change-week', 'qh-week');
  await saw('qd-button-release', 'qh-week-step');
  assert.equal((await frames()).find(f => f.name === 'qd-change-week').shift, '13px');
  assert.equal((await day.boundingBox()).x, rect.x);
  await clear();
  await click('上一周');
  await saw('qd-change-week');
  assert.equal((await frames()).find(f => f.name === 'qd-change-week').shift, '-13px');
  await click('日程日历');
  await saw('scale','qtimeboard');
  await click('周视图');
  await saw('qd-segment-selection','qs-switch');
  await press('Escape');
  assert(await focused(button('日程日历')));
  await click('添加日程');
  await saw('opacity','qr-schedule-composer');
  await page.getByRole('button',{name:/^选择待办日期/}).click();
  await saw('scale','qr-board-calendar');
  await click('下个月');
  await saw('qd-change-week','qr-months');
  await press('Escape');
  assert(await focused(page.getByRole('button',{name:/^选择待办日期/})));
  await press('Escape');
  assert(await focused(button('添加日程')));
  console.log('PASS week direction, stable targets, nested modal and keyboard focus');

  await click('展开任务管理');
  await saw('qd-change-page','qh-modules');
  await click('甘特图');
  await saw('qd-change-panel','qh-panel-scroll');
  await click('任务列表');
  await click('任务看板');
  await press('Escape');
  await button('展开任务管理').waitFor();
  await click('帮你记');
  await saw('qd-change-page','qd-page-content');
  await saw('qds-signature');
  await saw('qds-ink-trace');
  const cards = page.locator('.qds-start-options button');
  for (const card of await cards.all()) {
    await clear();
    await card.hover();
    await saw('transform', 'qds-option-art');
  }
  await click('整理成');
  const picker = page.locator('.qds-output-picker:popover-open');
  await picker.waitFor();
  for (const [i, name] of ['qds-data-rise','qds-pin-land','translate','qds-pencil-write'].entries()) {
    await clear();
    await picker.getByRole('button').nth(i).hover();
    await saw(name, i === 2 ? 'qds-ink-slice' : '');
  }
  await press('Escape');
  await click('笔记库');
  await saw('qd-change-page','qr-library-page');
  console.log('PASS dashboard view changes, note artwork, native popover and library');

  await click('展开导航');
  await click('帮你想');
  await page.locator('[data-kind=board] .qi-flow-open').first().hover();
  await saw('qi-flow-arrow');
  await page.locator('[data-kind=builtin] .qi-flow-open').first().hover();
  await saw('qi-flow-trace');
  await click('展开导航');
  await click('帮你盯');
  await saw('qd-monitor-tick');
  await press('Control+k');
  const field = page.getByRole('textbox', {name:'搜索项目、笔记、任务或成果'});
  await field.waitFor();
  // Let the sampler register the navigation frame before measuring typing alone.
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await clear();
  await field.pressSequentially('春日展览');
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal((await frames()).filter(f => f.name.startsWith('qd-change-')).length,0);
  await field.press('Enter');
  await saw('qd-change-page','qd-knowledge-hits');
  assert.equal(await field.inputValue(),'春日展览');
  console.log('PASS workflow cards, attention, search on submit without replay on typing');

  await click('帮你管');
  await clear();
  await click('新建项目');
  const form = page.locator('.qp-quick form');
  await saw('qdesk-file');
  const journey = form.locator('.qp-journey');
  const name = form.getByLabel('项目名称');
  const trail = () => journey.locator('.qo-trail').evaluate(n => parseFloat(getComputedStyle(n).strokeDashoffset));
  const settleJourney = () => journey.evaluate(async el => {
    await Promise.allSettled(el.getAnimations({subtree:true}).map(a => a.finished));
    const near = el.querySelector('.qo-bird.is-near').getBoundingClientRect();
    const flag = el.querySelector('.qo-flag').getBoundingClientRect();
    return {x:near.left, gap:near.top - flag.bottom};
  });
  await name.fill('  ');
  assert(await button('创建项目').isDisabled());
  assert(await trail() > 0);
  const beforeName = await name.boundingBox();
  await name.fill('春日');
  await saw('stroke-dashoffset', 'qo-trail');
  await saw('translate', 'qo-bird');
  await saw('qp-arrived', 'qo-flag');
  const named = await settleJourney();
  assert.equal(await trail(), 0);
  assert(named.gap > 2);
  assert.deepEqual(await name.boundingBox(), beforeName);
  assert(await button('创建项目').isEnabled());
  await clear();
  await name.fill('春日展览');
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert(!(await frames()).some(f => /qo-(bird|trail|flag)/.test(f.target)), 'typing must not replay the journey');
  const more = form.locator('summary');
  await more.click();
  await saw('qdesk-arrive', 'qp-quick-extra');
  await form.getByLabel('项目目标').fill('筹备一场小型摄影展');
  await saw('translate', 'qo-bird');
  const planned = await settleJourney();
  assert(planned.x < named.x && planned.gap > 2, 'the approaching bird must stay clear of the flag');
  assert(!(await frames()).some(f => f.name === 'qp-arrived'));
  await more.click();
  assert(!await more.evaluate(n => n.parentElement.open));
  await form.getByLabel('项目目标').waitFor({state:'hidden'});
  await more.click();
  assert.equal(await form.getByLabel('项目目标').inputValue(),'筹备一场小型摄影展');
  await click('创建项目');
  await saw('qd-toast-check');
  await page.locator('.qspace').waitFor();
  await page.locator('.qd-toast').filter({hasText:'项目已创建'}).getByRole('button',{name:'关闭提示'}).click();
  await page.locator('.qd-toast').filter({hasText:'项目已创建'}).waitFor({state:'detached'});
  console.log('PASS quick project, folder, trail, birds, flag clearance and no replay on typing');

  const row = button('打开项目：春日展览');
  const back = page.locator('.qspace').getByRole('button', {name:'返回上一页'});
  const settled = () => page.waitForFunction(() => !document.documentElement.hasAttribute('data-project-motion'));
  await back.press('Enter');
  await row.waitFor();
  await settled();
  for (const target of [back, button('首页')]) {
    await clear();
    await row.press('Enter');
    // Hold the real folder snapshot so the next key press always interrupts it.
    await page.waitForFunction(() => {
      const group = document.getAnimations().find(a => a.effect.pseudoElement === '::view-transition-group(project-folder)');
      if (!group) return false;
      group.pause();
      return true;
    });
    assert(!(await frames()).some(f => f.name === 'qd-change-page' && f.target === 'qd-page-content'));
    await target.press('Enter');
    await settled();
    await saw('qd-change-page', 'qd-page-content');
  }
  await button('下一周').waitFor();
  await click('帮你管');
  await row.click();
  await back.waitFor();
  await settled();
  console.log('PASS a folder owns only its own transition, including fast back and home');
  await click('任务');
  await saw('qd-change-page','qspace-inner');
  await click('资料与成果');
  await page.getByRole('button', {name:/^资料收藏/}).first().click();
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('quandeck:storage-error',{detail:'本地模拟错误'})));
  const error = page.locator('.qd-toast.tone-error');
  await error.waitFor();
  assert.equal(await error.innerText(), '本地模拟错误');
  assert.equal(await error.evaluate(n => n.querySelector('svg path')?.getAnimations().length),0);
  await error.getByRole('button',{name:'关闭提示'}).click();
  await error.waitFor({state:'detached'});
  console.log('PASS project space, real success receipt and separate dismissible error');

  await click('工作汇报');
  await clear();
  await tab('周报').click();
  await saw('qd-change-panel','qr-report-panel');
  await saw('qd-segment-selection','qr-report-tabs');
  await tab('周报').press('ArrowRight');
  assert(await focused(tab('月报')));
  await tab('月报').press('Home');
  await tab('日报').press('End');
  assert.equal(await tab('月报').getAttribute('aria-selected'),'true');
  await page.waitForTimeout(330);
  assert.equal(await page.locator('.qr-report-panel').evaluate(n => n.getAnimations().length),0);
  console.log('PASS project drafts, report keyboard selection and fast reversals');

  await settings();
  await saw('scale','qd-account-menu');
  await saw('scale','qd-settings-dialog');
  await tab('提醒').click();
  await saw('qd-change-panel','qd-settings-panel');
  await tab('提醒').press('Home');
  const license = page.locator('.qd-motion-credits summary');
  // Chrome can omit ::details-content transitions from document.getAnimations().
  await license.evaluate(summary => {
    window.heights = [];
    const record = () => {
      window.heights.push(summary.parentElement.offsetHeight);
      if (window.heights.length < 36) requestAnimationFrame(record);
    };
    summary.addEventListener('click', record, {once: true});
  });
  await license.click();
  await page.waitForFunction(() => window.heights.length >= 18);
  const heights = await page.evaluate(() => window.heights);
  assert(new Set(heights).size >= 3, 'disclosure renders intermediate heights');
  await license.press('Enter');
  const toolbar = await context.newPage();
  await toolbar.goto(new URL('?selection-toolbar',url).href);
  await toolbar.getByRole('button',{name:'收藏到笔记'}).waitFor();
  await page.bringToFront();
  await preference.check();
  await toolbar.waitForSelector('html[data-motion=reduced]');
  await press('Escape');
  assert(await focused(button('设置')));
  await page.reload();
  await button('下一周').waitFor();
  assert.equal(await page.locator('html').getAttribute('data-motion'),'reduced');
  await reducedChecks();
  await settings();
  await preference.uncheck();
  await toolbar.waitForSelector('html[data-motion=system]');
  await toolbar.close();
  await press('Escape');
  await page.emulateMedia({reducedMotion:'reduce'});
  await click('首页');
  await reducedChecks();
  await page.emulateMedia({reducedMotion:'no-preference'});
  await clear();
  await click('首页');
  await saw('qd-change-page');
  console.log('PASS disclosure, settings, secondary window sync, reload, system preference and resume');

  await click('帮你记');
  await click('新建空白笔记');
  await click('专注');
  await saw('qd-change-page','qds-desk');
  await press('Escape');
  await button('专注').waitFor();
  await page.locator('.qds-tabs').getByRole('tab',{name:'来源'}).click();
  await saw('qd-change-panel','qds-scroll');
  await click('帮你管');
  await page.getByRole('button',{name:/^(新建项目|创建项目)$/}).first().click();
  await name.fill('春日展览复盘');
  await form.getByLabel('第一项任务').fill('归档');
  await settleJourney();
  for (const width of [390,320]) {
    await page.setViewportSize({width, height:812});
    assert((await settleJourney()).gap > 2);
    assert(await journey.evaluate(el => el.getBoundingClientRect().left > el.previousElementSibling.getBoundingClientRect().right));
    const bottomBar = await page.locator('.qr-library-rail').boundingBox();
    const next = await button('创建项目').boundingBox();
    assert(next.y+next.height <= bottomBar.y, 'create project clears bottom navigation');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true);
  }
  assert.deepEqual(errors, []);
  console.log('PASS note focus, content tabs and compact navigation');
} catch (error) {
  console.error('Last animation frames', (await frames()).slice(-12), errors);
  throw error;
}
});
