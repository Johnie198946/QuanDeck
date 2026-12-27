import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { installedVersionNotice, windowUpdates } from './app/window-updates.mjs';

function client() {
  const messages = [];
  const window = Object.assign(new EventEmitter(), {
    webContents: {send: (...args) => messages.push(args)},
    isDestroyed: () => window.closed,
    isMinimized: () => window.minimized,
  });
  return { window, messages, send: windowUpdates(window) };
}

test('a minimized window catches up once per view with the final project, independently of visible windows', () => {
  const hidden = client(), visible = client();
  hidden.window.minimized = true;
  hidden.window.emit('minimize');
  for (let i = 0; i < 100; i++) {
    if (i === 50) hidden.window.emit('hide');
    for (const {send} of [hidden, visible]) {
      send('snapshot-invalidated', {activeProjectId:String(i)});
      send('knowledge-changed', null);
      send('activity-review-changed', null);
    }
  }
  hidden.window.emit('show');
  assert.equal(hidden.messages.length, 0);
  assert.equal(visible.messages.length, 300);
  hidden.window.minimized = false;
  hidden.window.emit('restore');
  hidden.window.emit('focus');
  hidden.window.emit('show');
  assert.deepEqual(hidden.messages, [
    ['snapshot-invalidated', {activeProjectId:'99'}],
    ['knowledge-changed', null],
    ['activity-review-changed', null],
  ]);
  hidden.send('snapshot-invalidated', {activeProjectId:''});
  assert.deepEqual(hidden.messages.at(-1), ['snapshot-invalidated', {activeProjectId:''}]);
});

test('hiding never delays requests, deltas, errors, reminders or runtime notifications', () => {
  const {send, messages, window} = client();
  window.emit('hide');
  send('knowledge-changed', null);
  const urgent = ['run-event','agent-question','agenda-reminder-clicked','task-reply-preview','task-reply-preview',
    'storage-error','project-outcome-progress','note-task:progress','unknown'].map((name, index) => [name,{index}]);
  for (const [name, value] of urgent) send(name, value);
  assert.deepEqual(messages, urgent);
  window.emit('show');
  assert.deepEqual(messages, [...urgent, ['knowledge-changed',null]]);
});

test('startup and blur stay live, while closed windows cannot receive deferred data', () => {
  const {send, messages, window} = client();
  send('knowledge-changed', null);
  window.emit('blur');
  send('knowledge-changed', null);
  assert.equal(messages.length, 2);
  window.emit('hide');
  send('knowledge-changed', null);
  window.emit('focus');
  assert.equal(messages.length, 3);
  window.emit('hide');
  send('knowledge-changed', null);
  window.closed = true;
  window.emit('show');
  send('storage-error', 'closed');
  assert.equal(messages.length, 3);
});

test('a running desktop reports a replaced bundle once, only when a notice is visible', async () => {
  let value, focus = false;
  const announcements = [];
  const check = installedVersionNotice('1.0.0', async () => value, async notice => {
    if (!focus) return false;
    announcements.push(notice);
    return true;
  });
  await check();
  const installed = version => JSON.stringify({name:'quandeck',version});
  value = installed('1.0.1');
  await check();
  focus = true;
  await Promise.all([check(),check()]);
  await check();
  assert.deepEqual(announcements,[{running:'1.0.0',version:'1.0.1'}]);
  for (value of ['{}','{',installed('1.0.0'),installed('invalid'),installed('1.0.2').replace('quandeck','unknown')]) await check();
  assert.equal(announcements.length,1);
  value = installed('1.0.2');
  await check();
  assert.equal(announcements.at(-1).version,'1.0.2');
});
