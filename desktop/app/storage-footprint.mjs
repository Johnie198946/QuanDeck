import { lstat, opendir, statfs, readdir, unlink } from 'node:fs/promises';
import path from 'node:path';

const cacheNames = new Set([
  'Cache', 'Code Cache', 'GPUCache', 'ShaderCache', 'GrShaderCache',
  'DawnGraphiteCache', 'DawnWebGPUCache', 'GraphiteDawnCache',
]);

async function scan(root, seen, add, bucket, userDataRoot = false) {
  let info;
  try {
    info = await lstat(root);
    if (info.isSymbolicLink()) return;
    const identity = `${info.dev}:${info.ino}`;
    if (seen.has(identity)) return;
    seen.add(identity);
    add(bucket, typeof info.blocks === 'number' ? info.blocks * 512 : info.size);
    if (!info.isDirectory()) return;
    for await (const entry of await opendir(root)) {
      let child = bucket;
      if (userDataRoot) {
        if (cacheNames.has(entry.name)) child = 'cacheBytes';
        else if (entry.name === 'tools') child = 'toolBytes';
      }
      await scan(path.join(root, entry.name), seen, add, child);
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

export async function measureStorage({ userData, application, metrics }) {
  const sizes = { applicationBytes: 0, localBytes: 0, cacheBytes: 0, toolBytes: 0 };
  const seen = new Set();
  const add = (bucket, bytes) => { sizes[bucket] += bytes; };
  // Scan private data independently of any copies or symlinks outside the app.
  await scan(userData, seen, add, 'localBytes', true);
  if (application) await scan(application, seen, add, 'applicationBytes');
  const volume = await statfs(userData);
  const workingSets = metrics.map(metric => metric.memory?.workingSetSize).filter(Number.isFinite);
  return {
    ...sizes,
    applicationBytes: application ? sizes.applicationBytes : null,
    availableBytes: volume.bavail * volume.bsize,
    residentBytes: workingSets.length ? workingSets.reduce((sum, kib) => sum + kib, 0) * 1024 : null,
  };
}

export async function cleanOlderInstallers(downloads, currentVersion) {
  if (!/^\d+\.\d+\.\d+$/.test(currentVersion)) throw Error('无法确认当前版本。');
  const version = currentVersion.split('.').map(Number);
  const removed = [];
  let freedBytes = 0, skipped = 0;
  for (const file of await readdir(downloads)) {
    const match = /^QuanDeck-(\d+)\.(\d+)\.(\d+)-(?:mac-(?:arm64|x64)\.dmg|win-x64-Setup\.exe)$/.exec(file);
    if (!match) continue;
    const parts = match.slice(1).map(Number);
    const first = parts.findIndex((part, index) => part !== version[index]);
    if (first < 0 || parts[first] >= version[first]) continue;
    const target = path.join(downloads, file);
    try {
      const info = await lstat(target);
      if (!info.isFile() || info.nlink !== 1) { skipped++; continue; }
      await unlink(target);
      removed.push(file);
      freedBytes += info.size;
    } catch (error) { if (error.code !== 'ENOENT') skipped++; }
  }
  return { removed, freedBytes, skipped };
}
