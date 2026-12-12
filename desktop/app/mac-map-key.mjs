import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { Worker, workerData, parentPort, isMainThread } from 'node:worker_threads';

// A worker keeps a slow or locked user keychain off Electron's UI thread.
// Only the main process receives the result. Nothing is put on a command line.
if (!isMainThread && parentPort && workerData?.kind === 'map-key') {
  try {
    const access = createRequire(import.meta.url)(workerData.moduleFile);
    parentPort.postMessage({ value: access(workerData.operation, workerData.account, workerData.payload) });
  } catch { parentPort.postMessage({error:true}); }
}

export function macMapKeyAccess(moduleFile, profileKeyPath) {
  const account = createHash('sha256').update(profileKeyPath).digest('hex');
  const run = (operation, payload='') => new Promise((resolve,reject) => {
    const worker = new Worker(new URL(import.meta.url), {
      workerData:{kind:'map-key',moduleFile,account,operation,payload}, execArgv:[],
    });
    const failed = () => reject(Error('请在设置的地图服务中授权 QuanDeck 自动加载地图。'));
    worker.once('message', reply => reply.error ? failed() : resolve(reply.value));
    worker.once('error', failed);
    worker.once('exit', failed);
  });
  return {
    read:()=>run('read'),
    renew:()=>run('renew'),
    async save(payload) {
      // An ordinary key rotation needs to change only the value. Replacing an
      // already valid ACL would unnecessarily ask macOS to authorize that edit.
      let previous;
      try { previous = await run('read'); } catch { /* renew trust in Settings */ }
      if (previous !== payload) await run(previous ? 'replace' : 'save',payload);
    },
    clear:()=>run('clear'),
  };
}
