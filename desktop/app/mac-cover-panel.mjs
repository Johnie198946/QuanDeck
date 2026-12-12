import { execFile } from 'node:child_process';
import path from 'node:path';

// NSOpenPanel creation can synchronously wait on File Provider even when
// Electron's showOpenDialog returns a Promise. Keep AppKit off the main loop.
const script = String.raw`
ObjC.import('AppKit')
function run(argv) {
  const app = $.NSApplication.sharedApplication
  app.setActivationPolicy($.NSApplicationActivationPolicyAccessory)
  const panel = $.NSOpenPanel.openPanel
  panel.title = '选择封面图片'
  panel.allowedFileTypes = $(argv)
  panel.allowsMultipleSelection = false
  panel.canChooseDirectories = false
  panel.canChooseFiles = true
  app.activateIgnoringOtherApps(true)
  $.NSFileHandle.fileHandleWithStandardError.writeData($('ready\n').dataUsingEncoding($.NSUTF8StringEncoding))
  return Number(panel.runModal) === Number($.NSModalResponseOK) ? JSON.stringify(ObjC.unwrap(panel.URL.path)) : ''
}`;

const pending = new WeakMap();
export function cancelMacCover(owner) {
  pending.get(owner)?.();
}
export async function chooseMacCover(owner, extensions, run = execFile, startupMs = 70000) {
  if (pending.has(owner) || owner.isDestroyed()) return null;

  try {
    return await new Promise((resolve, reject) => {
      const child = run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', script, ...extensions],
        { encoding: 'utf8', maxBuffer: 65536 }, (error, stdout) => {
          clearTimeout(timer);
          owner.off('closed', cancel);
          if (owner.isDestroyed()) return resolve(null);
          if (!error) {
            if (!stdout.trim()) return resolve(null);
            try {
              const file = JSON.parse(stdout);
              if (typeof file === 'string' && path.isAbsolute(file)) return resolve(file);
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
