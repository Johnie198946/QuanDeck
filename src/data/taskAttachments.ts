import type { OutputAttachment } from './types';

export const MAX_TASK_ATTACHMENTS = 20;
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
export function noteImageLimitIssue(files:ReadonlyArray<Pick<OutputAttachment,"type"|"size">>) {
  const images = files.filter(file=>/^image\/(?:png|jpeg|gif|webp)$/iu.test(file.type));
  return images.length > 4 || images.reduce((sum,file)=>sum+file.size,0) > 8*1024*1024
    ? '每次可发送最多 4 张图片，合计 8 MB。请调整所选图片。' : undefined;
}
// Visual messages have a provider budget. Every selected original still travels as a file.
export function inlineNoteImages<T extends Pick<OutputAttachment, 'type'|'size'>>(files: readonly T[]): T[] {
  const selected: T[] = [];
  let bytes = 0;
  for (const file of files) {
    if (!/^image\/(?:png|jpeg|gif|webp)$/iu.test(file.type) || selected.length === 4 || bytes + file.size > 8 * 1024 * 1024) continue;
    selected.push(file);
    bytes += file.size;
  }
  return selected;
}
export function validateTaskAttachments(files: OutputAttachment[]): OutputAttachment[] {
  if (!Array.isArray(files) || files.length > MAX_TASK_ATTACHMENTS) throw new Error('每个任务最多添加 20 个附件');
  const ids = new Set<string>();
  return files.map(file => {
    if (!file || typeof file.id !== 'string' || !/^[\w-]{1,160}$/.test(file.id) || ids.has(file.id) || typeof file.name !== 'string' || !file.name.trim() || file.name.length > 255 || /[\0\r\n]/.test(file.name) || typeof file.type !== 'string' || file.type.length > 255 || !Number.isSafeInteger(file.size) || file.size < 0 || (file.size > MAX_ATTACHMENT_BYTES && !/^delivery-[a-f0-9]{64}$/.test(file.id))) throw new Error('附件信息无效或超过 25 MB');
    ids.add(file.id);
    // Keep the original digest when binding a stored file to a task. Older
    // references may lack a digest and must not acquire one by inference.
    if (file.sha256 !== undefined && (typeof file.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(file.sha256))) {
      throw new Error('附件校验值无效，请重新添加');
    }
    return { id: file.id, name: file.name, type: file.type, size: file.size, ...(file.sha256 && {sha256:file.sha256}) };
  });
}

export function checkPendingFiles(files: File[], existing = 0) {
  if (existing + files.length > MAX_TASK_ATTACHMENTS) throw new Error('每个任务最多添加 20 个附件');
  for (const file of files) if (file.size > MAX_ATTACHMENT_BYTES) throw new Error(`${file.name} 超过 25 MB`);
}
