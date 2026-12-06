import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, writeFile, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createMapKeyFile } from './app/map-key-file.mjs';

test('browser credential is private, replaceable, and recoverable across restarts', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'quandeck-map-key-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'browser.key');
  const vault = {
    isAsyncEncryptionAvailable: async () => true,
    encryptStringAsync: async value => Buffer.from(value).reverse(),
    decryptStringAsync: async bytes => ({result:Buffer.from(bytes).reverse().toString()}),
  };
  const first = createMapKeyFile(file, vault);
  assert.equal(first.exists(), false);
  assert.equal(await first.read(), '');
  await first.save('  sample-browser-token  ');
  assert.equal(first.exists(), true);
  if (process.platform !== 'win32') assert.equal((await stat(file)).mode & 0o777, 0o600);
  assert.equal((await readFile(file)).includes('sample-browser-token'), false);
  const next = createMapKeyFile(file, vault);
  assert.equal(await next.read(), 'sample-browser-token');
  for (const bad of ['', null, 'line\nbreak', 'x'.repeat(257)]) await assert.rejects(next.save(bad));
  const locked = createMapKeyFile(file, { ...vault, isAsyncEncryptionAvailable: async () => false });
  await assert.rejects(locked.save('replacement'), /系统密钥/);
  const broken = createMapKeyFile(file, { ...vault, async encryptStringAsync() { throw Error('encryption failed'); } });
  await assert.rejects(broken.save('replacement'));
  assert.deepEqual(await readdir(directory), ['browser.key']);
  assert.equal(await next.read(), 'sample-browser-token');
  await next.save('replacement');
  assert.equal(await first.read(), 'replacement');
  next.clear();
  next.clear();
  assert.equal(await first.read(), '');
});

test('legacy ciphertext and simultaneous requests share one nonblocking Keychain operation', async t => {
  const directory=await mkdtemp(path.join(os.tmpdir(),'quandeck-legacy-key-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const file=path.join(directory,'browser.key');
  const legacy=Buffer.from('synthetic legacy fixture');
  await writeFile(file,legacy);
  let release,calls=0;
  const keys=createMapKeyFile(file, {decryptStringAsync(bytes) {
    assert.deepEqual(bytes,legacy);
    calls++;
    return new Promise(resolve=>{release=resolve;});
  }});
  const a=keys.read(),b=keys.read();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls,1);
  release({result:'fixture key'});
  assert.deepEqual(await Promise.all([a,b]),['fixture key','fixture key']);
  const stale=keys.read();
  keys.clear();
  release({result:'fixture key'});
  await assert.rejects(stale,/已更改/);
});

test('a stalled Keychain read times out and the same credential can be retried', async t => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'quandeck-map-timeout-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'browser.key');
  await writeFile(file, 'encrypted fixture');
  let calls = 0;
  const keys = createMapKeyFile(file, {
    isAsyncEncryptionAvailable: async () => true,
    async decryptStringAsync() {
      if (++calls === 1) return new Promise(() => {});
      return { result: 'fixture key' };
    },
  }, { timeoutMs: 10 });
  const keepAlive = setInterval(() => {}, 100);
  t.after(() => clearInterval(keepAlive));
  await assert.rejects(keys.read(), /未能及时解锁/);
  assert.equal(await keys.read(), 'fixture key');
});
