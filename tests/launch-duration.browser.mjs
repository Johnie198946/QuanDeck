// Run after pnpm build. Measure the packaged renderer, independently of the
// dev server's module transforms. All requests stay in the test context.
import assert from 'node:assert/strict';
import {readdir} from 'node:fs/promises';
import {join, resolve, sep} from 'node:path';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';

const root = resolve(process.env.QUANDECK_RENDERER_DIR || 'dist');
const origin = 'http://127.0.0.1:4173';
const repository = (await readdir(join(root, 'assets'))).filter(file => /^repository-.*\.js$/.test(file));
assert.equal(repository.length, 1, 'Build the desktop renderer first');

async function checkIntro(page, scenario) {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    const file = resolve(root, '.' + (url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)));
    if (url.origin !== origin || !file.startsWith(root + sep)) return route.abort();
    return route.fulfill({path:file});
  });
  await page.addInitScript(({scenario, module}) => {
    let store;
    const ready = new Promise(resolve => { window.finishLoad = resolve; });
    window.quandeckDesktop = {
      platform:'darwin',
      bootstrap:async () => {
        store = (await import(module)).localDataSource;
        return {};
      },
      getConnection:async () => ({baseUrl:'http://127.0.0.1:1',token:''}),
      onStorageError:() => () => {}, onNavigate:() => () => {}, onRunEvent:() => () => {},
      onSnapshot:fn => store.subscribe(fn),
      command:async (name, args) => {
        if (name === 'load' && scenario === 'slow') await ready;
        if (name === 'load' && scenario === 'error' && !window.retry) throw Error('读取失败');
        return store[name](...args);
      },
      readKnowledge:async () => null,
    };
  }, {scenario, module:'/assets/' + repository[0]});

  await page.goto(origin);
  const screen = page.locator('.qd-launch');
  const input = page.locator('.qh-start textarea');
  if (scenario === 'slow') {
    await page.waitForFunction(() => performance.now() >
      (performance.getEntriesByName('first-contentful-paint', 'paint')[0]?.startTime ?? 0) + 4200);
    await screen.getByRole('status').filter({hasText:'正在打开工作台'}).waitFor();
    assert.equal(await input.count(), 0);
    await page.evaluate(() => window.finishLoad());
  } else if (scenario === 'error') {
    await screen.getByRole('alert').filter({hasText:'读取失败'}).waitFor({timeout:2000});
    await page.evaluate(() => { window.retry = true; });
    await screen.getByRole('button',{name:'重新连接'}).click();
  } else {
    await input.waitFor({state:'attached'});
    assert.ok(await input.evaluate(node => !!node.closest('[inert]')), 'the covered workbench cannot take focus');
    await screen.locator('.qd-signal-field').waitFor();
    if (scenario === 'skip') await page.keyboard.press('Escape');
    if (scenario === 'reduce') await page.emulateMedia({reducedMotion:'reduce'});
  }
  await screen.waitFor({state:'detached', timeout:scenario === 'cold' ? 5500 : 1500});
  const elapsed = await page.evaluate(() =>
    performance.now() - (performance.getEntriesByName('first-contentful-paint', 'paint')[0]?.startTime ?? 0));
  if (scenario === 'cold') {
    assert.ok(elapsed >= 3000 && elapsed <= 5000, 'cold launch duration: ' + elapsed);
    await page.reload();
    await input.waitFor({state:'attached'});
    await screen.waitFor({state:'detached', timeout:1500});
  }
  await input.focus();
  assert.equal(await input.evaluate(node => node === document.activeElement),true);
  assert.ok(!page.workers().some(worker => worker.url().includes('launchField.worker')));
  assert.deepEqual(errors,[]);
  console.log('Launch', scenario, Math.round(elapsed), 'ms since first paint');
}

for (const scenario of ['cold', 'slow', 'skip', 'reduce', 'error']) {
  await withIsolatedPage({viewport:{width:1280,height:800},serviceWorkers:'block',reducedMotion:'no-preference'},
    page => checkIntro(page, scenario));
}
