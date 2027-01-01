// Run after pnpm build. Measure the packaged renderer, independently of the
// dev server's module transforms. All requests stay in the test context.
import assert from 'node:assert/strict';
import {readdir, stat} from 'node:fs/promises';
import {join, resolve, sep} from 'node:path';
import {withIsolatedPage} from './fixtures/isolated-chromium.mjs';

const root = resolve(process.env.QUANDECK_RENDERER_DIR || 'dist');
const origin = 'http://127.0.0.1:4173';
const repository = (await readdir(join(root, 'assets'))).filter(file => /^repository-.*\.js$/.test(file));
assert.equal(repository.length, 1, 'Build the desktop renderer first');

// Count the actual startup requests. A page folded back into an eager bundle
// can disappear from the chunk names while still increasing the first load.
async function checkStartupSize(assets, maxMiB) {
  const files = [...assets].filter(file => /\.(js|css)$/.test(file));
  const sizes = await Promise.all(files.map(file => stat(join(root, 'assets', file))));
  const bytes = sizes.reduce((total, file) => total + file.size, 0);
  assert.ok(bytes > 0 && bytes <= maxMiB * 1024 ** 2, `startup scripts and styles: ${bytes} bytes`);
}

async function serveRenderer(page) {
  const errors = [];
  const assets = new Set();
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    const file = resolve(root, '.' + (url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)));
    if (url.origin !== origin || !file.startsWith(root + sep)) return route.abort();
    if (url.pathname.startsWith('/assets/')) assets.add(url.pathname.slice(8));
    return route.fulfill({path:file});
  });
  return {errors, assets};
}

async function serveWorkspace(page, scenario) {
  const {errors, assets} = await serveRenderer(page);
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

  return {errors, assets};
}

async function checkIntro(page, scenario) {
  const {errors, assets} = await serveWorkspace(page, scenario);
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
  assert.deepEqual([...assets].filter(file =>
    /^(RuntimeConsole|runtime|NotesPage|ProjectSpace|SettingsDialog|WorkReports|SentenceMaker|journey-ink|AgentWelcome|ProductMonitor|ProjectCreatePage|TemporaryConversation|WorkArrangementDialog)-/.test(file)), []);
  await checkStartupSize(assets, 5);
  assert.deepEqual(errors,[]);
  console.log('Launch', scenario, Math.round(elapsed), 'ms since first paint');
}

for (const scenario of ['cold', 'slow', 'skip', 'reduce', 'error']) {
  await withIsolatedPage({viewport:{width:1280,height:800},serviceWorkers:'block',reducedMotion:'no-preference'},
    page => checkIntro(page, scenario));
}

// CSS and JS requests fail independently. A retry has to restore both,
// without reloading the originating window or submitting its draft.
async function checkSettings(page, scenario) {
  const {errors} = await serveWorkspace(page, 'reduce');
  let blocked = true, requests = 0, resume;
  const delayed = new Promise(resolve => { resume = resolve; });
  await page.route('**/SettingsDialog-*.' + (scenario === 'style' ? 'css' : 'js'), async route => {
    requests++;
    if (blocked && scenario !== 'delay') return route.abort();
    if (blocked) await delayed;
    await route.fallback();
  });
  await page.goto(origin);
  await page.locator('.qd-launch').waitFor({state:'detached'});
  const draft = page.locator('.qh-start textarea');
  await draft.fill('未提交的草稿');
  const trigger = page.getByRole('button',{name:'设置',exact:true});
  const open = async () => {
    await trigger.click();
    await page.locator('#qd-account-menu').getByRole('button',{name:'个人资料'}).click();
  };
  assert.equal(requests,0);
  await open();
  if (scenario === 'delay') {
    const loading = page.getByRole('dialog',{name:'正在打开我的设置'});
    try {
      await loading.waitFor();
      await page.keyboard.press('Escape');
      await loading.waitFor({state:'detached'});
      assert.ok(await trigger.evaluate(node => node === document.activeElement));
    } finally {
      blocked = false;
      resume();
    }
    await open();
  } else {
    const retry = page.getByRole('button',{name:'重试',exact:true});
    await retry.waitFor();
    blocked = false;
    await retry.click();
  }
  const dialog = page.locator('dialog.qd-settings-dialog[open]');
  await dialog.waitFor();
  const width = await dialog.evaluate(node => getComputedStyle(node).width);
  if (scenario !== 'delay') assert.ok(requests >= 2);
  await dialog.getByRole('button',{name:'关闭我的设置'}).click();
  await dialog.waitFor({state:'detached'});
  assert.equal(await draft.inputValue(),'未提交的草稿');
  assert.ok(await trigger.evaluate(node => node === document.activeElement));
  assert.deepEqual(errors,[]);
  return width;
}

const sizes = [];
for (const scenario of ['delay','script','style']) {
  sizes.push(await withIsolatedPage({viewport:{width:1280,height:800}, serviceWorkers:'block', reducedMotion:'reduce'},
    page => checkSettings(page, scenario)));
}
assert.equal(new Set(sizes).size,1,'settings recover their original layout on retry');
console.log('Deferred settings preserve focus, drafts and layout after cancellation or retry');

// A run window has no WorkdeckProvider. It may consult live recipients but
// must not read a project or transfer the conversation on selection alone.
async function prepareHandoff(page, status) {
  const {errors, assets} = await serveRenderer(page);
  await page.addInitScript(status => {
    const profiles = ['codex', 'claude', 'hermes'].map(tool => ({
      id:tool, tool, agentId:tool, displayName:tool, scope:'application', projectPath:'',
      connectionId:'fixture-' + tool, capabilities:{dispatch:true},
    }));
    window.operations = [];
    let connections = profiles.slice(0,2);
    window.disconnectRecipient = () => {
      connections = profiles.slice(0,1);
      window.dispatchEvent(new Event('quandeck:gateway-settings'));
    };
    window.quandeckDesktop = {
      platform:'darwin', bootstrap:async () => ({'quandeck.configured-agents.v1': JSON.stringify(profiles)}),
      getConnection:async () => ({baseUrl:'http://127.0.0.1:1',token:''}),
      onStorageError:() => () => {}, onRunEvent:() => () => {},
      command:async name => { window.operations.push(name); throw Error('不应读取项目'); },
      controlRun:async (_, action) => { window.operations.push(action); },
      agentGateway:async path => {
        if (path !== '/v1/connections') window.operations.push(path);
        return {connections};
      },
      getRun:async runId => ({
        runId, projectId:'synthetic', taskId:'task', title:'核对清单', tool:'codex', agentId:'codex',
        status, purpose:'execution', controls:{canReply:true},
        events:[{id:'reply', at:'2026-01-02T08:00:00Z', message:{id:'m',role:'assistant',text:'请核对清单。'}}],
      }),
    };
  }, status);
  await page.goto(origin + '/?run=isolated');
  const composer = page.locator('#runtime-reply');
  await composer.fill('尚未发送的补充');
  const trigger = page.locator('.qd-runtime-message.is-agent .qd-chat-agent.is-author');
  await trigger.click();
  assert.equal(await page.getByRole('menuitemradio').count(),2);
  await page.getByRole('menuitemradio',{name:/claude/i}).click();
  const transfer = page.getByRole('button',{name:'转交并发送'});
  await transfer.waitFor();
  assert.ok(await transfer.isEnabled());
  assert.deepEqual(await page.evaluate(() => window.operations),[]);
  return {composer, transfer, errors, assets};
}

await withIsolatedPage({serviceWorkers:'block', reducedMotion:'reduce'}, async page => {
  const {composer, transfer, errors, assets} = await prepareHandoff(page, 'waiting_reply');
  await page.evaluate(() => window.disconnectRecipient());
  await page.getByText('连接已变化，请重新选择').waitFor();
  assert.ok(await transfer.isDisabled());
  await page.getByRole('button',{name:'取消转交'}).click();
  assert.equal(await composer.inputValue(),'尚未发送的补充');
  assert.deepEqual(await page.evaluate(() => window.operations),[]);
  assert.deepEqual([...assets].filter(file => /^(App|workbench|repository|journey-ink)-/.test(file)),[]);
  await checkStartupSize(assets, 3);
  assert.deepEqual(errors,[]);
  console.log('Standalone run blocks a disconnected recipient and preserves the unsent draft on cancellation');
});

await withIsolatedPage({serviceWorkers:'block', reducedMotion:'reduce'}, async page => {
  const {transfer, errors} = await prepareHandoff(page, 'paused');
  await page.evaluate(() => {
    const at='2026-01-02T08:00:00Z';
    const task={id:'task', title:'核对清单', owner:'agent', sessionIds:['original'], inputs:[], createdAt:at};
    const original={id:'original', agentId:'codex', taskId:task.id, status:'paused', origin:'dispatch',
      dispatchPhase:'acknowledged', lastActivity:at, rounds:[], subAgents:[],
      runtime:{projectId:'synthetic', taskId:task.id, purpose:'execution', runId:'isolated'}};
    const snapshot={
      version:1, project:{id:'synthetic', name:'核对材料'}, tasks:{task}, sessions:{original},
      agents:['codex','claude'].map(id=>({id, name:id})), journal:{blocks:[{kind:'task', taskId:task.id}]},
      plans:[], activity:[], orchestrations:{}, outputs:{}, ideaPlans:{},
    };
    window.quandeckDesktop.command = async (name,args) => {
      window.operations.push([name,...args]);
      if (name==='listProjects') return [structuredClone(snapshot)];
      if (name==='addTaskInput') {
        task.inputs.push({id:args[3], text:args[2], at});
      } else if (name==='handoffSession') {
        snapshot.sessions.next={...original, id:'next', agentId:args[1], lastActivity:'2026-01-02T08:01:00Z',
          status:'running', runtime:{...original.runtime, runId:'new-run', taskInputIds:task.inputs.map(input=>input.id)}};
        original.status='cancelled';
        original.runtime.handedOffTo='next';
        task.sessionIds.push('next');
      } else throw Error('意外命令 ' + name);
      snapshot.version++;
      return {ok:true};
    };
    window.quandeckDesktop.openRun = async id => { window.operations.push(['openRun',id]); };
  });
  await transfer.click();
  await page.waitForFunction(() => window.operations.some(([name])=>name==='openRun'), null, {timeout:5000});
  const calls = await page.evaluate(() => window.operations);
  const reads = calls.filter(([name])=>name==='listProjects');
  assert.ok(reads.length >= 2 && reads.every(([,id])=>id==='synthetic'));
  const writes = calls.filter(([name])=>name!=='listProjects');
  assert.deepEqual(writes.map(row=>row[0]),['addTaskInput','handoffSession','openRun']);
  assert.deepEqual(writes[0].slice(1,4),['synthetic','task','尚未发送的补充']);
  assert.match(writes[0][4],/^qps-send-/);
  assert.deepEqual(writes[1].slice(1,3),['original','claude']);
  assert.equal(writes[2][1],'new-run');
  assert.deepEqual(errors,[]);
  console.log('Confirmed handoff saves one input to the original task and opens the acknowledged successor');
});
