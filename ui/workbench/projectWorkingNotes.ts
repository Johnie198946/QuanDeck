import type { KnowledgeNote } from '../../src/data/knowledgeNotes';

type WorkingNote = KnowledgeNote & { specProjectId: string };

export function isProjectWorkingNote(note: KnowledgeNote): note is WorkingNote {
  return 'specProjectId' in note && typeof note.specProjectId === 'string';
}
