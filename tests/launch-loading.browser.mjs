import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {withBrowser} from './fixtures/isolated-chromium.mjs';

// Run against Vite with a fresh browser profile. Simulate a slow local database
// without real projects, requests to external services, or delays in the UI.
const origin = new URL(process.env.QUANDECK_UI_URL || 'http://127.0.0.1:4173').origin;
const errors = [];
const capture = process.env.QUANDECK_LAUNCH_SCREENSHOTS;
async function shot(page, name) {
  if (!capture) return;
  await mkdir(capture, {recursive:true});
  await page.screenshot({path:capture + '/' + name + '.png', animations:'disabled'});
}
async function preparePage(newPage, options = {}) {
  const page = await newPage({viewport:{width:1200,height:730}, locale:'zh-CN', ...options});
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', message => {
    if (message.type() === 'error' && /hydrat/i.test(message.text())) errors.push(message.text());
  });
  page.setDefaultTimeout(60000);
  await page.route(/^https?:/, r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
  return page;
}
const motion = page => page.locator('.qd-launch').evaluate(node =>
  node.getAnimations({subtree:true}).map(a => [a.animationName, a.effect.getTiming().iterations]));
const button = (page, name) => page.getByRole('button',{name, exact:true}).first();

// The launch screen has its own palette. A fresh and a returning workspace
// share neutral actions, the same status colors and three distinct section icons.
async function checkHomePalette(page, welcome) {
  await page.locator('.qh-week button[aria-pressed=true]').waitFor();
  assert.equal(await page.locator('.qh-start-art').count(), welcome ? 1 : 0);
  assert.equal(await page.locator('.qh-start .qd-signal-core').count(), 0);
  const tones = await page.evaluate(()=>{
    const probe=document.createElement('div');
    probe.hidden=true;
    document.body.append(probe);
    try {
      return ['running','waiting','done','error'].map(tone=>{
        const pill=document.createElement('span');
        pill.className='qd-pill tone-'+tone;
        probe.append(pill);
        const style=getComputedStyle(pill);
        return [style.color,style.backgroundColor];
      });
    } finally {probe.remove();}
  });
  assert.deepEqual(tones,[
    ['rgb(75, 100, 148)','rgb(237, 242, 250)'],
    ['rgb(112, 93, 146)','rgb(242, 239, 248)'],
    ['rgb(36, 112, 77)','rgb(235, 245, 239)'],
    ['rgb(178, 56, 48)','rgb(252, 239, 237)'],
  ],'blue in progress, violet waiting, green complete, red error');
  const ink = 'rgb(29, 29, 29)';
  for (const [selector, property, expected] of [
    ['.qd-product-brand .qd-mark path', 'fill', ink],
    ['.qd-product-home', 'backgroundColor', 'rgb(250, 251, 252)'],
    ['.qr-agenda .qh-home-heading-row h2 svg', 'color', 'rgb(75, 100, 148)'],
    ['.qh-panel-projects h2 button svg', 'color', 'rgb(112, 93, 146)'],
    ['.qh-project-notes h2 svg', 'color', 'rgb(59, 81, 126)'],
    ['.qh-create-project svg', 'color', 'rgb(59, 81, 126)'],
    ['.qhb-first-task > svg', 'color', 'rgb(99, 102, 115)'],
    ['.qh-week button[aria-pressed=true]', 'backgroundColor', 'rgb(0, 0, 0)'],
    ['.qh-home-add', 'backgroundColor', ink],
    ['.qr-schedule-add', 'backgroundColor', ink],
    ['.qds-capture-action', 'backgroundColor', ink],
    ['.qds-prompt', 'borderTopColor', 'rgb(231, 232, 237)'],
  ]) {
    const value = await page.locator(selector).evaluate((node, key) => getComputedStyle(node)[key], property);
    assert.equal(value, expected, selector + ' ' + property);
  }
  if (welcome) {
    assert.equal(await page.locator('.qh-start-art .qd-mark path').evaluate(node => getComputedStyle(node).fill), ink);
  }
}

await withBrowser(async newPage => {
  const fixture = options => preparePage(newPage, options);
  const initial = await fixture({javaScriptEnabled:false});
  await initial.goto(origin);
  await initial.locator('main.qd-launch [role=status]').waitFor();
  assert.equal(await initial.locator('.qd-signal-core .qd-mark').count(), 1);
  assert.equal(await initial.locator('.qd-launch').evaluate(node => getComputedStyle(node).backgroundColor), 'rgb(4, 11, 27)');
  assert.equal((await initial.locator('.qd-launch').boundingBox()).height, 730);
  await initial.close();

  const toolbar = await fixture({viewport:{width:146,height:44}});
  const assets = [];
  toolbar.on('request', r => { if (/corona|currents|launchField\.worker|startWorkbench/.test(r.url())) assets.push(r.url()); });
  await toolbar.goto(origin + '/?selection-toolbar');
  await toolbar.getByRole('toolbar',{name:'端外选段操作'}).waitFor();
  assert.deepEqual(assets, [], 'transparent selection toolbar must skip the launch art and workbench');
  await toolbar.close();

  const fallback = await fixture({viewport:{width:390,height:760}});
  await fallback.addInitScript(() => {
    window.quandeckDesktop = {platform:'darwin', bootstrap:()=>new Promise(()=>{})};
    Object.defineProperty(HTMLCanvasElement.prototype,'transferControlToOffscreen',{value:undefined});
  });
  await fallback.goto(origin);
  await fallback.waitForFunction(() => document.getAnimations().some(a => a.animationName === 'qd-starlight'));
  assert.equal(fallback.workers().some(w=>w.url().includes('launchField.worker')), false);
  assert.equal(await fallback.locator('.qd-signal-sky').evaluate(sky =>
    ['::before','::after'].every(p => {
      const style = getComputedStyle(sky,p);
      return !style.backgroundImage.includes('url(') && style.transform === 'none';
    })),true, 'fallback lights must not slide a bitmap across the window');
  assert.equal(await fallback.locator('.qd-launch').evaluate(n => n.scrollWidth === n.clientWidth),true);
  await fallback.close();

  const desktop = await fixture();
  await desktop.addInitScript(() => {
    let repository;
    const bootstrap = new Promise(resolve => { window.startReading = resolve; });
    const ready = new Promise(resolve => { window.ready = resolve; });
    const library = new Promise(resolve => { window.openLibrary = resolve; });
    window.quandeckDesktop = {
      platform:'darwin',
      bootstrap:async () => {
        if (!sessionStorage.getItem('retried')) {
          sessionStorage.setItem('retried','1');
          throw Error('测试数据暂时不可用');
        }
        await bootstrap;
        repository = (await import('/src/data/repository.ts')).localDataSource;
        return {};
      },
      getConnection:async () => ({baseUrl:'http://127.0.0.1:1',token:''}),
      onStorageError:() => () => {}, onNavigate:() => () => {}, onRunEvent:() => () => {},
      onSnapshot:fn => repository.subscribe(fn),
      command:async (name, args) => {
        if (name === 'load') {
          await ready;
          if (!window.retryRead) throw Error('工作台读取失败');
        }
        return repository[name](...args);
      },
      readKnowledge:async () => { await library; return null; },
    };
  });
  await desktop.goto(origin);
  await desktop.getByRole('alert').filter({hasText:'测试数据暂时不可用'}).waitFor();
  assert.deepEqual(await motion(desktop), []);
  await shot(desktop, 'error');
  await button(desktop,'重新连接').press('Enter');
  // Keep the same DOM node AND animation object, even if two React
  // commits happen before the browser gets a chance to paint a frame.
  await desktop.waitForFunction(() => document.querySelector('.qd-launch [role=status]') &&
    document.getAnimations().some(a => a.animationName === 'qd-signal-turn' && a.currentTime > 0));
  // Keep the desktop store blocked until the view actually moves. The mark
  // turning alone is insufficient: both flanks and the orbit must change.
  await desktop.evaluate(() => {
    const canvas = document.querySelector('.qd-signal-field');
    const sample = document.createElement('canvas');
    sample.width = 48; sample.height = 96;
    const ctx = sample.getContext('2d',{willReadFrequently:true});
    window.fieldFrame = () => [0, .35, .7].map(fraction => {
      ctx.clearRect(0,0,48,96);
      ctx.drawImage(canvas,fraction*canvas.width,0,.3*canvas.width,canvas.height,0,0,48,96);
      const bytes = ctx.getImageData(0,0,48,96).data;
      return bytes.some(x=>x) ? sample.toDataURL() : '';
    });
  });
  await desktop.waitForFunction(() => (window.startField = window.fieldFrame()).every(Boolean));
  await desktop.waitForFunction(() => window.fieldFrame().every((frame,i) => frame && frame !== window.startField[i]));
  await desktop.setViewportSize({width:980,height:650});
  await desktop.waitForFunction(() => document.querySelector('.qd-signal-field').width === 980);
  await desktop.setViewportSize({width:1200,height:730});
  await desktop.waitForFunction(() => document.querySelector('.qd-signal-field').width === 1200);
  await desktop.evaluate(() => {
    window.launchNode = document.querySelector('.qd-launch');
    window.surface = document.querySelector('.qd-signal-field');
    window.turn = document.getAnimations().find(a => a.animationName === 'qd-signal-turn');
    window.elapsed = window.turn.currentTime;
    window.startReading();
  });
  await desktop.locator('.qd-launch [role=status]').filter({hasText:'正在打开工作台'}).waitFor();
  assert.equal(await desktop.evaluate(() =>
    document.querySelector('.qd-launch') === window.launchNode &&
    document.querySelector('.qd-signal-field') === window.surface &&
    document.getAnimations().includes(window.turn) && window.turn.currentTime >= window.elapsed), true);
  const animations = await motion(desktop);
  assert.ok(animations.some(([name]) => name === 'qd-signal-turn'));
  assert.ok(animations.some(([name]) => name === 'qd-signal-orbit'));
  assert.equal(animations.filter(([name]) => name === 'qd-starlight').length,2);
  assert.ok(animations.every(([,iterations]) => Number.isFinite(iterations)));
  await shot(desktop, 'workbench');
  await desktop.evaluate(() => window.ready());
  await desktop.getByRole('alert').filter({hasText:'工作台读取失败'}).waitFor();
  assert.deepEqual(await motion(desktop), []);
  assert.equal(await desktop.locator('.qd-signal-field').isVisible(),false);
  await desktop.evaluate(() => {
    window.retryRead = true;
    const observer = new MutationObserver(() => {
      const node = document.querySelector('.qd-launch[inert]');
      if (!node) return;
      // The exit is decorative. It must never hold up navigation or hit testing.
      window.exitReady = !!document.querySelector('.qh-start textarea') &&
        node.getAnimations().some(a => a.id === 'qd-boot-out') &&
        getComputedStyle(node).pointerEvents === 'none';
      observer.disconnect();
    });
    observer.observe(document.body, {subtree:true, attributes:true, attributeFilter:['inert']});
  });
  await button(desktop,'重新连接').click();
  await desktop.locator('.qh-schedule .qd-load-state').waitFor();
  await desktop.locator('.qd-launch').waitFor({state:'detached'});
  assert.equal(await desktop.evaluate(() => window.exitReady), true);
  assert.ok(!desktop.workers().some(w=>w.url().includes('launchField.worker')));
  assert.equal(await desktop.locator('[data-welcome]').count(),0);
  const agenda = desktop.locator('.qh-schedule .qd-load-state');
  assert.equal(await agenda.locator('canvas').count(),0);
  assert.equal(await agenda.locator('.qd-load-path > i').count(),2);
  await shot(desktop, 'schedule');
  await button(desktop, '帮你记').click();
  await desktop.locator('.qd-load-state[data-size=page]').filter({hasText:'正在读取笔记'}).waitFor();
  const field = desktop.locator('.qd-load-state[data-size=page] canvas.qd-load-field');
  await desktop.waitForFunction(() => document.querySelector('.qd-load-field')?.width>300);
  assert.equal(desktop.workers().filter(w=>w.url().includes('launchField.worker')).length,1);
  assert.equal(await field.evaluate(c=>c.width*c.height<=1203000),true);
  await desktop.emulateMedia({reducedMotion:'reduce'});
  await field.waitFor({state:'hidden'});
  assert.equal(await desktop.locator('.qd-load-state[data-size=page] .qd-mark').isVisible(),true);
  await desktop.emulateMedia({reducedMotion:'no-preference'});
  await field.waitFor();
  await shot(desktop, 'notes');
  await desktop.evaluate(() => window.openLibrary());
  await desktop.locator('.qd-notes-shell').first().waitFor();
  await field.waitFor({state:'detached'});
  assert.ok(!desktop.workers().some(w=>w.url().includes('launchField.worker')));
  await button(desktop,'首页').click();
  const owner = desktop.locator('.qh-start').getByRole('button',{name:'所属项目',exact:true});
  await owner.waitFor();
  await desktop.evaluate(() => {
    window.quandeckDesktop.readKnowledge = () => new Promise((resolve,reject) => {
      window.finishReading = () => resolve(null);
      window.failReading = () => reject(Error('项目资料暂时不可用'));
    });
  });
  await owner.press('Enter');
  const picker = desktop.getByRole('dialog',{name:'项目与参考资料'});
  const pending = picker.locator('.qd-load-state');
  const empty = picker.getByText('没有匹配的项目。');
  await pending.filter({hasText:'正在读取项目'}).waitFor();
  assert.equal(await empty.count(),0);
  await picker.getByRole('button',{name:'参考项目'}).click();
  await pending.filter({hasText:'正在读取参考资料'}).waitFor();
  await picker.getByLabel('搜索项目').fill('测试资料');
  assert.equal(await empty.count(),0);
  await desktop.evaluate(() => window.failReading());
  await picker.getByRole('alert').filter({hasText:'项目资料暂时不可用'}).waitFor();
  assert.equal(await pending.count(),0);
  assert.equal(await empty.count(),0);
  await picker.getByRole('button',{name:'重新读取'}).press('Enter');
  await pending.waitFor();
  assert.equal(await picker.getByLabel('搜索项目').inputValue(),'测试资料');
  await desktop.evaluate(() => window.finishReading());
  await empty.waitFor();
  assert.equal(await pending.count(),0);
  await desktop.keyboard.press('Escape');
  await picker.waitFor({state:'hidden'});
  await desktop.close();

  for (const reduced of ['system','preference']) {
    const run = await fixture({reducedMotion: reduced === 'system' ? 'reduce' : 'no-preference'});
    await run.addInitScript(pref => {
      if (pref) localStorage.setItem('quandeck.preferences.v1',JSON.stringify({reduceMotion:true}));
      localStorage.setItem('quandeck.reply-draft.v1:test','未发送的本地草稿');
      const data = new Promise(resolve => { window.showRun = resolve; });
      window.quandeckDesktop = {
        platform:'darwin', bootstrap:async () => ({}), onStorageError:() => () => {},
        onRunEvent:callback => { window.notify = callback; return () => { delete window.notify; }; },
        getConnection:async () => ({baseUrl:'http://127.0.0.1:1',token:''}),
        getRun:async () => {
          await data;
          if (!window.retryRead) throw Error('会话读取失败');
          return {runId:'test',title:'本地会话',tool:'codex',status:window.runState || 'waiting_reply',events:[],controls:{canReply:true}};
        },
      };
    }, reduced === 'preference');
    await run.goto(origin + '/?run=test');
    await run.locator('.qd-launch [role=status]').filter({hasText:'正在打开 Agent 会话'}).waitFor();
    assert.deepEqual(await motion(run), []);
    assert.equal(await run.locator('.qd-signal-field').isVisible(),false);
    assert.ok(!run.workers().some(w=>w.url().includes('launchField.worker')));
    assert.equal(await run.locator('.qd-runtime').count(),0);
    await run.evaluate(() => window.showRun());
    await run.getByRole('alert').filter({hasText:'会话读取失败'}).waitFor();
    await run.evaluate(() => { window.retryRead = true; });
    if (reduced === 'system') await button(run,'重新连接').click();
    else await run.evaluate(() => window.notify({runId:'test'}));
    await run.locator('main.qd-runtime').waitFor();
    assert.equal(await run.locator('.qd-launch').count(),0);
    assert.equal(await run.locator('.qd-runtime-error').count(),0);
    assert.equal(await run.evaluate(() => localStorage.getItem('quandeck.reply-draft.v1:test')), '未发送的本地草稿');
    for (const [state, color] of [
      ['waiting_reply','rgb(149, 131, 184)'],
      ['running','rgb(75, 100, 148)'],
      ['failed','rgb(178, 56, 48)'],
      ['done','rgb(36, 112, 77)'],
    ]) {
      await run.evaluate(status => { window.runState = status; window.notify({runId:'test'}); }, state);
      const marker = run.locator('.qd-runtime-status.state-' + state + ' > i');
      assert.equal(await marker.evaluate(node => getComputedStyle(node).backgroundColor),color,state);
    }
    await run.close();
  }

  const home = await fixture({reducedMotion:'reduce'});
  await home.goto(origin);
  await home.locator('[data-welcome] .qh-welcome h1').waitFor();
  assert.equal(await home.getByRole('heading',{level:1}).count(),1);
  await checkHomePalette(home, true);
  for (const [width,height] of [[1440,900],[1200,730],[1024,768],[900,608],[680,560],[390,844],[320,600]]) {
    await home.setViewportSize({width,height});
    const fits = () => home.locator('.qh-start').evaluate(node => {
      const {left,right} = node.getBoundingClientRect();
      const controls = node.querySelectorAll('button,textarea,h1');
      return node.scrollWidth <= node.clientWidth+1 && document.documentElement.scrollWidth <= innerWidth &&
        [...controls].every(el => {
          if (el.closest('[inert]')) return true;
          const rect = el.getBoundingClientRect();
          return !rect.width || (rect.left >= left - 1 && rect.right <= right + 1);
        });
    });
    assert.ok(await fits(), 'welcome actions clipped at ' + width);
    if (width === 900) {
      await button(home,'快捷操作').press('Enter');
      await home.locator('.qh-start .qd-fold-track:not([inert])').waitFor();
      assert.ok(await fits(), 'expanded welcome actions clipped');
      await home.keyboard.press('Escape');
      await home.locator('.qh-start .qd-fold-track[inert]').waitFor({state:'attached'});
    }
    await shot(home, 'welcome-' + width);
  }
  await home.setViewportSize({width:1200,height:730});
  const input = home.locator('.qh-start textarea');
  const lineHeight = (await input.boundingBox()).height;
  await input.fill('第一行\n第二行\n第三行');
  assert.ok((await input.boundingBox()).height > lineHeight);
  await input.fill('');
  assert.equal((await input.boundingBox()).height, lineHeight);
  const connect = button(home,'连接 Agent');
  await connect.focus();
  await home.keyboard.press('Enter');
  await home.locator('.qd-settings-dialog').getByText('Agent 管理',{exact:true}).first().waitFor();
  await home.keyboard.press('Escape');
  await home.locator('.qd-settings-dialog').waitFor({state:'hidden'});
  await home.waitForFunction(() => document.activeElement?.matches('.qh-welcome button'));
  await home.locator('.qds-start select[aria-label="更改本次操作"]').selectOption('record');
  await home.locator('.qds-start textarea').fill('本周回顾');
  await home.locator('.qds-start textarea').press('Enter');
  await home.locator('.qd-notes-shell').first().waitFor();
  await button(home,'首页').click();
  await home.locator('.qh-resume').getByText('本周回顾').first().waitFor();
  assert.equal(await home.locator('[data-welcome]').count(),0);
  await checkHomePalette(home, false);
  await home.reload();
  await home.locator('.qh-resume').getByText('本周回顾').first().waitFor();
  assert.equal(await home.locator('[data-welcome]').count(),0);
  await checkHomePalette(home, false);
  await shot(home, 'returning');
  await home.close();
  assert.deepEqual(errors, []);
  console.log('Launch HTML, selection toolbar, retries, schedule, notes, detached runtime, reduced motion, welcome and returning home passed.');
});
