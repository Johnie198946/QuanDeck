import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, renameSync, rmSync } from 'node:fs';

// The encrypted file stays in userData. Keychain access must never block Electron's UI thread.
export function createMapKeyFile(file, vault, { timeoutMs = 12000 } = {}) {
  let pendingRead;
  let revision = 0;
  return {
    exists() { return existsSync(file); },
    read() {
      if (pendingRead) return pendingRead;
      let encrypted;
      try { encrypted = readFileSync(file); }
      catch (error) {
        if (error.code === 'ENOENT') return Promise.resolve('');
        return Promise.reject(Error('无法读取地图密钥文件，请在地图设置中重新保存。'));
      }
      const atRead = revision;
      let timer;
      const deadline = new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error('系统未能及时解锁 Google 地图密钥。请点「重试」。')), timeoutMs);
        timer.unref?.();
      });
      const read = async () => {
        if (vault.isAsyncEncryptionAvailable && !await vault.isAsyncEncryptionAvailable()) throw Error('Unavailable storage');
        const value = await vault.decryptStringAsync(encrypted);
        return value.shouldReEncrypt ? vault.decryptStringAsync(encrypted) : value;
      };
      const decrypted = read().catch(() => {
        throw Error('无法读取已保存的 Google 地图密钥。请在「地图服务」中检查或重新保存。');
      });
      const request = Promise.race([decrypted, deadline]).then(({ result }) => {
        if (revision !== atRead) throw Error('地图密钥已更改，请重试。');
        return result;
      }).finally(() => clearTimeout(timer));
      pendingRead = request;
      const release = () => { if (pendingRead === request) pendingRead = undefined; };
      request.then(release, release);
      return request;
    },
    clear() {
      revision++;
      pendingRead = undefined;
      rmSync(file, { force: true });
    },
    async save(value) {
      if (typeof value !== 'string' || !value.trim() || value.length > 256 || /[\r\n\x00]/.test(value)) {
        throw Error('地图密钥格式有误。');
      }
      const atSave = ++revision;
      pendingRead = undefined;
      if (!await vault.isAsyncEncryptionAvailable() || (process.platform === 'linux' && vault.getSelectedStorageBackend?.() === 'basic_text')) {
        throw Error('系统密钥存储不可用。');
      }
      const encrypted = await vault.encryptStringAsync(value.trim());
      if (atSave !== revision) throw Error('地图密钥已更改，请重试。');
      const temporary = file + '.' + randomUUID();
      try {
        writeFileSync(temporary, encrypted, { flag: 'wx', mode: 0o600 });
        renameSync(temporary, file);
        revision++;
        pendingRead = undefined;
      } finally { rmSync(temporary, { force: true }); }
    },
  };
}
