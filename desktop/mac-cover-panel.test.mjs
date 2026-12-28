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

import {pickNotePhotos} from './app/mac-cover-panel.mjs';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';

test('photo panel keeps paths private, isolates requests and streams selected files in order', async t=>{
  const {owner}=fixture();
  const dir=await mkdtemp(path.join(tmpdir(),'photo-panel-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const paths=['图 1.png','2.HEIC'].map(name=>path.join(dir,name));
  await Promise.all(paths.map((name,i)=>writeFile(name,Buffer.from([i+1]))));
  const run=(_cmd,args,_options,done)=>{
    assert.ok(args.includes('photos'));
    queueMicrotask(()=>done(null,JSON.stringify(paths)));
    return {stderr:new EventEmitter()};
  };
  const open=pickNotePhotos(owner,'a','open',run);
  assert.equal(await pickNotePhotos(owner,'b','open',run),null);
  assert.deepEqual(await open,{name:'图 1.png',type:'image/png',bytes:new Uint8Array([1]),remaining:1});
  assert.equal(await pickNotePhotos(owner,'b','next'),null);
  assert.equal(await pickNotePhotos(fixture().owner,'a','next'),null);
  assert.deepEqual(await pickNotePhotos(owner,'a','next'),{name:'2.HEIC',type:'image/heic',bytes:new Uint8Array([2]),remaining:0});
  assert.equal(await pickNotePhotos(owner,'a','next'),null);
  assert.equal(owner.listenerCount('closed'),0);
});

test('unresponsive photo panel can be stopped, timed out and retried',async()=>{
  const {owner,child}=fixture();
  const run=(_cmd,_args,_options,done)=>{child.done=done;return child};
  const open=pickNotePhotos(owner,'a','open',run);
  await pickNotePhotos(owner,'b','cancel');
  assert.ok(!child.killed);
  await pickNotePhotos(owner,'a','cancel');
  assert.equal(await open,null);
  assert.ok(child.killed);
  await assert.rejects(pickNotePhotos(owner,'b','open',run,15),/响应较慢/);
  const retry=pickNotePhotos(owner,'c','open',run);
  child.done(null,JSON.stringify(Array(61).fill('/tmp/test.jpg')));
  await assert.rejects(retry,/最多选择/);
  assert.equal(owner.listenerCount('closed'),0);
});
