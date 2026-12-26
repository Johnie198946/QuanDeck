import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import {openWorkspace} from './workspace-database.mjs';
import { prepareProjectionFiles, storageDigest } from './storage-maintenance.mjs';

if (!isMainThread && workerData?.job === 'project-memory') {
  const { exportCollaboration } = await import('./workdeck-core.mjs');
  function readProject(project) {
    const db = openWorkspace(workerData.file, new Map(workerData.keys.map(([id,key])=>[id,Buffer.from(key)])), {readOnly:true});
    try {
      db.exec('PRAGMA busy_timeout=5000');
      return db.prepare('SELECT value,revision FROM readable_project_documents WHERE project=?').get(project);
    } finally {
      db.close();
    }
  }
  parentPort.on('message', ({id, project, expectedHash}) => {
    try {
      const row = readProject(project);
      let result;
      if (row) {
        const snapshot = JSON.parse(row.value);
        const hash = storageDigest(snapshot);
        if (!snapshot.project.deletedAt && (!expectedHash || hash === expectedHash))
          result = {revision:row.revision, hash, prepared:prepareProjectionFiles(exportCollaboration(snapshot))};
      }
      parentPort.postMessage({id, result});
    } catch (error) {
      parentPort.postMessage({id, error:String(error.message || error)});
    }
  });
}

export function createProjectionPreparer(file, keys = new Map()) {
  let current, timer, sequence = 0;
  const pending = new Map();
  function idle() {
    if (pending.size) return;
    current?.unref();
    timer = setTimeout(() => {
      const worker = current;
      current = undefined;
      void worker?.terminate();
    }, 30_000);
    timer.unref();
  }
  function start() {
    const worker = new Worker(new URL(import.meta.url), {workerData:{job:'project-memory', file, keys:[...keys]}, execArgv:[]});
    current = worker;
    const failed = error => {
      if (current !== worker) return;
      current = undefined;
      clearTimeout(timer);
      for (const request of pending.values()) request.reject(error);
      pending.clear();
    };
    worker.on('error', failed);
    worker.on('exit', code => failed(Error('项目记忆后台线程已退出（'+code+'）')));
    worker.on('message', ({id, result, error}) => {
      const request = pending.get(id);
      if (!request) return;
      pending.delete(id);
      if (error) request.reject(Error(error));
      else request.resolve(result);
      idle();
    });
    return worker;
  }
  return (project, expectedHash) => new Promise((resolve, reject) => {
    clearTimeout(timer);
    const worker = current ?? start();
    worker.ref();
    const id = ++sequence;
    pending.set(id, {resolve, reject});
    try { worker.postMessage({id, project, expectedHash}); }
    catch (error) { pending.delete(id); reject(error); idle(); }
  });
}
