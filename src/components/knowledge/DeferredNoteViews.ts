import { deferredDialog, deferredView, prepareOnPress } from '../layout/PageRenderBoundary';

export const NoteTaskDialog = deferredDialog('派发任务', () => import('./NoteTaskDialog').then(m => m.NoteTaskDialog));
export const NoteFavoriteDialog = deferredDialog('收藏笔记', () => import('./NoteFavoriteDialog').then(m => m.NoteFavoriteDialog));

export const NotesWorkspace = deferredView('笔记', () => import('./NotesPage').then(m => m.NotesWorkspace));
export const ProjectWorkingEditor = deferredView('工作笔记', () => import('./NoteEditor').then(m => m.NoteEditor), 'panel');
export const UnifiedNote = deferredView('笔记', () => import('./UnifiedNote').then(m => m.UnifiedNote));

export const prepareDirectory = prepareOnPress(NotesWorkspace);
export const prepareEditor = prepareOnPress(UnifiedNote);
