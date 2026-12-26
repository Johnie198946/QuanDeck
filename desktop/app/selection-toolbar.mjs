import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import path from 'node:path';

export const selectionDelay = 500;
export const toolbarSize = {width:156, height:56};

// A transparent BrowserWindow still owns a full renderer. Start it on the
// first stable selection, reuse it across a burst, and retire it after idle.
export function selectionPanel({create, address, present, reset, warn, schedule = setTimeout, cancel = clearTimeout}) {
  let panel, requested, release;
  let ready = false, stopped = false;
  function current() {
    return ready && panel && !panel.isDestroyed() ? panel : undefined;
  }
  function retire() {
    cancel(release);
    release = requested = undefined;
    const closing = panel;
    panel = undefined;
    ready = false;
    if (closing && !closing.isDestroyed()) closing.destroy();
  }
  async function show(anchor) {
    if (stopped) return;
    cancel(release);
    release = undefined;
    requested = anchor;
    let opening = panel;
    try {
      if (current()) {
        present(panel, anchor);
        return;
      }
      if (panel) return; // The first load will use the most recent request.
      opening = panel = create();
      opening.once('closed', () => {
        if (opening !== panel) return;
        retire();
        reset();
      });
      await opening.loadURL(address);
      if (opening !== panel || opening.isDestroyed()) return;
      ready = true;
      if (requested) present(opening, requested);
    } catch (error) {
      if (opening !== panel || stopped) return;
      retire();
      reset();
      warn(error);
    }
  }
  return {
    show, current,
    hide() {
      requested = undefined;
      current()?.hide();
      if (!panel || release !== undefined) return;
      release = schedule(retire, 90_000);
      release.unref?.();
    },
    dispose() {
      stopped = true;
      retire();
    },
  };
}

// The observer reports geometry and identity only. Text is copied only after
// the person presses Collect while the source still owns keyboard focus.
export const macSelectionHelper = executable => path.join(path.dirname(executable),'QuanDeckSelectionToolbar');

export function observeExternalSelection({directory, executable, onSelection}) {
  const windowsScript = process.platform === 'win32'
    ? Buffer.from('$Owner = ' + process.pid + '\n' + readFileSync(path.join(directory,'selection-toolbar.ps1'),'utf8'), 'utf16le').toString('base64')
    : undefined;
  const command = windowsScript ? 'powershell.exe' : macSelectionHelper(executable);
  const args = windowsScript
    ? ['-NoLogo','-NoProfile','-NonInteractive','-EncodedCommand',windowsScript]
    : [String(process.pid)];
  const child = spawn(command, args, {stdio:['ignore','pipe','ignore'],windowsHide:true});
  const lines = createInterface({input:child.stdout, crlfDelay:Infinity});
  lines.on('line', line => {
    try {
      const update = JSON.parse(line);
      if (typeof update?.down !== 'boolean') return;
      onSelection(update);
    } catch { /* Ignore malformed observer messages. */ }
  });
  child.on('error', () => onSelection({down:false}));
  child.on('exit', () => onSelection({down:false}));
  return () => { lines.close(); child.kill(); };
}

export function selectionToolbarState({show, hide, pointingAtToolbar, schedule = setTimeout, cancel = clearTimeout}) {
  let pending;
  let selected;
  let visible = false;
  let disposed = false;
  let dismissed;
  function close() {
    cancel(pending);
    pending = undefined;
    if (visible) hide();
    visible = false;
  }
  function update({id, down, ...location}) {
    if (disposed) return;
    if (visible && pointingAtToolbar() && (down || !id || id === selected?.id)) return;
    if (!id || down) {
      close();
      if (!down) dismissed = undefined;
      selected = undefined;
      return;
    }
    if (id === dismissed) return;
    if (id === selected?.id) {
      selected = {id,...location};
      return;
    }
    close();
    selected = {id,...location};
    pending = schedule(() => {
      if (disposed) return;
      pending = undefined;
      visible = true;
      show(selected);
    }, selectionDelay);
  }
  return {
    update,
    // Closing the native window can race the helper's last selection, exit
    // notification and delayed show. Do not call hide() on a disposed panel.
    dispose() {
      if (disposed) return;
      disposed = true;
      cancel(pending);
      pending = selected = dismissed = undefined;
      visible = false;
    },
    collect() {
      if (!selected || !visible) return false;
      const id = selected.id;
      dismissed = id;
      selected = undefined;
      close();
      return id;
    },
    reset() {
      close();
      selected = undefined;
      dismissed = undefined;
    },
  };
}

export function boundSelectionToolbar(anchor, workArea) {
  const {width,height} = toolbarSize;
  const x = Math.min(Math.max(Math.round(anchor.x - width / 2),workArea.x),workArea.x + workArea.width - width);
  const above = Math.round(anchor.y - height);
  const below = Math.round(anchor.bottom ?? anchor.y) + 4;
  const y = Math.max(workArea.y, Math.min(above >= workArea.y ? above : below, workArea.y + workArea.height - height));
  return {x,y,width,height};
}
