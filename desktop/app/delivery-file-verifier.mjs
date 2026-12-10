import path from 'node:path';
import { realpath, open, stat } from 'node:fs/promises';
import { constants } from 'node:fs';
import { createHash } from 'node:crypto';
import { unzipSync } from 'fflate';

const maximum = 25 * 1024 * 1024;
const inside = (root, target) => target !== root && target.startsWith(root + path.sep);
const textFormats = ['md','markdown','txt','patch','diff','html','csv','json','svg','js','mjs','cjs','jsx','ts','tsx','css','scss','py','rs','go','java','c','cpp','h','swift','kt','sql','sh','yml','yaml','toml','xml'];
const formats = {
  ...Object.fromEntries(textFormats.map(ext=>[ext,'text/plain'])), mp4:'video/mp4', webm:'video/webm', mp3:'audio/mpeg', wav:'audio/wav', gif:'image/gif',
  md: 'text/markdown', txt: 'text/plain', html: 'text/html', csv: 'text/csv', json: 'application/json',
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp',
  svg: 'image/svg+xml', zip: 'application/zip', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

export function validateDeliveryBytes(bytes, format) {
  const ext = String(format).toLowerCase().replace(/^\./, '');
  if (!formats[ext]) throw Error(`暂不支持交付格式 ${ext}，请修改交付清单`);
  if (!bytes.length || bytes.length > maximum) throw Error('交付文件须为 1 字节至 25 MB');
  const starts = values => Buffer.from(bytes.subarray(0, values.length)).equals(Buffer.from(values));
  if (textFormats.includes(ext)) {
    let body;
    try { body = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { throw Error('文本交付件须为有效 UTF-8'); }
    if (!body.trim() || body.includes('\0')) throw Error('交付正文为空或不是文本');
    if (ext === 'json') { try { JSON.parse(body); } catch { throw Error('JSON 交付件无法解析'); } }
    if (ext === 'html' && !/<(?:!doctype\s+html|html|body)\b/i.test(body)) throw Error('HTML 交付件缺少文档结构');
    if (ext === 'svg' && !/<svg\b/i.test(body)) throw Error('SVG 交付件缺少图形结构');
  } else if (ext === 'pdf' && !starts([37, 80, 68, 70, 45])) throw Error('文件内容不是 PDF');
  else if (ext === 'png' && !starts([137, 80, 78, 71, 13, 10, 26, 10])) throw Error('文件内容不是 PNG');
  else if (['jpg', 'jpeg'].includes(ext) && !starts([255, 216, 255])) throw Error('文件内容不是 JPEG');
  else if (ext === 'webp' && !(bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP')) throw Error('文件内容不是 WebP');
  else if(ext==='mp4' && bytes.subarray(4,8).toString()!=='ftyp')throw Error('文件内容不是 MP4');
  else if(ext==='webm' && !starts([0x1a,0x45,0xdf,0xa3]))throw Error('文件内容不是 WebM');
  else if(ext==='gif' && !/^GIF8[79]a/.test(bytes.subarray(0,6).toString()))throw Error('文件内容不是 GIF');
  else if(ext==='wav' && !(bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WAVE'))throw Error('文件内容不是 WAV');
  else if(ext==='mp3' && !(bytes.subarray(0,3).toString()==='ID3'||bytes[0]===255&&(bytes[1]&224)===224))throw Error('文件内容不是 MP3');
  else if (['zip', 'docx', 'xlsx', 'pptx'].includes(ext) && !starts([80, 75, 3, 4])) throw Error('文件内容不是有效压缩容器');
  if (['zip','docx','xlsx','pptx'].includes(ext)) {
    let total=0,count=0;const names=new Set();
    try {
      unzipSync(bytes,{filter(entry){total+=entry.originalSize;count++;if(total>40*1024*1024||entry.originalSize>10*1024*1024||count>2000)throw Error('压缩文件解压体积过大');names.add(entry.name);return false;}});
      const required={docx:'word/document.xml',xlsx:'xl/workbook.xml',pptx:'ppt/presentation.xml'}[ext];
      if(required&&(!names.has('[Content_Types].xml')||!names.has(required)))throw Error('缺少Office文档结构');
      // Decode bounded entries too, so a corrupt compressed stream cannot receive a valid receipt.
      unzipSync(bytes);
    } catch(error) { throw Error(`压缩交付件无法校验：${error.message}`); }
  }
  // This validates the container/type, not the semantic correctness of a PDF/Office document.
  return formats[ext];
}

/** Read a bounded ordinary file under a canonical run directory and detect replacements during I/O. */
export async function readDeliveryFile(root, value) {
  const target = await realpath(path.resolve(root, value));
  if (!inside(root, target)) throw Error('交付文件不在当前项目内');
  const handle = await open(target, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const before = await handle.stat();
    if (!before.isFile() || before.size < 1 || before.size > maximum) throw Error('交付件须为不超过 25 MB 的普通文件');
    const buffer = Buffer.alloc(before.size + 1); let length = 0;
    while (length < buffer.length) { const part = await handle.read(buffer, length, buffer.length - length, length); if (!part.bytesRead) break; length += part.bytesRead; }
    const after = await handle.stat(), resolved = await realpath(target), current = await stat(target);
    if (length !== before.size || before.size !== after.size || before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs || resolved !== target || !inside(root, resolved) || current.ino !== before.ino || current.dev !== before.dev) throw Error('交付文件在读取期间变化，请重新提交');
    return { bytes: buffer.subarray(0, length), name: path.basename(target), relative: path.relative(root, target).split(path.sep).join('/'), mtimeMs: before.mtimeMs };
  } finally { await handle.close(); }
}

// Bound decoded memory before asking the native image codec to allocate a bitmap.
function declaredImageSize(bytes, extension) {
  if (extension === 'png' && bytes.length >= 24 && bytes.toString('ascii', 12, 16) === 'IHDR')
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  if (extension === 'webp' && bytes.length >= 30) {
    const chunk = bytes.toString('ascii', 12, 16);
    if (chunk === 'VP8X') return { width: 1 + bytes.readUIntLE(24, 3), height: 1 + bytes.readUIntLE(27, 3) };
    if (chunk === 'VP8 ') return { width: bytes.readUInt16LE(26) & 16383, height: bytes.readUInt16LE(28) & 16383 };
    if (chunk === 'VP8L') {
      const size = bytes.readUInt32LE(21);
      return { width: 1 + (size & 16383), height: 1 + ((size >>> 14) & 16383) };
    }
  }
  if (extension === 'jpg' || extension === 'jpeg') {
    let pos = 2;
    while (pos + 9 <= bytes.length && bytes[pos] === 255) {
      while (bytes[pos] === 255) pos++;
      const marker = bytes[pos++];
      if (marker === 0xda || marker === 0xd9 || pos + 7 > bytes.length) break;
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
        return { width: bytes.readUInt16BE(pos + 5), height: bytes.readUInt16BE(pos + 3) };
      const length = bytes.readUInt16BE(pos);
      if (length < 2) break;
      pos += length;
    }
  }
}

async function freezeCriterionImages(root, paths, projectId, store, decodeImageSize) {
  if (!Array.isArray(paths) || paths.length > 64) throw Error('本次提交的验收配图数量无效');
  const files = [];
  let total = 0;
  for (const value of new Set(paths)) {
    if (typeof value !== 'string' || !value.trim() || /[\x00-\x1f]/.test(value) || path.isAbsolute(value) || value.split(/[\\/]/).includes('..'))
      throw Error('验收配图须使用任务目录内的相对路径');
    const { bytes, name, relative } = await readDeliveryFile(root, value);
    total += bytes.length;
    if (total > 64 * 1024 * 1024) throw Error('一次提交的验收配图总量超过 64 MB');
    const ext = path.extname(name).slice(1).toLowerCase();
    if (!['png', 'jpg', 'jpeg', 'webp'].includes(ext)) throw Error('验收配图须为 PNG、JPEG 或 WebP 图片');
    const mimeType = validateDeliveryBytes(bytes, ext);
    const declared = declaredImageSize(bytes, ext);
    if (!declared?.width || !declared.height || declared.width * declared.height > 24_000_000) throw Error('验收配图尺寸无效或超过 2400 万像素');
    const imageSize = decodeImageSize?.(bytes);
    if (!Number.isSafeInteger(imageSize?.width) || !Number.isSafeInteger(imageSize?.height) ||
        imageSize.width < 1 || imageSize.height < 1 || imageSize.width * imageSize.height !== declared.width * declared.height)
      throw Error('无法解码验收配图，请重新截取并保存为 PNG');
    const saved = await store.saveAttachment(projectId, { name, type: mimeType, bytes, contentAddressed: true });
    files.push({ attachmentId: saved.id, name, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'),
      mimeType, imageSize, verifiedAt: new Date().toISOString(), path: value, storagePath: relative });
  }
  return files;
}

/** Trusted adapter only. Model paths are resolved against the owned run, never a renderer root. */
export function createDeliveryFileVerifier({ snapshot, readRun, store, decodeImageSize }) {
  return async input => {
    if (!Array.isArray(input.items) || input.items.length > 64) throw Error('交付件数量无效');
    const project = await snapshot(input.projectId), run = await readRun(input.runId);
    if (!project || project.project.deletedAt || !run?.projectPath || run.projectId !== input.projectId || run.taskId !== input.taskId || (run.workItemId ?? undefined) !== input.workItemId) throw Error('交付文件与执行任务绑定不一致');
    const root = await realpath(run.projectPath);
    const slots = Object.values(project.collaboration?.goalPlans ?? {}).flatMap(versions => versions.at(-1)?.slots ?? []);
    const result = [];
    for (const item of input.items) {
      const slot = slots.find(slot => slot.id === item?.slotId && !slot.retired && slot.taskId === input.taskId && (slot.workItemId ?? undefined) === input.workItemId);
      if (!slot?.contract || slot.contract.kind !== 'file') {
        if (item?.path || item?.attachmentId) throw Error('文件不属于当前任务交付清单');
        continue;
      }
      if (item.contractRevision !== slot.contract.revision) throw Error('交付文件使用旧版清单，请刷新后补交');
      let bytes, name, relative, saved;
      if (item.attachmentId) {
        const artifacts = project.collaboration?.artifacts ?? [];
        const bound = [...(project.tasks[input.taskId]?.attachments ?? []), ...(project.orchestrations?.[input.taskId]?.items?.[input.workItemId]?.attachments ?? []), ...artifacts.filter(a => a.key === (input.workItemId ? `${input.taskId}::${input.workItemId}` : input.taskId)).flatMap(a => a.attachments ?? [])].find(a => a.id === item.attachmentId);
        if (!bound) throw Error('附件未登记在当前任务');
        bytes = Buffer.from(await store.attachment(input.projectId, bound.id)); name = bound.name; saved = bound;
      } else {
        const value = item.path;
        if (typeof value !== 'string' || !value || /[\x00-\x1f]/.test(value) || /^[a-z][a-z\d+.-]*:/i.test(value) && !/^[a-z]:[\\/]/i.test(value)) throw Error('请提供项目内文件路径');
        ({ bytes, name, relative } = await readDeliveryFile(root, value));
      }
      const extension = path.extname(name).slice(1).toLowerCase();
      if (slot.contract.format !== 'any' && extension !== slot.contract.format.toLowerCase().replace(/^\./, '')) throw Error(`“${slot.title}”要求 ${slot.contract.format} 格式`);
      const mimeType = validateDeliveryBytes(bytes, extension), sha256 = createHash('sha256').update(bytes).digest('hex');
      if (!saved) saved = await store.saveAttachment(input.projectId, { name, type: mimeType, bytes, contentAddressed:true });
      result.push({ attachmentId: saved.id, name, bytes: bytes.length, sha256, mimeType, verifiedAt: new Date().toISOString(), ...(["md", "txt", "json"].includes(extension) && bytes.length <= 300000 && bytes.toString("utf8").length <= 100000 ? { textBody: bytes.toString("utf8") } : {}), ...(relative ? { path: item.path, storagePath: relative } : {}) });
    }
    if (input.prototypePaths !== undefined) {
      const paths = input.prototypePaths;
      if (!Array.isArray(paths) || paths.length > 8 ||
          paths.some(value => typeof value !== 'string' || /[:?#\x00-\x1f\x7f]/u.test(value) ||
            path.isAbsolute(value) || value.split(/[\\/]/).some(part => !part || part === '..' || part === '.') ||
            !/\.(?:html|md|markdown|txt)$/iu.test(value))) throw Error('原型交付件须使用当前任务目录内的相对路径');
      for (const value of new Set(paths)) {
        const {bytes, name, relative} = await readDeliveryFile(root, value);
        const extension = path.extname(name).slice(1).toLowerCase();
        const mimeType = validateDeliveryBytes(bytes, extension);
        const saved = await store.saveAttachment(input.projectId, {name,type:mimeType,bytes,contentAddressed:true});
        result.push({attachmentId:saved.id,name,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),
          mimeType,verifiedAt:new Date().toISOString(),path:value,storagePath:relative,prototypeFile:true});
      }
    }
    if (input.evidencePaths !== undefined) result.push(...await freezeCriterionImages(root, input.evidencePaths, input.projectId, store, decodeImageSize));
    return result;
  };
}

/** Manual output accepts only uploaded attachment IDs, never filesystem paths or caller hashes. */
export function createManualDeliveryFileVerifier(store) {
  return async (snapshot,input) => {
    if(input.projectId&&input.projectId!==snapshot.project.id)throw Error('附件项目已变化');
    const key=input.workItemId?`${input.taskId}::${input.workItemId}`:input.taskId;
    const slots=Object.values(snapshot.collaboration?.goalPlans??{}).flatMap(v=>v.at(-1)?.slots??[]).filter(s=>!s.retired&&s.taskKey===key),result=[];
    for(const item of input.deliveryItems??[]){
      if(item.path)throw Error('请上传本地文件后选择附件');
      if(!item.attachmentId)continue;
      const slot=slots.find(s=>s.id===item.slotId),file=input.attachments?.find(f=>f.id===item.attachmentId);
      if(!file||slot?.contract?.kind!=='file'||slot.contract.revision!==item.contractRevision)throw Error('附件与当前交付项不一致');
      const bytes=Buffer.from(await store.attachment(snapshot.project.id,file.id));
      if(bytes.length!==file.size)throw Error('附件大小与登记记录不一致');
      const extension=path.extname(file.name).slice(1).toLowerCase();
      if(slot.contract.format!=='any'&&extension!==slot.contract.format)throw Error(`“${slot.title}”要求 ${slot.contract.format} 格式`);
      const mimeType=validateDeliveryBytes(bytes,extension),sha256=createHash('sha256').update(bytes).digest('hex');
      result.push({attachmentId:file.id,name:file.name,bytes:bytes.length,sha256,mimeType,verifiedAt:new Date().toISOString(),...(['md','txt','json'].includes(extension)&&bytes.length<=300000&&bytes.toString('utf8').length<=100000?{textBody:bytes.toString('utf8')}:{})});
    }
    return result;
  };
}
