import test from 'node:test';
import assert from 'node:assert/strict';
import {boundSelectionToolbar, selectionPanel, selectionToolbarState} from './app/selection-toolbar.mjs';

function panels() {
  const opened = [], shown = [], errors = [], timers = new Set();
  let resets = 0;
  const panel = selectionPanel({
    address: 'local-toolbar',
    create() {
      const load = Promise.withResolvers();
      const win = {
        load, hidden: 0, destroyed: false,
        loadURL(url) { assert.equal(url, 'local-toolbar'); return load.promise; },
        once(name, close) { assert.equal(name, 'closed'); this.close = close; },
        hide() { this.hidden++; },
        isDestroyed() { return this.destroyed; },
        destroy() { assert.equal(this.destroyed, false); this.destroyed = true; this.close(); },
      };
      opened.push(win);
      return win;
    },
    present(win, anchor) { assert.ok(!win.destroyed); shown.push(anchor); },
    schedule(fn, ms) { assert.equal(ms, 90_000); timers.add(fn); return fn; },
    cancel(fn) { timers.delete(fn); },
    reset() { resets++; },
    warn(error) { errors.push(error.message); },
  });
  return {panel, opened, shown, errors, timers, resets: () => resets};
}

test('the selection renderer is lazy, reusable, and released after inactivity', async () => {
  const {panel,opened,shown,timers,resets} = panels();
  panel.hide();
  assert.equal(opened.length, 0);
  const first = panel.show('first');
  assert.equal(panel.current(), undefined);
  panel.hide();
  await panel.show('second');
  assert.equal(opened.length, 1);
  opened[0].load.resolve();
  await first;
  assert.equal(panel.current(), opened[0]);
  assert.deepEqual(shown, ['second']);
  panel.hide();
  assert.equal(timers.size, 1);
  await panel.show('third');
  assert.equal(timers.size, 0);
  assert.deepEqual(shown, ['second', 'third']);
  panel.hide();
  Array.from(timers)[0]();
  assert.ok(opened[0].destroyed);
  assert.equal(resets(), 0);
  assert.equal(panel.current(), undefined);
  const again = panel.show('fourth');
  opened[1].load.resolve();
  await again;
  assert.deepEqual(shown, ['second','third','fourth']);
  panel.dispose();
  assert.ok(opened[1].destroyed);
  assert.equal(timers.size, 0);
});

test('no late show after a selection clears, a failed load, a closed panel or shutdown', async () => {
  const {panel,opened,shown,errors,timers,resets} = panels();
  const cleared = panel.show('cleared');
  panel.hide();
  opened[0].load.resolve();
  await cleared;
  opened[0].destroy();
  assert.equal(timers.size, 0);
  assert.equal(resets(), 1);
  const failed = panel.show('failed');
  opened[1].load.reject(new Error('offline'));
  await failed;
  assert.deepEqual(errors, ['offline']);
  assert.equal(resets(), 2);
  const expired = panel.show('expired');
  panel.hide();
  Array.from(timers)[0]();
  const pending = panel.show('pending');
  opened[2].load.resolve();
  await expired;
  panel.dispose();
  opened[3].load.resolve();
  await pending;
  await panel.show('after quit');
  assert.equal(opened.length, 4);
  assert.deepEqual(shown, []);
  assert.equal(timers.size, 0);
});

test('external toolbar waits for a stable released selection and resists stale clicks', () => {
  let scheduled;
  let overToolbar = false;
  const events = [];
  const toolbar = selectionToolbarState({
    show:selection => events.push(selection),
    hide:() => events.push('hide'),
    pointingAtToolbar:() => overToolbar,
    schedule:(fn, ms) => { assert.equal(ms,500); scheduled = fn; return fn; },
    cancel:() => { scheduled = undefined; },
  });
  toolbar.update({id:'dragging',down:true,x:100});
  assert.equal(scheduled,undefined);
  toolbar.update({id:'first',down:false,x:100});
  assert.equal(toolbar.collect(),false);
  toolbar.update({id:'second',down:false,x:200});
  toolbar.update({id:'second',down:false,x:210});
  assert.equal(events.length,0);
  scheduled();
  assert.deepEqual(events,[{id:'second',x:210}]);
  overToolbar = true;
  toolbar.update({id:'second',down:true,x:210});
  toolbar.update({down:false});
  assert.equal(toolbar.collect(),'second');
  assert.equal(toolbar.collect(),false);
  toolbar.update({id:'second',down:false,x:210});
  assert.equal(scheduled,undefined);
  toolbar.update({down:false});
  toolbar.update({id:'second',down:false,x:210});
  assert.equal(typeof scheduled,'function');
  toolbar.reset();
  assert.equal(scheduled,undefined);
});

test('an unpositioned document selection shows after release and is cancelled when cleared', () => {
  let pending;
  const shown = [];
  const state = selectionToolbarState({
    show: selection => shown.push(selection), hide: () => shown.push(null), pointingAtToolbar: () => false,
    schedule: (fn, ms) => { assert.equal(ms,500); pending = fn; return fn; },
    cancel: () => { pending = undefined; },
  });
  state.update({down:true});
  state.update({down:false,id:'word-selection'});
  state.update({down:false});
  assert.equal(pending,undefined);
  state.update({down:false,id:'document-text-without-bounds'});
  pending();
  assert.deepEqual(shown,[{id:'document-text-without-bounds'}]);
  state.update({down:false});
  assert.deepEqual(shown,[{id:'document-text-without-bounds'},null]);
});

test('toolbar stays inside the source display and moves under selections near its top edge', () => {
  const area = {x:-1920,y:20,width:1920,height:1080};
  assert.deepEqual(boundSelectionToolbar({x:-1918,y:21,bottom:42},area),{x:-1920,y:46,width:156,height:56});
  assert.deepEqual(boundSelectionToolbar({x:-1,y:310,bottom:340},area),{x:-156,y:254,width:156,height:56});
});

test('closing the toolbar drops late observer events and queued shows without touching the native window', () => {
  for (const shown of [false, true]) {
    let timer;
    const calls = [];
    const toolbar = selectionToolbarState({
      show: () => calls.push('show'),
      hide: () => calls.push('hide'),
      pointingAtToolbar: () => { calls.push('mouse'); return true; },
      schedule: fn => { timer = fn; return fn; },
      cancel: () => { timer = undefined; },
    });
    toolbar.update({id:'selection',down:false});
    const delayed = timer;
    if (shown) delayed();
    toolbar.dispose();
    toolbar.dispose();
    // The helper reports an empty selection on exit, even after child.kill().
    toolbar.update({down:false});
    toolbar.update({id:'delayed',down:false});
    delayed();
    assert.equal(toolbar.collect(),false);
    assert.equal(timer,undefined);
    assert.deepEqual(calls,shown ? ['show'] : []);
  }
});
