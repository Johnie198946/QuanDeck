import {analysisNoteId} from './projectAnalysisIdentity';
import { hashText } from './contentHash';
import type { KnowledgeLibrary } from './knowledgeNotes';
import type { OutputAttachment } from './types';

export interface MaterialForInsight {
  id: string; title: string; text: string; noteId?: string; files?: OutputAttachment[];
}
export interface ProjectMaterialInsight {
  fingerprint: string;
  agentKey: string;
  provider: string;
  at: string;
  category: string;
  points: {text:string; quote:string; source:string}[];
  uses: string[];
  coverage: string[];
  retryableFiles?: boolean;
}

export function materialFingerprint(projectId:string,item:MaterialForInsight) {
  return hashText(JSON.stringify([1,projectId,item.id,item.noteId,item.title,item.text,
    item.files?.map(file=>[file.id,file.name,file.type,file.size,file.sha256]) ?? []]));
}

let latestProject:{id:string;ownerId:string}|undefined;
function projectAnalysisOwner(projectId:string) {
  if (latestProject?.id!==projectId) latestProject={id:projectId,ownerId:analysisNoteId(projectId)};
  return latestProject.ownerId;
}

export function materialOwner(library:KnowledgeLibrary,projectId:string,item:MaterialForInsight) {
  const id=item.noteId ?? projectAnalysisOwner(projectId);
  return library.notes.find(note=>note.id===id && !note.archivedAt);
}

export function materialCacheKey(projectId:string,itemId:string) { return JSON.stringify([projectId,itemId]); }

export function cachedMaterialInsight(library:KnowledgeLibrary,projectId:string,item:MaterialForInsight) {
  const entry=materialOwner(library,projectId,item)?.materialInsights?.[materialCacheKey(projectId,item.id)];
  if (entry && typeof entry.agentKey==='string' && typeof entry.provider==='string' && typeof entry.at==='string' &&
      entry.fingerprint===materialFingerprint(projectId,item) && typeof entry.category==='string' &&
      Array.isArray(entry.points) && entry.points.every(point=>point && typeof point.text==='string' && typeof point.quote==='string' && typeof point.source==='string') &&
      Array.isArray(entry.uses) && entry.uses.every(use=>typeof use==='string') && Array.isArray(entry.coverage) &&
      entry.coverage.every(value=>typeof value==='string')) return entry;
}
