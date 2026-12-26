import {randomBytes, randomUUID} from 'node:crypto';
import {constants, closeSync, existsSync, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync,
  readFileSync, renameSync, unlinkSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {keyId} from './secure-envelope.mjs';

const validId = id => typeof id === 'string' && /^[a-f0-9]{32}$/u.test(id);
const required = () => Error('系统密钥存储不可用。请解锁系统钥匙串或登录原系统账户后重试。');
const invalid = () => Error('恢复密钥与当前账户或资料不匹配。未更改已有数据。');
const scope = account => {
  if (account === 'workspace') return account;
  if (typeof account === 'string' && /^[0-9a-f]{64}$/u.test(account)) return 'sync-' + account;
  throw invalid();
};

function readSmallFile(file) {
  const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.size < 1 || info.size > 16384) throw invalid();
    return readFileSync(fd);
  } finally { closeSync(fd); }
}

function writeNew(file, bytes) {
  const fd = openSync(file, 'wx', 0o600);
  try { writeFileSync(fd, bytes); fsyncSync(fd); } finally { closeSync(fd); }
}

function unpack(raw, owner, id) {
  const parsed = JSON.parse(raw);
  if (parsed?.format !== 'quandeck.recovery.v1' || parsed.scope !== scope(owner) ||
      typeof parsed.value !== 'string' || !validId(parsed.id)) throw invalid();
  const key = Buffer.from(parsed.value, 'base64');
  if (key.length !== 32 || key.toString('base64') !== parsed.value || parsed.id !== keyId(key) ||
      (id && id !== parsed.id)) throw invalid();
  return key;
}
function pack(key, owner) {
  return JSON.stringify({format:'quandeck.recovery.v1', scope:scope(owner), id:keyId(key), value:key.toString('base64')});
}

// The only portable secret is exported explicitly by a native user action. Never include
// recovery files in workspace backups, project handoffs, diagnostics or network requests.
export function createDeviceKeys(profile, vault, dialogs) {
  const root = path.join(profile, 'protected-keys');
  mkdirSync(root, {recursive:true, mode:0o700});
  if (!lstatSync(root).isDirectory()) throw required();

  async function checkVault() {
    if (!await vault.isAsyncEncryptionAvailable() || (process.platform === 'linux' && vault.getSelectedStorageBackend?.() === 'basic_text')) throw required();
  }
  function fileFor(owner, id) {
    if (!validId(id)) throw invalid();
    return path.join(root, scope(owner) + '-' + id + '.wrapped');
  }
  async function store(key, owner) {
    await checkVault();
    const file = fileFor(owner, keyId(key));
    const temp = file + '.' + randomUUID();
    const wrapped = await vault.encryptStringAsync(pack(key, owner));
    try {
      writeNew(temp, wrapped);
      const {result} = await vault.decryptStringAsync(readSmallFile(temp));
      if (!unpack(result, owner, keyId(key)).equals(key)) throw required();
      renameSync(temp, file);
    } finally { if (existsSync(temp)) unlinkSync(temp); }
    return key;
  }
  async function load(owner, id) {
    const file = fileFor(owner, id);
    if (!existsSync(file)) return null;
    await checkVault();
    const {result,shouldReEncrypt} = await vault.decryptStringAsync(readSmallFile(file));
    const key = unpack(result, owner, id);
    if (shouldReEncrypt) await store(key, owner);
    return key;
  }
  async function recover(owner, id) {
    await checkVault();
    const selected = await dialogs.showOpenDialog({
      properties:['openFile'], title:owner === 'workspace' ? '选择本机工作区恢复密钥' : '选择本账号的同步恢复密钥',
      filters:[{name:'QuanDeck 恢复密钥',extensions:['qdkey']}],
    });
    if (selected.canceled || !selected.filePaths[0]) return null;
    let key;
    try { key = unpack(readSmallFile(selected.filePaths[0]).toString('utf8'), owner, id); }
    catch { throw invalid(); }
    return store(key, owner);
  }
  return {
    async protectFolders(text) {
      await checkVault();
      const wrapped=await vault.encryptStringAsync('folders-v1:'+text);
      const {result}=await vault.decryptStringAsync(wrapped);
      if (result!=='folders-v1:'+text) throw required();
      return Buffer.concat([Buffer.from('QDF1'),wrapped]);
    },
    async readFolders(bytes) {
      await checkVault();
      const {result}=await vault.decryptStringAsync(bytes.subarray(4));
      if (typeof result!=='string' || !result.startsWith('folders-v1:')) throw required();
      return result.slice('folders-v1:'.length);
    },
    async generate(owner) { return store(randomBytes(32), owner); },
    load, recover,
    async unlock(owner, id) {
      if (!validId(id)) throw invalid();
      try {
        const key = await load(owner, id);
        if (key) return key;
      } catch { /* The old wrapped file stays in place unless recovery succeeds. */ }
      const result = await dialogs.showMessageBox({
        type:'warning', title:'需要恢复密钥', message:'此设备无法解锁加密资料',
        detail:'请先检查系统钥匙串权限，也可以使用之前另存的恢复密钥。取消后不会重置或覆盖资料。',
        buttons:['取消','选择恢复密钥'],defaultId:0,cancelId:0,
      });
      if (result.response === 1) {
        const key = await recover(owner, id);
        if (key) return key;
      }
      throw required();
    },
    async exportKey(owner, key) {
      const local = owner === 'workspace';
      const result = await dialogs.showMessageBox({
        type:'warning', title:'保存恢复密钥', message:local ? '备份本机工作区密钥' : '备份此账号的项目同步密钥',
        detail:'持有密钥及数据副本的人可以解密内容。请使用独立的离线介质，不要放进备份目录、项目文件夹或网盘。密钥丢失后服务器无法代为找回。',
        buttons:['取消','选择保存位置'],defaultId:0,cancelId:0,
      });
      if (result.response !== 1) return false;
      const {canceled,filePath} = await dialogs.showSaveDialog({
        title:'单独保存恢复密钥',
        defaultPath:'QuanDeck-' + (local ? 'workspace-' : 'sync-') + keyId(key).slice(0,8) + '.qdkey',
        filters:[{name:'QuanDeck 恢复密钥',extensions:['qdkey']}],
      });
      if (canceled || !filePath) return false;
      if (path.extname(filePath).toLowerCase() !== '.qdkey' || !path.relative(profile, filePath).startsWith('..' + path.sep) && !path.isAbsolute(path.relative(profile, filePath))) {
        throw Error('请在应用数据目录以外另存 .qdkey 文件。');
      }
      try {
        writeNew(filePath, pack(key,owner));
        if (!unpack(readSmallFile(filePath).toString('utf8'),owner,keyId(key)).equals(key)) throw invalid();
      } catch { throw Error('无法另存恢复密钥。请选择新的文件名并检查存储设备。'); }
      return true;
    },
  };
}
