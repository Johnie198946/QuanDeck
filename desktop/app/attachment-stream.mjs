import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { link, open } from 'node:fs/promises';

// Hash the bytes as they pass. A delivery id binds the filename and MIME type as well.
export async function inspectAttachment(source, file, output) {
  const input = await open(source, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const before = await input.stat();
    if (!before.isFile() || before.size !== file.size) throw Error('附件大小与记录不一致');
    const digest = createHash('sha256');
    const identity = createHash('sha256').update(file.name + '\0' + file.type + '\0');
    let size = 0;
    for await (const chunk of input.createReadStream({autoClose:false})) {
      size += chunk.length;
      if (size > file.size) throw Error('复制过程中附件发生变化');
      digest.update(chunk);
      identity.update(chunk);
      if (output) await output.writeFile(chunk);
    }
    const after = await input.stat();
    const sha256 = digest.digest('hex');
    const id = 'delivery-' + identity.digest('hex');
    if (size !== file.size || after.size !== before.size || after.mtimeMs !== before.mtimeMs ||
        after.ctimeMs !== before.ctimeMs || (file.sha256 && sha256 !== file.sha256) ||
        (file.id?.startsWith('delivery-') && file.id !== id)) throw Error('附件内容与记录不一致');
    return {id, name:file.name, type:file.type, size, sha256};
  } finally { await input.close(); }
}

// Publish a complete, verified copy. A retry may reuse only the identical target.
export async function publishAttachment(temp, target, receipt) {
  try { await link(temp, target); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    try { await inspectAttachment(target, receipt); }
    catch { throw Error('附件副本已存在且内容不同，未覆盖'); }
  }
}
