import { desktopHost } from '../integration/desktop';
import type { KnowledgeNote } from './knowledgeNotes';
import type { OutputAttachment } from './types';

export interface NotePictureAnalysis {
  fileId:string;
  title:string;
  description:string;
  category:string;
  purpose:string;
  group:string;
  groupDescription:string;
  provider:string;
  at:string;
  agentKey:string;
  sha256:string;
  size:number;
  type:string;
}

/** A stored recognition belongs to the original bytes of one attachment in this note. */
export function pictureAnalysisForFile(note:KnowledgeNote,file:OutputAttachment):NotePictureAnalysis|undefined {
  const result=note.pictureAnalyses?.[file.id];
  if (!result || note.archivedAt || result.provider!=='codex' || !Number.isFinite(Date.parse(result.at)) ||
      !note.attachments.some(owned=>owned.id===file.id && owned.size===file.size && owned.type===file.type && owned.sha256?.toLowerCase()===file.sha256?.toLowerCase()) ||
      result.fileId!==file.id || result.type!==file.type || result.size!==file.size ||
      !/^[0-9a-f]{64}$/u.test(result.sha256) || (file.sha256 && file.sha256.toLowerCase()!==result.sha256) ||
      ![result.title,result.description,result.category,result.purpose,result.group,result.groupDescription,result.provider,result.at].every(v=>typeof v==='string' && v.trim()) ||
      [...result.description].length>20) return;
  return result;
}

export function hasPictureAI() {return typeof desktopHost()?.analyzeNotePictures==='function';}
export function analyzeNotePictures(noteId:string,fileIds:string[]):Promise<NotePictureAnalysis[]> {
  const host=desktopHost();
  if (!host?.analyzeNotePictures) return Promise.reject(Error('图片识别需要桌面端连接支持读图的 Codex Agent。'));
  return host.analyzeNotePictures(noteId,fileIds);
}
