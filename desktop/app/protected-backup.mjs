import {createHmac,timingSafeEqual} from 'node:crypto';
import {keyId,subkey} from './secure-envelope.mjs';

export function signManifest(manifest,key) {
  if (!key) return manifest;
  const {authentication:_, ...values} = manifest;
  values.keyId = keyId(key);
  const digest = createHmac('sha256',subkey(key,'backup-manifest')).update(JSON.stringify(values)).digest('hex');
  return {...values, authentication:digest};
}

export function checkManifest(manifest,key) {
  if (!key && manifest.storage !== 'sqlite-protected-v4' && !manifest.keyId && !manifest.authentication) return;
  if (!key || manifest.keyId !== keyId(key) || manifest.storage !== 'sqlite-protected-v4' ||
      !/^[a-f0-9]{64}$/u.test(manifest.authentication) ||
      !timingSafeEqual(Buffer.from(signManifest(manifest,key).authentication,'hex'),Buffer.from(manifest.authentication,'hex')))
    throw Error('备份密钥不匹配或清单被更改。当前工作区未覆盖。');
}
