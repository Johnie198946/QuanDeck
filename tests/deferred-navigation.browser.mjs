// Run after pnpm build. Exercise the packaged page and stylesheet boundaries.
import assert from 'node:assert/strict';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';
import {origin, checkAssetSize, serveRenderer, serveWorkspace} from './fixtures/packaged-renderer.mjs';

// Opening the directory must not load the editor or the travel workbench.
// Starting a press may load code, but it cannot select or edit a note.
async function checkLibrary(page, scenario) {
  const {assets, errors} = await serveRenderer(page);
  const key = 'quandeck.personal-knowledge.v1';
  const notes = ['第一篇的正文', '第二篇的正文'].map((body, i) => {
    const at = new Date(Date.UTC(2026, 4, 2 - i)).toISOString();
    return {id:'example-' + i, title:'示例 ' + i, body, createdAt:at, updatedAt:at,
      revision:1, attachments:[], history:[], expansions:[]};
  });
  await page.addInitScript(({key, notes}) => {
    localStorage.setItem(key, JSON.stringify({schema:1, decisions:[], notes}));
  }, {key,notes});
  const delayed = scenario === 'cancel';
  const match = delayed ? '**/UnifiedNote-*.js' : '**/NoteEditor-*.css';
  let resume, blocked = true, requests = 0;
  const ready = new Promise(resolve => { resume = resolve; });
  await page.route(match, async route => {
    requests++;
    if (delayed) await ready;
    else if (blocked) return route.abort();
    await route.fallback();
  });
  await page.goto(origin);
  const nav = page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'帮你记',exact:true});
  await nav.waitFor();
  await page.locator('.qd-launch').waitFor({state:'detached'});
  const initial = new Set(assets);
  await nav.click();
  const first = page.locator('[data-library-id="example-0"]');
  const second = page.locator('[data-library-id="example-1"]');
  const editor = page.locator('.qd-writer-content:visible').first();
  await second.waitFor();
  await first.hover();
  const extra = [...assets].filter(item => !initial.has(item));
  assert.deepEqual(extra.filter(f => /^(NoteEditor|UnifiedNote|StudioWorkspace|TripPlanner)-/.test(f)), []);
  await checkAssetSize(extra, 0.6);
  assert.equal(requests, 0);
  const read = () => page.evaluate(k => localStorage.getItem(k),key);
  const before = await read();
  if (delayed) {
    try {
      const fetching = page.waitForRequest(match, {timeout:5000});
      await page.mouse.down();
      await fetching;
      await page.mouse.move(2,2);
      await page.mouse.up();
      assert.ok(await first.isVisible());
      assert.equal(await editor.count(), 0);
      assert.equal(await read(), before);
      await second.press('Enter');
      await second.waitFor({state:'hidden'});
    } finally {
      resume();
    }
  } else {
    await second.click();
    const retry = page.getByRole('button',{name:'重试',exact:true});
    await retry.waitFor({timeout:9000});
    blocked = false;
    await retry.click();
  }
  await editor.waitFor({timeout:12000});
  assert.equal(await editor.innerText(),notes[1].body);
  assert.equal(await read(),before);
  if (delayed) assert.equal(requests,1);
  else assert.ok(requests >= 2);
  assert.deepEqual(errors,[]);
  return editor.evaluate(el => Math.round(el.getBoundingClientRect().width));
}

const widths = [];
for (const scenario of ['cancel','style']) {
  widths.push(await withIsolatedPage({viewport:{width:1280,height:800},serviceWorkers:'block',reducedMotion:'reduce'},
    page => checkLibrary(page,scenario)));
}
assert.ok(widths[0]>0 && widths[0] === widths[1]);
console.log('Directory stays light, aborted presses do not navigate and the selected note survives stylesheet retry.');


async function checkProjectPress(page) {
  const {errors} = await serveWorkspace(page,'projects');
  const switches = () => page.evaluate(() => window.switches);
  const cancel = async (button, pattern) => {
    await button.hover();
    const started = page.waitForRequest(pattern,{timeout:8000});
    await page.mouse.down();
    try {
      await started;
      await page.mouse.move(2,2);
    } finally {
      await page.mouse.up();
    }
    assert.deepEqual(await switches(),[]);
  };
  await page.goto(origin);
  const nav = page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'帮你管',exact:true});
  await nav.waitFor();
  await page.locator('.qd-launch').waitFor({state:'detached'});
  await cancel(nav,'**/ProjectInboxReview-*.js');
  assert.ok(await page.locator('.qh-start textarea').isVisible());
  await nav.press('Enter');
  const project = page.locator('main.qdesk').getByRole('button',{name:'打开项目：二号展馆',exact:true});
  await cancel(project,'**/ProjectSpace-*.js');
  assert.ok(await project.isVisible());
  await project.press('Enter');
  await page.locator('main.qspace .qdesk-overview').waitFor();
  assert.deepEqual(await switches(),[await page.evaluate(()=>window.nextProject)]);
  assert.deepEqual(errors,[]);
  console.log('Preparing project code cannot switch the active project. Only activation switches it once.');
}
await withIsolatedPage({viewport:{width:1280,height:800},serviceWorkers:'block',reducedMotion:'reduce'}, checkProjectPress);


// Notes and project management share a stylesheet. A cancelled press can
// leave the first request in flight or failed before the second entry starts.
async function checkSharedStyle(page, delayed) {
  const {errors} = await serveWorkspace(page,'projects');
  const style = '**/project-inbox-review-*.css';
  const chunk = '**/ProjectInboxReview-*.js';
  let resume, requests = 0;
  const gate = new Promise(resolve => { resume = resolve; });
  await page.addInitScript(() => {
    window.sharedStyles = [];
    for (const type of ['load','error']) document.addEventListener(type, event => {
      if (event.target instanceof HTMLLinkElement && event.target.href.includes('/project-inbox-review-'))
        window.sharedStyles.push(type);
    },true);
  });
  await page.route(style, async route => {
    if (++requests === 1) {
      if (!delayed) return route.abort();
      await gate;
    }
    await route.fallback();
  });
  const nav = page.getByRole('navigation',{name:'主导航'});
  const notes = nav.getByRole('button',{name:'帮你记',exact:true});
  const project = nav.getByRole('button',{name:'帮你管',exact:true});
  const desk = page.locator('main.qdesk');
  try {
    await page.goto(origin);
    await nav.waitFor();
    await page.locator('.qd-launch').waitFor({state:'detached'});
    await notes.hover();
    await Promise.all([page.waitForRequest(style),page.mouse.down()]);
    await page.mouse.move(2,2);
    await page.mouse.up();
    assert.ok(await page.locator('.qh-start textarea').isVisible());
    if (delayed) {
      // An unrelated dialog must not wait for the library.
      await page.getByRole('button',{name:'设置',exact:true}).click();
      await page.locator('#qd-account-menu').getByRole('button',{name:'个人资料'}).click();
      await page.locator('dialog.qd-settings-dialog[open]').getByRole('button',{name:'关闭我的设置'}).click();
    } else {
      await page.waitForFunction(() => window.sharedStyles[0] === 'error');
    }
    const [response] = await Promise.all([page.waitForResponse(chunk), project.click()]);
    await response.finished();
    if (delayed) {
      await page.evaluate(async url => {
        await import(url);
        await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
      },response.url());
      assert.equal(await desk.count(),0);
    }
  } finally {
    resume();
  }
  await desk.waitFor();
  assert.equal(requests,delayed ? 1 : 2);
  assert.deepEqual(await page.evaluate(() => window.sharedStyles), delayed ? ['load'] : ['error','load']);
  assert.equal(await page.locator('link[rel="stylesheet"][href*="project-inbox-review-"]').count(),1);
  assert.deepEqual(await page.evaluate(() => window.switches),[]);
  assert.deepEqual(errors,[]);
}
for (const delayed of [true,false]) {
  await withIsolatedPage({viewport:{width:1280,height:800},serviceWorkers:'block',reducedMotion:'reduce'},
    page => checkSharedStyle(page,delayed));
}
console.log('Shared styles load once, retry after a failed press and leave unrelated dialogs usable.');

// Keep an explicit shortcut alive across a cold import. A new action while
// loading must still win, even when both screens use the same composer kind.
async function checkConversationFocus(page, scenario) {
  const {errors} = await serveWorkspace(page,'reduce');
  await page.clock.install();
  const chunk = '**/NotesPage-*.js';
  let resume;
  const gate = new Promise(resolve => { resume = resolve; });
  await page.route(chunk, async route => { await gate; await route.fallback(); });
  const button = name => page.getByRole('button',{name,exact:true});
  const field = page.getByRole('textbox',{name:'写下想法',exact:true});
  const rail = button('打开对话');
  const home = page.getByRole('navigation',{name:'主导航'}).getByRole('button',{name:'首页'});
  const focused = node => node.evaluate(el => document.activeElement === el);
  try {
    await page.goto(origin);
    await home.waitFor();
    await page.locator('.qd-launch').waitFor({state:'detached'});
    await field.fill('首页草稿');
    await button('展开导航').click();
    await page.locator('.qr-desk-drawer').getByRole('button',{name:'帮你找',exact:true}).click();
    await field.waitFor({state:'hidden'});
    await Promise.all([page.waitForRequest(chunk),rail.click()]);
    if (scenario === 'slow') await page.clock.fastForward(4000);
    if (scenario === 'cancel') {
      await home.click();
      await field.waitFor();
    }
    if (scenario === 'interrupt') await page.keyboard.press('ArrowLeft');
    const loaded = page.waitForResponse(chunk);
    resume();
    await loaded;
    await field.waitFor();
    // Wait past the focus frame to catch a late callback from an older request.
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() =>
      requestAnimationFrame(() => requestAnimationFrame(() => done())))));
    const expected = {cancel:home, slow:field, interrupt:rail};
    assert.ok(await focused(expected[scenario]), scenario);
    assert.equal(await field.inputValue(),scenario === 'cancel' ? '首页草稿' : '');
    assert.deepEqual(errors,[]);
  } finally {
    resume();
  }
}
for (const scenario of ['slow','cancel','interrupt']) {
  await withIsolatedPage({viewport:{width:1440,height:900},serviceWorkers:'block',reducedMotion:'reduce'},
    page => checkConversationFocus(page,scenario));
}
console.log('Conversation focus survives slow loading and yields to new navigation or input.');

// The store has accepted the switch. Only its reply (or the following read)
// is late. A newer page or tray request must win without undoing that switch.
async function checkTrayNavigation(page, delay, next) {
  const {errors} = await serveWorkspace(page, 'tray');
  await page.goto(origin);
  const notes = page.locator('nav[aria-label="主导航"]').getByRole('button',{name:'帮你记',exact:true});
  const workspace = page.locator('section.qd-ws');
  await notes.waitFor();
  await page.waitForFunction(() => !!window.fromTray);
  await page.evaluate(({delay, next}) => {
    const host = window.quandeckDesktop;
    const command = host.command;
    const gate = new Promise(resolve => { window.resumeSelection = resolve; });
    window.trayCalls = [];
    window.addEventListener('quandeck:show-journal', () => window.trayCalls.push('journal'));
    host.command = async (name, args) => {
      window.trayCalls.push(name);
      const result = await command(name, args);
      if (name === delay && !window.selectionHeld) {
        window.selectionHeld = true;
        await gate;
      }
      return result;
    };
    const target = window.trayTargets[1];
    window.fromTray(next === 'plan' ? {...target, view:'plan'} : target);
  }, {delay, next});
  await page.waitForFunction(() => window.selectionHeld);
  if (next === 'other') {
    await page.evaluate(() => window.fromTray(window.trayTargets[0]));
    await workspace.getByText('检查一号馆传单',{exact:true}).first().waitFor();
  } else {
    await notes.click();
    await page.locator('.qr-record-page').waitFor();
  }
  // Read through the same store after releasing the pending callback.
  const {calls, active, expected} = await page.evaluate(async next => {
    window.resumeSelection();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const active = await window.quandeckDesktop.command('load', []);
    return {calls:window.trayCalls, active:active.project.id, expected:window.trayTargets[next === 'other' ? 0 : 1].projectId};
  }, next);
  assert.equal(active, expected);
  assert.equal(calls.filter(name => name === 'switchProject').length, next === 'other' ? 2 : 1);
  assert.equal(calls.filter(name => name === 'journal').length, next === 'other' ? 1 : 0);
  assert.ok(!calls.includes('ensureTaskPlan'));
  if (next === 'other') {
    assert.match(await workspace.getAttribute('aria-label'), /检查一号馆传单/);
  } else {
    assert.equal(await notes.getAttribute('aria-current'), 'page');
    assert.equal(await workspace.count(), 0);
    // A fresh request for the same task still opens it and Back works.
    await page.evaluate(() => window.fromTray(window.trayTargets[1]));
    await workspace.waitFor();
    assert.match(await workspace.getAttribute('aria-label'), /清点二号馆桌椅/);
  }
  await workspace.getByRole('button',{name:'返回上一页',exact:true}).click();
  await workspace.waitFor({state:'detached'});
  assert.deepEqual(errors, []);
}
for (const [delay,next] of [['switchProject','notes'], ['load','notes'], ['switchProject','plan'], ['load','other']]) {
  await withIsolatedPage({viewport:{width:1280,height:800},serviceWorkers:'block',reducedMotion:'reduce'},
    page => checkTrayNavigation(page,delay,next));
}
console.log('Late tray navigation respects the new page, the current project and the latest task.');
