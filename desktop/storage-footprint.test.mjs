import test from 'node:test';
import assert from 'node:assert/strict';
import { lstat, link, mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { measureStorage } from './app/storage-footprint.mjs';

test('storage totals separate user files from tools and cache without counting links twice', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'qd-storage-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const userData = path.join(root, 'userData');
  const application = path.join(root, 'application');
  await mkdir(application);
  for (const dir of ['workspace', 'Cache', 'tools']) await mkdir(path.join(userData, dir), { recursive: true });
  const note = path.join(userData, 'workspace', 'note');
  await writeFile(note, Buffer.alloc(64 * 1024, 1));
  await writeFile(path.join(userData, 'Cache', 'response'), Buffer.alloc(32 * 1024, 2));
  await writeFile(path.join(userData, 'tools', 'binary'), Buffer.alloc(128 * 1024, 3));
  await writeFile(path.join(application, 'binary'), Buffer.alloc(512 * 1024, 4));
  const options = { userData, application, metrics: [{ memory: { workingSetSize: 1234 } }, {}] };
  const before = await measureStorage(options);
  await link(note, path.join(userData, 'workspace', 'linked-note'));
  if (process.platform !== 'win32') {
    await symlink(application, path.join(userData, 'workspace', 'linked-app'));
    await symlink(userData, path.join(userData, 'workspace', 'cycle'));
  }
  const after = await measureStorage(options);
  const directorySizes = await Promise.all(['workspace', 'Cache', 'tools'].map(async dir => {
    const stat = await lstat(path.join(userData, dir));
    return stat.blocks * 512;
  }));
  assert.ok(after.localBytes >= 64 * 1024);
  assert.equal(after.cacheBytes, 32 * 1024 + directorySizes[1]);
  assert.equal(after.toolBytes, 128 * 1024 + directorySizes[2]);
  assert.ok(after.applicationBytes >= 512 * 1024);
  assert.equal(after.residentBytes, 1234 * 1024);
  assert.ok(after.availableBytes > 0);
  assert.ok(Math.abs(after.localBytes - before.localBytes) < 64 * 1024);
  const withoutApp = await measureStorage({ userData, metrics: [] });
  assert.equal(withoutApp.applicationBytes, null);
  assert.equal(withoutApp.residentBytes, null);
});
