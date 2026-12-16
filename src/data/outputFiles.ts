/// <reference path="../office-preview.d.ts" />
import type { OutputAttachment } from './types';
import { desktopHost, type OutputAttachmentVersion, type RuntimeAttachmentPreview } from '../integration/desktop';

export const normalFileLimit = 25 * 1024 * 1024;
const noteWorkbookLimit = 512 * 1024 * 1024;
export const isNoteWorkbook = (name: string) => /\.xls(?:x|m|b)?$/i.test(name);
export const usesWorkbookCard = (file: { name: string; size: number }) =>
  isNoteWorkbook(file.name) && file.size > 20 * 1024 * 1024;

const database = () => new Promise<IDBDatabase>((resolve, reject) => {
  if (!globalThis.indexedDB) { reject(new Error('当前环境无法保存附件')); return; }
  const request = indexedDB.open('quandeck-output-files', 1);
  request.onupgradeneeded = () => request.result.createObjectStore('files');
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error ?? new Error('无法打开附件存储'));
});
async function transaction<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('files', mode); const request = run(tx.objectStore('files'));
    tx.oncomplete = () => { db.close(); resolve(request.result); };
    tx.onerror = tx.onabort = () => { db.close(); reject(tx.error ?? new Error('附件未保存，请检查磁盘空间')); };
  });
}
export async function saveOutputFile(projectId: string, file: File, contentAddressed = false, noteDispatch = false): Promise<OutputAttachment> {
  const host = desktopHost();
  const note = projectId === 'personal-knowledge' && !contentAddressed;
  if (note && host?.importNoteFile) {
    const original = await host.importNoteFile(file);
    if (original) return original;
    if (file.size > normalFileLimit) throw Error('请从文件夹选择或拖入这个大型原件。');
  }
  if (noteDispatch && file.size > normalFileLimit && host?.importNoteDispatchFile)
    return host.importNoteDispatchFile(projectId,file);
  const limit = !host && note && isNoteWorkbook(file.name) ? noteWorkbookLimit : normalFileLimit;
  if (file.size > limit) throw new Error(`${file.name} 超过 ${limit / (1024 * 1024)} MB`);
  if (host) return host.saveAttachment(projectId, { name: file.name, type: file.type, bytes: await file.arrayBuffer(), ...(contentAddressed && {contentAddressed:true}) });
  // Match the desktop store's identity so re-opening the chooser or losing an acknowledgement is safe.
  let id: string = crypto.randomUUID();
  if (contentAddressed) {
    const material = new Blob([file.name + '\0' + file.type + '\0',file]);
    const digest = await crypto.subtle.digest('SHA-256', await material.arrayBuffer());
    id = 'delivery-' + Array.from(new Uint8Array(digest), n=>n.toString(16).padStart(2,'0')).join('');
  }
  const sha256=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer())),
    n=>n.toString(16).padStart(2,'0')).join('');
  await transaction('readwrite', store => store.put(file, `${projectId}:${id}`));
  return { id, name: file.name, type: file.type || 'application/octet-stream', size: file.size, sha256 };
}
export async function removeOutputFile(projectId: string, id: string) {
  const host = desktopHost();
  if (host) { await host.removeAttachment(projectId, id); return; }
  await transaction('readwrite', store => store.delete(`${projectId}:${id}`));
}
export async function downloadOutputFile(projectId: string, attachment: OutputAttachment) {
  const host = desktopHost();
  if (host) {
    try { await host.downloadAttachment(projectId, attachment); return; }
    catch (error) {
      // Existing 0.4 attachments remain accessible during the first desktop upgrade.
      const legacy = await transaction<Blob | undefined>('readonly', store => store.get(`${projectId}:${attachment.id}`));
      if (!legacy) throw error;
    }
  }
  const file = await transaction<Blob | undefined>('readonly', store => store.get(`${projectId}:${attachment.id}`));
  if (!file) throw new Error('本机未找到这个附件，请重新添加');
  const url = URL.createObjectURL(file); const a = document.createElement('a'); a.href = url; a.download = attachment.name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
/** Browser fallback uses the same stored Blob; arbitrary local paths are never accepted. */
export async function readOutputBlob(projectId: string, attachmentId: string): Promise<Blob> {
  const file = await transaction<Blob | undefined>('readonly', store => store.get(`${projectId}:${attachmentId}`));
  if (!file) throw new Error('本机未找到这个附件，请重新添加');
  return file;
}
export function fileSize(bytes: number) { return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`; }


export interface PublishedAttachmentPreview { reference: OutputAttachmentVersion; contentHash: string }
export async function readOfficeBlobPreview(name:string,blob:Blob) {
  const ext=name.split('.').pop()?.toLowerCase();
  const kind = ext === 'docx' ? 'document' : ext === 'xlsx' ? 'spreadsheet' : ext === 'pptx' ? 'slides' : undefined;
  if (kind) {
    const { parseOfficePreview } = await import('../../desktop/app/office-preview.mjs');
    return parseOfficePreview(new Uint8Array(await blob.arrayBuffer()), kind);
  }
}

export async function readOutputPreview(projectId: string, outputId: string, file: OutputAttachment, publishedAttachment?: PublishedAttachmentPreview): Promise<RuntimeAttachmentPreview> {
  const host = desktopHost();
  if (host?.previewOutputAttachment) return host.previewOutputAttachment(projectId, outputId, file.id, publishedAttachment?.reference);
  const blob = await readOutputBlob(projectId, file.id);
  if (blob.size > 25 * 1024 * 1024 || blob.size !== file.size) throw new Error('附件大小与记录不一致，无法预览');
  if (publishedAttachment) {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
    const hash = Array.from(digest, value => value.toString(16).padStart(2, '0')).join('');
    if (hash !== publishedAttachment.contentHash.toLowerCase()) throw new Error('附件内容校验失败，与已发布版本不一致');
  }
  const meta = { name: file.name, path: '', size: blob.size };
  const office=await readOfficeBlobPreview(file.name,blob);
  if(office)return {...meta,...office};
  if (/\.html?$/i.test(file.name)) return { ...meta, kind: 'html', html: await blob.text() };
  const kind = /\.(png|jpe?g|gif|webp)$/i.test(file.name) ? 'image' : /\.(mp4|webm|mov)$/i.test(file.name) ? 'video' : /\.pdf$/i.test(file.name) ? 'pdf' : null;
  if (kind) return { ...meta, kind, mime: blob.type || file.type, bytes: new Uint8Array(await blob.arrayBuffer()) };
  if (/\.(txt|md|csv|diff|patch)$/i.test(file.name)) return { ...meta, kind: 'text', text: (await blob.text()).slice(0, 100000), truncated: blob.size > 100000 };
  throw new Error('请在 QuanDeck 桌面端预览此文档，或下载原文件。');
}
