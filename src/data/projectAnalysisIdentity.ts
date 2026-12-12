import { hashText } from './contentHash';

export const analysisNoteId = (projectId: string) => 'project-analysis-' + hashText(projectId);
export const isAnalysisNoteId = (noteId: string) => /^project-analysis-[a-f0-9]{64}$/.test(noteId);
