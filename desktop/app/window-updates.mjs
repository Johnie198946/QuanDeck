// Each of these messages tells a view to re-read authoritative data. Nothing
// here carries a command, reply fragment, permission request or reminder.
const invalidations = new Set(['snapshot-invalidated', 'knowledge-changed', 'activity-review-changed']);

export function windowUpdates(window) {
  // A window created with show:false still needs its normal initial reads.
  // Pause only after an explicit minimize/hide, never on blur or occlusion.
  let pending;
  const pause = () => { pending ??= new Map(); };
  function resume() {
    if (!pending || window.isDestroyed() || window.isMinimized()) return;
    const latest = pending;
    pending = undefined;
    for (const [name, value] of latest) window.webContents.send(name, value);
  }
  window.on('minimize', pause);
  window.on('hide', pause);
  window.on('show', resume);
  window.on('restore', resume);
  window.on('focus', resume);
  return (name, value) => {
    if (window.isDestroyed()) return;
    if (pending && invalidations.has(name)) pending.set(name, value);
    else window.webContents.send(name, value);
  };
}

// Replacing the bundle leaves the old Electron process and its JS alive.
// Check on return to the app, without polling or interrupting running turns.
export function installedVersionNotice(running, readInstalled, show) {
  let checking = false, announced;
  return async () => {
    if (checking) return;
    checking = true;
    try {
      const {name, version} = JSON.parse(await readInstalled());
      if (name !== 'quandeck' || typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) return;
      if (version === running) { announced = undefined; return; }
      if (version !== announced && await show({running, version})) announced = version;
    } catch {
      // An installer can temporarily move the bundle. Retry on the next focus.
    } finally {
      checking = false;
    }
  };
}
