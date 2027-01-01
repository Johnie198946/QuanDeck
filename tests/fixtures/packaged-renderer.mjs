import assert from 'node:assert/strict';
import {readdir, stat} from 'node:fs/promises';
import {join, resolve, sep} from 'node:path';

const root = resolve(process.env.QUANDECK_RENDERER_DIR || 'dist');
export const origin = 'http://127.0.0.1:4173';
const repository = (await readdir(join(root, 'assets'))).filter(file => /^repository-.*\.js$/.test(file));
assert.equal(repository.length, 1, 'Build the desktop renderer first');

// Count the actual startup requests. A page folded back into an eager bundle
// can disappear from the chunk names while still increasing the first load.
export async function checkAssetSize(assets, maxMiB) {
  const files = [...assets].filter(file => /\.(js|css)$/.test(file));
  const sizes = await Promise.all(files.map(file => stat(join(root, 'assets', file))));
  const bytes = sizes.reduce((total, file) => total + file.size, 0);
  assert.ok(bytes > 0 && bytes <= maxMiB * 1024 ** 2, `loaded scripts and styles: ${bytes} bytes`);
}

export async function serveRenderer(page) {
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

export async function serveWorkspace(page, scenario) {
  const {errors, assets} = await serveRenderer(page);
  await page.addInitScript(({scenario, module}) => {
    let store;
    const ready = new Promise(resolve => { window.finishLoad = resolve; });
    window.quandeckDesktop = {
      platform:'darwin',
      bootstrap:async () => {
        store = (await import(module)).localDataSource;
        if (scenario === 'projects' || scenario === 'tray') {
          const a = await store.createProject({name:'一号展馆'});
          const b = await store.createProject({name:'二号展馆'});
          if (scenario === 'tray') {
            const target = async (projectId, text) => {
              const {taskId} = await store.createTaskWithAttachments(text, [], projectId);
              if (!taskId) throw Error('Missing fixture task');
              return {projectId, taskId, view:'tasks'};
            };
            window.trayTargets = [
              await target(a.projectId, '检查一号馆传单'),
              await target(b.projectId, '清点二号馆桌椅'),
            ];
          }
          await store.switchProject(a.projectId);
          window.nextProject = b.projectId;
          window.switches = [];
        }
        return {};
      },
      getConnection:async () => ({baseUrl:'http://127.0.0.1:1',token:''}),
      onStorageError:() => () => {}, onRunEvent:() => () => {},
      onNavigate:listener => {
        window.fromTray = listener;
        return () => { delete window.fromTray; };
      },
      onSnapshot:fn => store.subscribe(fn),
      command:async (name, args) => {
        if (scenario === 'projects' && name === 'switchProject') window.switches.push(args[0]);
        if (name === 'load' && scenario === 'slow') await ready;
        if (name === 'load' && scenario === 'error' && !window.retry) throw Error('读取失败');
        return store[name](...args);
      },
      readKnowledge:async () => null,
    };
  }, {scenario, module:'/assets/' + repository[0]});

  return {errors, assets};
}
