import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto';

// All encryption is main-process or trusted worker code. Never return keys to the renderer.
export function subkey(key, purpose) {
  if (!Buffer.isBuffer(key) || key.length !== 32) throw Error('密钥无效');
  return Buffer.from(hkdfSync('sha256', key, Buffer.alloc(0), Buffer.from(JSON.stringify(['QuanDeck', 1, purpose])), 32));
}

export function keyId(key) {
  return createHmac('sha256', key).update('QuanDeck key identifier v1').digest('hex').slice(0, 32);
}

export function seal(key, scope, bytes, format = 'QDL1') {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce, {authTagLength: 16});
  cipher.setAAD(Buffer.from(JSON.stringify([format, ...scope])));
  const encrypted = cipher.update(bytes);
  return Buffer.concat([Buffer.from(format), nonce, encrypted, cipher.final(), cipher.getAuthTag()]);
}

export function unseal(key, scope, bytes, format = 'QDL1') {
  try {
    if (!Buffer.isBuffer(bytes) || bytes.length < 32 || !bytes.subarray(0, 4).equals(Buffer.from(format))) throw Error();
    const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(4, 16), {authTagLength: 16});
    decipher.setAAD(Buffer.from(JSON.stringify([format, ...scope])));
    decipher.setAuthTag(bytes.subarray(-16));
    return Buffer.concat([decipher.update(bytes.subarray(16, -16)), decipher.final()]);
  } catch {
    throw Error('数据无法通过完整性验证。请核对密钥或从备份恢复，原文件未覆盖。');
  }
}

// Drafts are part of the desktop profile, independent of online sessions.
// Bind each encrypted value to its storage name and to the particular workspace.
export function protectDraft({keys,id}, operation, name, value) {
  if (typeof name !== 'string' || name.length > 16384 || !/^(?:quandeck\.|work\.draft\.|\["quandeck\.direction-draft",)/.test(name) ||
      typeof value !== 'string' || value.length > 16 * 1024 * 1024) throw Error('草稿格式无效');
  const derive = ref => subkey(keys.get(ref),'renderer-values');
  if (operation === 'seal') {
    // UTF-16LE preserves unpaired surrogates during IME editing.
    const bytes=seal(derive(id),[id,name],Buffer.from(value,'utf16le'),'QDR1');
    return 'qdv1:'+id+':'+bytes.toString('base64');
  }
  if (operation !== 'open' || !/^qdv1:[0-9a-f]{32}:/.test(value)) throw Error('草稿格式无效');
  const ref=value.slice(5,37);
  const bytes=Buffer.from(value.slice(38),'base64');
  if (bytes.toString('base64')!==value.slice(38)) throw Error('草稿格式无效');
  return unseal(derive(ref),[ref,name],bytes,'QDR1').toString('utf16le');
}
