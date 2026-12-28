import { execFile } from 'node:child_process';
import path from 'node:path';
import { readFile, lstat } from 'node:fs/promises';
import limits from './question-limits.json' with {type:'json'};

// NSOpenPanel creation can synchronously wait on File Provider even when
// Electron's showOpenDialog returns a Promise. Keep AppKit off the main loop.
const script = String.raw`
ObjC.import('AppKit')
function run(argv) {
  const app = $.NSApplication.sharedApplication
  app.setActivationPolicy($.NSApplicationActivationPolicyAccessory)
  const panel = $.NSOpenPanel.openPanel
  const multiple = argv.shift() === 'photos'
  panel.title = multiple ? '选择照片' : '选择封面图片'
  panel.allowedFileTypes = $(argv)
  panel.allowsMultipleSelection = multiple
  panel.canChooseDirectories = false
  panel.canChooseFiles = true
  app.activateIgnoringOtherApps(true)
  $.NSFileHandle.fileHandleWithStandardError.writeData($('ready\n').dataUsingEncoding($.NSUTF8StringEncoding))
  if (Number(panel.runModal) !== Number($.NSModalResponseOK)) return ''
  if (!multiple) return JSON.stringify(ObjC.unwrap(panel.URL.path))
  const urls = panel.URLs, files = []
  for (let i = 0; i < urls.count; i++) files.push(ObjC.unwrap(urls.objectAtIndex(i).path))
  return JSON.stringify(files)
}`;

const pending = new WeakMap();
export function cancelMacCover(owner) {
  pending.get(owner)?.();
}
export async function chooseMacCover(owner, extensions, run = execFile, startupMs = 70000, multiple = false) {
  if (pending.has(owner) || owner.isDestroyed()) return null;

  try {
    return await new Promise((resolve, reject) => {
      const child = run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', script, multiple ? 'photos' : 'cover', ...extensions],
        { encoding: 'utf8', maxBuffer: 65536 }, (error, stdout) => {
          clearTimeout(timer);
          owner.off('closed', cancel);
          if (owner.isDestroyed()) return resolve(null);
          if (!error) {
            if (!stdout.trim()) return resolve(null);
            try {
              const file = JSON.parse(stdout);
              const valid = name => typeof name === 'string' && path.isAbsolute(name);
              if (multiple ? Array.isArray(file) && file.length && file.every(valid) : valid(file)) return resolve(file);
            } catch { /* Ignore malformed helper output. */ }
          }
          reject(Error('无法打开系统图片选择器，请重试或从访达拖入图片。'));
        });
      function cancel() {
        child.kill('SIGKILL');
        resolve(null);
      }
      pending.set(owner, cancel);
      owner.once('closed', cancel);
      // Only bound initialization. Choosing a file has no time limit.
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        reject(Error('系统文件选择器响应较慢，请重试或从访达拖入图片。'));
      }, startupMs);
      let message = '';
      child.stderr.on('data', chunk => {
        message += chunk;
        if (message.includes('ready\n')) clearTimeout(timer);
      });
    });
  } finally {
    pending.delete(owner);
    if (!owner.isDestroyed() && owner.isVisible()) owner.focus();
  }
}

const photoTypes = new Map(Object.entries({
  jpg:'image/jpeg', jpeg:'image/jpeg', png:'image/png', gif:'image/gif',
  webp:'image/webp', heic:'image/heic', heif:'image/heif',
}));
const batches = new WeakMap();

// Paths stay in the main process. Only return one user-selected file per IPC,
// so a large set never becomes a single structured-clone payload.
export async function pickNotePhotos(owner, id, action, run = execFile, startupMs = 15000) {
  if (typeof id !== 'string' || !id || id.length > 80 || owner.isDestroyed()) return null;
  let batch = batches.get(owner);
  if (action === 'open') {
    if (batch || pending.has(owner)) return null;
    const dispose = () => {
      if (batches.get(owner) !== batch) return;
      batches.delete(owner);
      clearTimeout(batch.timer);
      owner.off('closed', dispose);
      if (batch.opening) cancelMacCover(owner);
      batch.controller.abort();
    };
    batch = {id, dispose, opening:true, controller:new AbortController(), total:0};
    batches.set(owner, batch);
    owner.once('closed', dispose);
  } else {
    if (!batch || id !== batch.id) return null;
    if (action === 'cancel') { batch.dispose(); return null; }
    if (action !== 'next' || batch.busy) return null;
  }
  batch.busy = true;
  clearTimeout(batch.timer);
  try {
    if (batch.opening) {
      batch.files = await chooseMacCover(owner, [...photoTypes.keys()], run, startupMs, true);
      batch.opening = false;
      if (!batch.files || batch.controller.signal.aborted) { batch.dispose(); return null; }
      if (batch.files.length > limits.photoCount) throw Error('一次最多选择 '+limits.photoCount+' 张照片，请分批添加。');
    }
    const file = batch.files.shift();
    const type = photoTypes.get(path.extname(file).slice(1).toLowerCase());
    const info = await lstat(file);
    const max = limits.photoFileMegabytes * 1024 * 1024;
    if (!type || !info.isFile() || !info.size || info.size > max) throw Error('请选择有效的 '+limits.photoFileMegabytes+' MB 以内的照片。');
    batch.total += info.size;
    if (batch.total > limits.photoMegabytes * 1024 * 1024) throw Error('照片合计超过 '+limits.photoMegabytes+' MB，请分批添加。');
    const bytes = await readFile(file, {signal:batch.controller.signal});
    if (batch.controller.signal.aborted) return null;
    if (bytes.length !== info.size) throw Error('照片已更改，请重新选择。');
    const remaining = batch.files.length;
    if (remaining) batch.timer = setTimeout(batch.dispose, 60000);
    else batch.dispose();
    return {name:path.basename(file), type, bytes:new Uint8Array(bytes), remaining};
  } catch (error) {
    if (batch.controller.signal.aborted) return null;
    batch.dispose();
    if (error.code) throw Error('无法读取照片，请检查本机文件或从访达拖入。');
    throw error;
  } finally { batch.busy = false; }
}
