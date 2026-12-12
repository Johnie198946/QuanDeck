import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs';

// Decrypted credentials live only in the main process, scoped to the exact encrypted file contents.
export function createMapKeyFile(file, vault, { timeoutMs = 12000, automaticAccess } = {}) {
  let session;
  let revision = 0;
  const changed = () => Error('地图密钥已更改，请重试。');

  function encryptedFile() {
    try { return readFileSync(file); }
    catch (error) {
      if (error.code === 'ENOENT') return undefined;
      throw Error('无法读取地图密钥文件，请在地图设置中重新保存。');
    }
  }

  async function unlock(entry) {
    let result;
    try {
      if (vault.isAsyncEncryptionAvailable && !await vault.isAsyncEncryptionAvailable()) throw Error();
      const value = await vault.decryptStringAsync(entry.encrypted);
      result = value.shouldReEncrypt ? (await vault.decryptStringAsync(entry.encrypted)).result : value.result;
    } catch {
      throw Error('无法读取已保存的 Google 地图密钥。请点按重试，或在地图服务中重新保存。');
    }
    if (session !== entry || !encryptedFile()?.equals(entry.encrypted)) throw changed();
    entry.value = result;
    entry.error = undefined;
    return result;
  }

  const settingsRequired = () => Error('请在设置的地图服务中授权 QuanDeck 自动加载地图。');
  const fingerprint = bytes => createHash('sha256').update(bytes).digest('hex');
  function matchingRecord(entry, record) {
    const prefix = fingerprint(entry.encrypted) + '\n';
    if (!record?.startsWith(prefix) || record.length <= prefix.length) return;
    if (session !== entry || !encryptedFile()?.equals(entry.encrypted)) throw changed();
    entry.value = record.slice(prefix.length);
    return entry.value;
  }
  async function readAutomatic(entry) {
    const value = matchingRecord(entry, await automaticAccess.read());
    if (!value) throw settingsRequired();
    return value;
  }

  return {
    exists() { return existsSync(file); },
    async read({ allowUnlock = true, retry = false } = {}) {
      const encrypted = encryptedFile();
      if (!encrypted) { session = undefined; return ''; }
      if (!session?.encrypted.equals(encrypted)) session = { encrypted };
      const entry = session;
      if (entry.value !== undefined) return entry.value;
      if (entry.wait) return entry.wait;
      if (entry.error && !retry) throw entry.error;
      if (!allowUnlock) {
        if (!automaticAccess) throw settingsRequired();
        entry.silent ??= readAutomatic(entry).catch(() => { throw settingsRequired(); })
          .finally(() => { entry.silent = undefined; });
        return entry.silent;
      }

      // A timeout stops waiting in the UI. It cannot dismiss a native Keychain prompt.
      // Even an explicit retry joins that operation until the system has answered.
      entry.native ??= unlock(entry).catch(error => {
        entry.error = error;
        throw error;
      }).finally(() => { entry.native = undefined; });

      let timer;
      const deadline = new Promise((_, reject) => {
        timer = setTimeout(() => {
          entry.error = Error('系统未能及时解锁 Google 地图密钥。请点「重试」。');
          reject(entry.error);
        }, timeoutMs);
        timer.unref?.();
      });
      entry.wait = Promise.race([entry.native, deadline]).finally(() => {
        clearTimeout(timer);
        entry.wait = undefined;
      });
      return entry.wait;
    },
    async hasAutomaticAccess() {
      if (!automaticAccess) return false;
      const encrypted = encryptedFile();
      if (!encrypted) return false;
      if (!session?.encrypted.equals(encrypted)) session = { encrypted };
      try { await readAutomatic(session); return true; } catch { return false; }
    },
    async authorizeAutomatic() {
      if (!automaticAccess) return;
      const encrypted = encryptedFile();
      if (!encrypted) throw settingsRequired();
      if (!session?.encrypted.equals(encrypted)) session = { encrypted };
      const entry = session;
      let record;
      try { record = await automaticAccess.read(); }
      catch {
        if (!automaticAccess.renew) throw settingsRequired();
        // Explicit Settings action only. Give the OS a chance to migrate the
        // already-authorized dedicated item to this application's new identity.
        await automaticAccess.renew();
        record = await automaticAccess.read();
      }
      if (matchingRecord(entry,record)) return;
      // First authorization or a rotated encrypted file with a stale item.
      const value = await this.read({retry:true});
      if (!value || session !== entry || !encryptedFile()?.equals(encrypted)) throw changed();
      await automaticAccess.save(fingerprint(encrypted) + '\n' + value);
      await readAutomatic(entry);
    },
    clear() {
      revision++;
      session = undefined;
      rmSync(file, { force: true });
    },
    async clearAutomatic() {
      if (automaticAccess) await automaticAccess.clear();
      this.clear();
    },
    async save(value) {
      if (typeof value !== 'string' || !value.trim() || value.length > 256 || /[\r\n\x00]/.test(value)) {
        throw Error('地图密钥格式有误。');
      }
      const atSave = ++revision;
      if (!await vault.isAsyncEncryptionAvailable() || (process.platform === 'linux' && vault.getSelectedStorageBackend?.() === 'basic_text')) {
        throw Error('系统密钥存储不可用。');
      }
      const encrypted = await vault.encryptStringAsync(value.trim());
      if (atSave !== revision) throw changed();
      const temporary = file + '.' + randomUUID();
      try {
        writeFileSync(temporary, encrypted, { flag: 'wx', mode: 0o600 });
        renameSync(temporary, file);
        session = { encrypted, value: value.trim() };
      } finally { rmSync(temporary, { force: true }); }
    },
  };
}
