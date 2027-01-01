import { blobFromBytes } from './blobFromBytes';
import { desktopHost } from '../integration/desktop';
import { KNOWLEDGE_FILES, type KnowledgeNote, type NoteSelection } from './knowledgeNotes';
import { readKnowledge } from './knowledgeStore';
import type { PictureGallery } from './notePictureGallery';
import { renderPictureReference } from './pictureComposition';
import { noteListItems } from './noteListItems';
import { normalFileLimit, readOutputBlob, saveOutputFile } from './outputFiles';
import type { OutputAttachment } from './types';

const inlineImage = /!\[[^\]\n]*\]\(attachment:([\w-]+)\)/gu;
// Labels are display-only. The exact source and attachment IDs remain on the selection.
export function noteQuoteLabel(value:string) {
  let images=0,files=0;
  const text=value.replace(inlineImage,()=>{images++;return '';})
    .replace(/\[[^\]\n]*\]\(attachment:[\w-]+\)/gu,()=>{files++;return '';})
    .replace(/\[([^\]]+)\]\(<https?:\/\/[^>]+> "预览卡片"\)/gu,'$1').trim();
  return text || [images && images+' 张图片',files && files+' 个附件'].filter(Boolean).join(' · ') || value;
}
export const isNoteImage = (file:Pick<OutputAttachment,"type">) => /^image\/(png|jpeg|gif|webp)$/i.test(file.type);
const isApplePhoto = (file:OutputAttachment) => /^image\/hei[cf]$/i.test(file.type) || /\.hei[cf]$/i.test(file.name);

const above = /上(?:面|方|一张)?的?(?:截图|图片|图)|(?:image|screenshot|figure) above/iu;
const below = /下(?:面|方|一张)?的?(?:截图|图片|图)|(?:image|screenshot|figure) below/iu;
const pointsToImage = /如图|见图|看图|图中|图里|这张图|(?:参照|参考|根据|按照|见|看|如|这张|所附)(?:这张)?截图|截图[中里]|\b(?:this|the attached) (?:image|screenshot|figure)\b/iu;

export function refersToPicture(text:string) {
  return above.test(text) || below.test(text) || pointsToImage.test(text);
}

export interface DispatchPictureChoices {
  options: OutputAttachment[];
  suggested: OutputAttachment[];
  needsChoice: boolean;
}

export function noteDispatchPictureChoices(note: KnowledgeNote, selection: NoteSelection): DispatchPictureChoices {
  const start = selection.offset, end = start + selection.quote.length;
  const empty = {options: [], suggested: [], needsChoice:false};
  if (!selection.quote || start < 0 || note.body.slice(start,end) !== selection.quote) return empty;
  const files = new Map(note.attachments.filter(isNoteImage).map(file => [file.id, file]));
  const idsIn = (text:string) => Array.from(text.matchAll(inlineImage), match => match[1]);
  const resolve = (ids:Iterable<string>) => Array.from(new Set(ids)).flatMap(id => files.get(id) ?? []);
  const accepted = (ids:Iterable<string>) => {
    const suggested = resolve(ids);
    return {options:suggested, suggested, needsChoice:!suggested.length};
  };

  const items = noteListItems(note);
  const owners = items.filter(item => start < item.blockEnd && end > item.start);
  const selectedIds = idsIn(selection.quote);
  if (selectedIds.length && !selection.quote.replace(inlineImage,'').trim()) return accepted(selectedIds);
  if (owners.length || selectedIds.length) {
    const direct = accepted([...selectedIds,...owners.flatMap(item => item.images.map(image => image.id))]);
    if (selectedIds.length || direct.suggested.length) return direct;
  }

  const body = note.body;
  const captionStart = body.slice(0,start).lastIndexOf('\n') + 1;
  const captionBreak = body.indexOf('\n',end - 1);
  const caption = body.slice(captionStart,captionBreak < 0 ? body.length : captionBreak);
  // A user may select only “继续开发” within a paragraph that starts with “如图”.
  const description = selection.quote.includes('\n') ? selection.quote : caption;
  const wantsAbove = above.test(description), wantsBelow = below.test(description);
  if (!refersToPicture(description)) return empty;
  let offset = 0;
  const lines = body.split('\n').map(text => {
    const row = {text,start:offset,end:offset + text.length};
    offset = row.end + 1;
    return row;
  });
  const first = lines.findIndex(row => start <= row.end);
  const last = lines.findIndex(row => end - 1 <= row.end);
  // A screenshot can share the caption's paragraph without being inside the selection.
  const inCaption = idsIn(caption);
  if (inCaption.length) return accepted(inCaption);

  // Leave a blank paragraph between picture and caption, as the rich-text editor does.
  // Another paragraph, section or list item's picture ends the group.
  function adjacent(direction: -1 | 1) {
    const ids:string[] = [];
    let blank = false;
    for (let i = direction < 0 ? first - 1 : last + 1; i >= 0 && i < lines.length; i += direction) {
      const row = lines[i];
      if (!row.text.trim()) {
        if (blank) break;
        blank = true;
        continue;
      }
      if (row.text.replace(inlineImage,'').trim()) break;
      if (items.some(item => row.start >= item.start && row.start < item.blockEnd && !owners.includes(item))) break;
      blank = false;
      if (direction < 0) ids.unshift(...idsIn(row.text)); else ids.push(...idsIn(row.text));
    }
    return ids;
  }
  const preceding = wantsBelow && !wantsAbove ? [] : adjacent(-1);
  const following = wantsAbove && !wantsBelow ? [] : adjacent(1);
  if (preceding.length !== 0 && following.length === 0) return accepted(preceding);
  if (following.length !== 0 && preceding.length === 0) return accepted(following);
  // Both sides (or no nearby picture): the user chooses the referenced file explicitly.
  const candidates = preceding.length ? [...preceding,...following] : idsIn(note.body);
  return {options:resolve(candidates),suggested:[],needsChoice:true};
}

/** Include files in the selected paragraph or list item. Other files stay available for explicit selection. */
export function noteDispatchFileChoices(note: KnowledgeNote, selection: NoteSelection): DispatchPictureChoices {
  const end = selection.offset + selection.quote.length;
  const photos = noteDispatchPictureChoices(note, selection);
  if (!selection.quote || selection.offset < 0 || note.body.slice(selection.offset, end) !== selection.quote) return photos;
  if (!selection.quote.replace(inlineImage,'').trim()) {
    const ids = new Set(Array.from(selection.quote.matchAll(inlineImage), match=>match[1]));
    const picked = note.attachments.filter(file=>ids.has(file.id) && (isNoteImage(file) || isApplePhoto(file)));
    return {options:picked,suggested:picked,needsChoice:false};
  }
  const pictureIds = new Set(photos.options.map(file => file.id));
  const documents = note.attachments.filter(file => !isNoteImage(file) || (file.size > normalFileLimit && !pictureIds.has(file.id)));
  if (!documents.length) return photos;
  const lineStart = note.body.lastIndexOf('\n', selection.offset - 1) + 1;
  const lineEnd = note.body.indexOf('\n', end - 1);
  const blocks = [note.body.slice(lineStart, lineEnd < 0 ? note.body.length : lineEnd)];
  for (const item of noteListItems(note)) {
    if (item.start < end && item.blockEnd > selection.offset) blocks.push(note.body.slice(item.start, item.blockEnd));
  }
  const linked = new Set(blocks.flatMap(block => [...block.matchAll(/!?\[[^\]\n]*\]\(attachment:([\w-]+)\)/gu)].map(match => match[1])));
  return { ...photos, options: [...photos.options,...documents], suggested: [...photos.suggested,...documents.filter(file => linked.has(file.id))] };
}

export function noteDispatchPictures(note: KnowledgeNote, selection: NoteSelection): OutputAttachment[] {
  return noteDispatchPictureChoices(note,selection).suggested;
}

/** Freeze the user's selections into this project's attachment storage before registering a task. */
export async function copyNoteDispatchFiles(projectId: string, noteId: string, files: readonly OutputAttachment[], draftUrls?: ReadonlyMap<string,string>, gallery?:PictureGallery, originalFiles=false): Promise<OutputAttachment[]> {
  const hasPictures=!originalFiles&&files.some(file=>/^image\//i.test(file.type));
  const meta=gallery??(hasPictures?(await readKnowledge()).notes.find(note=>note.id===noteId&&!note.archivedAt)?.pictureGallery:undefined);
  const copied = new Map<string,OutputAttachment>();
  for (const file of files) {
    const host = desktopHost();
    const draftUrl = draftUrls?.get(file.id);
    const info=meta?.pictures[file.id];
    if(info && !draftUrl?.startsWith('blob:')){
      const rendered=await renderPictureReference(noteId,file,info);
      const saved=await saveOutputFile(projectId,rendered,true,true);
      copied.set(saved.id,saved);
      continue;
    }
    if (!originalFiles && isApplePhoto(file) && host?.platform==='darwin' && host.readKnowledgePicturePreview && !draftUrl?.startsWith('blob:')) {
      const bytes = Uint8Array.from(await host.readKnowledgePicturePreview(noteId,file.id,true));
      const name = file.name.replace(/\.hei[cf]$/i,'')+'.jpg';
      const saved = await saveOutputFile(projectId,new File([bytes],name,{type:'image/jpeg'}),true,true);
      copied.set(saved.id,saved);
      continue;
    }
    if (!draftUrl?.startsWith('blob:') && host?.copyCanvasFile) {
      const saved = await host.copyCanvasFile(noteId,file.id,projectId);
      copied.set(saved.id,saved);
      continue;
    }
    if (file.size > normalFileLimit) throw Error(host ? '请先保存笔记中的原件，再发送大型附件。' : '请在桌面客户端发送大型原件。');
    let blob: Blob;
    if (draftUrl?.startsWith('blob:')) {
      const response = await fetch(draftUrl);
      if (!response.ok) throw Error('草稿附件已变化，请重新选择：'+file.name);
      blob = await response.blob();
    } else if (host?.readKnowledgeImage) {
      blob = blobFromBytes(await host.readKnowledgeImage(noteId,file.id), file.type);
    } else {
      blob = await readOutputBlob(KNOWLEDGE_FILES,file.id);
    }
    if (blob.size !== file.size) throw Error('附件大小与笔记记录不一致：'+file.name);
    if (file.sha256) {
      const digest = await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
      const hash = Array.from(new Uint8Array(digest), n=>n.toString(16).padStart(2,'0')).join('');
      if (hash !== file.sha256) throw Error('附件内容与笔记记录不一致：'+file.name);
    }
    const saved = await saveOutputFile(projectId,new File([blob],file.name,{type:file.type}),true,true);
    copied.set(saved.id,saved);
  }
  return [...copied.values()];
}

export async function copyNoteDispatchPictures(projectId: string, noteId: string, files: readonly OutputAttachment[], draftUrls?: ReadonlyMap<string,string>) {
  if (files.some(file=>!isNoteImage(file))) throw Error('所选附件不是支持的图片');
  return copyNoteDispatchFiles(projectId,noteId,files,draftUrls);
}
