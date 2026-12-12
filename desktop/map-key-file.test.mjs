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

async function keyFixture(t) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'quandeck-map-fixture-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = path.join(directory, 'browser.key');
  await writeFile(file, Buffer.from('synthetic encrypted fixture'));
  return file;
}

const passive = { allowUnlock: false };

test('opening a saved note is silent; explicit unlock and concurrent previews share the session', async t => {
  const file = await keyFixture(t);
  let checks = 0, unlocks = 0, release;
  const keys = createMapKeyFile(file, {
    async isAsyncEncryptionAvailable() { checks++; return true; },
    decryptStringAsync() {
      unlocks++;
      return new Promise(resolve => { release = resolve; });
    },
  });
  await assert.rejects(keys.read(passive), /设置的地图服务/);
  assert.equal(checks, 0);
  assert.equal(unlocks, 0);
  const explicit = keys.read({ retry: true });
  const preview = keys.read(passive);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(unlocks, 1);
  release({ result: 'sample-key' });
  assert.deepEqual(await Promise.all([explicit, preview]), ['sample-key', 'sample-key']);
  assert.equal(await keys.read(passive), 'sample-key');
  assert.equal(checks, 1);
  assert.equal(unlocks, 1);

  await writeFile(file, Buffer.from('new encrypted fixture'));
  await assert.rejects(keys.read(passive), /设置的地图服务/);
  const stale = keys.read({ retry: true });
  await new Promise(resolve => setImmediate(resolve));
  keys.clear();
  release({ result: 'new sample' });
  await assert.rejects(stale, /已更改/);
  assert.equal(await keys.read(passive), '');
});

test('denial stays quiet on searches and note reopen until the user explicitly retries', async t => {
  let attempts = 0;
  const keys = createMapKeyFile(await keyFixture(t), {
    async decryptStringAsync() {
      if (++attempts === 1) throw Error('denied');
      return { result: 'accepted fixture' };
    },
  });
  await assert.rejects(keys.read(), /无法读取/);
  await assert.rejects(keys.read(passive), /无法读取/);
  await assert.rejects(keys.read(), /无法读取/);
  assert.equal(attempts, 1);
  assert.equal(await keys.read({ retry: true }), 'accepted fixture');
  assert.equal(await keys.read(passive), 'accepted fixture');
  assert.equal(attempts, 2);
});

test('a timeout and manual retry share the outstanding native prompt, including a late approval', async t => {
  let calls = 0, release;
  const keys = createMapKeyFile(await keyFixture(t), {
    decryptStringAsync() {
      calls++;
      return new Promise(resolve => { release = resolve; });
    },
  }, { timeoutMs: 10 });
  const keepAlive = setInterval(() => {}, 100);
  t.after(() => clearInterval(keepAlive));
  await assert.rejects(keys.read(), /未能及时解锁/);
  await assert.rejects(keys.read(passive), /未能及时解锁/);
  await assert.rejects(keys.read(), /未能及时解锁/);
  const retry = keys.read({ retry: true });
  release({ result: 'fixture key' });
  assert.equal(await retry, 'fixture key');
  assert.equal(await keys.read(passive), 'fixture key');
  assert.equal(calls, 1);
});

test('legacy key rotation uses the final decrypted value and saving primes the session', async t => {
  let calls = 0;
  const file = await keyFixture(t);
  const keys = createMapKeyFile(file, {
    isAsyncEncryptionAvailable: async () => true,
    decryptStringAsync: async () => ++calls === 1
      ? { shouldReEncrypt: true, result: 'legacy fixture' }
      : { result: 'current fixture' },
    encryptStringAsync: async value => Buffer.from(value).reverse(),
  });
  assert.equal(await keys.read({ retry: true }), 'current fixture');
  assert.equal(await keys.read(passive), 'current fixture');
  assert.equal(calls, 2);
  await keys.save('replacement');
  assert.equal(await keys.read(passive), 'replacement');
  assert.equal(calls, 2);
});

test('settings authorization survives a process restart without prompting and rejects a stale credential', async t => {
  const file = await keyFixture(t);
  let record = '', interactive = 0;
  const vault = { decryptStringAsync:async()=>({result:'map-fixture-'+(++interactive)}) };
  const automaticAccess = {
    read:async()=>record, save:async value=>{record=value;}, clear:async()=>{record='';},
  };
  const keys = () => createMapKeyFile(file,vault,{automaticAccess});
  const legacy = keys();
  await assert.rejects(legacy.read(passive), /设置的地图服务/);
  assert.equal(await legacy.hasAutomaticAccess(),false);
  assert.equal(interactive,0);
  await legacy.authorizeAutomatic();
  assert.equal(interactive,1);
  const cold = keys();
  assert.equal(await cold.hasAutomaticAccess(),true);
  assert.deepEqual(await Promise.all([cold.read(passive),cold.read(passive)]),['map-fixture-1','map-fixture-1']);
  await writeFile(file,'another encrypted file');
  assert.equal(await cold.hasAutomaticAccess(),false);
  await assert.rejects(cold.read(passive), /地图服务/);
  assert.equal(interactive,1);
  await cold.authorizeAutomatic();
  assert.equal(await keys().read(passive),'map-fixture-2');
  await cold.clearAutomatic();
  assert.equal(record,'');
  assert.equal(await keys().read(passive),'');
});

test('a signing transition renews only the dedicated item from Settings and future signed builds read silently', async t => {
  const file = await keyFixture(t);
  let record = '', trusted = 'old-build', current = trusted, decrypts = 0, renewals = 0, saves = 0;
  const vault = {decryptStringAsync:async()=>{decrypts++;return {result:'synthetic-token'};}};
  const access = {
    read:async()=>{if(record && trusted!==current)throw Error('interaction not allowed');return record;},
    renew:async()=>{renewals++; trusted=current;},
    save:async value=>{saves++;record=value;},clear:async()=>{record='';},
  };
  const start=()=>createMapKeyFile(file,vault,{automaticAccess:access});
  await start().authorizeAutomatic();
  current='persistent-app-requirement';
  const upgraded=start();
  assert.equal(await upgraded.hasAutomaticAccess(),false);
  await assert.rejects(upgraded.read(passive),/地图服务/);
  assert.deepEqual([decrypts,renewals,saves],[1,0,1]);
  await upgraded.authorizeAutomatic();
  assert.equal(await start().hasAutomaticAccess(),true);
  assert.equal(await start().read(passive),'synthetic-token');
  await start().authorizeAutomatic();
  assert.deepEqual([decrypts,renewals,saves],[1,1,1]);
});

test('declining the dedicated item authorization never initiates a second legacy decryption prompt', async t => {
  let renewals=0, decrypts=0;
  const app=createMapKeyFile(await keyFixture(t),{async decryptStringAsync(){decrypts++;throw Error();}},{
    automaticAccess:{async read(){throw Error('Keychain denied');},async renew(){renewals++;throw Error('settings cancelled');}},
  });
  await assert.rejects(app.authorizeAutomatic(),/settings cancelled/);
  assert.equal(await app.hasAutomaticAccess(),false);
  assert.deepEqual([renewals,decrypts],[1,0]);
});
