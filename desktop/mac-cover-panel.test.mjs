import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { cancelMacCover, chooseMacCover } from './app/mac-cover-panel.mjs';

function fixture() {
  const owner = Object.assign(new EventEmitter(), { isDestroyed: () => false, isVisible: () => true, focus() {} });
  const child = { stderr: new EventEmitter(), kill() { child.killed = true; queueMicrotask(() => child.done(Error('closed'))); } };
  const run = (command, args, options, done) => {
    assert.equal(command, '/usr/bin/osascript');
    assert.equal(args.at(-1), 'png');
    child.done = done;
    return child;
  };
  return {owner, child, open: () => chooseMacCover(owner, ['png'], run, 25)};
}

test('cover panel timeout only applies before readiness and permits retry', async () => {
  const {owner,child,open} = fixture();
  await assert.rejects(open(), /响应较慢/);
  assert.ok(child.killed);
  const result = open();
  child.stderr.emit('data','rea');
  child.stderr.emit('data','dy\n');
  await new Promise(resolve => setTimeout(resolve, 45));
  const file = '/tmp/照片 1.png';
  child.done(null, JSON.stringify(file));
  assert.equal(await result, file);
  assert.equal(owner.listenerCount('closed'), 0);
});

test('cover panel cancels on window close and ignores duplicate clicks', async () => {
  const {owner,child,open} = fixture();
  const result = open();
  assert.equal(await open(), null);
  owner.emit('closed');
  assert.equal(await result, null);
  assert.ok(child.killed);
});

test('cover panel handles cancellation and rejects invalid paths', async () => {
  const {child,open} = fixture();
  const result = open();
  child.done(null, '\n');
  assert.equal(await result, null);
  const bad = open();
  child.done(null, '"relative.png"');
  await assert.rejects(bad, /无法打开/);
});

test('only the requesting window can cancel its pending panel', async () => {
  const {owner, child, open} = fixture();
  const result = open();
  cancelMacCover(new EventEmitter());
  assert.ok(!child.killed);
  cancelMacCover(owner);
  assert.equal(await result, null);
  assert.ok(child.killed);
});
