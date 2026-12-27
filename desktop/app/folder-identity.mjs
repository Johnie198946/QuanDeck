import path from 'node:path';
import {lstat} from 'node:fs/promises';

// st_dev can change across Mac boots. Only a user-owned directory under
// the same home, on its own volume, qualifies for automatic reconnection.
export async function homeFolderStamp(directory, home, info) {
  if (process.platform !== 'darwin' || !directory.startsWith(home + path.sep)) return;
  const owner = await lstat(home, {bigint:true});
  if (!owner.isDirectory() || owner.dev !== info.dev || owner.uid !== info.uid ||
      owner.uid !== BigInt(process.getuid()) || owner.birthtimeNs <= 0n || info.birthtimeNs <= 0n) return;
  return {owner:owner.ino + '/' + owner.birthtimeNs, born:String(info.birthtimeNs)};
}

// Keep the existing dev:ino (project) and dev/ino (vault) formats. A
// recorded birth stamp is mandatory once present, even on an exact pin.
export function matchesFolder(saved, current, legacyBeforeNs) {
  const {local} = current;
  if (saved.local !== undefined && (!local || saved.local?.owner !== local.owner || saved.local?.born !== local.born))
    return false;
  if (saved.identity === current.identity) return true;
  const inode = value => typeof value === 'string' && /^[1-9]\d*([:/][1-9]\d*)$/u.exec(value)?.[1];
  const id = inode(saved.identity);
  if (!local || !id || id !== inode(current.identity)) return false;
  return saved.local !== undefined || (typeof legacyBeforeNs === 'bigint' && BigInt(local.born) <= legacyBeforeNs);
}
