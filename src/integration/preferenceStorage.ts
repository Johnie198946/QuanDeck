import { localValues } from './protectedStorage';
import { desktopHost } from './desktop';

/** Commit against the reviewed revision, then publish the same bytes to other windows. */
export async function commitPreference(key: string, expected: string, value: string, empty: string) {
  const host = desktopHost();
  const current = () => localValues.getItem(key) ?? empty;
  const conflict = () => Error('设置已在别处更新，请重新核对。');
  if (current() !== expected) throw conflict();
  if (host?.comparePreference) {
    if (!await host.comparePreference(key, expected, value)) throw conflict();
  } else if (host) {
    await host.savePreference(key, value);
  }

  try {
    // Some hosts publish directly to the shared renderer store.
    if (current() === value) return;
    if (current() !== expected) throw conflict();
    localValues.setItem(key, value);
  } catch (error) {
    if (!host) throw error;
    // A quota failure must not leave a previously saved preference out of sync.
    let restored = false;
    try {
      if (host.comparePreference) restored = await host.comparePreference(key, value, expected);
      else if (current() === expected) { await host.savePreference(key, expected); restored = true; }
    } catch { /* The durable store may no longer be available. */ }
    if (!restored) throw Object.assign(Error('设置可能已保存，请重新打开 QuanDeck 核对。'), { bindingCommitted: true });
    throw error;
  }
}
