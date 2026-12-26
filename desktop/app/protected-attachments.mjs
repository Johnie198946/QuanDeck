import {createCipheriv,createDecipheriv,createHash,randomBytes} from 'node:crypto';
import {constants} from 'node:fs';
import {open,mkdtemp,rm} from 'node:fs/promises';
import path from 'node:path';
import {inspectAttachment} from './attachment-stream.mjs';

// A single streaming GCM record per object. Only a private, unpublished temporary
// file may receive unverified chunks. Consumers see the path after final() succeeds.
const magic = Buffer.from('QDA1');
const aad = (project,id) => Buffer.from(JSON.stringify(['QDA1',project,id]));
const invalid = () => Error('附件密钥或文件内容不匹配。请从备份恢复。');

export async function protectAttachment(source,file,output,key,project,id) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm',key,nonce,{authTagLength:16});
  cipher.setAAD(aad(project,id));
  await output.writeFile(Buffer.concat([magic,nonce]));
  const receipt = await inspectAttachment(source,file,{
    writeFile:chunk=>output.writeFile(cipher.update(chunk)),
  });
  await output.writeFile(Buffer.concat([cipher.final(),cipher.getAuthTag()]));
  return receipt;
}

export async function inspectProtected(source,key,project,id,output,expected) {
  const handle = await open(source,constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const before = await handle.stat();
    if (!before.isFile() || before.size < 32) throw invalid();
    const header = Buffer.alloc(16), tag = Buffer.alloc(16);
    if ((await handle.read(header,0,16,0)).bytesRead !== 16 || !header.subarray(0,4).equals(magic) ||
        (await handle.read(tag,0,16,before.size-16)).bytesRead !== 16) throw invalid();
    const cipher = createDecipheriv('aes-256-gcm',key,header.subarray(4),{authTagLength:16});
    cipher.setAAD(aad(project,id));
    cipher.setAuthTag(tag);
    const hash = createHash('sha256');
    const identity = expected && createHash('sha256').update(expected.name + '\0' + expected.type + '\0');
    let size = 0;
    async function consume(chunk) {
      size += chunk.length;
      hash.update(chunk);
      identity?.update(chunk);
      if (output && chunk.length) await output.writeFile(chunk);
    }
    if (before.size > 32) {
      for await (const chunk of handle.createReadStream({start:16,end:before.size-17,autoClose:false})) {
        await consume(cipher.update(chunk));
      }
    }
    let last;
    try { last = cipher.final(); } catch { throw invalid(); }
    await consume(last);
    const sha256 = hash.digest('hex'), after = await handle.stat();
    if (size !== before.size-32 || after.size !== before.size || after.mtimeMs !== before.mtimeMs ||
        after.ctimeMs !== before.ctimeMs || (expected && (size !== expected.size ||
        (expected.sha256 && sha256 !== expected.sha256) ||
        (expected.id?.startsWith('delivery-') && 'delivery-'+identity.digest('hex') !== expected.id)))) throw invalid();
    return {size,sha256,id};
  } finally { await handle.close(); }
}

export async function withAttachmentFiles(directory,key,existing,project,consumer) {
  if (!key) return consumer(id=>existing(project,id));
  const scratch = await mkdtemp(path.join(directory,'.unlocked-'));
  const pending = new Map();
  async function copy(id) {
    const source = existing(project,id), target = path.join(scratch,id);
    const out = await open(target,'wx',0o600);
    try { await inspectProtected(source,key,project,id,out); }
    finally { await out.close(); }
    return target;
  }
  try {
    return await consumer(id=>{
      if (!pending.has(id)) pending.set(id,copy(id));
      return pending.get(id);
    });
  } finally {
    await Promise.allSettled(pending.values());
    await rm(scratch,{recursive:true,force:true});
  }
}
